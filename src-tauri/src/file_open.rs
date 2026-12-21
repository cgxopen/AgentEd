//! The document a launch or the OS asks AgentEd to open (R-C11).
//!
//! Two routes bring one. On every platform the command line: a path in
//! `argv` at start-up, which is how Windows and Linux open a file from
//! the file manager. On macOS an Apple event instead: Finder, Open With and
//! `open -a` send no argument, and Tauri delivers the file as
//! `RunEvent::Opened`, at start-up and again whenever one is opened while
//! AgentEd runs, since LaunchServices hands it to the running instance.
//!
//! Either way the path reaches the page as the `file-open` event, which
//! `src/platform/file-open.ts` listens to and `src/app/file-association.ts`
//! hands to `openFilePath`, so a file arriving while a document is open
//! meets the unsaved-changes gate.
//!
//! **Every path is handed over, markdown or not** (#636). Whether a file is
//! a markdown document is asked in the page, of `isMarkdownPath` in
//! `src/platform/paths.ts`, the rule the files panel and the Open pickers
//! follow; a file it refuses is said there, in the words of the other
//! refusals of an open. This side kept a rule of its own until #636, `.md`
//! alone and case and all, and dropped every other path without a word, so
//! `NOTES.MD` or `notes.markdown` opened from the file manager gave an
//! empty window. Holding no list here is what keeps the two from drifting
//! apart again.
//!
//! **A path that arrives before the page listens is held, not emitted**
//! (#541). Measured on a macOS runner: `Opened` arrived at 121 to 319 ms,
//! before the page began to load, in five cold starts of five; and the
//! command-line route, which emitted after a fixed 500 ms, lost its file
//! when the page began to load at 1407 ms. So nothing is emitted until the
//! page has asked once, through `take_pending_file_open`, after installing
//! its listener; until then the latest path waits here.

use std::path::Path;
use std::sync::Mutex;

use crate::start_folder::before_appimage;
use tauri::{AppHandle, Emitter, Manager};
// The command reads the held path through `State` everywhere but macOS,
// where it asks `macos_windows` (#559).
#[cfg(not(target_os = "macos"))]
use tauri::State;

/// The file a command line names: its first argument after the executable
/// that is not a flag, whatever its name, made absolute when it is relative.
/// The page decides whether it opens.
pub fn extract_file_arg(args: &[String]) -> Option<String> {
    args.iter()
        .skip(1) // skip executable path
        .find(|arg| !arg.starts_with('-')) // skip flags
        .map(|arg| absolute_or_given(arg, before_appimage().as_deref()))
}

/// A relative path completed against the current folder, which is the folder
/// the process started in, since nothing in this crate changes it (#856). An
/// AppImage changes it before the process starts, so there the path is
/// completed against the folder the person was in (#886, `start_folder.rs`).
///
/// A name typed in a terminal, `agented notes.md`, is relative. Handed over as
/// it was, the page held a document with no folder: the recent list entered
/// `notes.md` alone, and that entry, picked after a launch from another
/// folder, named the file of that name there. A file manager hands over an
/// absolute path, and now so does the command line.
///
/// `std::path::absolute` touches no disk, so a file that is not there is
/// still answered by the page (#636). On Windows it gives the form Explorer
/// gives, `C:\folder\notes.md`, where `canonicalize` gives the long form with
/// the `\\?\` prefix, which `pathKey` in `src/platform/paths.ts` would not
/// fold to the same key; both measured on step one of #856. On Linux it keeps
/// `..`, so the path names the file the shell named, a symbolic link
/// included.
///
/// **An absolute path is handed over as given**: `absolute` rewrites one,
/// `/d//a.md` read `/d/a.md`, and a path from a file manager or from a window
/// of its own (#731) reaches the page as it did before #856. A path that
/// cannot be completed, the empty one or one under a current folder that is
/// gone or not UTF-8, is handed over as given too, and the page answers it.
fn absolute_or_given(arg: &str, started_in: Option<&Path>) -> String {
    let path = Path::new(arg);
    if path.is_absolute() {
        return arg.to_string();
    }
    // Joining an absolute folder gives an absolute path, which `absolute`
    // then only tidies.
    let path = started_in.map_or_else(|| path.to_path_buf(), |folder| folder.join(path));
    match std::path::absolute(path) {
        Ok(full) => full
            .to_str()
            .map_or_else(|| arg.to_string(), str::to_string),
        Err(e) => {
            eprintln!("Could not make {arg} absolute, handed over as given: {e}");
            arg.to_string()
        }
    }
}

/// The files among the URLs of an Apple event, as paths, in the order of
/// the event, whatever their names. The page decides whether each opens.
///
/// The URL carries the path percent-encoded, a space as `%20`, and Finder
/// spells a letter such as ș decomposed, measured on #541. `to_file_path`
/// reads the escapes back into the path the file system names; the
/// decomposed spelling is kept, since it is the name macOS handed over.
/// Several files opened at once bring a window each (#559); a window holds
/// one document (R-C8).
#[cfg(any(target_os = "macos", test))]
pub fn file_paths_from_urls(urls: &[tauri::Url]) -> Vec<String> {
    urls.iter()
        .filter_map(|url| url.to_file_path().ok())
        .filter_map(|path| path.to_str().map(str::to_string))
        .collect()
}

/// What the page has asked for and what waits for it.
#[derive(Default)]
pub struct PendingOpen(Mutex<Pending>);

#[derive(Default)]
struct Pending {
    page_listens: bool,
    path: Option<String>,
}

impl PendingOpen {
    /// Offer a path. Returned when the page already listens, so the caller
    /// emits it; held otherwise, replacing any path held before it, since
    /// the latest request is the one the user made last.
    fn offer(&self, path: String) -> Option<String> {
        let mut pending = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if pending.page_listens {
            Some(path)
        } else {
            pending.path = Some(path);
            None
        }
    }

    /// The page listens from now on; whatever was held is handed over.
    fn take(&self) -> Option<String> {
        let mut pending = self.0.lock().unwrap_or_else(|e| e.into_inner());
        pending.page_listens = true;
        pending.path.take()
    }
}

/// Called once by the page, after its `file-open` listener is installed.
/// The answer is the path a launch was asked to open, if one is waiting.
#[cfg(not(target_os = "macos"))]
#[tauri::command]
pub fn take_pending_file_open(pending: State<'_, PendingOpen>) -> Option<String> {
    pending.take()
}

/// The same question on macOS, where it comes from one of several windows
/// (#559): each takes what was held for it, and `main` what a launch held.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn take_pending_file_open(app: AppHandle, window: tauri::WebviewWindow) -> Option<String> {
    crate::macos_windows::take_pending(&app, &window)
}

/// What a launch held for `main`, which now listens.
#[cfg(target_os = "macos")]
pub fn take_for_main(app: &AppHandle) -> Option<String> {
    app.state::<PendingOpen>().take()
}

/// Send a path to the page now, or hold it until the page asks.
pub fn deliver(app: &AppHandle, path: String) {
    if let Some(path) = app.state::<PendingOpen>().offer(path) {
        emit_file_open(app, &path);
    }
}

/// Emit file-open event to the main window
fn emit_file_open(app: &AppHandle, path: &str) {
    if let Err(e) = app.emit("file-open", path.to_string()) {
        eprintln!("Failed to emit file-open event: {e}");
    }
    // Bring window to foreground. Both calls are best-effort — the window
    // may already be gone if the user closed it between event arrival and
    // here. Each failure is logged to stderr, which a Windows release build
    // has no console for (the attribute at the top of main.rs).
    if let Some(window) = app.get_webview_window("main") {
        if let Err(e) = window.set_focus() {
            eprintln!("Failed to focus main window: {e}");
        }
        if let Err(e) = window.unminimize() {
            eprintln!("Failed to unminimize main window: {e}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    /// The five names of #636, each handed over as it was given: the page
    /// opens the first four and refuses the last.
    const NAMES: [&str; 5] = [
        "notes.md",
        "NOTES.MD",
        "notes.markdown",
        "notes.mkd",
        "notes.txt",
    ];

    // The paths of the next two tests are POSIX paths, absolute only on a
    // Unix host; on Windows a rooted `/d/a.md` is completed with the drive
    // since #856. The rows below are written for both; no Rust test runs
    // on Windows in CI.
    #[cfg(unix)]
    #[test]
    fn the_command_line_names_its_first_argument_after_the_flags() {
        assert_eq!(
            extract_file_arg(&args(&["agented", "--flag", "/d/a.md", "/d/b.md"])),
            Some("/d/a.md".to_string())
        );
        assert_eq!(extract_file_arg(&args(&["agented", "--flag"])), None);
        assert_eq!(extract_file_arg(&args(&["agented"])), None);
    }

    #[cfg(unix)]
    #[test]
    fn the_command_line_hands_every_name_over_for_the_page_to_decide() {
        for name in NAMES {
            let path = format!("/d/{name}");
            assert_eq!(
                extract_file_arg(&args(&["agented", &path])),
                Some(path.clone()),
                "{name}"
            );
        }
    }

    /// The folder a relative argument is completed against, in the form the
    /// platform gives it (#856).
    fn here(name: &str) -> String {
        let folder = std::env::current_dir().expect("a current folder");
        folder
            .join(name)
            .to_str()
            .expect("a UTF-8 folder")
            .to_string()
    }

    #[test]
    fn a_relative_path_is_made_absolute_against_the_folder_started_in() {
        let given = extract_file_arg(&args(&["agented", "notes.md"]));
        assert_eq!(given, Some(here("notes.md")));
        assert!(Path::new(given.as_deref().unwrap_or("")).is_absolute());
        // A file that is not there is completed too; the page answers it.
        assert_eq!(
            extract_file_arg(&args(&["agented", "--flag", "missing.md"])),
            Some(here("missing.md"))
        );
    }

    #[test]
    fn a_relative_path_keeps_every_name_for_the_page_to_decide() {
        for name in NAMES {
            assert_eq!(
                extract_file_arg(&args(&["agented", name])),
                Some(here(name)),
                "{name}"
            );
        }
    }

    // In an AppImage the current folder is inside the mounted image (#886).
    #[cfg(unix)]
    #[test]
    fn a_relative_path_is_completed_against_the_folder_an_appimage_left() {
        let docs = Some(Path::new("/home/a/docs"));
        for (given, full) in [
            ("notes.md", "/home/a/docs/notes.md"),
            ("./notes.md", "/home/a/docs/notes.md"),
            ("sub/notes.md", "/home/a/docs/sub/notes.md"),
            ("../notes.md", "/home/a/docs/../notes.md"),
            ("/d//a.md", "/d//a.md"),
        ] {
            assert_eq!(absolute_or_given(given, docs), full);
        }
    }

    // POSIX shapes: `/d//a.md` is absolute only on a Unix host.
    #[cfg(unix)]
    #[test]
    fn an_absolute_path_is_handed_over_byte_for_byte() {
        for path in ["/d//a.md", "/d/./a.md", "//d/a.md", "/d/sub/../a.md"] {
            assert_eq!(
                extract_file_arg(&args(&["agented", path])),
                Some(path.to_string())
            );
        }
    }

    #[cfg(windows)]
    #[test]
    fn an_absolute_path_is_handed_over_byte_for_byte() {
        for path in [r"C:\d\\a.md", r"C:\d\sub\..\a.md", r"\\server\share\a.md"] {
            assert_eq!(
                extract_file_arg(&args(&["agented", path])),
                Some(path.to_string())
            );
        }
    }

    #[test]
    fn an_empty_argument_is_handed_over_as_given() {
        assert_eq!(
            extract_file_arg(&args(&["agented", ""])),
            Some(String::new())
        );
    }

    #[test]
    fn a_path_offered_before_the_page_asks_is_held_and_handed_over_once() {
        let pending = PendingOpen::default();
        assert_eq!(pending.offer("/d/a.md".into()), None);
        assert_eq!(pending.take(), Some("/d/a.md".to_string()));
        assert_eq!(pending.take(), None);
    }

    #[test]
    fn the_latest_path_offered_before_the_page_asks_is_the_one_kept() {
        let pending = PendingOpen::default();
        assert_eq!(pending.offer("/d/a.md".into()), None);
        assert_eq!(pending.offer("/d/b.md".into()), None);
        assert_eq!(pending.take(), Some("/d/b.md".to_string()));
    }

    #[test]
    fn once_the_page_has_asked_a_path_is_returned_to_be_emitted() {
        let pending = PendingOpen::default();
        assert_eq!(pending.take(), None);
        assert_eq!(pending.offer("/d/b.md".into()), Some("/d/b.md".to_string()));
        assert_eq!(pending.take(), None);
    }

    fn urls(list: &[&str]) -> Vec<tauri::Url> {
        list.iter()
            .map(|s| tauri::Url::parse(s).expect("a URL"))
            .collect()
    }

    // The URLs below are the ones measured on a macOS runner (#541). They
    // are POSIX paths, which `to_file_path` reads only on a Unix host.
    #[cfg(unix)]
    #[test]
    fn an_apple_event_url_is_read_back_into_its_path() {
        assert_eq!(
            file_paths_from_urls(&urls(&["file:///Users/runner/docs/a.md"])),
            ["/Users/runner/docs/a.md"]
        );
        assert_eq!(
            file_paths_from_urls(&urls(&["file:///Users/runner/My%20Notes/s%CC%A6.md"])),
            ["/Users/runner/My Notes/s\u{326}.md"]
        );
    }

    #[cfg(unix)]
    #[test]
    fn an_apple_event_hands_every_file_over_in_order_and_nothing_else() {
        assert!(file_paths_from_urls(&urls(&["https://example.com/a.md"])).is_empty());
        let given: Vec<String> = NAMES
            .iter()
            .map(|name| format!("file:///d/{name}"))
            .collect();
        let given: Vec<&str> = given.iter().map(String::as_str).collect();
        let handed: Vec<String> = NAMES.iter().map(|name| format!("/d/{name}")).collect();
        assert_eq!(file_paths_from_urls(&urls(&given)), handed);
    }
}
