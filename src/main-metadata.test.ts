/**
 * How the metadata block is read, in the whole application (#912): what a
 * person sees on the row Metadata (YAML) and under Read as, and what a save
 * writes. Layout, the scroll of the panel, the caret and the undo of the field
 * are not here: happy-dom has none of them, and the pull request says where
 * each was seen.
 */

import { undoDepth } from '@tiptap/pm/history';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { answer, byId, choose, click, isShown, press, question } from './test-support/person';
import { type StartedApp, settle, startApp, stopApp } from './test-support/started-app';
import { READER_FAILED } from './ui/metadata-note';
import { PAUSE_MS } from './ui/metadata-view';

const A = '/d/a.md';
const B = '/d/b.md';
const file = (block: string, body = '# Alpha\n\nline\n') => `---\n${block}\n---\n\n${body}`;

afterEach(async () => {
  vi.useRealTimers();
  await stopApp();
  vi.doUnmock('./formats/metadata-reading');
});

const open = (block: string) => startApp({ files: { [A]: file(block) }, launchFile: A });
const field = () => byId<HTMLTextAreaElement>('frontmatter-input');
const readAs = () => byId<HTMLDetailsElement>('metadata-read-as');
const isModified = () => isShown(byId('modified-indicator'));

/** The note as it is on the row: its words, then the line it quotes. */
function note(): string | null {
  if (!isShown(byId('metadata-note'))) return null;
  return `${byId('metadata-note-words').textContent} ${byId('metadata-note-line').textContent}`.trim();
}

/** `folded` or `open`, or `none` where the row Read as is not there. */
function table(): 'folded' | 'open' | 'none' {
  if (!isShown(readAs())) return 'none';
  return readAs().open ? 'open' : 'folded';
}

/** What stands under Read as: its rows, or the words where there are none. */
const under = () => {
  const rows = [...byId('metadata-table').querySelectorAll('tbody tr')];
  if (rows.length === 0) return byId('metadata-table').textContent;
  return rows.map((row) => [...row.children].map((cell) => cell.textContent).join(' | '));
};

const seen = () => ({ note: note(), table: table(), under: under() });

/** A key in the field, as the page is told of it. */
function key(text: string): void {
  field().focus();
  field().value = text;
  field().dispatchEvent(new Event('input', { bubbles: true }));
}

/** The text typed, and the field left. */
async function edit(text: string): Promise<void> {
  key(text);
  field().blur();
  await settle();
}

/** The row folded or opened by hand: the click, then what the browser does after it. */
async function toggleReadAs(): Promise<void> {
  const was = readAs().open;
  await click(readAs().querySelector('summary'));
  if (readAs().open === was) readAs().open = !was;
}

const NOT_READ = 'This block could not be read as YAML, near line';

/** Each kind of block, what the row says of it and what stands under Read as. */
const KINDS: ReadonlyArray<readonly [string, string, string | null, string[] | string]> = [
  ['a number', 'version: 1.10', null, ['version | number | 1.1']],
  ['a text', 'tags: docs', null, ['tags | text | docs']],
  ['a date', 'release: 2026-12-27', null, ['release | text | 2026-12-27']],
  ['a true/false', 'draft: true', null, ['draft | true/false | true']],
  ['a list', 'tags: [a, b]', null, ['tags | list | a, b']],
  ['an empty value', 'title:', null, ['title | empty | ']],
  ['a group', 'm:\n  a: 1', null, ['m | group of keys | ', 'a | number | 1']],
  ['a comment alone', '# note', null, 'Nothing in this block is read.'],
  ['a space lost', 'a: 1\ntitle:x\nb: 2', `${NOT_READ} 2: title:x`, ''],
  ['a semicolon', 'a: 1\ntitle; x\nb: 2', `${NOT_READ} 2: title; x`, ''],
  ['an open quote', 'a: 1\ntitle: "x\nb: 2', `${NOT_READ} 2: title: "x`, ''],
  ['a key written twice', 'a: 1\na: 2', `${NOT_READ} 2: a: 2`, ''],
  ['a list alone', '- a\n- b', 'This block is not a list of keys and values.', ''],
  ['a plain text', 'only words', 'This block is not a list of keys and values.', ''],
  [
    'a block over the bound',
    `a: ${'x'.repeat(16 * 1024)}`,
    'This block is too large to be shown as a table.',
    '',
  ],
  ['nothing but a space', ' ', null, ''],
];

describe('a file opened (#912)', () => {
  it.each(KINDS)('%s: the note or the folded table', async (_name, block, words, rows) => {
    await open(block);
    const none = words !== null || block.trim() === '';
    expect(seen()).toEqual({ note: words, table: none ? 'none' : 'folded', under: rows });
    expect(byId('metadata-status').textContent).toBe(words ?? '');
  });

  it.each(KINDS)('%s: nothing is modified, and a save writes the same bytes', async (_n, block) => {
    const app = await open(block);
    expect(isModified()).toBe(false);
    expect(undoDepth(app.editor.state)).toBe(0);
    await press('Ctrl+S');
    expect(app.process.text(A)).toBe(file(block));
    // Edited, then edited back: the mark goes, and the bytes are the same.
    await edit(`${block}!`);
    expect(isModified()).toBe(true);
    await edit(block);
    if (block.trim() !== '') expect(isModified()).toBe(false);
  });

  it('CRLF, a byte order mark and a block that cannot be read are saved with the same bytes', async () => {
    const text = `\uFEFF${file('a:1\nb: "x')}`.replace(/\n/g, '\r\n');
    const app = await startApp({ files: { [A]: text }, launchFile: A });
    expect(note()).toContain(NOT_READ);
    await press('Ctrl+S');
    expect(app.process.text(A)).toBe(text);
  });

  it('a document with no block has no note, no table and no panel', async () => {
    await startApp({ files: { [A]: '# Alpha\n' }, launchFile: A });
    expect(isShown(byId('frontmatter-panel'))).toBe(false);
    expect(seen()).toEqual({ note: null, table: 'none', under: '' });
  });
});

describe('a line of --- typed in the block (#912)', () => {
  const ENDS = 'will end this block when the file is opened again';

  it.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ])('is named with %s, saved as it was typed, and does what the note says', async (_n, eol) => {
    const app = await startApp({
      files: { [A]: file('a: 1').replace(/\n/g, eol), [B]: '# Beta\n' },
      launchFile: A,
    });
    await edit('a: 1\n---x\nb: 2');
    expect(note()).toBe(`Line 2 starts with --- and ${ENDS}: ---x`);
    expect(table()).toBe('none');
    await press('Ctrl+S');
    expect(app.process.text(A)).toBe(file('a: 1\n---x\nb: 2').replace(/\n/g, eol));
    app.process.openPicks.push(B, A);
    await press('Ctrl+O');
    await press('Ctrl+O');
    expect(field().value).toBe('a: 1');
  });

  it('comes before a block too large and before one that cannot be read', async () => {
    await open('a: 1');
    await edit(`a: 1\n---\nb: ${'x'.repeat(16 * 1024)}`);
    expect(note()).toBe(`Line 2 starts with --- and ${ENDS}: ---`);
    await edit('a:1\nb: 2\n---');
    expect(note()).toBe(`Line 3 starts with --- and ${ENDS}: ---`);
  });

  it('a block too large comes before one that cannot be read or is not keys', async () => {
    await open('a: 1');
    await edit(`- a:1\n"${'x'.repeat(16 * 1024)}`);
    expect(note()).toBe('This block is too large to be shown as a table.');
  });
});

describe('what opens and folds the table (#912)', () => {
  it('the first key opens it, by hand it is folded and left so, and another document folds it', async () => {
    const files = { [A]: file('a: 1'), [B]: file('b: 2') };
    const app = await startApp({ files, launchFile: A });
    expect(table()).toBe('folded');
    key('a: 12');
    expect(table()).toBe('open');
    await edit('a: 123');
    expect(seen()).toEqual({ note: null, table: 'open', under: ['a | number | 123'] });
    await toggleReadAs();
    await edit('a: 1234');
    expect(seen()).toEqual({ note: null, table: 'folded', under: ['a | number | 1234'] });
    await press('Ctrl+S');
    app.process.openPicks.push(B);
    await press('Ctrl+O');
    expect(seen()).toEqual({ note: null, table: 'folded', under: ['b | number | 2'] });
    key('b: 3');
    expect(table()).toBe('open');
    await edit('b: 2');
    app.process.openPicks.push(A);
    await press('Ctrl+O');
    expect(table()).toBe('folded');
  });

  it('it comes back open after a block that could not be read is put right', async () => {
    await open('a: 1');
    await edit('a:1');
    expect(table()).toBe('none');
    await edit('a: 1');
    expect(table()).toBe('open');
  });

  it.each([
    ['open', false],
    ['folded', true],
  ])('Reload from disk leaves it %s, and reads the new text', async (state, fold) => {
    const app = await open('a: 1');
    await edit('a: 2');
    if (fold) await toggleReadAs();
    app.process.put(A, file('fresh: yes'));
    await press('Ctrl+S');
    expect(question()?.title).toBe('File changed on disk');
    await answer('Reload');
    expect(seen()).toEqual({ note: null, table: state, under: ['fresh | text | yes'] });
    expect(isModified()).toBe(false);
    key('fresh: no');
    expect(table()).toBe(state);
  });

  it('New from Template shows the block of the template, folded', async () => {
    await open('a: 1');
    await edit('a: 1 ');
    await edit('a: 1');
    expect(table()).toBe('open');
    await choose('menu-new-from-template');
    await click(document.querySelector('[data-template="blank-frontmatter"] button'));
    expect(table()).toBe('folded');
    expect(note()).toBeNull();
    expect(under()).toContain('title | text | Untitled');
  });

  it('New leaves nothing of the block before', async () => {
    await open('a:1\nb: 2');
    expect(note()).toContain(NOT_READ);
    await choose('menu-new');
    expect(seen()).toEqual({ note: null, table: 'none', under: '' });
    expect(byId('metadata-status').textContent).toBe('');
  });

  it('Insert, Metadata leaves it folded until the first key', async () => {
    await startApp({ files: { [A]: '# Alpha\n' }, launchFile: A });
    await choose('menu-insert-metadata');
    await click(byId('menu-insert-metadata-agent'));
    expect(table()).toBe('folded');
    expect(under()).toEqual(['name | empty | ', 'description | empty | ']);
    key('name: x');
    expect(table()).toBe('open');
  });
});

describe('while the person types (#912)', () => {
  it('nothing changes, and the note comes after the pause', async () => {
    await open('a: 1');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const before = under();
    for (const text of ['a: 1\n', 'a: 1\nt', 'a: 1\nti', 'a: 1\nti:', 'a: 1\nti:x']) {
      key(text);
      await vi.advanceTimersByTimeAsync(PAUSE_MS - 1);
      expect(seen()).toEqual({ note: null, table: 'open', under: before });
    }
    await vi.advanceTimersByTimeAsync(1);
    vi.useRealTimers();
    await settle();
    expect(note()).toBe(`${NOT_READ} 2: ti:x`);
  });

  it('the note comes at once when the field is left', async () => {
    await open('a: 1');
    key('a:1\nb: 2');
    expect(note()).toBeNull();
    field().blur();
    await settle();
    expect(note()).toBe(`${NOT_READ} 1: a:1`);
  });

  it('a note that stands is told to a screen reader once', async () => {
    await open('a: 1');
    const status = byId('metadata-status');
    expect(status.getAttribute('role')).toBe('status');
    let writes = 0;
    const watch = new MutationObserver((changes) => {
      writes += changes.length;
    });
    watch.observe(status, { childList: true, characterData: true, subtree: true });
    await edit('a:1\nb: 2');
    await edit('a:1\nb: 23');
    await edit('a:1\nb: 234');
    expect(status.textContent).toBe(`${NOT_READ} 1: a:1`);
    watch.disconnect();
    expect(writes).toBe(1);
  });

  it('the text of the field is never set by a reading', async () => {
    await open('a: 1');
    const own = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
    key('a:1\nb: 2');
    const set = vi.fn();
    Object.defineProperty(field(), 'value', { configurable: true, get: own?.get, set });
    field().blur();
    await settle();
    expect(note()).toContain(NOT_READ);
    expect(set).not.toHaveBeenCalled();
    Reflect.deleteProperty(field(), 'value');
  });
});

describe('a reader that cannot be loaded (#912)', () => {
  it('the person is told, the field works and a save works', async () => {
    vi.doMock('./formats/metadata-reading', () => {
      throw new Error('no chunk');
    });
    const app: StartedApp = await open('a: 1');
    expect(seen()).toEqual({ note: READER_FAILED.words, table: 'none', under: '' });
    expect(app.takeErrors().join()).toContain('[metadata]');
    await edit('a: 2');
    expect(isModified()).toBe(true);
    await press('Ctrl+S');
    expect(app.process.text(A)).toBe(file('a: 2'));
    expect(isModified()).toBe(false);
    app.takeErrors();
  });
});

describe('Print (#912)', () => {
  it('opens the block and leaves the table and the note as they were', async () => {
    const app = await open('a: 1');
    const before = seen();
    await press('Ctrl+P');
    expect(app.print).toHaveBeenCalledTimes(1);
    expect(byId<HTMLDetailsElement>('frontmatter-panel').open).toBe(true);
    expect(seen()).toEqual(before);
    window.dispatchEvent(new Event('afterprint'));
    expect(byId<HTMLDetailsElement>('frontmatter-panel').open).toBe(false);
    expect(isModified()).toBe(false);
  });
});
