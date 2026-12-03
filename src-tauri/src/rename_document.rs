//! File, Rename (#752): the open document renamed inside its own folder, by a
//! native command rather than the `rename` of the fs plugin.
//!
//! **Why not the plugin** (step zero of #752, owner decision B): its `rename`
//! is checked against the scope of `capabilities/default.json`, which is `**`,
//! so a permission for it would let the page move any file anywhere that scope
//! reaches; and `std::fs::rename` under it replaces a file already at the new
//! name, without a word, measured on NTFS, an SMB share, Google Drive and ext4.
//! This command adds no permission and reaches one thing: a new name for a
//! file, in the folder it is in.
//!
//! **What it refuses**, before anything is touched:
//! - a name that is empty, `.` or `..`, or holds a separator, so the file
//!   cannot leave its folder;
//! - an extension other than `.md`, `.markdown` and `.mkd`, which AgentEd
//!   could not open again (R-C11); a name typed with none keeps the old one;
//! - on Windows alone, a name that system cannot take (#845): one holding a
//!   character it does not allow or a control character, or a name it keeps
//!   for a device;
//! - a name already taken by another file, told apart from the same file
//!   spelled with other letter case by the listing of the folder;
//! - a document no longer on disk.
//!
//! **A failure of the rename itself** that the system answers as not found is
//! told as the document gone only when the document is not at its path after
//! it (#845): Windows answers so for a new name it reads as a stream of
//! another file, and the document was there a moment before.
//!
//! **What it cannot promise**: the check of a taken name is made just before
//! the rename, and a file appearing under the new name in that instant would
//! still be replaced (owner decision of 2026-11-18, said in the File, Rename
//! part at the end of R-C14 in REQUIREMENTS.md).

use serde::Serialize;
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};

/// The extensions a document may be renamed to, in lower case (R-C11).
const MARKDOWN: [&str; 3] = ["md", "markdown", "mkd"];

/// The characters Windows does not allow in a file name, beside the two
/// separators `final_name` refuses on every system (Naming Files, Paths, and
/// Namespaces, learn.microsoft.com). A colon names a stream of a file there.
const WINDOWS_CHARACTERS: [char; 7] = ['<', '>', ':', '"', '|', '?', '*'];

/// The names Windows keeps for devices, in upper case, as the same page lists
/// them: reserved with any extension, so `CON.md` is `CON` (owner decision of
/// 2026-12-03 on #845). `\u{b9}`, `\u{b2}` and `\u{b3}` are the superscript
/// digits one, two and three, which the page names after COM and LPT too.
const WINDOWS_RESERVED: [&str; 28] = [
    "CON",
    "PRN",
    "AUX",
    "NUL",
    "COM1",
    "COM2",
    "COM3",
    "COM4",
    "COM5",
    "COM6",
    "COM7",
    "COM8",
    "COM9",
    "COM\u{b9}",
    "COM\u{b2}",
    "COM\u{b3}",
    "LPT1",
    "LPT2",
    "LPT3",
    "LPT4",
    "LPT5",
    "LPT6",
    "LPT7",
    "LPT8",
    "LPT9",
    "LPT\u{b9}",
    "LPT\u{b2}",
    "LPT\u{b3}",
];

/// Why a rename was not made, for the message the person reads.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", content = "detail", rename_all = "camelCase")]
pub enum Refusal {
    /// Empty, `.` or `..`, or holding a separator.
    InvalidName,
    /// An extension AgentEd does not open, as typed.
    Extension(String),
    /// A character Windows does not allow in a file name, with the name as it
    /// would be written (#845).
    Character(String),
    /// A control character, which Windows does not allow in a file name.
    ControlCharacter,
    /// A name Windows keeps for a device, as it would be written.
    Reserved(String),
    /// Another file already has the name, as it would be written.
    Taken(String),
    /// The document is no longer at its path.
    Gone,
    /// Another program holds the file without letting it be renamed.
    Locked,
    /// The system does not let this folder be changed.
    Denied,
    /// Anything else, with what the system said.
    Other(String),
}

/// Rename the document at `document` to `name`, in its folder, and answer the
/// new path.
#[tauri::command]
pub async fn rename_document(document: String, name: String) -> Result<String, Refusal> {
    tauri::async_runtime::spawn_blocking(move || rename(Path::new(&document), &name))
        .await
        .map_err(|e| Refusal::Other(e.to_string()))?
}

/// The work of the command, apart from its thread, so a test can call it.
pub fn rename(document: &Path, name: &str) -> Result<String, Refusal> {
    let (folder, old_name) = split(document)?;
    let new_name = final_name(name, &old_name)?;
    let target = folder.join(&new_name);
    if new_name == old_name {
        return Ok(document.to_string_lossy().into_owned());
    }
    if !document.exists() {
        return Err(Refusal::Gone);
    }
    if taken(&folder, &old_name, &new_name, &target) {
        return Err(Refusal::Taken(new_name));
    }
    fs::rename(document, &target).map_err(|e| refusal_of(e, document))?;
    Ok(target.to_string_lossy().into_owned())
}

/// The folder of the document and its file name. A path that is not absolute
/// or climbs with `..` is not a document AgentEd opened.
fn split(document: &Path) -> Result<(PathBuf, String), Refusal> {
    if !document.is_absolute() || document.components().any(|c| c == Component::ParentDir) {
        return Err(Refusal::Other("not the path of an open document".into()));
    }
    match (document.parent(), document.file_name()) {
        (Some(folder), Some(file)) => {
            Ok((folder.to_path_buf(), file.to_string_lossy().into_owned()))
        }
        _ => Err(Refusal::Other("not the path of an open document".into())),
    }
}

/// The extension of a name as a person typed it: the text after the last dot,
/// when it is a short run of letters and digits. `v1.2 notes` has none, since
/// what follows its dot holds a space; `report.txt` has `txt`.
fn typed_extension(name: &str) -> Option<&str> {
    let (stem, ext) = name.rsplit_once('.')?;
    let short_word =
        !ext.is_empty() && ext.len() <= 10 && ext.chars().all(|c| c.is_ascii_alphanumeric());
    (!stem.is_empty() && short_word).then_some(ext)
}

/// The name as it will be written: trimmed, checked, and given the extension of
/// the old name when it was typed without one. It always ends in that
/// extension, so it never ends in a space or a full stop, which Windows refuses
/// too.
fn final_name(name: &str, old_name: &str) -> Result<String, Refusal> {
    let name = name.trim();
    if name.is_empty() || name == "." || name == ".." || name.contains(['/', '\\']) {
        return Err(Refusal::InvalidName);
    }
    let written = match typed_extension(name) {
        Some(ext) if MARKDOWN.contains(&ext.to_ascii_lowercase().as_str()) => name.to_string(),
        Some(ext) => return Err(Refusal::Extension(ext.to_string())),
        None => {
            let old_ext = typed_extension(old_name).unwrap_or("md");
            format!("{name}.{old_ext}")
        }
    };
    // Which names the system refuses is answered by the target this binary is
    // built for, the system it will ask: the characters and the reserved names
    // are rules of the Win32 path syntax, which every path a Windows build
    // passes goes through, a share on a Linux server included, while macOS and
    // Linux take them. The system itself would replace this flag, asked by
    // the rename; it is asked before so the person reads about the name rather
    // than what the system said, and `refusal_of` still reads its answer.
    match windows_refusal(&written) {
        Some(refusal) if cfg!(windows) => Err(refusal),
        _ => Ok(written),
    }
}

/// What Windows would refuse in `name`, the name as it would be written, or
/// `None`. A plain function on every target, so its tests run on any system;
/// only a Windows build acts on it, in `final_name`. Bounded by the characters
/// of one name.
fn windows_refusal(name: &str) -> Option<Refusal> {
    if name.chars().any(|c| c < ' ') {
        return Some(Refusal::ControlCharacter);
    }
    if name.contains(WINDOWS_CHARACTERS) {
        return Some(Refusal::Character(name.to_string()));
    }
    // A device name holds with any extension: the text before the first dot,
    // spaces before that dot left out.
    let device = name.split('.').next().unwrap_or(name).trim_end_matches(' ');
    let device = device.to_uppercase();
    WINDOWS_RESERVED
        .contains(&device.as_str())
        .then(|| Refusal::Reserved(name.to_string()))
}

/// Whether `new_name` belongs to another file than the document.
///
/// A path that answers as present is not enough: on a folder that ignores
/// letter case, `Note.md` answers for `note.md` itself, and the canonical path
/// does not tell them apart on Google Drive (step zero of #752). The listing
/// does: when the names differ only in case and the folder holds no entry
/// spelled exactly as the new name, the one entry is the document, and the
/// rename only changes its case. Bounded by the entries of one folder.
fn taken(folder: &Path, old_name: &str, new_name: &str, target: &Path) -> bool {
    if !target.exists() {
        return false;
    }
    if new_name.to_lowercase() != old_name.to_lowercase() {
        return true;
    }
    let listed = fs::read_dir(folder)
        .map(|entries| {
            entries
                .flatten()
                .any(|e| e.file_name().to_string_lossy() == new_name)
        })
        .unwrap_or(true);
    listed
}

/// What a failed rename tells the person: another program holding the file
/// (Windows sharing and lock violations, os errors 32 and 33), a folder the
/// system protects, a file gone, or what the system said.
///
/// A not found is the file gone only when `document` is not at its path after
/// the failure (#845); otherwise it came from the new name, and what the
/// system said is told.
fn refusal_of(e: io::Error, document: &Path) -> Refusal {
    match (e.kind(), e.raw_os_error()) {
        (io::ErrorKind::NotFound, _) if !document.exists() => Refusal::Gone,
        (_, Some(32 | 33)) if cfg!(windows) => Refusal::Locked,
        (io::ErrorKind::PermissionDenied, _) => Refusal::Denied,
        _ => Refusal::Other(e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// A fresh folder under the system temp folder with `files` in it, removed
    /// on drop.
    struct Fixture(PathBuf);

    impl Fixture {
        fn new(files: &[(&str, &str)]) -> Self {
            static NEXT: AtomicUsize = AtomicUsize::new(0);
            let n = NEXT.fetch_add(1, Ordering::SeqCst);
            let root = std::env::temp_dir().join(format!("agented-752-{}-{n}", std::process::id()));
            fs::create_dir_all(&root).unwrap();
            for (name, text) in files {
                fs::write(root.join(name), text).unwrap();
            }
            Fixture(root)
        }

        fn path(&self, name: &str) -> PathBuf {
            self.0.join(name)
        }

        fn names(&self) -> Vec<String> {
            let mut names: Vec<String> = fs::read_dir(&self.0)
                .unwrap()
                .flatten()
                .map(|e| e.file_name().to_string_lossy().into_owned())
                .collect();
            names.sort();
            names
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_name_typed_without_an_extension_keeps_the_old_one() {
        let f = Fixture::new(&[("draft.markdown", "text")]);
        let new = rename(&f.path("draft.markdown"), "final").unwrap();
        assert_eq!(new, f.path("final.markdown").to_string_lossy());
        assert_eq!(f.names(), ["final.markdown"]);
        assert_eq!(
            fs::read_to_string(f.path("final.markdown")).unwrap(),
            "text"
        );
    }

    #[test]
    fn the_three_markdown_extensions_are_accepted_in_any_case() {
        let f = Fixture::new(&[("a.md", "")]);
        rename(&f.path("a.md"), "b.MKD").unwrap();
        rename(&f.path("b.MKD"), "c.Markdown").unwrap();
        rename(&f.path("c.Markdown"), "d.md").unwrap();
        assert_eq!(f.names(), ["d.md"]);
    }

    #[test]
    fn another_extension_is_refused_and_nothing_moves() {
        let f = Fixture::new(&[("a.md", "")]);
        assert_eq!(
            rename(&f.path("a.md"), "a.txt"),
            Err(Refusal::Extension("txt".into()))
        );
        assert_eq!(f.names(), ["a.md"]);
    }

    #[test]
    fn a_dot_followed_by_words_is_part_of_the_name() {
        let f = Fixture::new(&[("a.md", "")]);
        rename(&f.path("a.md"), "v1.2 notes").unwrap();
        assert_eq!(f.names(), ["v1.2 notes.md"]);
    }

    #[test]
    fn a_separator_or_dot_dot_is_refused_so_the_file_stays_in_its_folder() {
        let f = Fixture::new(&[("a.md", "")]);
        for name in ["../a.md", "sub/a.md", "sub\\a.md", "..", ".", "", "   "] {
            assert_eq!(
                rename(&f.path("a.md"), name),
                Err(Refusal::InvalidName),
                "{name:?}"
            );
        }
        assert_eq!(f.names(), ["a.md"]);
    }

    #[test]
    fn a_name_taken_by_another_file_is_refused_and_both_files_keep_their_text() {
        let f = Fixture::new(&[("a.md", "A"), ("b.md", "B")]);
        assert_eq!(
            rename(&f.path("a.md"), "b"),
            Err(Refusal::Taken("b.md".into()))
        );
        assert_eq!(fs::read_to_string(f.path("a.md")).unwrap(), "A");
        assert_eq!(fs::read_to_string(f.path("b.md")).unwrap(), "B");
    }

    /// `B.md` for `a.md` while `b.md` exists. On a folder that ignores case
    /// (NTFS, the default macOS volume, Google Drive) the two names are one
    /// file, and it is not the document, so the name is taken. On a folder that
    /// keeps case (ext4, measured on CI) `B.md` is another name, free, and the
    /// rename is made beside `b.md`. Either way `b.md` keeps its text.
    #[test]
    fn a_name_in_other_letter_case_than_another_file_follows_the_folder() {
        let f = Fixture::new(&[("a.md", "A"), ("b.md", "B")]);
        let answer = rename(&f.path("a.md"), "B.md");
        if cfg!(target_os = "linux") {
            assert!(answer.is_ok());
            assert_eq!(f.names(), ["B.md", "b.md"]);
        } else {
            assert_eq!(answer, Err(Refusal::Taken("B.md".into())));
        }
        assert_eq!(fs::read_to_string(f.path("b.md")).unwrap(), "B");
    }

    #[test]
    fn a_change_of_letter_case_alone_renames_the_same_file() {
        let f = Fixture::new(&[("note.md", "N")]);
        let new = rename(&f.path("note.md"), "Note.md").unwrap();
        assert_eq!(new, f.path("Note.md").to_string_lossy());
        assert_eq!(f.names(), ["Note.md"]);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn on_a_folder_that_keeps_case_a_file_named_in_other_case_is_another_file() {
        let f = Fixture::new(&[("note.md", "n"), ("Note.md", "N")]);
        assert_eq!(
            rename(&f.path("note.md"), "Note.md"),
            Err(Refusal::Taken("Note.md".into()))
        );
        assert_eq!(f.names(), ["Note.md", "note.md"]);
    }

    #[test]
    fn the_same_name_is_no_change() {
        let f = Fixture::new(&[("a.md", "")]);
        assert_eq!(
            rename(&f.path("a.md"), "a.md").unwrap(),
            f.path("a.md").to_string_lossy()
        );
        assert_eq!(
            rename(&f.path("a.md"), "a").unwrap(),
            f.path("a.md").to_string_lossy()
        );
    }

    #[test]
    fn a_document_gone_from_disk_is_refused() {
        let f = Fixture::new(&[]);
        assert_eq!(rename(&f.path("gone.md"), "new"), Err(Refusal::Gone));
        assert!(f.names().is_empty());
    }

    #[test]
    fn a_document_gone_is_said_to_be_gone_even_when_the_new_name_is_taken() {
        let f = Fixture::new(&[("taken.md", "T")]);
        assert_eq!(rename(&f.path("gone.md"), "taken"), Err(Refusal::Gone));
        assert_eq!(fs::read_to_string(f.path("taken.md")).unwrap(), "T");
    }

    #[test]
    fn a_path_that_is_not_absolute_or_climbs_is_refused() {
        assert!(matches!(
            rename(Path::new("a.md"), "b"),
            Err(Refusal::Other(_))
        ));
        let f = Fixture::new(&[("a.md", "")]);
        let climbing = f.0.join("x").join("..").join("a.md");
        assert!(matches!(rename(&climbing, "b"), Err(Refusal::Other(_))));
        assert_eq!(f.names(), ["a.md"]);
    }

    #[cfg(windows)]
    #[test]
    fn a_file_held_by_another_program_is_said_to_be_locked() {
        use std::os::windows::fs::OpenOptionsExt;
        let f = Fixture::new(&[("held.md", "")]);
        // Share read and write, not delete: what the step zero measured as
        // os error 32.
        let _held = fs::OpenOptions::new()
            .read(true)
            .share_mode(0x1 | 0x2)
            .open(f.path("held.md"))
            .unwrap();
        assert_eq!(rename(&f.path("held.md"), "free"), Err(Refusal::Locked));
    }

    /// A name ending in a space or a full stop, which Windows refuses, never
    /// reaches the system: it is trimmed, and the name written ends in an
    /// extension.
    #[test]
    fn a_name_written_never_ends_in_a_space_or_a_full_stop() {
        assert_eq!(final_name("a ", "x.md"), Ok("a.md".into()));
        assert_eq!(final_name("a.", "x.md"), Ok("a..md".into()));
        assert_eq!(final_name("a. ", "x.mkd"), Ok("a..mkd".into()));
    }

    #[test]
    fn windows_refuses_each_character_it_does_not_allow() {
        for c in ['<', '>', ':', '"', '|', '?', '*'] {
            let name = format!("a{c}b.md");
            assert_eq!(
                windows_refusal(&name),
                Some(Refusal::Character(name.clone())),
                "{name:?}"
            );
        }
    }

    #[test]
    fn windows_refuses_a_control_character() {
        for name in [
            "a\tb.md",
            "a\u{1}b.md",
            "a\u{1f}b.md",
            "a\0b.md",
            "a:\tb.md",
        ] {
            assert_eq!(
                windows_refusal(name),
                Some(Refusal::ControlCharacter),
                "{name:?}"
            );
        }
    }

    #[test]
    fn windows_refuses_a_device_name_with_any_extension_in_any_case() {
        for device in WINDOWS_RESERVED {
            for name in [
                format!("{device}.md"),
                format!("{}.md", device.to_lowercase()),
                format!("{device}.tar.md"),
                format!("{device} .md"),
            ] {
                assert_eq!(
                    windows_refusal(&name),
                    Some(Refusal::Reserved(name.clone())),
                    "{name:?}"
                );
            }
        }
    }

    #[test]
    fn windows_takes_names_that_only_look_like_those() {
        for name in [
            "a.md",
            "a b.md",
            "console.md",
            "COM10.md",
            "COM0.md",
            "LPT.md",
            "my CON.md",
            "notes.CON.md",
            "a\u{7f}b.md",
        ] {
            assert_eq!(windows_refusal(name), None, "{name:?}");
        }
    }

    /// The one line no test of this module can see on CI, which runs it on
    /// Linux alone: on Windows each name is refused and nothing moves; on the
    /// other systems, which take these names, each is renamed.
    #[test]
    fn a_name_windows_refuses_is_refused_there_alone() {
        for (typed, written) in [
            ("a:b", "a:b.md"),
            ("a?b.md", "a?b.md"),
            ("CON.md", "CON.md"),
            ("nul", "nul.md"),
            ("a\tb", "a\tb.md"),
        ] {
            let f = Fixture::new(&[("doc.md", "D")]);
            let answer = rename(&f.path("doc.md"), typed);
            if cfg!(windows) {
                assert_eq!(answer, Err(windows_refusal(written).unwrap()), "{typed:?}");
                assert_eq!(f.names(), ["doc.md"]);
            } else {
                assert_eq!(answer, Ok(f.path(written).to_string_lossy().into_owned()));
                assert_eq!(f.names(), [written]);
                assert_eq!(fs::read_to_string(f.path(written)).unwrap(), "D");
            }
        }
    }

    #[test]
    fn a_not_found_is_the_document_gone_only_when_it_is_not_there() {
        let f = Fixture::new(&[("here.md", "H")]);
        // Os error 2 is a file not found on Windows and on Linux alike.
        let not_found = || io::Error::from_raw_os_error(2);
        assert_eq!(
            refusal_of(not_found(), &f.path("here.md")),
            Refusal::Other(not_found().to_string())
        );
        assert_eq!(refusal_of(not_found(), &f.path("gone.md")), Refusal::Gone);
    }

    #[test]
    fn the_refusals_reach_the_page_as_kind_and_detail() {
        assert_eq!(
            serde_json::to_string(&Refusal::Taken("b.md".into())).unwrap(),
            r#"{"kind":"taken","detail":"b.md"}"#
        );
        assert_eq!(
            serde_json::to_string(&Refusal::Locked).unwrap(),
            r#"{"kind":"locked"}"#
        );
        assert_eq!(
            serde_json::to_string(&Refusal::Character("a:b.md".into())).unwrap(),
            r#"{"kind":"character","detail":"a:b.md"}"#
        );
        assert_eq!(
            serde_json::to_string(&Refusal::ControlCharacter).unwrap(),
            r#"{"kind":"controlCharacter"}"#
        );
        assert_eq!(
            serde_json::to_string(&Refusal::Reserved("CON.md".into())).unwrap(),
            r#"{"kind":"reserved","detail":"CON.md"}"#
        );
    }
}
