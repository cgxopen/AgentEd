import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { DEFAULT_LINE_CONVENTIONS, type LineConventions } from '../formats/line-conventions';
import type { TreeRoot } from '../ui/sidebar';
import { differsFromSaved, type SavedState } from './saved-state';

/**
 * Central mutable state for the app. All handlers read/write through a
 * single AppState instance so extracted modules can share it without
 * reaching for module-level `let` bindings in main.ts.
 *
 * `modified` is the only field with a subscription API because it is the
 * only flag that drives DOM (modified indicator + Close button enable).
 *
 * A document is a plain `.md` file: a path, its frontmatter block (if
 * any), and the dirty flag. There is no document mode and no profile —
 * both left with the August 2026 reset.
 */
export class AppState {
  filePath: string | null = null;
  isFirstSave = true;
  isSaving = false;
  /**
   * The folder the user has *agreed* to an `assets/` directory in,
   * remembered per folder rather than per session and asked once (#14,
   * #45).
   *
   * Keyed by directory because the folder is no longer created at the
   * moment it is agreed to: without the creation to make the second
   * insert find `exists: true`, a boolean would re-open the dialog for
   * every image pasted before the first save. Keying on the path also
   * gives the honest answer after a Save As into a different folder —
   * that is a different folder to consent to, so it is asked about.
   *
   * **Only an agreement is remembered** (#66). A refusal cancels the
   * image it was asked about and nothing more, so the next insert asks
   * again — the same as cancelling the destination picker one gesture
   * earlier. Remembering a *yes* saves the user a repeated dialog;
   * remembering a *no* silently removed the feature for the life of the
   * document.
   *
   * **It belongs to the folder, not to the document** (#51, R-C5), so
   * `resetDocument` deliberately does not clear it: every document
   * edited in this window inserts into an agreed folder without being
   * asked again. It ends with the window, which is a real limit —
   * R-C8 gives each window its own `AppState`.
   */
  assetsDirConfirmedFor: string | null = null;

  /**
   * Exactly the text AgentEd last read from, or wrote to, `filePath` —
   * what it believes is on disk right now. The save flow compares the
   * file against this before writing, so a change made by another
   * program, a sync client or a second AgentEd window is caught instead
   * of being silently overwritten (R-C14).
   *
   * `null` means *nothing is known about this path*, which is not the
   * same as "unchanged": it is the state of a fresh document, and of a
   * Save As destination the editor never opened. Nothing is known, so
   * nothing is claimed and nothing is asked — that path's protection is
   * the save picker's own replace question.
   *
   * It travels with the path, and every place that moves the document
   * to a different file must clear it, or the next save compares one
   * file against another file's text. **A rename keeps it** (#752): the file
   * is the same file under a new name, with the same bytes, so the next save
   * compares it against exactly what it holds. Set on open and after every
   * successful write (**including** a save whose images failed, since
   * the `.md` did reach the disk — otherwise the retry that failure
   * invites would accuse AgentEd of its own write). Cleared on New /
   * Close by `resetDocument` and by `requestSaveAs`; on **Open** it is
   * *replaced* by `applyLoadedDocument`, which records the text it just read.
   * The distinction matters because the open path does not go through
   * `resetDocument` at all — the fact #51 turned on.
   */
  knownDiskText: string | null = null;

  /**
   * The name a document with no file is shown under, or `null` for
   * Untitled: a help opened in its window (#701). Read only while `filePath`
   * is `null`, by the unsaved-changes question and by the report a macOS
   * window makes, so a help is never taken for an empty Untitled that a
   * document from Finder may replace. `resetDocument` clears it; a route that
   * gives the document a file sets `filePath`, after which it is not read.
   */
  untitledName: string | null = null;

  /**
   * How this document's text is written back: line terminator and
   * final newline (#79). They belong to the **content**, not to the
   * path — which is what separates them from `knownDiskText` above.
   *
   * Set on open, from the text that was read. Reset to the default
   * (`\n`, final newline) by `resetDocument`, so New and New from
   * Template are written the way every other tool writes markdown.
   * **Not** cleared by `requestSaveAs`: a CRLF document saved under a
   * new name is still a CRLF document, whereas what AgentEd knew about
   * the old path says nothing about the new one.
   */
  /**
   * Whether the open document's file began with a byte order mark
   * (#259). Beside the line conventions and for the same reason: it is
   * a property of the file, carried so that saving puts it back.
   * `false` for a document that was never read from disk, which is what
   * AgentEd writes for a new one.
   */
  byteOrderMark = false;

  /**
   * What stood between the closing `---` of the document's metadata block
   * and its first line when it was read (#841), with `\n` endings. Beside
   * the byte order mark and for the same reason: a property of the file
   * that the editor never holds, carried so that saving puts it back. `''`
   * for a document never read from disk, except one seeded from a template,
   * which takes its seed's. Not cleared by Save As, as the line conventions.
   */
  bodyLead = '';

  lineConventions: LineConventions = DEFAULT_LINE_CONVENTIONS;

  /**
   * Whether this document has already been told that naming a
   * destination is not a save (#48). The cue explains the silence that
   * follows the first insert into a document with no file on disk;
   * repeating it for every pasted image would be noise, so it is shown
   * once per document and cleared in `resetDocument()`.
   *
   * **It is per document where the assets/ agreement above is per
   * folder** (#51), and the two part company here deliberately: what
   * the cue explains is *this* document's silence, so a new document
   * has its own silence to explain. Nothing about a folder is said in
   * it.
   */
  destinationCueShown = false;

  /**
   * The listing root a sidebar click asked the panel to keep (#178).
   *
   * The panel's only action used to dissolve the panel: a document
   * opened from the tree is almost never a document that carries a
   * folder of its own, and `shouldShowSidebar` roots at nothing else, so
   * the tree went with the first click. Owner decision of 2026-08-29:
   * the document's own adjacent structure still wins and the panel
   * descends into it; where there is none, the root the click came from
   * stands in. **Since #402 that structure is an `assets/` folder and
   * nothing else, so this field carries the common case rather than the
   * exception** — almost every click now falls through to it.
   *
   * `null` means *this document did not arrive from the panel*, which is
   * every other route — File then Open, the command line, the file
   * association, a reload after an external change — and each of them
   * re-derives the root exactly as before. Set and
   * cleared in one place, `openDocumentAtPath`, because that is the set
   * of *a document arrived at a path* events; a save is not one of them,
   * so Ctrl+S on a document opened from the tree does not dissolve it.
   *
   * **It never reaches disk**, and nothing here would let it: `AppState`
   * is in-memory and per window (R-C8), and the only persisted values
   * are the three in `preferences.ts`. The multi-tab amendment of
   * 2026-08-24 named persisted state about the user's work as touching
   * the no-vault, no-account promise, and a folder being browsed is
   * exactly that kind of state.
   */
  sidebarRootFromClick: TreeRoot | null = null;

  /**
   * Whether the document on screen references an image (#402).
   *
   * **The panel is derived from content, not from the folder.** An
   * `assets/` folder beside a document the document does not use is
   * somebody else's folder — the reasoning `ui/document-badges.ts` already
   * gives for the «Images» badge, which withdraws in exactly that state.
   * Before #402 the two disagreed: measured on a document referencing no
   * image with three files in `assets/`, the badge was withdrawn while the
   * panel listed all three and greyed all three.
   *
   * **A plain field with one writer**, the shape `sidebarRootFromClick`
   * above uses. `main.ts` sets it from `documentReferencesImage` on every
   * transaction that changes the document, which is the same place and the
   * same predicate the badge is drawn from — so the two cannot drift. It
   * is read in `resolveSidebarView`, which runs after `applyLoadedDocument` has
   * put the document in the editor.
   *
   * `false` is the right default: a state with no document references no
   * image, and the panel is hidden for a null path anyway.
   */
  referencesImage = false;

  private _modified = false;
  private modifiedListeners: Array<(modified: boolean) => void> = [];

  /**
   * What the document was when it last matched the disk, or was created
   * empty (#441). Compared by `refreshModified`; see `saved-state.ts` for
   * the rule and the figures behind it.
   */
  private saved: SavedState | null = null;

  /**
   * Reads the editor document. Set once by `main.ts`, as soon as the editor
   * exists and before any document is loaded, so every snapshot and every
   * comparison reads the same editor. `null` in an `AppState` built without
   * an editor, where `differsFromSaved` says what that costs.
   */
  readEditorDocument: (() => ProseMirrorNode) | null = null;
  /**
   * Session-only spellcheck flag. Defaults to `false` (R-C9) because
   * technical documents are full of identifiers and code blocks that
   * browser spell-checkers underline as misspellings. The user can opt
   * in for the current session from the Edit menu (#360); the flag is
   * **not** written to localStorage — every launch starts OFF.
   */
  private _spellcheckEnabled = false;
  private spellcheckListeners: Array<(enabled: boolean) => void> = [];

  /**
   * The document's raw metadata block, or `null` when it has none.
   *
   * Four places write it — `applyLoadedDocument` on every open, the template
   * seed, `resetDocument`, and the panel's own textarea. It became an
   * accessor on #196 so the «Metadata» badge could listen to every write;
   * the badge left on #831, and its listener with it (owner decision of
   * 2026-12-02). Since #843 the token count listens instead, since it counts
   * the block: the setter tells every listener of a value that changed.
   */
  private _frontmatter: string | null = null;
  private frontmatterListeners: Array<() => void> = [];

  get modified(): boolean {
    return this._modified;
  }

  setModified(value: boolean): void {
    this._modified = value;
    for (const cb of this.modifiedListeners) cb(value);
  }

  onModifiedChange(cb: (modified: boolean) => void): void {
    this.modifiedListeners.push(cb);
  }

  /**
   * Record what is now on disk, or the empty document just created, and
   * recompute the mark (#441).
   *
   * **A save passes the document it serialized, not the one in the editor
   * when the write completes** (owner decision of 2026-09-26). The write is
   * asynchronous; a keystroke landing in between is in the editor and not
   * in the file, so it must differ from the snapshot. Measured on `main`
   * before this: the mark was cleared at completion and a close then
   * discarded that keystroke without asking. A load and a reset pass
   * nothing, and the editor document is read here.
   */
  markSaved(
    frontmatter: string | null,
    options: { readonly doc?: ProseMirrorNode | null; readonly imagesPending?: boolean } = {},
  ): void {
    this.saved = {
      doc: options.doc !== undefined ? options.doc : (this.readEditorDocument?.() ?? null),
      frontmatter,
      imagesPending: options.imagesPending ?? false,
    };
    this.refreshModified();
  }

  /**
   * Set the mark from the rule rather than from the event that asked (#441):
   * every route that used to set it unconditionally calls this instead.
   */
  refreshModified(): void {
    this.setModified(
      differsFromSaved(
        { doc: this.readEditorDocument?.() ?? null, frontmatter: this.frontmatter },
        this.saved,
      ),
    );
  }

  get spellcheckEnabled(): boolean {
    return this._spellcheckEnabled;
  }

  setSpellcheck(value: boolean): void {
    if (this._spellcheckEnabled === value) return;
    this._spellcheckEnabled = value;
    for (const cb of this.spellcheckListeners) cb(value);
  }

  onSpellcheckChange(cb: (enabled: boolean) => void): void {
    this.spellcheckListeners.push(cb);
  }

  get frontmatter(): string | null {
    return this._frontmatter;
  }

  set frontmatter(value: string | null) {
    if (value === this._frontmatter) return;
    this._frontmatter = value;
    for (const cb of this.frontmatterListeners) cb();
  }

  /** Called after each write that changes the block (#843). */
  onFrontmatterChange(cb: () => void): void {
    this.frontmatterListeners.push(cb);
  }

  /**
   * The number of the latest document operation asked for (#838, B). An open,
   * a reload, New, New from Template, Close, Save As and a rename each take
   * one when they start, and an open lands only while its number is still the
   * latest: the last thing asked for wins, and an open overtaken by a later
   * one applies nothing.
   */
  private lastTurn = 0;

  /**
   * Moves each time another document comes on screen (#838, D): an open that
   * lands, New, New from Template and Close; not a reload of the document
   * already shown. A save, a Save As or a rename reads it when it starts and,
   * once it has moved, writes nothing more, to the disk or to the state, for
   * the document that was left.
   */
  private onScreen = 0;

  takeTurn(): number {
    this.lastTurn += 1;
    return this.lastTurn;
  }

  isLatestTurn(turn: number): boolean {
    return turn === this.lastTurn;
  }

  get documentOnScreen(): number {
    return this.onScreen;
  }

  documentArrived(): void {
    this.onScreen += 1;
  }

  /**
   * Reset per-document state.
   *
   * `assetsDirConfirmedFor` is **not** among these, on purpose (#51):
   * the agreement is the folder's, not the document's, so a new
   * document whose destination lands in an agreed folder inserts
   * without asking again. See the field's own comment, and R-C5.
   */
  resetDocument(): void {
    this.documentArrived();
    this.filePath = null;
    this.frontmatter = null;
    this.isFirstSave = true;
    this.knownDiskText = null;
    this.byteOrderMark = false;
    this.bodyLead = '';
    this.lineConventions = DEFAULT_LINE_CONVENTIONS;
    this.destinationCueShown = false;
    // There is no document, so there is no panel and no root it kept.
    // New, New from Template and Close all reach this through
    // `clearDocumentForReplacement`, and each hides the panel a line
    // later — clearing here is what stops the next document opened from
    // File then Open inheriting a folder from the one before it.
    this.sidebarRootFromClick = null;
    this.referencesImage = false;
    this.untitledName = null;
  }
}
