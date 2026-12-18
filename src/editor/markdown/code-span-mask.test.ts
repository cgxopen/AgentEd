import { describe, expect, it } from 'vitest';
import {
  codeSpanMaskState,
  holdsTheRepair,
  MARKED_15_ANY_PUNCTUATION,
  MARKED_15_BLOCK_SKIP,
  marked,
} from './code-span-mask';
import { markdownToHtml } from './parse';

const flavours = () =>
  Object.entries(marked.Lexer.rules.inline) as Array<[string, Record<string, unknown>]>;

// What `code-span-mask.ts` leans on in `marked` 15, each test red when
// `marked` no longer holds it in that shape (#870).
describe('marked still holds the rules the code-span mask replaces (#870)', () => {
  it('found both rules in the shape of 15', () => {
    expect(codeSpanMaskState).toBe('applied');
    expect(MARKED_15_BLOCK_SKIP).toContain('`[^`]*?`');
    expect(MARKED_15_ANY_PUNCTUATION).toBe('\\\\([\\p{P}\\p{S}])');
  });

  it('builds the mask with exec over the two rules, escapes first, two plus signs each', () => {
    const source = marked.Lexer.prototype.inlineTokens.toString();
    const escapes = source.indexOf('rules.inline.anyPunctuation.exec(maskedSrc)');
    const skips = source.indexOf('rules.inline.blockSkip.exec(maskedSrc)');
    expect(escapes).toBeGreaterThan(-1);
    expect(skips).toBeGreaterThan(escapes);
    expect(source).toContain('"++"');
  });

  it('uses the escape rule elsewhere only to strip escapes with replace', () => {
    const tokenizer = Object.getOwnPropertyNames(marked.Tokenizer.prototype)
      .map((name) =>
        String((marked.Tokenizer.prototype as unknown as Record<string, unknown>)[name]),
      )
      .join('\n');
    const uses = tokenizer.match(/rules\.inline\.anyPunctuation/g) ?? [];
    const replaces =
      tokenizer.match(/\.replace\(this\.rules\.inline\.anyPunctuation, "\$1"\)/g) ?? [];
    expect(uses.length).toBeGreaterThan(0);
    expect(replaces.length).toBe(uses.length);
  });
});

// Red when the repair did not run, whatever the rows of the family say.
describe('the repair ran (#870)', () => {
  it('on all four flavours, normal, gfm, breaks and pedantic', () => {
    expect(flavours().map(([name]) => name)).toEqual(['normal', 'gfm', 'breaks', 'pedantic']);
    for (const [name, rules] of flavours())
      expect([name, holdsTheRepair(rules)]).toEqual([name, true]);
  });
});

describe('a code span no longer hides the emphasis after it (#870)', () => {
  const rows: Array<[string, string, string]> = [
    ['a run of three left open', '```**d**`', '<strong>'],
    ['a code span holding one backslash', '`\\`**d**`', '<strong>'],
    ['a span of two holding one backtick', '`` ` `` **d** `e`', '<strong>'],
    ['a span of four holding three', '```` ``` ```` **d** `e`', '<strong>'],
    ['italic after a run of three', '```*d*`', '<em'],
  ];
  it.each(rows)('%s', (_name, text, tag) => {
    expect(markdownToHtml(text)).toContain(tag);
  });

  it('keeps stripping the escapes of a link and of a fence language', () => {
    expect(markdownToHtml('[a](b\\)c)')).toContain('href="b)c"');
    expect(markdownToHtml('[a](b\\_c)')).toContain('href="b_c"');
    expect(markdownToHtml('```js\\_x\n```')).toContain('language-js_x');
  });
});
