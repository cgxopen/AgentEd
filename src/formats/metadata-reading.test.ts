import { afterEach, describe, expect, it, vi } from 'vitest';
import { Alias, Document, Pair, Scalar, YAMLMap, YAMLSeq } from 'yaml';
import {
  isOverBound,
  MAX_BLOCK_BYTES,
  MAX_ITEMS,
  MAX_KEY,
  MAX_LEVELS,
  MAX_NESTING,
  MAX_ROWS,
  MAX_VALUE,
} from './metadata-bounds';
import { readMetadata } from './metadata-reading';
import { cut, type Reading } from './metadata-reading-types';

/** The rows as one text each, indented by their level; the reading itself where there is no table. */
function rowsOf(raw: string): string[] | Reading {
  const reading = readMetadata(raw);
  if (reading.is !== 'table') return reading;
  return reading.rows.map((r) => `${'  '.repeat(r.level)}${r.key} | ${r.kind} | ${r.value}`);
}

function table(raw: string): Extract<Reading, { is: 'table' }> {
  const reading = readMetadata(raw);
  if (reading.is !== 'table') throw new Error(`no table: ${reading.is}`);
  return reading;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the kinds and the values (#912)', () => {
  it.each([
    ['version: 1.10', 'version | number | 1.1'],
    ['tags: docs', 'tags | text | docs'],
    ['release: 2026-12-27', 'release | text | 2026-12-27'],
    ['published: no', 'published | text | no'],
    ['draft: true', 'draft | true/false | true'],
    ['zip: 007', 'zip | number | 7'],
    ['id: 9007199254740993', 'id | number | 9007199254740993'],
    ['title:', 'title | empty | '],
    ['title: ~', 'title | empty | '],
    ['title: ""', 'title | text | '],
    ['title: "1.10"', 'title | text | 1.10'],
    ['tags: [a, "b, c", 3, ""]', 'tags | list | a, "b, c", 3, ""'],
    ['tags: []', 'tags | list | '],
    ['meta: {}', 'meta | group of keys | '],
    ['text: |\n  one\n  two', 'text | text | one\ntwo\n'],
    ['text: >\n  one\n  two', 'text | text | one two\n'],
    ['a: !odd 1', 'a | text | 1'],
    ['? [a]\n: 1', '(a group or a list) | number | 1'],
  ])('%j is %j', (raw, row) => {
    expect(rowsOf(raw)).toEqual([row]);
  });

  it('a group has a row of its own and its keys under it; a list of groups is numbered', () => {
    expect(rowsOf('meta:\n  a: 1\nsteps:\n  - name: x\n    run: y\n  - z\n')).toEqual([
      'meta | group of keys | ',
      '  a | number | 1',
      'steps | list | ',
      '  1 | group of keys | ',
      '    name | text | x',
      '    run | text | y',
      '  2 | text | z',
    ]);
  });

  it('an alias is shown as what it names', () => {
    expect(rowsOf('a: &x one\nb: *x\nc: [*x, two]')).toEqual([
      'a | text | one',
      'b | text | one',
      'c | list | one, two',
    ]);
  });

  it('the last line is read with its line ending, which the block comes without', () => {
    // Kept, `|+`, a final blank line is part of the value only when it ends.
    expect(rowsOf('text: |+\n  one\n')).toEqual(['text | text | one\n\n']);
    expect(rowsOf('text: |\n  one')).toEqual(['text | text | one\n']);
  });

  it('a slip read without an error shows the odd key', () => {
    expect(rowsOf('title: x\ndescription;y: z')).toEqual([
      'title | text | x',
      'description;y | text | z',
    ]);
  });
});

describe('what has no table (#912)', () => {
  it.each(['# a comment', '# one\n# two', '{}'])('%j: nothing in it is read', (raw) => {
    expect(readMetadata(raw)).toEqual({ is: 'nothing' });
  });

  it.each(['- a\n- b', 'plain text', '~', '42', '"quoted"', '[a, b]'])(
    '%j is not keys and values',
    (raw) => {
      expect(readMetadata(raw)).toEqual({ is: 'not-keys' });
    },
  );

  it.each([
    ['a space lost', 'name: a\ntitle:x\nlast: 1', 2],
    ['a semicolon for a colon', 'name: a\ntitle; x\nlast: 1', 2],
    ['a double quote left open', 'name: a\ntitle: "x\nlast: 1\nmore: 2', 2],
    ['a single quote left open', "name: a\ntitle: 'x\nlast: 1", 2],
    ['a quote left open in a key', 'name: a\n"title: x\nlast: 1', 2],
    ['a quote left open after one that closes', 'a: "x"\nb: "y\nc: 1', 2],
    ['a key written twice', 'a: 1\nb: 2\na: 3', 3],
    ['a colon in a plain value', 'a: 1\nb: use when: asked', 2],
    ['an alias that names nothing', 'a: 1\nb: *gone', 2],
    ['an alias written before its anchor', 'a: *x\nb: &x 1', 1],
    ['a second document under a line of dots', 'a: 1\n...\nb: 2', 3],
  ])('%s is named by its line', (_name, raw, line) => {
    expect(readMetadata(raw)).toEqual({ is: 'unreadable', line });
  });

  it('a line of dots over the first key hides no key in silence', () => {
    expect(readMetadata('...\na: 1')).toMatchObject({ is: 'unreadable' });
  });
});

describe('the bounds (#912)', () => {
  it('are the ones the owner accepted, and the one of the nesting', () => {
    expect([MAX_BLOCK_BYTES, MAX_ROWS, MAX_VALUE, MAX_KEY, MAX_ITEMS, MAX_LEVELS]).toEqual([
      16384, 200, 500, 100, 50, 5,
    ]);
    expect(MAX_NESTING).toBe(64);
  });

  it('a block is measured in bytes of UTF-8', () => {
    expect(isOverBound('a'.repeat(MAX_BLOCK_BYTES))).toBe(false);
    expect(isOverBound('a'.repeat(MAX_BLOCK_BYTES + 1))).toBe(true);
    // Two bytes each: half as many characters fill it.
    expect(isOverBound('ș'.repeat(MAX_BLOCK_BYTES / 2))).toBe(false);
    expect(isOverBound('ș'.repeat(MAX_BLOCK_BYTES / 2 + 1))).toBe(true);
  });

  it('the reader refuses a block over the bound, whoever asks', () => {
    expect(() => readMetadata(`a: ${'x'.repeat(MAX_BLOCK_BYTES)}`)).toThrow(RangeError);
  });

  it('the table stops at its rows, and says there are more', () => {
    const keys = (n: number) => Array.from({ length: n }, (_, i) => `k${i}: 1`).join('\n');
    expect(table(keys(200))).toMatchObject({ more: false });
    const over = table(keys(201));
    expect(over.rows).toHaveLength(200);
    expect(over.more).toBe(true);
  });

  it('a value, a key and the items of a row are cut', () => {
    const [value] = table(`a: ${'x'.repeat(MAX_VALUE + 1)}`).rows;
    expect(value.value).toBe(`${'x'.repeat(MAX_VALUE)}…`);
    const [key] = table(`${'k'.repeat(MAX_KEY + 1)}: 1`).rows;
    expect(key.key).toBe(`${'k'.repeat(MAX_KEY)}…`);
    const [list] = table(
      `a: [${Array(MAX_ITEMS + 2)
        .fill('1')
        .join(', ')}]`,
    ).rows;
    expect(list.value).toBe(`${Array(MAX_ITEMS).fill('1').join(', ')} and 2 more`);
  });

  it('a cut never leaves half of a character', () => {
    expect(cut('ab😀c', 3)).toBe('ab…');
    expect(cut('ab😀c', 4)).toBe('ab😀…');
  });

  it('a group past the last level is counted and not opened', () => {
    expect(rowsOf('a: {b: {c: {d: {e: {f: 1, g: 2}}}}}')).toEqual([
      'a | group of keys | ',
      '  b | group of keys | ',
      '    c | group of keys | ',
      '      d | group of keys | ',
      '        e | group of keys | 2 not shown',
    ]);
  });

  it.each([
    ['itself, in a list', 'a: &x [*x]'],
    ['the group that holds it', 'a: &x\n  b: *x'],
    ['a group two levels up', 'a: &x\n  b:\n    c: [1, *x]'],
    ['the block', '&x\na: *x\nb: *x'],
  ])('an alias that points at %s ends', (_name, raw) => {
    const { rows } = table(raw);
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.length).toBeLessThanOrEqual(MAX_ROWS);
    expect(Math.max(...rows.map((r) => r.level))).toBeLessThan(MAX_LEVELS);
  });

  it('aliases of aliases end at the rows', () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const raw = names.map((name, i) => {
      const inner = i === 0 ? '{k: 1}' : `*${names[i - 1]}`;
      return `${name}: &${name} [${Array(9).fill(inner).join(', ')}]`;
    });
    expect(table(raw.join('\n'))).toMatchObject({ more: true });
  });
});

/**
 * The part of `yaml` that builds the tree is recursive, and a block that
 * reached the end of the stack ended the process of Node on #912 rather than
 * throw. So these rows ask that such a block never reaches it.
 */
describe('a block nested past the bound (#912)', () => {
  const nested = (depth: number) => `a: ${'['.repeat(depth - 1)}${']'.repeat(depth - 1)}`;

  it('is read up to the bound and not past it', () => {
    expect(readMetadata(nested(MAX_NESTING))).toMatchObject({ is: 'table' });
    expect(readMetadata(`b: 1\n${nested(MAX_NESTING + 2)}`)).toEqual({ is: 'unreadable', line: 2 });
  });

  it.each(['- ', '? ', '[', '{a: ', '? - ', '- ? ', '[?', '{?'])(
    '%j as many times as 16 KB holds is not composed',
    (piece) => {
      const raw = piece.repeat(Math.floor(MAX_BLOCK_BYTES / piece.length));
      expect(readMetadata(raw)).toMatchObject({ is: 'unreadable' });
    },
  );
});

describe('the slow way out of the parser (#912)', () => {
  const SOURCES = import.meta.glob('../**/*.ts', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>;
  const shipped = Object.entries(SOURCES).filter(([path]) => !path.endsWith('.test.ts'));
  /** The code without its comments, which name what is not called. */
  const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

  it('one module alone imports yaml', () => {
    expect(shipped.length).toBeGreaterThan(100);
    const importers = shipped
      .filter(([, source]) =>
        /(?:from|import)\s*\(?\s*['"]yaml(?:\/[^'"]*)?['"]/.test(code(source)),
      )
      .map(([path]) => path);
    expect(importers).toEqual(['./metadata-reading.ts']);
  });

  it('that module takes nothing that calls toJS, and names neither it nor what calls it', () => {
    const source = code(SOURCES['./metadata-reading.ts']);
    const names = /import \{([^}]*)\} from 'yaml'/.exec(source)?.[1] ?? '';
    const taken = names
      .split(',')
      .map((name) => name.trim())
      .filter((name) => name !== '' && !name.startsWith('type '));
    expect(taken.sort()).toEqual(
      ['Composer', 'LineCounter', 'Parser', 'isAlias', 'isMap', 'isScalar', 'isSeq'].sort(),
    );
    expect(source).not.toMatch(/toJS|toJSON|JSON\s*\.|structuredClone/);
  });

  it('no block tried reaches toJS or toJSON of any node', () => {
    const called: string[] = [];
    for (const one of [Document, Alias, Scalar, Pair, YAMLMap, YAMLSeq]) {
      for (const name of ['toJS', 'toJSON'] as const) {
        const proto = one.prototype as unknown as Record<string, () => unknown>;
        if (typeof proto[name] !== 'function') continue;
        vi.spyOn(proto, name).mockImplementation(() => {
          called.push(`${one.name}.${name}`);
          return null;
        });
      }
    }
    for (const raw of ['a: &x {b: [1, *x]}', '? {a: 1}\n: 2', '? [a]\n: 1', '- a', 'a: "', '? '])
      readMetadata(raw);
    expect(called).toEqual([]);
  });

  it('a question mark and a space 1000 times is answered at once', () => {
    const started = performance.now();
    readMetadata('? '.repeat(1000));
    // The same block under the bound of nesting, wide instead of deep.
    readMetadata(`${'? '.repeat(MAX_NESTING - 2)}\n`.repeat(100));
    // toJS held it for 257 s on #912; a slow runner is far under this.
    expect(performance.now() - started).toBeLessThan(3000);
  });
});
