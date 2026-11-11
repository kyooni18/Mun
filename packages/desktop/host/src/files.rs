use cap_std::{
    ambient_authority,
    fs::{Dir, OpenOptions},
};
use serde::Serialize;
use std::{
    collections::HashMap,
    io::{Read, Write},
    path::{Component, Path},
    sync::Mutex,
};
use uuid::Uuid;

const MAX_TEXT: u64 = 8 * 1024 * 1024;
#[derive(Debug, Serialize)]
pub struct Error {
    pub code: &'static str,
    pub message: String,
}
pub type Result<T> = std::result::Result<T, Error>;
pub fn error(code: &'static str, message: impl Into<String>) -> Error {
    Error {
        code,
        message: message.into(),
    }
}
impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        error(
            if e.kind() == std::io::ErrorKind::PermissionDenied {
                "PERMISSION_DENIED"
            } else {
                "IO"
            },
            e.to_string(),
        )
    }
}
#[derive(Serialize)]
pub struct GrantInfo {
    pub id: String,
    pub name: String,
    pub kind: &'static str,
}
pub struct Grant {
    dir: Dir,
    file: Option<String>,
}
#[derive(Default)]
pub struct Locations(pub Mutex<HashMap<String, Grant>>);
#[derive(Serialize)]
pub struct Entry {
    pub name: String,
    pub kind: &'static str,
}

fn relative(path: &str, empty: bool) -> Result<&Path> {
    let p = Path::new(path);
    if (!empty && path.is_empty())
        || path.contains('\\')
        || path.contains(':')
        || path.contains('\0')
        || p.components().any(|c| !matches!(c, Component::Normal(_)))
    {
        return Err(error("INVALID_ARGUMENT", "Use a relative path without parent traversal, drive prefixes, or separators from another platform."));
    }
    Ok(p)
}
impl Locations {
    // This is called only with the result of an OS picker, never an IPC path.
    pub fn authorize(&self, path: &Path, directory: bool) -> Result<GrantInfo> {
        let name = path
            .file_name()
            .unwrap_or(path.as_os_str())
            .to_string_lossy()
            .into_owned();
        let (root, file) = if directory {
            (path, None)
        } else {
            (
                path.parent().ok_or_else(|| {
                    error("INVALID_ARGUMENT", "Selected file has no parent directory.")
                })?,
                Some(name.clone()),
            )
        };
        let dir = Dir::open_ambient_dir(root, ambient_authority())?;
        let id = Uuid::new_v4().to_string();
        let mut grants = self.0.lock().unwrap();
        if grants.len() >= 128 {
            return Err(error(
                "TOO_LARGE",
                "Close unused locations before opening another folder.",
            ));
        }
        grants.insert(id.clone(), Grant { dir, file });
        Ok(GrantInfo {
            id,
            name,
            kind: if directory { "directory" } else { "file" },
        })
    }
    fn with<T>(
        &self,
        id: &str,
        path: &str,
        directory: bool,
        f: impl FnOnce(&Dir, &Path) -> Result<T>,
    ) -> Result<T> {
        let p = relative(path, true)?;
        let grants = self.0.lock().unwrap();
        let grant = grants.get(id).ok_or_else(|| {
            error(
                "INVALID_GRANT",
                "This location is not authorized. Open it again using the native picker.",
            )
        })?;
        let p = match &grant.file {
            Some(file) if !directory && path.is_empty() => Path::new(file),
            Some(_) => {
                return Err(error(
                    "PERMISSION_DENIED",
                    "A file grant permits only the selected file, not its siblings.",
                ))
            }
            None if !directory && path.is_empty() => {
                return Err(error(
                    "INVALID_ARGUMENT",
                    "Choose a file within the authorized folder.",
                ))
            }
            None => p,
        };
        f(&grant.dir, p)
    }
    pub fn read(&self, id: &str, path: &str) -> Result<String> {
        self.with(id, path, false, read)
    }
    pub fn list(&self, id: &str, path: &str) -> Result<Vec<Entry>> {
        self.with(id, path, true, |dir, p| {
            let entries = if p.as_os_str().is_empty() {
                dir.entries()?
            } else {
                dir.read_dir(p)?
            };
            let mut result = Vec::new();
            for entry in entries {
                let entry = entry?;
                let kind = entry.file_type()?;
                if !(kind.is_file() || kind.is_dir()) {
                    continue;
                }
                let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
                    continue;
                };
                result.push(Entry {
                    name,
                    kind: if kind.is_dir() { "directory" } else { "file" },
                });
                if result.len() > 10000 {
                    return Err(error(
                        "TOO_LARGE",
                        "This folder exceeds the 10,000-entry limit. Open a smaller folder.",
                    ));
                }
            }
            result.sort_by(|a, b| a.name.cmp(&b.name));
            Ok(result)
        })
    }
    pub fn write(&self, id: &str, path: &str, text: &str, expected: &str) -> Result<()> {
        if text.len() as u64 > MAX_TEXT || expected.len() as u64 > MAX_TEXT {
            return Err(error("TOO_LARGE", "Text exceeds the 8 MiB limit."));
        }
        self.with(id, path, false, |dir, p| {
            if read(dir, p)? != expected { return Err(error("CONFLICT", "The file changed on disk. Reopen it before saving; your draft is still in the editor.")); }
            // Open the parent through the capability, then replace the entry atomically.
            // A renamed/symlinked ancestor cannot redirect writes outside this directory.
            let parent = p.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
            let parent = dir.open_dir(parent)?;
            let name = p.file_name().unwrap();
            let temp = format!(".mun-save-{}", Uuid::new_v4());
            let result = (|| {
                let mut file = parent.open_with(&temp, OpenOptions::new().write(true).create_new(true))?;
                file.set_permissions(dir.metadata(p)?.permissions())?;
                file.write_all(text.as_bytes())?;
                file.sync_all()?;
                parent.rename(&temp, &parent, name)?;
                Ok(())
            })();
            if result.is_err() { let _ = parent.remove_file(&temp); }
            result
        })
    }
    pub fn revoke(&self, id: &str) {
        self.0.lock().unwrap().remove(id);
    }
}
fn read(dir: &Dir, p: &Path) -> Result<String> {
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use cap_std::fs::OpenOptionsExt;
        // A selected folder may contain FIFOs/devices. Do not block while
        // opening one before the regular-file check below can reject it.
        options.custom_flags(libc::O_NONBLOCK);
    }
    let file = dir.open_with(p, &options)?;
    if !file.metadata()?.is_file() {
        return Err(error(
            "INVALID_ARGUMENT",
            "Select a regular UTF-8 text file.",
        ));
    }
    let mut text = String::new();
    file.take(MAX_TEXT + 1).read_to_string(&mut text)?;
    if text.len() as u64 > MAX_TEXT {
        return Err(error("TOO_LARGE", "Text exceeds the 8 MiB limit."));
    }
    Ok(text)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn selected_scope_read_write_conflict_and_revocation() {
        let temp = tempfile::tempdir().unwrap();
        std::fs::write(temp.path().join("한글.md"), "hello 🌏").unwrap();
        let state = Locations::default();
        let grant = state.authorize(temp.path(), true).unwrap();
        assert_eq!(state.read(&grant.id, "한글.md").unwrap(), "hello 🌏");
        state
            .write(&grant.id, "한글.md", "edited", "hello 🌏")
            .unwrap();
        assert_eq!(
            std::fs::read_to_string(temp.path().join("한글.md")).unwrap(),
            "edited"
        );
        assert_eq!(
            state
                .write(&grant.id, "한글.md", "lost", "hello 🌏")
                .unwrap_err()
                .code,
            "CONFLICT"
        );
        for path in [
            "../secret",
            "/etc/passwd",
            "nested/../../secret",
            "C:\\secret",
        ] {
            assert!(state.read(&grant.id, path).is_err());
        }
        let file = state
            .authorize(&temp.path().join("한글.md"), false)
            .unwrap();
        assert!(state.list(&file.id, "").is_err());
        assert!(state.read(&file.id, "sibling.md").is_err());
        assert_eq!(state.read(&file.id, "").unwrap(), "edited");
        state.revoke(&grant.id);
        assert_eq!(
            state.read(&grant.id, "한글.md").unwrap_err().code,
            "INVALID_GRANT"
        );
    }
    #[cfg(unix)]
    #[test]
    fn symlink_escape_is_denied_for_read_write_and_listing() {
        let inside = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        std::fs::write(outside.path().join("secret"), "private").unwrap();
        std::os::unix::fs::symlink(outside.path(), inside.path().join("escape")).unwrap();
        let fifo = std::ffi::CString::new(inside.path().join("pipe").to_str().unwrap()).unwrap();
        assert_eq!(unsafe { libc::mkfifo(fifo.as_ptr(), 0o600) }, 0);
        let state = Locations::default();
        let grant = state.authorize(inside.path(), true).unwrap();
        assert_eq!(
            state.read(&grant.id, "pipe").unwrap_err().code,
            "INVALID_ARGUMENT"
        );
        assert!(state.read(&grant.id, "escape/secret").is_err());
        assert!(state
            .write(&grant.id, "escape/secret", "bad", "private")
            .is_err());
        assert!(state.list(&grant.id, "escape").is_err());
        assert!(state.list(&grant.id, "").unwrap().is_empty());
        assert_eq!(
            std::fs::read_to_string(outside.path().join("secret")).unwrap(),
            "private"
        );
    }
}
