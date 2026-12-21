//! The folder AgentEd was started in, when an AppImage has moved out of it
//! (#886).
//!
//! The `AppRun` that Tauri puts in an AppImage changes the current folder to
//! `usr` inside the mounted image before AgentEd starts. Measured on #886: a
//! relative path from the terminal was looked for in there and not found,
//! and the Save dialog of a document with no file opened there, on a folder
//! nothing can be written to. The runtime of the AppImage keeps the folder
//! the person was in, in the variable `OWD`.
//!
//! **The current folder is not moved back**: the WebKitGTK an AppImage
//! carries starts its processes from paths relative to it.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

/// The folder the person started the AppImage in, or none where the current
/// folder is that folder already: every build but the AppImage.
pub fn before_appimage() -> Option<PathBuf> {
    if !cfg!(target_os = "linux") {
        return None;
    }
    let current = std::env::current_dir().ok()?;
    let mount = std::env::var_os("APPDIR")?;
    // The current folder comes with symbolic links resolved, and the mount
    // sits under TMPDIR, which may be one.
    let mount = std::fs::canonicalize(mount).ok()?;
    folder_left(&current, &mount, std::env::var_os("OWD").as_deref())
}

/// `OWD`, only while the current folder is inside the mounted image.
///
/// The variables alone do not say it: a program started from another
/// AppImage, a terminal among them, inherits its `APPDIR` and `OWD`, and an
/// installed AgentEd started there has its own current folder, the right one.
fn folder_left(current: &Path, mount: &Path, owd: Option<&OsStr>) -> Option<PathBuf> {
    if !current.starts_with(mount) {
        return None;
    }
    let folder = PathBuf::from(owd?);
    folder.is_absolute().then_some(folder)
}

/// Where a Save dialog with no folder of its own opens, for the page to pass
/// on; none leaves the choice to the dialog. A folder that is gone is none.
#[tauri::command]
pub fn save_start_folder() -> Option<String> {
    let folder = before_appimage().filter(|folder| folder.is_dir())?;
    folder.to_str().map(str::to_string)
}

// POSIX shapes: `/home/a` is absolute only on a Unix host.
#[cfg(all(test, unix))]
mod tests {
    use super::*;

    fn left(current: &str, owd: Option<&str>) -> Option<PathBuf> {
        folder_left(
            Path::new(current),
            Path::new("/tmp/.mount_AgentE1"),
            owd.map(OsStr::new),
        )
    }

    #[test]
    fn inside_the_image_the_folder_is_the_one_started_in() {
        assert_eq!(
            left("/tmp/.mount_AgentE1/usr", Some("/home/a/docs")),
            Some(PathBuf::from("/home/a/docs"))
        );
    }

    #[test]
    fn variables_inherited_from_another_appimage_change_nothing() {
        assert_eq!(left("/home/a/docs", Some("/home/a")), None);
        // A folder whose name only begins like the mount is not inside it.
        assert_eq!(left("/tmp/.mount_AgentE12/usr", Some("/home/a")), None);
    }

    #[test]
    fn no_folder_to_go_by_is_none() {
        assert_eq!(left("/tmp/.mount_AgentE1/usr", None), None);
        assert_eq!(left("/tmp/.mount_AgentE1/usr", Some("")), None);
        assert_eq!(left("/tmp/.mount_AgentE1/usr", Some("docs")), None);
    }
}
