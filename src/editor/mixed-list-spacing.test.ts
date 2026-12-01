/**
 * #817 and #819 — a list that mixes plain items and task items is held as one
 * list per run of a kind. Each run keeps the spacing of its own items (#817)
 * and the marker of the list, and the first run keeps its place under the
 * block above, or the count of blank lines between them (#819).
 *
 * Until #817 the split carried no spacing: a blank line between two items of a
 * run was lost at the first save with no edit, and the file held from the
 * second. Until #819 it carried neither the marker nor the place. Every row
 * that opens a file and saves it with no edit saves it three times through the
 * save path of the round-trip guard, and every save is asserted byte for byte.
 */
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection } from '@tiptap/pm/state';
import { afterEach, describe, expect, it } from 'vitest';
import { buildDocument } from '../app/editor-document';
import { AppState } from '../app/state';
import { loadMarkdown, saveMarkdown } from '../formats/plain';
import type { FileEntry, FileSnapshot, PlatformIO } from '../platform/types';
import { ADJACENT_ATTRIBUTE } from './markdown/adjacency';
import { LIST_MARKER_ATTRIBUTE } from './markdown/list-marker';
import { LIST_SPACING_ATTRIBUTE } from './markdown/list-spacing';
import { markdownToHtml } from './markdown/parse';
import { markTaskLists } from './markdown/task-list';
import { cleanPastedHtml } from './paste';
import { createEditor, type EditorInstance } from './setup';

const DOCUMENT_PATH = '/doc/notes.md';

let instance: EditorInstance | null = null;

afterEach(() => {
  instance?.destroy();
  instance = null;
  document.body.innerHTML = '';
});

function diskIO(disk: Map<string, string>): PlatformIO {
  return {
    canWriteCompanions: async () => true,
    openFile: async () => null,
    pickFile: async () => null,
    readText: async (path: string) => {
      const text = disk.get(path);
      if (text === undefined) throw new Error(`no such file: ${path}`);
      return text;
    },
    saveFile: async (path: string, content: string) => {
      disk.set(path, content);
    },
    readSnapshot: async (path: string): Promise<FileSnapshot> => {
      const text = disk.get(path);
      return text === undefined ? { kind: 'absent' } : { kind: 'file', text };
    },
    pickSavePath: async () => null,
    installCloseGuard: async () => {},
    readBinary: async () => new Uint8Array(),
    writeBinary: async () => {},
    entryPresence: async () => 'absent' as const,
    listDir: async (): Promise<FileEntry[]> => [],
    mkdir: async () => {},
    openWithSystem: async () => {},
  };
}

/** Open the file, edit it with `edit` if given, save it: what is written, and the document. */
async function openAndSave(
  text: string,
  edit: (opened: EditorInstance) => void = () => {},
): Promise<{ written: string; content: unknown }> {
  const io = diskIO(new Map([[DOCUMENT_PATH, text]]));
  const loaded = await loadMarkdown(DOCUMENT_PATH, io);
  instance?.destroy();
  const host = document.createElement('div');
  document.body.appendChild(host);
  instance = createEditor(host);
  instance.setMarkdown(loaded.document.markdownBody);
  edit(instance);
  const state = new AppState();
  state.filePath = DOCUMENT_PATH;
  state.frontmatter = loaded.document.frontmatterRaw;
  state.lineConventions = loaded.document.lineConventions;
  const result = await saveMarkdown(buildDocument(state, instance.getMarkdown), io);
  return { written: result.writtenText, content: instance.editor.getJSON() };
}

async function threeSaves(source: string): Promise<string[]> {
  const saves: string[] = [];
  for (let i = 0; i < 3; i += 1) saves.push((await openAndSave(saves[i - 1] ?? source)).written);
  return saves;
}

describe('a run of a mixed list keeps the blank lines between its own items (#817)', () => {
  it.each([
    ['bullets a blank line apart, a task under them', '- a\n\n- b\n- [ ] c\n'],
    ['the same with no line end at the end of the file', '- a\n\n- b\n- [ ] c'],
    ['the same with CRLF', '- a\r\n\r\n- b\r\n- [ ] c\r\n'],
    ['the same with an empty second bullet', '- a\n\n-\n- [ ] c\n'],
    ['a task above loose bullets', '- [ ] a\n- b\n\n- c\n'],
    ['loose tasks under a bullet', '- a\n- [ ] b\n\n- [ ] c\n'],
    ['loose tasks above a bullet', '- [ ] a\n\n- [ ] b\n- c\n'],
    ['both runs loose', '- a\n\n- b\n- [ ] c\n\n- [ ] d\n'],
    ['in a quote', '> - a\n>\n> - b\n> - [ ] c\n'],
    [
      'loose tasks between two bullets, the one run that is loose',
      '- a\n- [ ] b\n\n- [ ] c\n- d\n',
    ],
    ['loose bullets over two tight tasks, which stay tight', '- a\n\n- b\n- [ ] c\n- [ ] d\n'],
  ])('%s: byte for byte on three saves', async (_label, source) => {
    expect(await threeSaves(source)).toEqual([source, source, source]);
  });

  it('a blank line inside an item is not one between two items', async () => {
    const source = '- a\n\n  second\n- b\n- [ ] c\n';
    expect(await threeSaves(source)).toEqual([source, source, source]);
  });

  // Byte for byte before #817 too: each is two lists in the file, or one list
  // of one kind, so nothing is split.
  it.each([
    ['a numbered list', '1. a\n\n2. b\n- [ ] c\n'],
    ['a task with another marker', '- a\n\n- b\n* [ ] c\n'],
    ['a task nested in the last item', '- a\n\n- b\n  - [ ] c\n'],
  ])('%s is byte for byte, as before', async (_label, source) => {
    expect(await threeSaves(source)).toEqual([source, source, source]);
  });
});

describe('what a mixed list still does not keep', () => {
  it.each([
    // R-C2: the blank line between two lists of different kinds.
    ['a blank line only where the kind changes', '- a\n- b\n\n- [ ] c\n', '- a\n- b\n- [ ] c\n'],
    [
      'a blank line there and one inside a run, which is kept',
      '- a\n\n- b\n\n- [ ] c\n',
      '- a\n\n- b\n- [ ] c\n',
    ],
    // R-C2: the spacing is one for the whole of a list (#573), here of a run.
    [
      'a blank line at one gap of a longer run, written at every gap of it',
      '- a\n\n- b\n- c\n- [ ] d\n',
      '- a\n\n- b\n\n- c\n- [ ] d\n',
    ],
    // A line was added under a run of empty bullets before #817 too.
    ['two empty bullets a blank line apart', '-\n\n-\n- [ ] c\n', '-\n\n-\n\n- [ ] c\n'],
    ['two empty bullets with none between', '-\n-\n- [ ] c\n', '-\n-\n\n- [ ] c\n'],
  ])('%s: changes at the first save and holds', async (_label, source, written) => {
    expect(await threeSaves(source)).toEqual([written, written, written]);
  });
});

describe('every run of a mixed list keeps the marker of the list (#819)', () => {
  it.each([
    ['the marker, an asterisk', '* a\n* [ ] b\n'],
    ['the marker, a plus sign', '+ a\n+ [ ] b\n'],
    ['the marker of three runs', '* [ ] a\n* b\n* [ ] c\n'],
    ['the marker in a task item, a bullet first', '- [ ] x\n  * a\n  * [ ] c\n'],
    ['the marker in a task item, a task first', '- [ ] x\n  * [ ] a\n  * c\n'],
  ])('%s: byte for byte on three saves', async (_label, source) => {
    expect(await threeSaves(source)).toEqual([source, source, source]);
  });

  // The byte it loses is the blank line where the kind changes (R-C2).
  it('a plus list under a loose list keeps its marker and holds from the first save', async () => {
    const written = '- a\n\n- b\n+ [ ] c\n+ d\n';
    expect(await threeSaves('- a\n\n- b\n\n+ [ ] c\n+ d\n')).toEqual([written, written, written]);
  });

  // Each became one list with its neighbour: the first at the second save,
  // and the other two at the first save, after which the file held.
  it.each([
    [
      'an asterisk list under a hyphen list stays two lists',
      '- a\n- b\n\n* c\n* [ ] d\n',
      ['bulletList -', 'bulletList *', 'taskList *'],
    ],
    [
      'an asterisk list over a hyphen checklist stays two lists',
      '* a\n* [ ] b\n\n- [ ] c\n',
      ['bulletList *', 'taskList *', 'taskList -'],
    ],
    [
      'an asterisk list directly under a hyphen list stays two lists',
      '- x\n* a\n* [ ] b\n',
      ['bulletList -', 'bulletList *', 'taskList *'],
    ],
  ])('%s', async (_label, source, lists) => {
    const saves = await threeSaves(source);
    expect(saves).toEqual([source, source, source]);
    await openAndSave(saves[2] ?? '');
    const opened: string[] = [];
    instance?.editor.state.doc.forEach((node) => {
      opened.push(`${node.type.name} ${node.attrs.marker ?? '-'}`);
    });
    expect(opened).toEqual(lists);
  });
});

describe('a mixed list keeps its place under the block above (#819)', () => {
  it.each([
    ['the place under a paragraph', 'Text:\n- a\n- [ ] c\n'],
    ['the same with CRLF', 'Text:\r\n- a\r\n- [ ] c\r\n'],
    ['under a paragraph, a task first', 'Text:\n- [ ] a\n- c\n'],
    ['under a paragraph, three runs', 'Text:\n- [ ] a\n- b\n- [ ] c\n'],
    ['under a heading', '# H\n- a\n- [ ] c\n'],
    ['under a fence', '```\nx\n```\n- a\n- [ ] c\n'],
    ['in a quote', '> Text:\n> - a\n> - [ ] c\n'],
    ['the place under the text of an item', '- x\n  - a\n  - [ ] c\n'],
    ['under the text of an item, a task first', '- x\n  - [ ] a\n  - c\n'],
    ['under the text of a numbered item', '1. x\n   - a\n   - [ ] c\n'],
    ['that place, where the nested run keeps its spacing', '- x\n  - a\n\n  - b\n  - [ ] c\n'],
  ])('%s: byte for byte on three saves', async (_label, source) => {
    expect(await threeSaves(source)).toEqual([source, source, source]);
  });

  it.each([
    ['two blank lines under a paragraph', 'Text\n\n\n- a\n- [ ] c\n'],
    ['two blank lines under a paragraph, a task first', 'Text\n\n\n- [ ] a\n- c\n'],
    ['two blank lines in a quote', '> Text\n>\n>\n> - a\n> - [ ] c\n'],
    ['one blank line in a task item', '- [ ] x\n\n  - a\n  - [ ] c\n'],
    ['one blank line in a task item, a task first', '- [ ] x\n\n  - [ ] a\n  - c\n'],
    ['two blank lines in a task item', '- [ ] x\n\n\n  - a\n  - [ ] c\n'],
  ])('the count, %s: byte for byte on three saves', async (_label, source) => {
    expect(await threeSaves(source)).toEqual([source, source, source]);
  });

  it('the place is kept and the blank line where the kind changes is still lost', async () => {
    const written = 'Text:\n- a\n- [ ] c\n';
    expect(await threeSaves('Text:\n- a\n\n- [ ] c\n')).toEqual([written, written, written]);
  });
});

describe('a mixed list keeps its marker and its place together (#819)', () => {
  it.each([
    ['under a paragraph', 'Text:\n* a\n* [ ] b\n'],
    ['under a paragraph, three runs and a task first', 'Text:\n* [ ] a\n* b\n* [ ] c\n'],
    ['one blank line in a task item, a task first', '- [ ] x\n\n  * [ ] a\n  * c\n'],
  ])('%s: byte for byte on three saves', async (_label, source) => {
    expect(await threeSaves(source)).toEqual([source, source, source]);
  });

  // Two lists of different kinds are written tight either way, so the bytes
  // do not say whether a later run took the place too.
  it.each([
    [
      'the flag under a paragraph',
      'Text:\n* [ ] a\n* b\n* [ ] c\n',
      [
        ['taskList', '*', ''],
        [null, '*', null],
        ['taskList', '*', null],
      ],
    ],
    [
      'the count in a task item',
      '- [ ] x\n\n  * a\n  * [ ] c\n',
      [
        ['taskList', null, null],
        [null, '*', '1'],
        ['taskList', '*', null],
      ],
    ],
  ])('%s: the marker is on every run, the place on the first alone', (_label, source, runs) => {
    const container = document.createElement('div');
    container.innerHTML = markdownToHtml(source);
    const carried = Array.from(container.querySelectorAll('ul'), (list) =>
      ['data-type', LIST_MARKER_ATTRIBUTE, ADJACENT_ATTRIBUTE].map((name) =>
        list.getAttribute(name),
      ),
    );
    expect(carried).toEqual(runs);
  });

  // The attribute a document or a page writes for itself is taken out before
  // the split (#447), so no run takes it. Read as elements: the file route
  // keeps the bytes of the block, names and all, as inert text.
  const FORGED =
    `<p>T</p><ul ${LIST_MARKER_ATTRIBUTE}="*" ${ADJACENT_ATTRIBUTE}="2"><li>a</li>` +
    '<li><input type="checkbox">b</li></ul>';

  it.each([
    ['the raw HTML of a file', markdownToHtml],
    ['pasted HTML', cleanPastedHtml],
  ])('%s cannot supply either', (_label, read) => {
    const container = document.createElement('div');
    container.innerHTML = read(FORGED);
    expect(container.querySelectorAll('ul')).toHaveLength(2);
    expect(container.querySelector('ul[data-type="taskList"]')).not.toBeNull();
    const carriers = `[${LIST_MARKER_ATTRIBUTE}], [${ADJACENT_ATTRIBUTE}]`;
    expect(container.querySelector(carriers)).toBeNull();
  });
});

// Byte for byte before #819 too: no list is split, or the split loses nothing.
describe('what had nothing to lose is as before (#819)', () => {
  it.each([
    ['plain items under a paragraph', 'Text:\n- a\n- b\n'],
    ['task items under a paragraph', 'Text:\n- [ ] a\n- [ ] c\n'],
    ['plain items with an asterisk', '* a\n* b\n'],
    ['task items with an asterisk', '* [ ] a\n* [ ] b\n'],
    ['plain items under two blank lines', 'Text\n\n\n- a\n- b\n'],
    ['plain items under the text of an item', '- x\n  - a\n  - b\n'],
    ['plain items a blank line under the text of a task', '- [ ] x\n\n  - a\n  - b\n'],
    ['a mixed list in a task item, a bullet first', '- [ ] x\n  - a\n  - [ ] c\n'],
    ['a mixed list in a task item, a task first', '- [ ] x\n  - [ ] a\n  - c\n'],
    ['a mixed list a blank line under an item, a bullet first', '- x\n\n  - a\n  - [ ] c\n'],
    ['a mixed list a blank line under an item, a task first', '- x\n\n  - [ ] a\n  - c\n'],
  ])('%s: byte for byte on three saves', async (_label, source) => {
    expect(await threeSaves(source)).toEqual([source, source, source]);
  });
});

/** Put the caret at the end of the textblock reading `text`. */
function caretAtEndOf(opened: EditorInstance, text: string): void {
  const { state, view } = opened.editor;
  let at = -1;
  state.doc.descendants((node, pos) => {
    if (node.isTextblock && node.textContent === text) at = pos + 1 + node.content.size;
  });
  if (at < 0) throw new Error(`no textblock reading ${text}`);
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, at)));
}

function press(opened: EditorInstance, key: string): void {
  const { view } = opened.editor;
  const event = new KeyboardEvent('keydown', { key });
  if (!view.someProp('handleKeyDown', (handler) => handler(view, event))) {
    throw new Error(`nothing answered ${key}`);
  }
}

/** Each character through the prop ProseMirror calls for typing, so the real input rules run. */
function typeText(opened: EditorInstance, text: string): void {
  const { view } = opened.editor;
  for (const character of text) {
    const { from, to } = view.state.selection;
    const insert = () => view.state.tr.insertText(character, from, to);
    const handled = view.someProp('handleTextInput', (handler) =>
      handler(view, from, to, character, insert),
    );
    if (!handled) view.dispatch(insert());
  }
}

describe('a box typed under a loose list, saved, opens as what was typed (#817)', () => {
  it.each([
    ['Enter once', 1],
    ['Enter twice', 2],
  ])('%s, then the box and a word', async (_label, enters) => {
    const typed = await openAndSave('- one\n\n- two\n', (opened) => {
      caretAtEndOf(opened, 'two');
      for (let i = 0; i < enters; i += 1) press(opened, 'Enter');
      typeText(opened, '[ ] three');
    });
    expect(typed.written).toBe('- one\n\n- two\n- [ ] three\n');

    const reopened = await openAndSave(typed.written);
    expect(reopened.content).toEqual(typed.content);
    expect(await threeSaves(typed.written)).toEqual(Array(3).fill(typed.written));
  });
});

/** The lists of the document, each with its marker and the text of its items. */
function listsOf(opened: EditorInstance): string[] {
  const lists: string[] = [];
  opened.editor.state.doc.forEach((list) => {
    const items: string[] = [];
    list.forEach((item) => {
      items.push(item.textContent);
    });
    lists.push(`${list.type.name} ${list.attrs.marker ?? '-'} (${items.join(', ')})`);
  });
  return lists;
}

/** Where the caret is: its position, and the item, the text and the place in it. */
function caretOf(opened: EditorInstance): unknown[] {
  const { $from, empty } = opened.editor.state.selection;
  return [empty, $from.pos, $from.node(-1).type.name, $from.parent.textContent, $from.parentOffset];
}

/**
 * The positions are those of `main` before #819, at `fc940e8`. A box typed
 * between two runs joined the checklist beside it there, since the split had
 * lost the marker. It stays apart now: R-C1 joins a checklist written with a
 * hyphen alone (owner decision of 2026-12-01).
 */
describe('a box typed in a mixed list that keeps its marker (#819)', () => {
  it.each([
    {
      name: 'between two asterisk runs',
      file: '* a\n* [ ] b\n',
      at: 'a',
      text: '[ ] x',
      lists: ['bulletList * (a)', 'taskList - (x)', 'taskList * (b)'],
      caret: 11,
      saved: '* a\n- [ ] x\n\n* [ ] b\n',
    },
    {
      name: 'between two plus runs',
      file: '+ a\n+ [ ] b\n',
      at: 'a',
      text: '[ ] x',
      lists: ['bulletList + (a)', 'taskList - (x)', 'taskList + (b)'],
      caret: 11,
      saved: '+ a\n- [ ] x\n\n+ [ ] b\n',
    },
    {
      name: 'after the last of two runs',
      file: '* [ ] a\n* b\n',
      at: 'b',
      text: '[ ] x',
      lists: ['taskList * (a)', 'bulletList * (b)', 'taskList - (x)'],
      caret: 18,
      saved: '* [ ] a\n* b\n- [ ] x\n',
    },
    {
      name: 'after the last of three runs',
      file: '* a\n* [ ] b\n* c\n',
      at: 'c',
      text: '[ ] x',
      lists: ['bulletList * (a)', 'taskList * (b)', 'bulletList * (c)', 'taskList - (x)'],
      caret: 25,
      saved: '* a\n* [ ] b\n* c\n- [ ] x\n',
    },
    {
      name: 'a new task stays in its checklist',
      file: '* a\n* [ ] b\n',
      at: 'b',
      text: 'y',
      lists: ['bulletList * (a)', 'taskList * (b, y)'],
      caret: 16,
      saved: '* a\n* [ ] b\n* [ ] y\n',
    },
    {
      name: 'as before: under plain items',
      file: '* a\n* b\n',
      at: 'b',
      text: '[ ] x',
      lists: ['bulletList * (a, b)', 'taskList - (x)'],
      caret: 16,
      saved: '* a\n* b\n- [ ] x\n',
    },
    {
      name: 'as before: over a separate list',
      file: '- a\n\n* [ ] b\n',
      at: 'a',
      text: '[ ] x',
      lists: ['bulletList - (a)', 'taskList - (x)', 'taskList * (b)'],
      caret: 11,
      saved: '- a\n- [ ] x\n\n* [ ] b\n',
    },
    {
      name: 'as before: between two hyphen runs',
      file: '- a\n- [ ] b\n',
      at: 'a',
      text: '[ ] x',
      lists: ['bulletList - (a)', 'taskList - (x, b)'],
      caret: 11,
      saved: '- a\n- [ ] x\n- [ ] b\n',
    },
  ])('$name', async ({ file, at, text, lists, caret, saved }) => {
    const item = text === 'y' ? 'y' : 'x';
    const typed = await openAndSave(file, (opened) => {
      caretAtEndOf(opened, at);
      press(opened, 'Enter');
      typeText(opened, text);
      expect(listsOf(opened)).toEqual(lists);
      expect(caretOf(opened)).toEqual([true, caret, 'taskItem', item, 1]);
    });
    expect(typed.written).toBe(saved);

    const reopened = await openAndSave(saved);
    expect(instance === null ? [] : listsOf(instance)).toEqual(lists);
    expect(reopened.written).toBe(saved);
    expect(await threeSaves(saved)).toEqual([saved, saved, saved]);
  });

  it('one Backspace gives back the box as typed, the caret after it', async () => {
    await openAndSave('* a\n* [ ] b\n', (opened) => {
      caretAtEndOf(opened, 'a');
      press(opened, 'Enter');
      typeText(opened, '[ ] ');
      press(opened, 'Backspace');
      expect(listsOf(opened)).toEqual(['bulletList * (a, [ ] )', 'taskList * (b)']);
      expect(caretOf(opened)).toEqual([true, 12, 'listItem', '[ ] ', 4]);
    });
  });

  // The history joins what is typed close together: `closeHistory` is the
  // pause after Enter, and with none one undo takes Enter back too.
  it.each([
    ['after a pause, the typed box', true, 'bulletList * (a, )', [true, 8, 'listItem', '', 0]],
    ['with no pause, the new item too', false, 'bulletList * (a)', [true, 4, 'listItem', 'a', 1]],
  ])('one undo takes back, %s', async (_label, pause, above, caret) => {
    await openAndSave('* a\n* [ ] b\n', (opened) => {
      caretAtEndOf(opened, 'a');
      press(opened, 'Enter');
      const { state, view } = opened.editor;
      if (pause) view.dispatch(closeHistory(state.tr));
      typeText(opened, '[ ] ');
      opened.editor.commands.undo();
      expect(listsOf(opened)).toEqual([above, 'taskList * (b)']);
      expect(caretOf(opened)).toEqual(caret);
    });
  });
});

describe('what carries the spacing to the split goes no further (#817)', () => {
  /** Whether any item in `html` carries the attribute. */
  function anItemCarriesIt(html: string): boolean {
    const container = document.createElement('div');
    container.innerHTML = html;
    return container.querySelector(`li[${LIST_SPACING_ATTRIBUTE}]`) !== null;
  }

  it('it is on no item of the HTML the parser returns, and on the loose run', () => {
    const html = markdownToHtml('- a\n\n- b\n\n- [ ] c\n');
    expect(anItemCarriesIt(html)).toBe(false);
    expect(html).toContain(`<ul ${LIST_SPACING_ATTRIBUTE}="true">`);
  });

  it('it is taken off an item of a list that is not split', () => {
    const marked = `<ul><li ${LIST_SPACING_ATTRIBUTE}="true">a</li><li>b</li></ul>`;
    expect(markTaskLists(marked)).toBe('<ul><li>a</li><li>b</li></ul>');
  });

  // The attribute a document or a page writes for itself is taken out first
  // (#447), so it makes no run loose.
  const FORGED =
    `<ul><li ${LIST_SPACING_ATTRIBUTE}="true">a</li><li>b</li>` +
    '<li><input type="checkbox">c</li></ul>';

  it.each([
    ['the raw HTML of a file', markdownToHtml],
    ['pasted HTML', cleanPastedHtml],
  ])('%s cannot supply it', (_label, read) => {
    const html = read(FORGED);
    expect(html).toContain('data-type="taskList"');
    expect(html).not.toContain(LIST_SPACING_ATTRIBUTE);
  });
});
