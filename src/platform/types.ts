export interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
}

/**
 * The markdown tree of a folder (#746): the markdown files below it, and the
 * files of its `assets` folders (#748), relative to it with `/` between
 * segments, and whether a bound stopped the read before it was done.
 */
export interface MarkdownTree {
  readonly files: readonly string[];
  readonly reachedBound: boolean;
}

/**
 * Why a rename was not made (#752), as `rename_document` in
 * `src-tauri/src/rename_document.rs` answers it: the kind, and for some kinds
 * the extension or the name concerned, or what the system said.
 */
export type RenameRefusal =
  | { readonly kind: 'invalidName' }
  | { readonly kind: 'extension'; readonly detail: string }
  | { readonly kind: 'character'; readonly detail: string }
  | { readonly kind: 'controlCharacter' }
  | { readonly kind: 'reserved'; readonly detail: string }
  | { readonly kind: 'taken'; readonly detail: string }
  | { readonly kind: 'gone' }
  | { readonly kind: 'locked' }
  | { readonly kind: 'denied' }
  | { readonly kind: 'other'; readonly detail: string };

export interface FileResult {
  content: string;
  path: string;
}

/**
 * A file the user picked from a dialog: how to reach its bytes, and what
 * it is called.
 *
 * **Two fields because they are two different things**, which a single
 * string could not say (#145). On the desktop the reference is an
 * absolute path and the name is its last segment; on the web there is no
 * path at all — `WebIO` keeps the handle in a registry and answers a
 * token that finds it again. A caller given only that token had no way
 * to recover the name, and the one that tried took `basename` of it,
 * which on a value with no slash returns the whole thing, prefix
 * included. That prefix then reached a file written to disk.
 *
 * So the platform says both, and nothing above `src/platform` has to
 * know what either looks like on a given target — the same reasoning
 * `canWriteCompanions` is written to (#46, #123).
 */
export interface PickedFile {
  /**
   * What `readBinary` resolves to these bytes. **Opaque**: it is a path
   * on one platform and a registry token on another, and no caller may
   * parse it, display it, or derive a name from it.
   */
  readonly ref: string;
  /**
   * The file's own name, as the user knows it — `Diagramă finală.png`.
   * This is what R-C5 says an inserted image keeps, and it is the only
   * value a caller should name the file by.
   */
  readonly name: string;
}

/**
 * What a platform could observe about a file at a given moment (R-C14).
 *
 * The three cases are deliberately distinct. `absent` is a fact — the
 * file is not there, so there is nothing to overwrite. `unreadable` is
 * an admission — the platform could not tell, which is **not** the same
 * answer and must never be treated as "nothing changed".
 */
export type FileSnapshot =
  | { readonly kind: 'file'; readonly text: string }
  | { readonly kind: 'absent' }
  | { readonly kind: 'unreadable'; readonly cause: unknown };

/**
 * Guard consulted before the platform closes the window or quits the app.
 *
 * `confirmClose` runs the same unsaved-changes gate the in-app actions use
 * and resolves `true` when the close may proceed. `hasUnsavedChanges` is a
 * synchronous fallback for platforms that cannot await a decision — the web
 * build can only ask the browser to show its own generic prompt.
 */
export interface CloseGuard {
  hasUnsavedChanges(): boolean;
  confirmClose(): Promise<boolean>;
}

/**
 * What a platform could observe about an entry at a given path.
 *
 * `present` and `absent` are facts. `unknown` is an admission: the
 * lookup did not happen — a permission that is gone, a component of the
 * path that is not the kind of thing it was walked as, a platform with
 * nothing granted to look inside. It is deliberately not spelled
 * `unreadable`, which `FileSnapshot` already uses for a file whose
 * *contents* could not be read; this one is about the lookup itself.
 */
export type EntryPresence = 'present' | 'absent' | 'unknown';

/**
 * The two markers a platform puts on a failed read when it **established
 * which state it was in** (#173).
 *
 * Terms of the platform contract rather than messages: the wording layer
 * reads them to choose a sentence, and `'omit'` at the call site keeps
 * them off the screen. They are written here and matched in
 * `app/open-failure.ts`, so each string exists once — the same seam
 * `NO_DIR_HANDLE` uses, and the reason a shared constant beats the
 * literal it repeats across a layer boundary.
 *
 * **Matching our own marker is not the mistake `entryPresence` refuses
 * to make.** That rule is about the operating system's or the browser's
 * own prose, which translates; these strings are written by AgentEd and
 * do not. The browser's own answer is told apart one layer down, by
 * `DOMException.name`, and never by its message.
 *
 * **The absence of a marker is itself a state, and it is the third
 * one.** A platform that did not establish which of the two it was in
 * marks nothing, and the wording layer then claims neither. That is
 * every failure on the desktop — `TauriIO` has no folder handle to ask —
 * and every web failure where no folder was ever granted. Marking one
 * state and leaving the other bare would make *nothing established* and
 * *the file is gone* the same answer, which is the confident wrong
 * sentence #127 exists to avoid.
 *
 * `READ_REFUSED` claims only what it says: the read did not happen, and
 * not because the file is absent. Which state the browser was in — a
 * lapsed grant, a revoked one, a path component that is a file — is not
 * established here and is not claimed anywhere.
 */
export const READ_REFUSED = 'READ_REFUSED';

/** The folder answered, and there is nothing by that name. See above. */
export const FILE_ABSENT = 'FILE_ABSENT';

/**
 * The file was found and read, and its bytes are not valid UTF-8 (#259).
 *
 * A third state beside the two above, and the one of the three that is
 * **not** about reaching the file: the read succeeded. Marked rather
 * than described here for the same reason they are - the words belong to
 * the wording layer, and this is the term the platform contract offers
 * it. It is the one open failure where a step genuinely repairs the
 * situation, which is why the sentence for it names one where the other
 * two deliberately do not.
 */
export const NOT_UTF8 = 'NOT_UTF8';

export interface PlatformIO {
  /**
   * Whether a path this platform answered in one session still reaches the
   * same file in a later one (#381). A declaration about the build rather
   * than about its state. It is what decides whether the recent files list
   * exists: on the desktop a path is the file, while on the web it is the
   * name of a handle whose grant ends with the session, so a stored one
   * would reach nothing, or a same-named neighbour, the #141 class.
   *
   * **Absent reads as no.** A platform that does not say it keeps paths gets
   * no list, which is the answer that cannot open the wrong file.
   */
  readonly pathsOutliveSession?: boolean;
  /**
   * Whether this build can hand a file on the disk to the application of the
   * system (#731), through `openWithSystem`. A declaration about the build:
   * the desktop can, through the `shell.open` scope; the web build opens web
   * addresses only. **Absent reads as no**, so a platform that does not say it
   * can hands nothing over.
   */
  readonly opensFilesWithSystem?: boolean;
  /**
   * Whether a companion file — `assets/` next to `documentPath` — can be
   * written **right now** (#46).
   *
   * This is a question about *state*, which is what separates it from a
   * declaration about the build like `pathsOutliveSession` above: that one
   * is a constant, and a constant cannot answer this. On the web build the
   * answer turns on whether a directory handle has been granted in this
   * session, which changes the moment the user completes a Save As.
   *
   * **It takes the document's path because only the platform knows what
   * its own paths look like.** A desktop path always carries a directory,
   * so a bare name there is malformed and gets a `false`; a web path never
   * carries one, because `assets/` is resolved against the granted
   * directory rather than against a parent. Asking here keeps that
   * knowledge inside `src/platform`, where CLAUDE.md puts it — the app
   * layer would otherwise have to branch on `isTauri` to know which shape
   * it is holding.
   *
   * A boolean, deliberately: the *fact* belongs to the platform layer and
   * the *words* belong to the app layer, which is the seam #61 drew.
   *
   * **Async even though no implementation awaits anything today.** The
   * honest check for File System Access is `queryPermission({ mode:
   * 'readwrite' })`, which is asynchronous. It is not needed yet, because
   * the handle lives in memory and its permission was granted in this same
   * session — it becomes needed the day handles are persisted to
   * IndexedDB. `Promise<boolean>` makes that change free; a synchronous
   * getter would close the door.
   */
  canWriteCompanions(documentPath: string): Promise<boolean>;
  openFile(path?: string): Promise<FileResult | null>;
  /**
   * Show a file picker with a custom filter. Answers the picked file's
   * reference **and** its name (#145), or `null` if cancelled — never a
   * bare string, because on the web the two are not recoverable from
   * each other.
   */
  pickFile(filterName: string, extensions: string[]): Promise<PickedFile | null>;
  readText(path: string): Promise<string>;
  saveFile(path: string, content: string): Promise<void>;
  /**
   * Read the current on-disk text of `path` without throwing, so the save
   * flow can tell whether the file changed since AgentEd last saw it
   * (R-C14). Reports "not there" and "could not read" as different
   * answers — see `FileSnapshot`.
   */
  readSnapshot(path: string): Promise<FileSnapshot>;
  /**
   * Ask the user where to save, and return the chosen path (or `null` when
   * cancelled). **Picking a destination writes nothing** — R-C3 allows a
   * write only from an explicit save decision, and the caller performs it
   * through `saveFile`. Choosing an existing file must never truncate it.
   * `defaultPath`, where the platform takes one, is the name proposed in the
   * dialog (#725, the `.pdf` of Export to PDF).
   */
  pickSavePath(
    filterName?: string,
    extensions?: string[],
    defaultPath?: string,
  ): Promise<string | null>;
  /**
   * Route window close / app quit through `guard` (R-C3). Called once at
   * startup. Platforms that cannot intercept the close asynchronously fall
   * back to their native prompt.
   */
  installCloseGuard(guard: CloseGuard): Promise<void>;
  readBinary(path: string): Promise<Uint8Array>;
  writeBinary(path: string, data: Uint8Array): Promise<void>;
  /**
   * Whether something is at `path`, as three answers rather than two.
   *
   * **`unknown` is not `absent`** — the distinction #55 drew for
   * `FileSnapshot` and #126 had to draw again here. A lookup that could
   * not be performed is not a lookup that found nothing, and a boolean
   * has nowhere to put the difference: whichever way it leans, it lies
   * to the callers that need the other one.
   *
   * That is not hypothetical. This was a `boolean`, and #58 leaned it
   * toward *there might be something there* so that an unreadable
   * `assets/` folder could not be mistaken for an empty one. It was the
   * right answer for one caller out of five, and it made the context
   * indicator — removed on #401 — report six files nobody could open
   * (#126). The direction was never the defect; having a direction at
   * all was.
   *
   * So the primitive states what it observed and every caller says what
   * it wants done about `unknown`, in its own code:
   *
   * - `readAssetsFolder` (`src/editor/image-handler.ts`) refuses the
   *   insert on anything but `absent` — nothing may be overwritten, so
   *   an unanswered lookup is not permission to claim a name (R-C5).
   * - `shouldShowSidebar` (`src/app/sidebar-sync.ts`), twice, likewise:
   *   a root is shown only when it was found.
   * - `resolveAssetsDir` (`src/app/assets-dir.ts`) treats anything but
   *   `absent` as already there, which is what keeps it from offering to
   *   create a folder it cannot see.
   *
   * **Never rejects.** A failure is one of its answers, so a caller
   * cannot be written that forgets to handle it — the `catch` that used
   * to stand for this is where the two states were merged.
   */
  entryPresence(path: string): Promise<EntryPresence>;
  listDir(path: string): Promise<FileEntry[]>;
  /**
   * The markdown tree of `root` for the document at `documentPath`, read in one
   * native call (#746): only the desktop has it, so it is optional, and a
   * build without it is a build whose panel lists no markdown tree. Its
   * presence is the answer to whether this build can read one, rather than the
   * name of the platform. Rejects when the root cannot be read, or does not
   * hold the document.
   */
  markdownTree?(documentPath: string, root: string): Promise<MarkdownTree>;
  /**
   * Rename the document at `documentPath` to `name`, in its own folder, and
   * answer the new path (#752). One native call that writes no content and
   * reaches no other folder. Only the desktop has it: its presence is the
   * answer to whether this build can rename, rather than the name of the
   * platform. Rejects with a `RenameRefusal`.
   */
  renameDocument?(documentPath: string, name: string): Promise<string>;
  mkdir(path: string): Promise<void>;
  /**
   * Open `path` with the host OS's default application for that
   * file type (Tauri-only). On the web a web address opens in a new tab and
   * anything else throws — there's no equivalent primitive in the browser
   * File System Access API (#448).
   */
  openWithSystem(path: string): Promise<void>;
}

/**
 * A window whose title bar is drawn over its content, so the system buttons
 * stand over the header (#615, macOS). What the header needs from it: whether
 * it is full screen, where the buttons leave, and a call on each resize.
 */
export interface TitleBarOverlay {
  fullscreen(): Promise<boolean>;
  onResize(listener: () => void): void;
}

/**
 * The three buttons a window frame carries, for a window whose frame this
 * build draws itself (#366).
 *
 * `close` **asks** to close: it raises the same close request the system
 * button and Alt+F4 raise, so the unsaved-changes gate answers it (R-C3). It is
 * never the call that closes without asking.
 */
export interface WindowControls {
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  close(): Promise<void>;
}
