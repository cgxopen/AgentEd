import { marked } from 'marked';

/**
 * `marked` as AgentEd reads with it: the package, with the code spans of its
 * emphasis mask read as `marked` reads them from 18.1.1 (#870).
 *
 * ── What `marked` 15 does ──
 *
 * Before `marked` looks for emphasis in a paragraph it builds a masked copy
 * of the text, in `Lexer.inlineTokens`, and `emStrong` looks for a closing
 * delimiter only in that copy. Two rules of the shared rules object build it,
 * and in 15.0.12 both read code spans otherwise than CommonMark does:
 *
 * - `blockSkip` blanks code spans with the alternative a backtick, anything
 *   but a backtick, a backtick. It pairs backticks one by one, so a run of
 *   three left open, or a span holding a backtick, shifts the pairing: from
 *   there on the text between the real spans is blanked and every asterisk
 *   in it is hidden from `emStrong`, while the spans themselves are still
 *   read by `codespan`, which does pair runs of equal length. Measured on
 *   #870: in `REQUIREMENTS.md`, the line of R-C1 opened with 1 bold of 29.
 * - `anyPunctuation` turns a backslash and the punctuation after it into two
 *   plus signs, inside a code span too, so a span holding one backslash
 *   loses its closing backtick before `blockSkip` reads it.
 *
 * The bold so hidden was opened as text between asterisks and written back
 * with them escaped, so GitHub read the saved file otherwise than the file.
 *
 * ── What 18.4.2 does, and why its forms are not taken as they are ──
 *
 * 18.4.2 pairs runs of equal length in `blockSkip`, and builds the mask with
 * a third rule, `anyPunctuationOutsideCode`, which skips code spans and turns
 * the backticks inside one into plus signs, and with a mask function of its
 * own. Neither drops into 15. The mask loop of 15 replaces every match of
 * `anyPunctuation` with exactly two characters, so a rule that matched a
 * whole code span there would shorten the copy. And 15 uses
 * `anyPunctuation` a second time, with `replace(rule, '$1')`, to strip the
 * escapes of link destinations, link titles and fence languages.
 *
 * ── What is replaced here ──
 *
 * - `blockSkip` keeps the link and HTML alternatives of 15 and takes as its
 *   code alternative the code span of `anyPunctuationOutsideCode` of 18.4.2,
 *   behind the lookbehind of the `blockSkip` of 18.4.2. The span holds its
 *   inner backticks itself, since nothing has turned them into plus signs.
 * - `anyPunctuation` becomes `EscapeOutsideCode`: its `exec`, which the mask
 *   loop calls, runs the scan of 18.4.2 and answers only escapes outside
 *   code, each two characters long; its `replace` is the expression of 15.
 *
 * Both are replaced on the four flavour objects `marked.Lexer.rules.inline`
 * returns (normal, gfm, breaks, pedantic). Measured on 15.0.12: the four hold
 * the same two expressions, none of them is frozen, and every `Lexer` hands
 * its tokenizer the object of its flavour when it is made.
 *
 * ── Why every caller reads through it ──
 *
 * This module is what an `import ... from 'marked'` anywhere under `src`
 * resolves to: the `marked-through-the-repair` plugin of `vite.config.ts`
 * sends every such import here, this module alone reaching the package. So
 * the rules are replaced before any module that can lex has run, in the
 * build and in the suite alike, whatever the order of loading.
 */

/** The sources of the two rules in `marked` 15.0.12, which this replaces. */
export const MARKED_15_BLOCK_SKIP =
  '\\[[^[\\]]*?\\]\\((?:\\\\.|[^\\\\\\(\\)]|\\((?:\\\\.|[^\\\\\\(\\)])*\\))*\\)|`[^`]*?`|<[^<>]*?>';
export const MARKED_15_ANY_PUNCTUATION = '\\\\([\\p{P}\\p{S}])';

/** The link alternative of 15, kept: only the code alternative changes. */
const LINK_15 = '\\[[^[\\]]*?\\]\\((?:\\\\.|[^\\\\\\(\\)]|\\((?:\\\\.|[^\\\\\\(\\)])*\\))*\\)';
/** A code span as 18.4.2 reads it: an opening run, the text, a run as long. */
const CODE_SPAN = '(?<!`)(`+)(?:[^`]|[^`][\\s\\S]*?[^`])\\1(?!`)';
const HTML_15 = '<[^<>]*?>';

/** The scan of `anyPunctuationOutsideCode` in 18.4.2: a code span, a run, an escape. */
const OUTSIDE_CODE = /(`+)(?:[^`]|[^`][\s\S]*?[^`])\1(?!`)|`+|\\([\p{P}\p{S}])/gu;

/**
 * `anyPunctuation` whose `exec` skips code spans and backtick runs, and whose
 * `replace` is that of 15. Every match it answers is an escape, two
 * characters, the length the mask loop of 15 writes back.
 */
class EscapeOutsideCode extends RegExp {
  private readonly plain = new RegExp(MARKED_15_ANY_PUNCTUATION, 'gu');

  override exec(text: string): RegExpExecArray | null {
    OUTSIDE_CODE.lastIndex = this.lastIndex;
    // Each match is at least one character long, so each turn moves the scan
    // forward and the loop ends within the length of `text`.
    for (let found = OUTSIDE_CODE.exec(text); found; found = OUTSIDE_CODE.exec(text)) {
      if (found[2] !== undefined) {
        this.lastIndex = OUTSIDE_CODE.lastIndex;
        return found;
      }
    }
    this.lastIndex = 0;
    return null;
  }

  override [Symbol.replace](text: string, replacement: unknown): string {
    return this.plain[Symbol.replace](text, replacement as string);
  }
}

export type CodeSpanMaskState = 'applied' | 'shape-changed';

/**
 * Give the two rules the reading of 18.4.2 on every flavour, when they still
 * have the shape of 15. When they do not, nothing is replaced and the answer
 * says so.
 */
function repairCodeSpanMask(): CodeSpanMaskState {
  const flavours = Object.values(marked.Lexer.rules.inline) as Array<Record<string, unknown>>;
  const shapeOf15 = flavours.every((rules) => {
    const skip = rules.blockSkip;
    const escapes = rules.anyPunctuation;
    return (
      skip instanceof RegExp &&
      skip.source === MARKED_15_BLOCK_SKIP &&
      skip.flags === 'g' &&
      escapes instanceof RegExp &&
      escapes.source === MARKED_15_ANY_PUNCTUATION &&
      escapes.flags === 'gu'
    );
  });
  if (!shapeOf15) return 'shape-changed';
  const blockSkip = new RegExp(`${LINK_15}|${CODE_SPAN}|${HTML_15}`, 'g');
  const anyPunctuation = new EscapeOutsideCode(MARKED_15_ANY_PUNCTUATION, 'gu');
  for (const rules of flavours) {
    rules.blockSkip = blockSkip;
    rules.anyPunctuation = anyPunctuation;
  }
  return 'applied';
}

export const codeSpanMaskState: CodeSpanMaskState = repairCodeSpanMask();

/** Whether `rules` holds the two rules this module made (#870). */
export function holdsTheRepair(rules: Record<string, unknown>): boolean {
  return (
    rules.anyPunctuation instanceof EscapeOutsideCode &&
    rules.blockSkip instanceof RegExp &&
    rules.blockSkip.source === `${LINK_15}|${CODE_SPAN}|${HTML_15}`
  );
}

export * from 'marked';
