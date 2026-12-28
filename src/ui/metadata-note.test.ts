import { describe, expect, it } from 'vitest';
import { DEFAULT_LINE_CONVENTIONS, detectLineConventions } from '../formats/line-conventions';
import { MAX_BLOCK_BYTES } from '../formats/metadata-bounds';
import { parseMarkdown } from '../formats/plain';
import {
  endsEarlyAt,
  MAX_QUOTED,
  noteBeforeReading,
  noteOfReading,
  type SavedForm,
} from './metadata-note';
import { fileAsSaved } from './token-count';

const LF: SavedForm = { lineConventions: DEFAULT_LINE_CONVENTIONS, byteOrderMark: false };
const CRLF: SavedForm = {
  lineConventions: detectLineConventions('a\r\nb\r\n'),
  byteOrderMark: false,
};
const FORMS: ReadonlyArray<readonly [string, SavedForm]> = [
  ['LF', LF],
  ['CRLF', CRLF],
  ['a byte order mark', { ...LF, byteOrderMark: true }],
  ['CRLF and a byte order mark', { ...CRLF, byteOrderMark: true }],
];

/** The block the next open answers, through the whole route of an open. */
function nextOpen(raw: string, form: SavedForm): string | null {
  const text = fileAsSaved({
    ...form,
    frontmatterRaw: raw,
    markdownBody: 'The text.',
    bodyLead: '\n',
    images: [],
    rootPath: '/d/a.md',
  });
  return parseMarkdown(text, '/d/a.md').document.frontmatterRaw;
}

describe.each(FORMS)('the line that ends the block early, with %s (#912)', (_name, form) => {
  it.each([
    ['---', 'a: 1\n---\nb: 2', 2],
    ['----', 'a: 1\n----\nb: 2', 2],
    ['---x', 'a: 1\nb: 2\n---x\nc: 3', 3],
    ['the last line', 'a: 1\n---', 2],
    ['the second line under a blank one', '\n---\na: 1', 2],
    ['the first of two', 'a: 1\n---\nb: 2\n---', 2],
    ['the second line under a first of ---', '---\n---\na: 1', 2],
  ])('%s ends it, and the next open agrees', (_line, raw, at) => {
    expect(endsEarlyAt(raw, form)).toBe(at);
    expect(nextOpen(raw, form)).toBe(
      raw
        .split('\n')
        .slice(0, at - 1)
        .join('\n'),
    );
  });

  it.each([
    ['the first line of the block', '---\na: 1'],
    ['---x on the first line', '---x\na: 1'],
    ['an indented one', 'a: |\n  ---\nb: 2'],
    ['two hyphens', 'a: 1\n--\nb: 2'],
    ['one inside a line', 'a: 1 ---'],
    ['none', 'a: 1\nb: 2'],
    ['a blank line at the end', 'a: 1\n'],
  ])('%s does not, and the next open agrees', (_line, raw) => {
    expect(endsEarlyAt(raw, form)).toBeNull();
    expect(nextOpen(raw, form)).toBe(raw);
  });
});

describe('the words of the notes (#912)', () => {
  it('a line that ends the block early', () => {
    expect(noteBeforeReading('a: 1\nb: 2\n---x', LF)).toEqual({
      words: 'Line 3 starts with --- and will end this block when the file is opened again:',
      line: '---x',
    });
  });

  it('a block over the bound', () => {
    const words = 'This block is too large to be shown as a table.';
    expect(noteBeforeReading('x'.repeat(MAX_BLOCK_BYTES), LF)).toBeNull();
    expect(noteBeforeReading('x'.repeat(MAX_BLOCK_BYTES + 1), LF)).toEqual({ words, line: '' });
  });

  it('a line that ends the block comes before the bound', () => {
    const raw = `a: 1\n---\n${'x'.repeat(MAX_BLOCK_BYTES)}`;
    expect(noteBeforeReading(raw, LF)?.words).toMatch(/^Line 2 starts with ---/);
  });

  it('a block that cannot be read, with its line and without an empty one', () => {
    expect(noteOfReading('a: 1\n  b:2  ', { is: 'unreadable', line: 2 })).toEqual({
      words: 'This block could not be read as YAML, near line 2:',
      line: 'b:2',
    });
    expect(noteOfReading('a: 1\n\nb', { is: 'unreadable', line: 2 })).toEqual({
      words: 'This block could not be read as YAML, near line 2.',
      line: '',
    });
  });

  it('a block that is not keys and values, and none for a table or for nothing', () => {
    expect(noteOfReading('- a', { is: 'not-keys' })?.words).toBe(
      'This block is not a list of keys and values.',
    );
    expect(noteOfReading('a: 1', { is: 'table', rows: [], more: false })).toBeNull();
    expect(noteOfReading('# a', { is: 'nothing' })).toBeNull();
  });

  it('only the quoted line is cut', () => {
    const note = noteOfReading('x'.repeat(MAX_QUOTED + 1), { is: 'unreadable', line: 1 });
    expect(note?.line).toBe(`${'x'.repeat(MAX_QUOTED)}…`);
  });
});
