/**
 * #841: what stands between the closing `---` of a metadata block and the
 * first line of the document is kept, at every save, whatever was edited.
 *
 * Measured on `70fbacf`, before this: the editor has no node for a blank
 * line, so a blank line under a block was gone at the first untouched save.
 * 57 of the 81 Markdown files of open-knowledge-format lost it, and so did
 * the seed of Document with Metadata. It is now a property of the document,
 * read at open beside the line endings (#79) and the byte order mark (#259),
 * and put back by `assembleMarkdown`.
 *
 * Driven through the flows the person triggers (open, an edit, Save, Save As,
 * New from Template, a reload) against an in-memory disk and a **real**
 * editor. **Every row also opens what it wrote, saves a second time, and
 * asserts the file held still**, and no row may raise a dialog it did not ask
 * for: an unedited save that accused the person of a change on disk (R-C14)
 * would show here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearImages } from '../editor/image-registry';
import { createEditor, type EditorInstance } from '../editor/setup';
import type { FileEntry, FileSnapshot, PlatformIO } from '../platform/types';
import blankFrontmatterMd from '../templates/blank-frontmatter.md?raw';
import type { FrontmatterPanel } from '../ui/frontmatter-panel';
import type { AppContext } from './context';
import { createDocumentActions, type DocumentActions } from './document-actions';
import type { ErrorReporter } from './error-reporter';
import { insertMetadata, metadataBlockFor } from './insert-metadata';
import { AppState } from './state';

const PATH = '/doc/notes.md';

let disk: Map<string, string>;
/** Titles of the dialogs that appeared, in order. */
let dialogTitles: string[];
/** The button each dialog is answered with; `null` dismisses it. */
let dialogAnswer: string | null;
/** What the save picker answers. */
let savePathAnswer: string | null;
let stopWatching: () => void;

const io: PlatformIO = {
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
  pickSavePath: async () => savePathAnswer,
  installCloseGuard: async () => {},
  readBinary: async () => new Uint8Array(),
  writeBinary: async () => {},
  entryPresence: async () => 'absent' as const,
  listDir: async (): Promise<FileEntry[]> => [],
  mkdir: async () => {},
  openWithSystem: async () => {},
};

vi.mock('../platform/index', () => ({ getPlatformIO: vi.fn(async () => io) }));
vi.mock('../ui/toast', () => ({ showToast: vi.fn() }));

let state: AppState;
let editor: EditorInstance;

const reporter: ErrorReporter = {
  silent: () => {},
  toast: () => {},
  dialog: async (message: string, _e: unknown, title?: string) => {
    throw new Error(`unexpected failure dialog: ${title}: ${message}`);
  },
};

const panel = { refresh: () => {}, setVisible: () => {}, reveal: () => {} };

/** A fresh state and editor, wired as `main.ts` wires them, and their actions. */
function makeActions(): DocumentActions {
  state = new AppState();
  const host = document.createElement('div');
  document.body.appendChild(host);
  editor = createEditor(host);
  state.readEditorDocument = () => editor.editor.state.doc;
  const ctx = {
    state,
    reporter,
    editor: editor.editor,
    getMarkdown: editor.getMarkdown,
    setMarkdown: editor.setMarkdown,
    refreshSidebar: async () => {},
    setFilename: () => {},
    updateCloseEnabled: () => {},
    sidebar: { hide: () => {} },
    statusbar: { refresh: () => {}, documentArrived: () => {}, saving: () => () => {} },
    frontmatterPanel: panel,
  } as unknown as AppContext;
  return createDocumentActions(ctx);
}

function watchDialogs(): () => void {
  const seen = new WeakSet<Element>();
  const observer = new MutationObserver(() => {
    const overlay = document.querySelector('.dialog-overlay');
    if (!overlay || seen.has(overlay)) return;
    seen.add(overlay);
    dialogTitles.push(overlay.querySelector('.dialog-title')?.textContent ?? '');
    const button = Array.from(overlay.querySelectorAll('button')).find(
      (candidate) => candidate.textContent === dialogAnswer,
    );
    if (button) button.click();
    else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}

beforeEach(() => {
  disk = new Map();
  dialogTitles = [];
  dialogAnswer = null;
  savePathAnswer = null;
  clearImages();
  document.body.innerHTML = '';
  stopWatching = watchDialogs();
});

afterEach(() => {
  stopWatching();
});

type Edit = (editor: EditorInstance, state: AppState) => void;

/** One transaction on the editor, as a keystroke or a paste makes one. */
function transact(
  target: EditorInstance,
  change: (tr: EditorInstance['editor']['state']['tr']) => void,
): void {
  const tr = target.editor.state.tr;
  change(tr);
  target.editor.view.dispatch(tr);
}

/** Put `source` on disk, open it, apply `edit`, save, and return the file. */
async function openEditSave(source: string, edit?: Edit, path = PATH): Promise<string> {
  disk.set(path, source);
  const actions = makeActions();
  await actions.openFilePath(path);
  expect(state.modified).toBe(false);
  edit?.(editor, state);
  await actions.handleSave();
  return disk.get(path) ?? '';
}

/** Open what a save wrote, save it unedited, and say it held still. */
async function expectHeldStill(written: string, path = PATH): Promise<void> {
  expect(await openEditSave(written, undefined, path)).toBe(written);
  expect(dialogTitles).toEqual([]);
}

const B = '---\ntitle: a\n---\n';
const ONE = `${B}\n# A\n\nText.\n`;

describe('what stands under a metadata block is written back as it was read', () => {
  it.each([
    ['one blank line', ONE],
    ['two blank lines', `${B}\n\n# A\n`],
    ['three blank lines', `${B}\n\n\n# A\n`],
    ['a line of two spaces', `${B}  \n# A\n`],
    ['a line of a tab', `${B}\t\n# A\n`],
    ['a blank line, then a line of spaces', `${B}\n  \n# A\n`],
    ['Windows line endings, one blank line', ONE.replace(/\n/g, '\r\n')],
    ['a byte order mark before the block', `﻿${ONE}`],
    ['an empty block with one blank line inside', '---\n\n---\n\n# A\n'],
  ])('%s, unedited', async (_label, source) => {
    const written = await openEditSave(source);
    expect(written).toBe(source);
    await expectHeldStill(written);
  });
});

describe('an edit leaves it where it was', () => {
  it.each<[string, Edit, string]>([
    [
      'the block edited in the Metadata panel',
      (_e, s) => {
        s.frontmatter = 'title: b\ntags: [x]';
        s.refreshModified();
      },
      '---\ntitle: b\ntags: [x]\n---\n\n# A\n\nText.\n',
    ],
    [
      'text typed at the very start',
      (e) => transact(e, (tr) => tr.insertText('x', 1)),
      `${B}\n# xA\n\nText.\n`,
    ],
    [
      'a paragraph pasted at the very start',
      (e) =>
        transact(e, (tr) =>
          tr.insert(
            0,
            e.editor.schema.nodes.paragraph.create(null, e.editor.schema.text('pasted')),
          ),
        ),
      `${B}\npasted\n\n# A\n\nText.\n`,
    ],
    [
      'the first block of the document deleted',
      (e) => transact(e, (tr) => tr.delete(0, e.editor.state.doc.firstChild?.nodeSize ?? 0)),
      `${B}\nText.\n`,
    ],
  ])('%s', async (_label, edit, expected) => {
    const written = await openEditSave(ONE, edit);
    expect(written).toBe(expected);
    await expectHeldStill(written);
  });

  it('Save As under another name carries it, as it carries the line endings', async () => {
    disk.set(PATH, ONE);
    const actions = makeActions();
    await actions.openFilePath(PATH);
    savePathAnswer = '/other/copy.md';
    await actions.handleSaveAs();
    expect(disk.get('/other/copy.md')).toBe(ONE);
    await expectHeldStill(ONE, '/other/copy.md');
  });

  it('New from Template, Document with Metadata, writes its seed as the seed spells it', async () => {
    expect(blankFrontmatterMd).toMatch(/^---\n[\s\S]*?\n---\n\n# /);
    const actions = makeActions();
    await actions.handleNewFromTemplate('blank-frontmatter');
    savePathAnswer = '/doc/new.md';
    await actions.handleSaveAs();
    expect(disk.get('/doc/new.md')).toBe(blankFrontmatterMd);
    await expectHeldStill(blankFrontmatterMd, '/doc/new.md');
  });

  it('a reload after a change on disk takes what the disk holds under the block', async () => {
    disk.set(PATH, ONE);
    const actions = makeActions();
    await actions.openFilePath(PATH);
    const changed = `${B}\n\n# B, changed outside\n`;
    disk.set(PATH, changed);
    dialogAnswer = 'Reload';
    await actions.handleSave();
    expect(dialogTitles).toEqual(['File changed on disk']);
    expect(disk.get(PATH)).toBe(changed);
    expect(state.modified).toBe(false);
    dialogTitles = [];
    await actions.handleSave();
    expect(disk.get(PATH)).toBe(changed);
    await expectHeldStill(changed);
  });
});

describe('where nothing is kept, the file is written as before #841', () => {
  it('a block with only blank lines under it: the end of the document wins', async () => {
    const written = await openEditSave(`${B}\n\n`);
    expect(written).toBe(B);
    await expectHeldStill(written);
  });

  it.each([
    ['one blank line', ONE],
    ['a line of spaces', `${B}  \n# A\n`],
  ])('the whole body deleted, under %s: the end wins', async (_label, source) => {
    const written = await openEditSave(source, (e) => e.editor.commands.clearContent());
    expect(written).toBe(B);
    await expectHeldStill(written);
  });

  it('Insert, Metadata on a document that had none: nothing was read under a block', async () => {
    const written = await openEditSave('# A\n\nText.\n', (_e, s) =>
      insertMetadata(s, panel as unknown as FrontmatterPanel),
    );
    expect(written).toBe(`---\n${metadataBlockFor(PATH)}\n---\n# A\n\nText.\n`);
    await expectHeldStill(written);
  });
});

describe('the property is not an edit', () => {
  it('a document opened with a blank line under its block is not modified, and closes without a question', async () => {
    disk.set(PATH, ONE);
    const actions = makeActions();
    await actions.openFilePath(PATH);
    expect(state.bodyLead).toBe('\n');
    expect(state.modified).toBe(false);
    await actions.handleClose();
    expect(dialogTitles).toEqual([]);
    expect(state.filePath).toBeNull();
    expect(state.bodyLead).toBe('');
  });
});
