//! Desktop implementation of the Mün `HostServices` contract: a small,
//! path-based file-system service and a workspace service that hands paths
//! and URLs to the operating system. The runtime only sees JSON values.
//!
//! Paths and targets often come from data the app did not author, so file
//! access is confined to the home directory (minus hidden and system settings
//! folders) and only inert targets are handed to the system opener. This limits
//! damage; it is not a per-app permission system.

use mun_runtime::HostServices;
use serde_json::{Value, json};
use std::{
    fs,
    path::{Component, Path, PathBuf},
    process::Command,
};

#[derive(Default)]
pub struct DesktopHostServices;

fn text(arguments: &[Value], index: usize, role: &str) -> Result<String, String> {
    match arguments.get(index) {
        Some(Value::String(value)) => Ok(value.clone()),
        Some(Value::Null) | None => Err(format!("missing {role} (argument {})", index + 1)),
        Some(other) => Ok(match other {
            Value::Number(number) => number.to_string(),
            Value::Bool(flag) => flag.to_string(),
            _ => return Err(format!("{role} must be text, got {other}")),
        }),
    }
}

fn home() -> Result<PathBuf, String> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .ok_or_else(|| "no home directory is set".to_string())
}

/// Expand a leading `~` and resolve relative paths against the home directory
/// so a packaged app never depends on its launch directory.
fn resolve(path: &str) -> Result<PathBuf, String> {
    let path = path.trim();
    if path.is_empty() {
        return Err("path is empty".to_string());
    }
    if path == "~" {
        return home();
    }
    if let Some(rest) = path.strip_prefix("~/") {
        return Ok(home()?.join(rest));
    }
    let path = PathBuf::from(path);
    if path.is_absolute() {
        Ok(path)
    } else {
        Ok(home()?.join(path))
    }
}

/// Reject paths outside `home`, or inside a hidden, `Library` or `AppData`
/// entry, both as written and after symlinks are followed.
fn confine(home: &Path, path: &Path) -> Result<(), String> {
    let denied = || format!("access to {} is not allowed", path.display());
    let allowed = |root: &Path, candidate: &Path| {
        candidate.strip_prefix(root).is_ok_and(|rest| {
            rest.components().all(|component| match component {
                Component::Normal(name) => {
                    let name = name.to_string_lossy();
                    !name.starts_with('.')
                        && !name.eq_ignore_ascii_case("library")
                        && !name.eq_ignore_ascii_case("appdata")
                }
                _ => false,
            })
        })
    };
    if !allowed(home, path) {
        return Err(denied());
    }
    // A dangling symlink counts as existing, so canonicalize fails closed.
    let existing = path
        .ancestors()
        .find(|ancestor| ancestor.symlink_metadata().is_ok())
        .ok_or_else(denied)?;
    let real_home = home.canonicalize().map_err(|_| denied())?;
    let real = existing.canonicalize().map_err(|_| denied())?;
    if allowed(&real_home, &real) {
        Ok(())
    } else {
        Err(denied())
    }
}

fn confined(path: &str) -> Result<PathBuf, String> {
    let path = resolve(path)?;
    confine(&home()?, &path)?;
    Ok(path)
}

/// Whether the system opener may be given this local path: a plain folder (not
/// an application bundle) or a document or media file that does not execute.
fn is_inert(path: &Path) -> bool {
    const EXTENSIONS: &[&str] = &[
        "txt", "md", "csv", "json", "log", "pdf", "png", "jpg", "jpeg", "gif", "webp", "heic",
        "bmp", "tiff", "mp3", "m4a", "wav", "flac", "mp4", "mov", "webm",
    ];
    // Judge the file a symlink points at, not the link's own name.
    let Ok(real) = path.canonicalize() else {
        return false;
    };
    match real.extension() {
        None => real.is_dir(),
        Some(extension) => {
            real.is_file()
                && EXTENSIONS
                    .iter()
                    .any(|known| extension.eq_ignore_ascii_case(known))
        }
    }
}

fn is_link(target: &str) -> bool {
    let lower = target.to_ascii_lowercase();
    ["http://", "https://", "mailto:"]
        .iter()
        .any(|scheme| lower.starts_with(scheme))
}

fn path_string(path: &std::path::Path) -> String {
    path.to_string_lossy().into_owned()
}

fn io(context: &str, path: &std::path::Path, error: std::io::Error) -> String {
    format!("{context} {}: {error}", path.display())
}

fn list(path: &std::path::Path) -> Result<Value, String> {
    let mut entries = Vec::new();
    for entry in fs::read_dir(path).map_err(|error| io("cannot list", path, error))? {
        let entry = entry.map_err(|error| io("cannot list", path, error))?;
        let metadata = match entry.metadata() {
            Ok(metadata) => metadata,
            Err(_) => continue,
        };
        let name = entry.file_name().to_string_lossy().into_owned();
        entries.push((
            !metadata.is_dir(),
            name.to_lowercase(),
            json!({
                "name": name,
                "path": path_string(&entry.path()),
                "isDirectory": metadata.is_dir(),
                "size": metadata.len(),
                "hidden": entry.file_name().to_string_lossy().starts_with('.'),
            }),
        ));
    }
    entries.sort_by(|a, b| (a.0, &a.1).cmp(&(b.0, &b.1)));
    Ok(Value::Array(
        entries.into_iter().map(|(_, _, value)| value).collect(),
    ))
}

fn open_with_system(target: &str, reveal: bool) -> Result<Value, String> {
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = Command::new("open");
        if reveal {
            command.arg("-R");
        }
        command.arg(target);
        command
    };
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut command = Command::new("explorer");
        if reveal {
            command.arg(format!("/select,{target}"));
        } else {
            command.arg(target);
        }
        command
    };
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let mut command = {
        let mut command = Command::new("xdg-open");
        let shown = if reveal {
            std::path::Path::new(target)
                .parent()
                .map(path_string)
                .unwrap_or_else(|| target.to_string())
        } else {
            target.to_string()
        };
        command.arg(shown);
        command
    };
    command
        .spawn()
        .map(|_| Value::Null)
        .map_err(|error| format!("cannot open {target}: {error}"))
}

impl HostServices for DesktopHostServices {
    fn call(
        &mut self,
        service: &str,
        operation: &str,
        arguments: &[Value],
    ) -> Result<Value, String> {
        match (service, operation) {
            ("files", "homeDirectory") => home().map(|path| Value::String(path_string(&path))),
            ("files", "list") => list(&confined(&text(arguments, 0, "a directory path")?)?),
            ("files", "exists") => Ok(Value::Bool(
                confined(&text(arguments, 0, "a path")?)?.exists(),
            )),
            ("files", "readText") => {
                let path = confined(&text(arguments, 0, "a file path")?)?;
                fs::read_to_string(&path)
                    .map(Value::String)
                    .map_err(|error| io("cannot read", &path, error))
            }
            ("files", "writeText") => {
                let path = confined(&text(arguments, 0, "a file path")?)?;
                let contents = text(arguments, 1, "text to write")?;
                if let Some(parent) = path.parent() {
                    fs::create_dir_all(parent)
                        .map_err(|error| io("cannot create", parent, error))?;
                }
                fs::write(&path, contents)
                    .map(|_| Value::Null)
                    .map_err(|error| io("cannot write", &path, error))
            }
            ("files", "createDirectory") => {
                let path = confined(&text(arguments, 0, "a directory path")?)?;
                fs::create_dir_all(&path)
                    .map(|_| Value::Null)
                    .map_err(|error| io("cannot create", &path, error))
            }
            ("files", "remove") => {
                let path = confined(&text(arguments, 0, "a path")?)?;
                let result = if path.is_dir() {
                    fs::remove_dir(&path)
                } else {
                    fs::remove_file(&path)
                };
                result
                    .map(|_| Value::Null)
                    .map_err(|error| io("cannot remove", &path, error))
            }
            ("files", "parent") => {
                let path = resolve(&text(arguments, 0, "a path")?)?;
                Ok(Value::String(path_string(path.parent().unwrap_or(&path))))
            }
            ("files", "join") => {
                let base = resolve(&text(arguments, 0, "a base path")?)?;
                Ok(Value::String(path_string(&base.join(text(
                    arguments,
                    1,
                    "a path component",
                )?))))
            }
            ("workspace", "reveal") => {
                let path = confined(&text(arguments, 0, "a path")?)?;
                open_with_system(&path_string(&path), true)
            }
            ("workspace", "open") => {
                let target = text(arguments, 0, "a path or URL")?;
                let target = if is_link(&target) {
                    target
                } else {
                    let path = confined(&target)?;
                    if !is_inert(&path) {
                        return Err(format!("opening {} is not allowed", path.display()));
                    }
                    path_string(&path)
                };
                open_with_system(&target, false)
            }
            _ => Err(format!("unknown host service {service}.{operation}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_access_stays_in_the_visible_part_of_home() {
        let home = std::env::temp_dir().join(format!("mun-confine-{}", std::process::id()));
        fs::create_dir_all(home.join("notes")).unwrap();
        assert!(confine(&home, &home.join("notes/new.txt")).is_ok());
        for denied in ["../outside", ".ssh/key", "Library/LaunchAgents/a.plist"] {
            assert!(confine(&home, &home.join(denied)).is_err(), "{denied}");
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink("/", home.join("notes/escape")).unwrap();
            assert!(confine(&home, &home.join("notes/escape/etc")).is_err());
        }
        fs::remove_dir_all(&home).unwrap();
    }

    #[test]
    fn only_inert_targets_reach_the_system_opener() {
        assert!(is_link("HTTPS://example.com"));
        assert!(!is_link("file:///bin/sh") && !is_link("smb://host/share"));
        let script = std::env::temp_dir().join(format!("mun-open-{}.command", std::process::id()));
        fs::write(&script, "").unwrap();
        assert!(!is_inert(&script));
        fs::remove_file(&script).unwrap();
    }
}
