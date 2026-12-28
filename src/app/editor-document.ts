import { clearImages, getAllImages } from '../editor/image-registry';
import type { LoadResult } from '../formats/index';
import type { MarkdownDocument } from '../formats/types';
import { basename } from '../platform/paths';
import type { PlatformIO } from '../platform/types';
import { shouldShowFrontmatterPanel } from '../ui/frontmatter-panel';
import type { AppContext } from './context';
import { registerStaged, type StagedDisplay, stageMarkdownForDisplay } from './image-loader';
import type { AppState } from './state';

/** Build a document from the current editor state + preserved frontmatter. */
export function buildDocument(state: AppState, getMarkdown: () => string): MarkdownDocument {
  return {
    frontmatterRaw: state.frontmatter,
    markdownBody: getMarkdown(),
    images: getAllImages(),
    rootPath: state.filePath ?? 'untitled.md',
    byteOrderMark: state.byteOrderMark,
    bodyLead: state.bodyLead,
    lineConventions: state.lineConventions,
  };
}

/**
 * A document read and made ready to show, nothing of it applied yet (#838,
 * A): its text, its path, and its images read and staged, not registered.
 */
export interface PreparedDocument {
  readonly loaded: LoadResult;
  readonly path: string;
  readonly display: StagedDisplay;
}

/**
 * Read everything a document needs before it is shown: its images, from the
 * disk, beside it. Writes nothing, to the state, the image registry or the
 * editor, so whatever runs while the reads are awaited still meets the
 * document on screen (#838).
 */
export async function prepareLoadedDocument(
  loaded: LoadResult,
  path: string,
  io: PlatformIO,
): Promise<PreparedDocument> {
  return { loaded, path, display: await stageMarkdownForDisplay(loaded.document, io) };
}

/**
 * Put a prepared document into the editor and sync all derived state, **in
 * one synchronous step** (#838, A): there is no await from the first write of
 * the state to the snapshot at the end, so nothing can meet the state of one
 * document over the editor of another.
 *
 * The whole `LoadResult` is carried rather than just its document because
 * the text that was on disk is recorded here, next to the path it belongs
 * to: this is the moment AgentEd learns what the file contains, and every
 * later save compares against it (R-C14).
 *
 * `arrival` is `reload` for the document already on screen read again after
 * an external change, which is not another document: it leaves
 * `documentOnScreen` where it is, so a rename that asked for the reload goes
 * on (R-C14).
 */
export function applyPreparedDocument(
  prepared: PreparedDocument,
  ctx: AppContext,
  arrival: 'open' | 'reload' = 'open',
): void {
  const { loaded, path } = prepared;
  const document = loaded.document;
  if (arrival === 'open') ctx.state.documentArrived();
  ctx.state.filePath = path;
  ctx.state.knownDiskText = loaded.diskText;
  // The file's own line conventions, read on open and re-applied to
  // everything AgentEd writes to it afterwards (#79).
  ctx.state.lineConventions = document.lineConventions;
  // The file's own byte order mark, read on open and put back on every
  // save afterwards (#259) - the same shape, one property over.
  ctx.state.byteOrderMark = document.byteOrderMark;
  // What stood under its metadata block, put back at every save (#841).
  ctx.state.bodyLead = document.bodyLead;
  ctx.state.frontmatter = document.frontmatterRaw;
  ctx.state.isFirstSave = false;

  // The images of the document leaving go, and those of the document
  // arriving, staged by the reads, come in, in the same step as the editor.
  clearImages();
  registerStaged(prepared.display);

  ctx.setFilename(basename(path), path);
  // Timed for the token count (#848): an open that took longer than its bound
  // marks the file large, so it is not counted at open or at a pause.
  const started = performance.now();
  ctx.setMarkdown(prepared.display.body);
  ctx.statusbar.documentArrived(performance.now() - started);
  ctx.frontmatterPanel.refresh(arrival === 'reload' ? 'reload' : 'document');
  ctx.frontmatterPanel.setVisible(shouldShowFrontmatterPanel(ctx.state));
  // What was just read is what is on disk: the snapshot the modified rule
  // compares against from here on (#441).
  ctx.state.markSaved(ctx.state.frontmatter);
}

/**
 * Load a document into the editor: prepare, then apply. `io` is passed
 * explicitly because callers already have a resolved PlatformIO to hand in;
 * the other dependencies live on ctx. The open route of the application
 * prepares and applies apart, to check between the two that it is still the
 * latest (`document-open.ts`).
 */
export async function applyLoadedDocument(
  loaded: LoadResult,
  path: string,
  ctx: AppContext,
  io: PlatformIO,
): Promise<void> {
  applyPreparedDocument(await prepareLoadedDocument(loaded, path, io), ctx);
}
