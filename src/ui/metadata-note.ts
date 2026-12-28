import { stripByteOrderMark } from '../formats/byte-order-mark';
import { splitFrontmatter } from '../formats/frontmatter';
import type { LineConventions } from '../formats/line-conventions';
import { isOverBound } from '../formats/metadata-bounds';
import { cut, type Reading } from '../formats/metadata-reading-types';
import { fileAsSaved } from './token-count';

/**
 * The note on the row Metadata (YAML): which one, and its words (#912, the
 * words and the order approved by the owner on 2026-12-28). One note at a
 * time. No DOM and no reader here; `metadata-view.ts` draws what this answers.
 */
export interface Note {
  /** Shown whole at every width. */
  readonly words: string;
  /** The line of the block the words speak of, cut to `MAX_QUOTED`; `''` for none. */
  readonly line: string;
}

/** The characters of the line a note quotes. */
export const MAX_QUOTED = 160;

/** What a save would write around the block: the two properties that touch its lines. */
export interface SavedForm {
  readonly lineConventions: LineConventions;
  readonly byteOrderMark: boolean;
}

/** A note that quotes line `line`, counted from 1 in the block. An empty line is left out. */
function noteAt(raw: string, line: number, words: string): Note {
  const text = (raw.split('\n')[line - 1] ?? '').trim();
  return text === ''
    ? { words: `${words}.`, line: '' }
    : { words: `${words}:`, line: cut(text, MAX_QUOTED) };
}

/**
 * The line that will end the block at the next open, or `null`. **Decided by
 * `splitFrontmatter` over the text a save would write**, read back as an open
 * reads it, the byte order mark first, and by no rule of its own: the block
 * ends early where that answers a shorter one, on the line after it.
 */
export function endsEarlyAt(raw: string, form: SavedForm): number | null {
  const file = fileAsSaved({
    ...form,
    frontmatterRaw: raw,
    markdownBody: '',
    bodyLead: '',
    images: [],
    rootPath: '',
  });
  const read = splitFrontmatter(stripByteOrderMark(file)).raw;
  if (read === null || read === raw) return null;
  return read.split('\n').length + 1;
}

/**
 * The notes that need no reader, in their order: a line that ends the block
 * early comes first, since the fields under it leave the block, then a block
 * over the bound. `null` when the reader is to be asked.
 */
export function noteBeforeReading(raw: string, form: SavedForm): Note | null {
  const early = endsEarlyAt(raw, form);
  if (early !== null) {
    const words = `Line ${early} starts with --- and will end this block when the file is opened again`;
    return noteAt(raw, early, words);
  }
  if (isOverBound(raw))
    return { words: 'This block is too large to be shown as a table.', line: '' };
  return null;
}

/** The note a reading calls for, or `null` where it has rows to show or nothing to say. */
export function noteOfReading(raw: string, reading: Reading): Note | null {
  if (reading.is === 'unreadable') {
    return noteAt(
      raw,
      reading.line,
      `This block could not be read as YAML, near line ${reading.line}`,
    );
  }
  if (reading.is === 'not-keys') {
    return { words: 'This block is not a list of keys and values.', line: '' };
  }
  return null;
}

/** The reader could not be loaded, or threw. Words proposed on the pull request of #912. */
export const READER_FAILED: Note = {
  words: 'AgentEd could not show this block as a table. You can still edit it and save it.',
  line: '',
};
