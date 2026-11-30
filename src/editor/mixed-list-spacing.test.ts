/**
 * #817 — a list that mixes plain items and task items is held as one list per
 * run of a kind, and each run keeps the spacing of its own items.
 *
 * Until #817 the split carried no spacing: a blank line between two items of a
 * run was lost at the first save with no edit, and the file held from the
 * second. Every row here is saved three times through the save path of the
 * round-trip guard, and every save is asserted byte for byte.
 *
 * The rows of #819, the marker and the place directly under the block above,
 * pin what is lost there today, so a change to either is seen here.
 */
import { TextSelection } from '@tiptap/pm/state';
import { afterEach, describe, expect, it } from 'vitest';
import { buildDocument } from '../app/editor-document';
import { AppState } from '../app/state';
import { loadMarkdown, saveMarkdown } from '../formats/plain';
import type { FileEntry, FileSnapshot, PlatformIO } from '../platform/types';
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

describe('what the split of a mixed list loses, as it is today (#819)', () => {
  it.each([
    ['the marker', '* a\n* [ ] b\n', '- a\n- [ ] b\n'],
    ['the place under a paragraph', 'Text:\n- a\n- [ ] c\n', 'Text:\n\n- a\n- [ ] c\n'],
    ['the place under the text of an item', '- x\n  - a\n  - [ ] c\n', '- x\n\n  - a\n  - [ ] c\n'],
    [
      'that place, where the nested run keeps its spacing',
      '- x\n  - a\n\n  - b\n  - [ ] c\n',
      '- x\n\n  - a\n\n  - b\n  - [ ] c\n',
    ],
  ])('%s is lost at the first save, and the file holds', async (_label, source, written) => {
    expect(await threeSaves(source)).toEqual([written, written, written]);
  });

  it.each([
    ['plain items', 'Text:\n- a\n- b\n'],
    ['task items', 'Text:\n- [ ] a\n- [ ] c\n'],
  ])('a list of %s under a paragraph is not split and keeps its place', async (_label, source) => {
    expect(await threeSaves(source)).toEqual([source, source, source]);
  });

  // The first save of each is what it was before #817. The second reads a file
  // that now keeps its spacing: these were 22, 21, 20, 20 and 21, 21, 20, 20
  // bytes from the source to the third save.
  it('a plus list whose marker is lost holds from the second save', async () => {
    const written = '- a\n\n- b\n- [ ] c\n- d\n';
    expect(await threeSaves('- a\n\n- b\n\n+ [ ] c\n+ d\n')).toEqual([written, written, written]);
  });

  it('an asterisk list whose marker is lost becomes one with the list above', async () => {
    const merged = '- a\n\n- b\n\n- c\n- [ ] d\n';
    expect(await threeSaves('- a\n- b\n\n* c\n* [ ] d\n')).toEqual([
      '- a\n- b\n\n- c\n- [ ] d\n',
      merged,
      merged,
    ]);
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

function pressEnter(opened: EditorInstance): void {
  const { view } = opened.editor;
  const event = new KeyboardEvent('keydown', { key: 'Enter' });
  if (!view.someProp('handleKeyDown', (handler) => handler(view, event))) {
    throw new Error('nothing answered Enter');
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
      for (let i = 0; i < enters; i += 1) pressEnter(opened);
      typeText(opened, '[ ] three');
    });
    expect(typed.written).toBe('- one\n\n- two\n- [ ] three\n');

    const reopened = await openAndSave(typed.written);
    expect(reopened.content).toEqual(typed.content);
    expect(await threeSaves(typed.written)).toEqual(Array(3).fill(typed.written));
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
