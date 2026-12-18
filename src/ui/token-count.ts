import { applyByteOrderMark } from '../formats/byte-order-mark';
import { assembleMarkdown } from '../formats/frontmatter';
import { applyLineConventions } from '../formats/line-conventions';
import type { MarkdownDocument } from '../formats/types';

/**
 * The token count of the header: the file as AgentEd would save it now (#848,
 * owner decisions of 2026-12-16 and 2026-12-17, comments 7787401589,
 * 7788558330 and 7789450449 on the issue). This module holds the rules; `statusbar.ts` wires
 * them to the editor and the header.
 *
 * Counting the file runs the serializer, measured on #848 at 2 to 26 ms on
 * files under 25 KB and 112 ms on REQUIREMENTS.md, so it cannot run at every
 * keystroke. It runs:
 *
 *  - **at open, after the document is drawn**, unless the open itself took
 *    longer than `OPEN_BOUND_MS`: over 400 files of the census the first count
 *    cost 0.68 times the open at the median and 2.47 times at most;
 *  - **at a pause of `PAUSE_MS` in typing**, unless the file is large;
 *  - **at a save, from the text the save wrote**, with the time of the
 *    serializer taken from the save itself, so a save adds the tokenizer
 *    alone.
 *
 * In between, the figure is the last count moved by the quick count of #843,
 * the metadata block and the text shown (`movedFigure`).
 *
 * **A file is large** when its open took longer than `OPEN_BOUND_MS`, when a
 * paste or a drop into it took longer than the same bound, or when a count of
 * it took longer than `COUNT_BOUND_MS`. A large file is not counted at open or
 * at a pause; it stops being large when a count of it at a save takes no
 * longer than `COUNT_BOUND_MS`.
 */

/** The pause in typing after which the file is counted again. */
export const PAUSE_MS = 1000;

/** The longest a count may have taken for the next one to run at a pause. */
export const COUNT_BOUND_MS = 50;

/**
 * The longest an open, a paste or a drop may take for the file to be counted
 * after it (owner decision of 2026-12-17, comment 7789450449). Measured on
 * #848 over 400 files of the census: 4 are past it at full speed, and the
 * longest first count of the others is 95.6 ms, 273.7 ms with the CPU slowed
 * four times. A paste costs about what an open of the same text costs, so one
 * figure serves both.
 */
export const OPEN_BOUND_MS = 250;

/**
 * The text a save writes for `document`: the three steps `saveMarkdown`
 * (`src/formats/plain.ts`) takes, in its order. A row of `token-count.test.ts`
 * compares the two on LF, CRLF and a byte order mark, so they cannot drift
 * apart unseen.
 */
export function fileAsSaved(document: MarkdownDocument): string {
  return applyByteOrderMark(
    applyLineConventions(assembleMarkdown(document), document.lineConventions),
    document.byteOrderMark,
  );
}

/**
 * The quick count of #843 at one moment: `all` the tokens of the metadata
 * block then the text shown, `block` those of the block alone.
 */
export interface QuickCount {
  readonly all: number;
  readonly block: number;
}

/** The last count of the file, and the quick count it was taken beside. */
export interface Baseline {
  readonly exact: number;
  readonly quick: QuickCount;
}

/**
 * The last count moved by the quick count (#848, route D, owner decision of
 * 2026-12-17). Where the text shown has grown since the count, the growth is
 * added as it is; where it has shrunk, the text part of the count shrinks in
 * proportion, so a document emptied reads the block alone, and 0 with no
 * block. The block is counted apart because its quick count is exact.
 *
 * Measured on #848 over 38 files, against the file counted again: a typed
 * sentence 0 per cent off at the median, a pasted table 6.4, a link 2.7, a
 * long section deleted 2.0, a document emptied 0.
 */
export function movedFigure(base: Baseline, now: QuickCount): number {
  const textThen = base.quick.all - base.quick.block;
  const textNow = now.all - now.block;
  if (textNow >= textThen) return base.exact + (now.all - base.quick.all);
  if (textThen <= 0) return now.block;
  const exactText = base.exact - base.quick.block;
  return now.block + Math.round((exactText * textNow) / textThen);
}

/** What the header says of the figure; each state has its tooltip. */
export type FigureState = 'counted' | 'moved' | 'large-unsaved' | 'large-saved' | 'estimated';

/** The figure to show and the state to say. `null` is a count still to come. */
export interface Figure {
  readonly tokens: number | null;
  readonly state: FigureState;
}

/**
 * The words of each state (#848, approved word for word on 2026-12-17,
 * comment 7788558330). `tokens` is the figure as the header writes it.
 */
export function tooltipFor(state: FigureState, tokens: string, encoder: string): string {
  switch (state) {
    case 'counted':
      return `${tokens} tokens (${encoder}) in the file as it would be saved`;
    case 'moved':
      return `About ${tokens} tokens (${encoder}) in the file as it would be saved, counted again when you pause`;
    case 'large-unsaved':
      return `About ${tokens} tokens (${encoder}) in the metadata and the text shown. The whole file is counted when you save`;
    case 'large-saved':
      return `About ${tokens} tokens (${encoder}) in the file as it would be saved, counted again when you save`;
    case 'estimated':
      return `About ${tokens} tokens, estimated from the length of the text`;
  }
}

/**
 * The figure of one document between its arrival and the next: its last
 * count, whether it is large, and whether it changed since. No timer and no
 * DOM; `statusbar.ts` asks it.
 */
export class TokenFigure {
  private base: Baseline | null = null;
  private large = false;
  private changed = false;

  /** A document arrived; `openMs` is how long its open took, `null` when nothing was read. */
  arrive(openMs: number | null): void {
    this.base = null;
    this.changed = false;
    this.large = openMs !== null && openMs > OPEN_BOUND_MS;
  }

  /** The document changed: typed, pasted, undone, or its metadata block written. */
  edit(): void {
    this.changed = true;
  }

  /**
   * A paste or a drop took `ms` to reach the document. One past the bound of
   * an open makes the document large: the last count, taken before it, says
   * nothing of what it brought (#848, measure 4).
   */
  pasted(ms: number): void {
    if (ms > OPEN_BOUND_MS) this.large = true;
  }

  /** Whether a count may run now, at open or at a pause: never on a large file. */
  mayCount(): boolean {
    return !this.large;
  }

  /**
   * A count of the file: `exact` its tokens, `ms` what it took, `quick` the
   * quick count of the document it read. A count at a save clears a large
   * file whose count took less than the bound; a count at open or at a pause
   * never runs on one.
   */
  counted(exact: number, ms: number, quick: QuickCount, edited: boolean): void {
    this.base = { exact, quick };
    this.changed = edited;
    this.large = ms > COUNT_BOUND_MS;
  }

  /** The figure for `now`, the quick count of the document as it stands. */
  figure(now: QuickCount, encoderLoaded: boolean): Figure {
    if (!encoderLoaded) return { tokens: now.all, state: 'estimated' };
    if (this.base === null) {
      return this.large
        ? { tokens: now.all, state: 'large-unsaved' }
        : { tokens: null, state: 'counted' };
    }
    if (!this.changed) return { tokens: this.base.exact, state: 'counted' };
    return { tokens: movedFigure(this.base, now), state: this.large ? 'large-saved' : 'moved' };
  }
}
