//! Desktop implementation of the Mün `HostServices` contract: a small,
//! path-based file-system service and a workspace service that hands paths
//! and URLs to the operating system. The runtime only sees JSON values.

use mun_runtime::HostServices;
use serde_json::{Value, json};
use std::{fs, path::PathBuf, process::Command};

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
            ("files", "list") => list(&resolve(&text(arguments, 0, "a directory path")?)?),
            ("files", "exists") => Ok(Value::Bool(
                resolve(&text(arguments, 0, "a path")?)?.exists(),
            )),
            ("files", "readText") => {
                let path = resolve(&text(arguments, 0, "a file path")?)?;
                fs::read_to_string(&path)
                    .map(Value::String)
                    .map_err(|error| io("cannot read", &path, error))
            }
            ("files", "writeText") => {
                let path = resolve(&text(arguments, 0, "a file path")?)?;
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
                let path = resolve(&text(arguments, 0, "a directory path")?)?;
                fs::create_dir_all(&path)
                    .map(|_| Value::Null)
                    .map_err(|error| io("cannot create", &path, error))
            }
            ("files", "remove") => {
                let path = resolve(&text(arguments, 0, "a path")?)?;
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
                let path = resolve(&text(arguments, 0, "a path")?)?;
                open_with_system(&path_string(&path), true)
            }
            ("workspace", "open") => {
                let target = text(arguments, 0, "a path or URL")?;
                let target = if target.contains("://") {
                    target
                } else {
                    path_string(&resolve(&target)?)
                };
                open_with_system(&target, false)
            }
            _ => Err(format!("unknown host service {service}.{operation}")),
        }
    }
}
