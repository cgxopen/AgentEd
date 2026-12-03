import { getPlatformIO } from '../platform/index';
import { basename } from '../platform/paths';
import type { AppContext } from './context';

/**
 * Build the `requestSaveAs` entry point — the single async function that
 * asks the user where the document should live and commits that path to
 * AppState.
 *
 * Choosing a destination is **not** a save: nothing is written here, and
 * the document stays modified until a save actually succeeds (R-C3).
 * `persistDocument` writes the bytes and clears the modified flag; leaving
 * it set here is what makes a cancelled or failed save still prompt at
 * close time instead of quietly dropping the work.
 *
 * Caller receives the chosen path or `null` if the picker was cancelled.
 */
export function createRequestSaveAs(ctx: AppContext): () => Promise<string | null> {
  return async function requestSaveAs(): Promise<string | null> {
    // The picker is awaited: a document that came on screen meanwhile, the
    // file association can hand one in under it, is not the one this was
    // asked for, and nothing is moved or written for it (#838, D).
    const screen = ctx.state.documentOnScreen;
    const io = await getPlatformIO();
    const path = await io.pickSavePath('Markdown', ['md']);
    if (!path || ctx.state.documentOnScreen !== screen) return null;
    ctx.state.filePath = path;
    // The document now points at a file this session never read. Whatever
    // AgentEd knew about the previous path says nothing about this one, and
    // keeping it would make the next save compare one file against
    // another file's text (R-C14).
    ctx.state.knownDiskText = null;
    // `state.lineConventions` is deliberately **not** cleared here (#79), and
    // neither are the byte order mark and the text under the block (#841).
    // What AgentEd knows about a path belongs to the path; how a document's
    // lines end belongs to the document — a CRLF file saved under a new
    // name is still a CRLF file.
    ctx.setFilename(basename(path), path);
    return path;
  };
}
