/**
 * #852: a reload after an external change keeps the root of the files panel.
 *
 * A root a click entered is a place the person asked to be (#178, R-C6), and a
 * reload is the same document read again, not a document arriving (#387). The
 * reload of `askOnExternalChange` used to pass no root to `openDocumentAtPath`,
 * which set the kept root from that, so the panel moved to the folder of the
 * document: root `/demo` before, `/demo/wiki/concepts` after. It now keeps
 * the root while the document is under it, and clears it otherwise, as before
 * (owner decision B of 2026-12-03): row 4 is a Save As out of the root.
 *
 * The document actions are the real ones over a real editor, the question is
 * answered by the label a person reads, and the panel is the one `setupSidebar`
 * draws from the shipped markup, redrawn by the real `refreshSidebar` over a
 * markdown tree held in a stub. The desktop alone, since `isTauri` is a module
 * constant and the markdown tree is a desktop read.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import shippedPage from '../../index.html?raw';
import { createEditor, type EditorInstance } from '../editor/setup';
import type { EntryPresence, MarkdownTree, PlatformIO } from '../platform/types';
import type { SidebarGesture } from '../preferences';
import { shippedElement } from '../test-support/shipped-markup';
import { documentReferencesImage } from '../ui/document-badges';
import { FOLDER_UNREADABLE, type Sidebar, setupSidebar, type TreeRoot } from '../ui/sidebar';
import type { AppContext } from './context';
import { createDocumentActions, type DocumentActions } from './document-actions';
import {
  openSidebarByHand,
  type PanelKeptOpen,
  refreshSidebar,
  type SidebarRedraw,
} from './sidebar-sync';
import { AppState } from './state';

vi.mock('../platform/detect', () => ({ isTauri: true }));

const ROOT = '/demo';
const README = `${ROOT}/README.md`;
const AGENTS = `${ROOT}/wiki/concepts/agents-md.md`;
const SKILL = `${ROOT}/skills/code-review/SKILL.md`;
const MARKDOWN: TreeRoot = { path: ROOT, markdown: true };

let disk: Map<string, string>;
/** The root of every markdown tree read; a redraw may read one more than once. */
let roots: string[];
/** What File, Open hands back next. */
let picked: string;
/** What the Save As dialog answers next. */
let saveAsAnswer: string | null;

const io = {
  canWriteCompanions: async () => true,
  readText: async (path: string) => disk.get(path) ?? '',
  saveFile: async (path: string, content: string) => {
    disk.set(path, content);
  },
  readSnapshot: async (path: string) =>
    disk.has(path) ? { kind: 'file', text: disk.get(path) } : { kind: 'absent' },
  openFile: async () => ({ path: picked, content: disk.get(picked) ?? '' }),
  pickSavePath: async () => saveAsAnswer,
  entryPresence: async (path: string): Promise<EntryPresence> =>
    path === `${ROOT}/wiki/concepts/assets` || disk.has(path) ? 'present' : 'absent',
  listDir: async (dir: string) =>
    dir === `${ROOT}/wiki/concepts/assets`
      ? [{ name: 'diagram.png', path: `${dir}/diagram.png`, isDirectory: false }]
      : [],
  mkdir: async () => {},
  writeBinary: async () => {},
  readBinary: async () => new Uint8Array(),
  markdownTree: async (document: string, root: string): Promise<MarkdownTree> => {
    roots.push(root);
    // As `check_root` of `src-tauri/src/markdown_tree.rs` refuses it.
    if (!document.startsWith(`${root}/`)) throw new Error('the document is not inside the root');
    const base = `${root}/`;
    return {
      files: [...disk.keys()]
        .filter((file) => file.startsWith(base))
        .map((file) => file.slice(base.length)),
      reachedBound: false,
    };
  },
} as unknown as PlatformIO;

vi.mock('../platform/index', () => ({ getPlatformIO: vi.fn(async () => io) }));
vi.mock('../ui/toast', () => ({ showToast: vi.fn() }));

/** The last gesture on the panel (#790): none at a first start. */
let gesture: SidebarGesture | null;
/** The draw of the latest open by hand, to be awaited. */
let byHand: Promise<void>;
/** What `main.ts` gives `refreshSidebar`: an arrival opens the panel as its control does. */
const kept: PanelKeptOpen = {
  remembered: () => gesture,
  openAsIfPressed: () => sidebar.toggle(),
};

let instance: EditorInstance;
let host: HTMLElement;
let sidebar: Sidebar;
let state: AppState;
let actions: DocumentActions;
/** The open a click in the tree started, to be awaited. */
let clicked: Promise<void>;

beforeEach(() => {
  disk = new Map([
    [README, '# Demo\n'],
    [`${ROOT}/notes.md`, '# Notes\n'],
    [SKILL, '# Code review\n'],
    [`${ROOT}/skills/code-review/references/checklist.md`, '# Checklist\n'],
    [AGENTS, '# Agents\n\n![d](assets/diagram.png)\n'],
    [`${ROOT}/wiki/concepts/skills.md`, '# Skills\n'],
    ['/other/plan.md', '# Plan\n'],
  ]);
  roots = [];
  picked = SKILL;
  saveAsAnswer = null;
  gesture = null;
  byHand = Promise.resolve();
  document.body.innerHTML = shippedElement(shippedPage, '<aside id="sidebar"');
  sidebar = setupSidebar();
  host = document.createElement('div');
  document.body.appendChild(host);
  instance = createEditor(host);
  state = new AppState();
  actions = createDocumentActions({
    state,
    reporter: { silent: () => {}, toast: () => {}, dialog: async () => {} },
    editor: instance.editor,
    getMarkdown: instance.getMarkdown,
    setMarkdown: instance.setMarkdown,
    refreshSidebar: (redraw?: SidebarRedraw) => {
      // What `main.ts` writes on every transaction (#402).
      state.referencesImage = documentReferencesImage(instance.editor);
      return refreshSidebar(state, sidebar, io, redraw, kept);
    },
    setFilename: () => {},
    updateCloseEnabled: () => {},
    sidebar,
    statusbar: { refresh: () => {}, documentArrived: () => {}, saving: () => () => {} },
    frontmatterPanel: { refresh: () => {}, setVisible: () => {} },
  } as unknown as AppContext);
  sidebar.setOnOpenByHand((ticket) => {
    gesture = 'open';
    byHand = openSidebarByHand(state, sidebar, io, ticket);
  });
  // A click in the tree opens through the route `main.ts` wires (#178).
  clicked = Promise.resolve();
  sidebar.setOnFileClick((path, root) => {
    clicked = actions.openFilePath(path, root);
  });
});

afterEach(() => {
  instance.destroy();
  host.remove();
  document.querySelector('.dialog-overlay')?.remove();
  document.body.innerHTML = '';
});

/** Open the panel by hand on the document on screen and wait for its tree. */
async function openPanelByHand(): Promise<void> {
  sidebar.toggle();
  await byHand;
}

/** A click on the file row at `path` of the tree drawn. */
async function clickFile(path: string): Promise<void> {
  const row = document.querySelector<HTMLElement>(`.sidebar-file-entry[data-path="${path}"]`);
  if (!row) throw new Error(`no file row ${path}`);
  row.click();
  await clicked;
  await byHand;
}

/** A click on the folder row at `path` of the tree drawn. */
function clickFolder(path: string): void {
  const row = Array.from(document.querySelectorAll<HTMLElement>('.sidebar-folder-toggle')).find(
    (r) => r.title === path,
  );
  if (!row) throw new Error(`no folder row ${path}`);
  row.click();
}

/** The name the panel draws for its root. */
const rootDrawn = () => document.querySelector('.sidebar-root')?.textContent;

/** The folder rows drawn open, by their path, in the order of the tree. */
const openFolders = () =>
  Array.from(document.querySelectorAll<HTMLElement>('.sidebar-folder-toggle'))
    .filter((row) => row.classList.contains('expanded'))
    .map((row) => row.title);

/** The files the tree draws, by their path. */
const filesDrawn = () =>
  Array.from(document.querySelectorAll<HTMLElement>('.sidebar-file-entry[data-path]')).map(
    (row) => row.dataset.path,
  );

/** Answer the next dialog by the label a person reads. */
function answerNextDialog(label: string): () => void {
  const observer = new MutationObserver(() => {
    const button = [...document.querySelectorAll('.dialog-overlay button')].find(
      (b) => b.textContent === label,
    ) as HTMLButtonElement | undefined;
    if (!button) return;
    observer.disconnect();
    button.click();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}

/** The file changed elsewhere, a letter typed, Ctrl+S, and Reload answered. */
async function reloadAfterExternalChange(path: string): Promise<void> {
  disk.set(path, '# Changed in Notepad\n');
  instance.editor.commands.insertContentAt(1, 'E');
  const stop = answerNextDialog('Reload');
  await actions.handleSave();
  stop();
  expect(instance.getMarkdown()).toContain('Changed in Notepad');
}

/** The issue: open by hand at the root, a click into agents-md.md, a folder opened. */
async function rootedByClick(): Promise<void> {
  await actions.openFilePath(README);
  await openPanelByHand();
  await clickFile(AGENTS);
  clickFolder('skills');
  expect(state.filePath).toBe(AGENTS);
  expect(state.sidebarRootFromClick).toEqual(MARKDOWN);
  expect(rootDrawn()).toContain('demo');
}

describe('#852: a reload after an external change keeps the root of the files panel', () => {
  it('row 1, a reload under a root a click kept: the root, the tree and its open folders stay', async () => {
    await rootedByClick();
    const before = { root: rootDrawn(), files: filesDrawn(), open: openFolders() };
    roots = [];
    await reloadAfterExternalChange(AGENTS);
    expect(state.sidebarRootFromClick).toEqual(MARKDOWN);
    expect(new Set(roots)).toEqual(new Set([ROOT]));
    expect({ root: rootDrawn(), files: filesDrawn(), open: openFolders() }).toEqual(before);
  });

  it('row 2, a reload with no kept root draws as today: the folder of the document', async () => {
    await actions.openFilePath(AGENTS);
    expect(state.sidebarRootFromClick).toBeNull();
    const before = { root: rootDrawn(), files: filesDrawn(), open: openFolders() };
    expect(before.root).toContain('concepts');
    roots = [];
    await reloadAfterExternalChange(AGENTS);
    expect(state.sidebarRootFromClick).toBeNull();
    expect(new Set(roots)).toEqual(new Set([`${ROOT}/wiki/concepts`]));
    expect({ root: rootDrawn(), files: filesDrawn(), open: openFolders() }).toEqual(before);
  });

  it('row 3, an open by File, Open still clears the kept root, as today', async () => {
    await rootedByClick();
    roots = [];
    await actions.handleOpen();
    await byHand;
    expect(state.filePath).toBe(SKILL);
    expect(state.sidebarRootFromClick).toBeNull();
    expect(new Set(roots)).toEqual(new Set([`${ROOT}/skills/code-review`]));
    expect(rootDrawn()).toContain('code-review');
  });

  // The case of the stop report on the issue, both lines of its table (#852,
  // owner decision B): a Save As out of the root, then a reload.
  const outside = '/other/copy.md';
  /** What the panel shows: hidden, the name of its root, or its sentence. */
  const panel = () =>
    !sidebar.isVisible()
      ? 'hidden'
      : (rootDrawn() ?? document.querySelector('#sidebar')?.textContent?.trim());

  it('row 4, gesture open: after a Save As out of the root, a reload clears the root and reads the folder of the document', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await rootedByClick();
    saveAsAnswer = outside;
    await actions.handleSaveAs();
    await byHand;
    expect(state.filePath).toBe(outside);
    expect(state.sidebarRootFromClick).toEqual(MARKDOWN);
    expect(panel()).toContain(FOLDER_UNREADABLE);
    roots = [];
    await reloadAfterExternalChange(outside);
    await byHand;
    expect(state.sidebarRootFromClick).toBeNull();
    expect(new Set(roots)).toEqual(new Set(['/other']));
    expect(panel()).toContain('other');
    expect(filesDrawn()).toEqual(['/other/copy.md', '/other/plan.md']);
  });

  it('row 4, no gesture: after a Save As out of the root, a reload clears the root and the panel stays hidden', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await rootedByClick();
    gesture = null;
    saveAsAnswer = outside;
    await actions.handleSaveAs();
    await byHand;
    expect(state.sidebarRootFromClick).toEqual(MARKDOWN);
    expect(panel()).toBe('hidden');
    await reloadAfterExternalChange(outside);
    await byHand;
    expect(state.sidebarRootFromClick).toBeNull();
    expect(panel()).toBe('hidden');
  });
});
