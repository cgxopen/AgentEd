import { type LoadResult, loadDocument } from '../formats/index';
import { OpenCutError } from '../formats/types';
import { getPlatformIO } from '../platform/index';
import { dirname, isPathInsideRoot } from '../platform/paths';
import { recordRecentFile, saveLastOpenedFolder } from '../preferences';
import type { TreeRoot } from '../ui/sidebar';
import type { AppContext } from './context';
import type { DiscardAction } from './discard-gate';
import { applyPreparedDocument, prepareLoadedDocument } from './editor-document';
import { releaseStaged } from './image-loader';
import { OPEN_FAILED_TITLE, openFailedMessage } from './open-failure';
import type { SidebarRedraw } from './sidebar-sync';
import type { AppState } from './state';

/**
 * How a failed load is reported. Grouped because the loader now also
 * takes the document's text — see `preloaded` — and four positional
 * arguments, three of them optional, is the shape a wrong one slips
 * into.
 */
export interface LoadFailureReport {
  /**
   * The paragraph the user reads, or a function of the rejection that
   * chooses one (#173).
   *
   * A function because the message is composed **before** the load runs
   * and the state it describes is only known **after** it fails. Every
   * caller that has one sentence for every outcome passes the string it
   * always passed.
   */
  readonly label: string | ((error: unknown) => string);
  readonly title?: string;
  readonly detail?: 'append' | 'omit';
}

/**
 * What the editor held when the question about unsaved changes was passed
 * for an open (#838, E): the document, by identity, and its metadata, by
 * text. Compared again when the open lands.
 */
export interface GateMark {
  readonly doc: unknown;
  readonly frontmatter: string | null;
}

/** The optional halves of a load, grouped for the reason above. */
export interface LoadOptions {
  /** The document's text, already read. See `openDocumentAtPath`. */
  readonly preloaded?: LoadResult;
  /** The sidebar listing root this open came from (#178). */
  readonly sidebarRoot?: TreeRoot;
  /**
   * `same-document` for a reload of the document already on screen, which
   * does not ask for the panel (#387); every open is a document arriving.
   */
  readonly redraw?: SidebarRedraw;
  /** Given by the routes that passed the question about unsaved changes. */
  readonly gate?: GateMark;
}

/**
 * The root a click kept, as a reload of `path` leaves it (#852, owner decision
 * B of 2026-12-03): kept while the document is under it, cleared otherwise, as
 * an open with no root clears it. A Save As to a file outside the root is what
 * takes the document out of it.
 *
 * **Under the root means what `isPathInsideRoot` says**, the check a click in
 * the tree (`sidebar-click.ts`) and a relative link followed
 * (`relative-link.ts`) pass before they hand the root on to be kept. A reload
 * asks the same function, so it keeps the root in the cases they keep it.
 */
function rootKeptOnReload(kept: TreeRoot | null, path: string): TreeRoot | null {
  return kept !== null && isPathInsideRoot(path, kept.path) ? kept : null;
}

/** Keep what the editor holds now, as the question was just passed. */
export function markGate(state: AppState): GateMark {
  return { doc: state.readEditorDocument?.() ?? null, frontmatter: state.frontmatter };
}

/**
 * Whether the document on screen changed since the question was passed and
 * holds something unsaved (#838, E). An editor document changes only by a
 * transaction that changes it, so identity is the test; the metadata is text.
 * A document still modified but untouched since a Discard is not asked again:
 * the answer already covers it.
 */
function changedSinceGate(state: AppState, mark: GateMark): boolean {
  if (!state.modified) return false;
  return (
    (state.readEditorDocument?.() ?? null) !== mark.doc || state.frontmatter !== mark.frontmatter
  );
}

/**
 * Build `openDocumentAtPath`, which puts the document at `path` into the
 * editor, with everything that hangs off it: the last opened folder, the
 * sidebar, the close state. Its own module since #838, which rewrote it.
 *
 * **One document at a time** (#838). Each open takes a number when it starts
 * (`takeTurn`), as do a reload, New, New from Template, Close, Save As and a
 * rename, and it lands only while that number is still the latest (B): the
 * last thing asked for wins, and an open overtaken by a later one applies
 * nothing and says nothing. It reads everything it needs, the images included,
 * before it writes anything, and then lands in one synchronous step,
 * `applyPreparedDocument` (A): until then the state, the image registry, the
 * title and the editor all still describe the document on screen, so a save,
 * a rename or a followed link started in the meantime acts on that document.
 * And when the document on screen was changed since its question about unsaved
 * changes was passed, the question is asked again before it is replaced (E):
 * Cancel drops the open.
 *
 * `preloaded` is the document's text already read, which is what File
 * → Open has: the platform read the file from the handle the user
 * picked before it answered (#141). Given it, nothing here reads the
 * file again — the lookup by name that this replaces is the one that
 * could reach a different file on the web.
 *
 * **This is the one place the kept sidebar root is written** (#178),
 * because this function is exactly the set of *a document arrived at a
 * path* events: File → Open, the sidebar, the file association and a
 * reload after an external change all pass through here and nothing
 * else does. `options.sidebarRoot` is given
 * only by the sidebar, so every other route clears the value and
 * re-derives the root. A save is deliberately **not** one of these
 * events — `handleSave` refreshes the panel without coming through
 * here — so Ctrl+S on a document opened from the tree does not
 * dissolve the tree.
 *
 * Written **after** the landing, not before the read: a load that
 * throws leaves the document, `filePath` and the R-C14 baseline
 * exactly as the user had them — the sentence the `catch` below rests
 * on — and the panel is one more thing that must still be theirs. An
 * open that failed would otherwise arm the panel to vanish on the next
 * save, having changed nothing the user can see.
 */
export function createOpenDocumentAtPath(
  ctx: AppContext,
  discard: (action: DiscardAction) => Promise<boolean>,
): (path: string, failure: LoadFailureReport, options?: LoadOptions) => Promise<void> {
  /**
   * Whether an open whose reads are done may land: still the latest, and,
   * where the document on screen changed since its question, the question
   * asked again and passed. That question is itself an await, so the number
   * is read again after it (#838, P2): a Save chosen there has saved the
   * document on screen, which is what the person asked, and an open overtaken
   * meanwhile still applies nothing.
   */
  async function mayLand(turn: number, gate: GateMark | undefined): Promise<boolean> {
    if (!ctx.state.isLatestTurn(turn)) return false;
    if (gate === undefined || !changedSinceGate(ctx.state, gate)) return true;
    return (await discard('open')) && ctx.state.isLatestTurn(turn);
  }

  return async function openDocumentAtPath(path, failure, options = {}) {
    const turn = ctx.state.takeTurn();
    const io = await getPlatformIO();
    try {
      const loaded = options.preloaded ?? (await loadDocument(path, io));
      const prepared = await prepareLoadedDocument(loaded, path, io);
      if (!(await mayLand(turn, options.gate))) {
        releaseStaged(prepared.display);
        return;
      }
      const reload = options.redraw === 'same-document';
      applyPreparedDocument(prepared, ctx, reload ? 'reload' : 'open');

      const folder = dirname(path);
      if (folder.length > 0) saveLastOpenedFolder(folder);
      // Every route that opens a document ends here, so this one line is the
      // whole of which opens enter the recent list (#381).
      if (io.pathsOutliveSession) recordRecentFile(path);

      // A reload is the same document read again, not an arrival (#387), so
      // the root a click kept stays where the person asked it to be while the
      // document is under it (#852). Every open sets it from what its caller
      // passed, as before (#178).
      ctx.state.sidebarRootFromClick = reload
        ? rootKeptOnReload(ctx.state.sidebarRootFromClick, path)
        : (options.sidebarRoot ?? null);
      await ctx.refreshSidebar(options.redraw ?? 'document-arrived');
      ctx.updateCloseEnabled();
    } catch (e) {
      // An open overtaken by a later one says nothing (#838), its failure
      // included: the person has asked for something else since. The console
      // still gets it.
      if (!ctx.state.isLatestTurn(turn)) {
        console.warn('[open] an overtaken open failed:', path, e);
        return;
      }
      // **Where the read happens here**, nothing above this line has
      // touched the document: `loadDocument` and the image reads throw
      // before `applyPreparedDocument` runs, and this path never clears the
      // editor. So the editor, `filePath` and the R-C14 baseline are all
      // still the ones the user had — which is what `openFailedMessage` is
      // allowed to say in as many words (#127).
      //
      // **Where `preloaded` was given**, that read is already behind us,
      // and File → Open does not pass `openFailedMessage` all the same:
      // its last sentence was false on the failure that route could reach
      // before #838 made the landing one step (#141). It reports the
      // mechanism instead, which is the useful thing to show for a fault
      // with no user action behind it.
      // A file refused for what its text would do (#455) reads the same
      // words on every route, the reload of R-C14 included: the refusal is
      // made at read, so the sentence that nothing changed is true here.
      if (e instanceof OpenCutError) {
        await ctx.reporter.dialog(openFailedMessage(path, e), e, OPEN_FAILED_TITLE, 'omit');
        return;
      }
      const label = typeof failure.label === 'function' ? failure.label(e) : failure.label;
      await ctx.reporter.dialog(label, e, failure.title, failure.detail);
    }
  };
}
