import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MarkdownTree, PlatformIO } from '../platform/types';
import { type Sidebar, setupSidebar, type TreeRoot } from '../ui/sidebar';
import { followRelativeLink } from './relative-link';
import { openSidebarByHand, type PanelKeptOpen, refreshSidebar } from './sidebar-sync';
import { AppState } from './state';

/**
 * The files panel keeps the folders drawn open across a redraw of the same
 * root (#846, owner decisions of 2026-12-03 on the issue): one row per route
 * that redraws the tree, through the real panel and the real `refreshSidebar`.
 *
 * **What these rows cannot see is the scroll of the panel**: happy-dom lays
 * nothing out, so `scrollTop` is not observable here. What is asserted is the
 * half that is: the folders drawn open, so the tree drawn again has the rows
 * it had. That a tree of the same rows keeps its scroll was measured in
 * Chromium on the issue, and the manual pass is where it is verified.
 *
 * The desktop alone, since `isTauri` is a module constant and the routes that
 * open the panel at an arrival (#790) are the desktop ones.
 */

vi.mock('../platform/detect', () => ({ isTauri: true }));

const ROOT = '/demo';
const FILES = [
  'README.md',
  'notes.md',
  'skills/code-review/SKILL.md',
  'skills/code-review/references/checklist.md',
  'wiki/concepts/agents-md.md',
  'wiki/concepts/skills.md',
  'wiki/concepts/assets/diagram.png',
];
const AGENTS = `${ROOT}/wiki/concepts/agents-md.md`;
const MARKDOWN: TreeRoot = { path: ROOT, markdown: true };

/** A desktop whose markdown tree of any root is `files`, as the walk returns it. */
function desktopIO(files: () => readonly string[]): PlatformIO {
  return {
    canWriteCompanions: async () => true,
    openFile: async () => null,
    pickFile: async () => null,
    readText: async () => '',
    saveFile: async () => {},
    readSnapshot: async () => ({ kind: 'absent' as const }),
    pickSavePath: async () => null,
    installCloseGuard: async () => {},
    readBinary: async () => new Uint8Array(),
    writeBinary: async () => {},
    entryPresence: async (p: string) =>
      p === `${ROOT}/wiki/concepts/assets` ? 'present' : 'absent',
    listDir: async () => [],
    mkdir: async () => {},
    openWithSystem: async () => {},
    markdownTree: async (_document: string, root: string): Promise<MarkdownTree> => {
      const base = root === ROOT ? '' : `${root.slice(ROOT.length + 1)}/`;
      return {
        files: files()
          .filter((file) => file.startsWith(base))
          .map((file) => file.slice(base.length)),
        reachedBound: false,
      };
    },
  };
}

let sidebar: Sidebar;
let state: AppState;
let files: readonly string[];
let io: PlatformIO;
/** The gesture on the panel remembered open (#790). */
const kept: PanelKeptOpen = { remembered: () => 'open', openAsIfPressed: () => {} };

beforeEach(() => {
  document.body.innerHTML = '<div id="sidebar" class="hidden"><div id="sidebar-tree"></div></div>';
  sidebar = setupSidebar();
  state = new AppState();
  files = FILES;
  io = desktopIO(() => files);
  sidebar.setOnOpenByHand((ticket) => {
    void openSidebarByHand(state, sidebar, io, ticket);
  });
});

/** Open the panel by hand on `path` and wait for its tree. */
async function openByHandOn(path: string): Promise<void> {
  state.filePath = path;
  let pending: Promise<void> = Promise.resolve();
  sidebar.setOnOpenByHand((ticket) => {
    pending = openSidebarByHand(state, sidebar, io, ticket);
  });
  sidebar.toggle();
  await pending;
}

/** A document arriving, the root a click or a link kept given or not. */
async function arrive(path: string, root: TreeRoot | null): Promise<void> {
  state.filePath = path;
  state.sidebarRootFromClick = root;
  await refreshSidebar(state, sidebar, io, 'document-arrived', kept);
}

/** A redraw of the document on screen: a save, a Save As, a rename, a reload, an edit. */
async function redrawSame(): Promise<void> {
  await refreshSidebar(state, sidebar, io, 'same-document', kept);
}

/** The folder rows drawn open, by their path, in the order of the tree. */
function openFolders(): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.sidebar-folder-toggle'))
    .filter((row) => row.classList.contains('expanded'))
    .map((row) => row.title);
}

/** A click on the row of the folder at `path`. */
function click(path: string): void {
  const row = Array.from(document.querySelectorAll<HTMLElement>('.sidebar-folder-toggle')).find(
    (r) => r.title === path,
  );
  if (!row) throw new Error(`no folder row ${path}`);
  row.click();
}

/** The issue: open by hand at the root, a click into agents-md.md, two folders opened. */
async function theIssue(): Promise<void> {
  await openByHandOn(`${ROOT}/README.md`);
  await arrive(AGENTS, MARKDOWN);
  click('skills');
  click('skills/code-review');
}

describe('#846: the folders drawn open stay open across a redraw of the same root', () => {
  it('row 1, save: both folders stay open', async () => {
    await theIssue();
    expect(openFolders()).toEqual(['skills', 'skills/code-review']);
    await redrawSame();
    expect(openFolders()).toEqual(['skills', 'skills/code-review']);
  });

  it('row 2, Save As under a root a click kept: the root stays, and so do the folders', async () => {
    await theIssue();
    state.filePath = `${ROOT}/wiki/concepts/renamed.md`;
    await redrawSame();
    expect(sidebar.listedRoot()?.path).toBe(ROOT);
    expect(openFolders()).toEqual(['skills', 'skills/code-review']);
  });

  it('row 3, rename: the document has a new name in its folder, and the folders stay open', async () => {
    await theIssue();
    files = FILES.map((f) => (f === 'wiki/concepts/agents-md.md' ? 'wiki/concepts/agents.md' : f));
    state.filePath = `${ROOT}/wiki/concepts/agents.md`;
    await redrawSame();
    expect(openFolders()).toEqual(['skills', 'skills/code-review']);
  });

  it('row 4, another document of wiki/concepts opened from the tree: both stay open', async () => {
    await theIssue();
    await arrive(`${ROOT}/wiki/concepts/skills.md`, MARKDOWN);
    expect(openFolders()).toEqual(['skills', 'skills/code-review']);
  });

  it('row 5, File, Open of a document in the folder the tree is rooted at: the same root, kept', async () => {
    await openByHandOn(`${ROOT}/README.md`);
    click('skills');
    await arrive(`${ROOT}/notes.md`, null);
    expect(sidebar.listedRoot()?.path).toBe(ROOT);
    expect(openFolders()).toEqual(['skills']);
  });

  it('row 6, File, Open of a document in another folder: a new root, which starts as today', async () => {
    await theIssue();
    await arrive(`${ROOT}/skills/code-review/SKILL.md`, null);
    expect(sidebar.listedRoot()?.path).toBe(`${ROOT}/skills/code-review`);
    expect(openFolders()).toEqual([]);
  });

  it('row 7, a relative link followed inside the root: the root is kept, and so are the folders', async () => {
    await theIssue();
    await followRelativeLink(
      {
        documentPath: () => state.filePath,
        panelRoot: () => sidebar.listedRoot(),
        io: async () => io,
        openFilePath: (path, root) => arrive(path, root ?? null),
      },
      'skills.md',
      false,
    );
    expect(state.filePath).toBe(`${ROOT}/wiki/concepts/skills.md`);
    expect(openFolders()).toEqual(['skills', 'skills/code-review']);
  });

  it('row 8, reload of a document the tree is rooted beside: the same root, kept', async () => {
    await openByHandOn(`${ROOT}/README.md`);
    click('skills');
    // A reload passes no root (document-open.ts), so the root is the folder of
    // the document; here that is the root the tree had. A root a click kept is
    // moved by a reload, a fact of before #846, kept out of it by the owner.
    state.sidebarRootFromClick = null;
    await redrawSame();
    expect(openFolders()).toEqual(['skills']);
  });

  it('row 9, the edit that adds the first image: the folders stay, and the assets folder is not opened (the cost of option A)', async () => {
    await theIssue();
    state.referencesImage = true;
    await redrawSame();
    expect(openFolders()).toEqual(['skills', 'skills/code-review']);
  });

  it('row 10, the panel shut and opened again by hand: the tree starts as today', async () => {
    await theIssue();
    sidebar.toggle();
    await openByHandOn(AGENTS);
    expect(openFolders()).toEqual([]);
  });
});

describe('#846, option A: a folder closed by hand that holds the assets folder of the document', () => {
  it('row 11, opened by #748 at the arrival, closed by hand, then a save: it stays closed', async () => {
    await openByHandOn(`${ROOT}/README.md`);
    state.referencesImage = true;
    await arrive(AGENTS, MARKDOWN);
    expect(openFolders()).toEqual(['wiki', 'wiki/concepts', 'wiki/concepts/assets']);
    click('wiki/concepts');
    await redrawSame();
    expect(openFolders()).toEqual(['wiki', 'wiki/concepts/assets']);
    expect(rowOpen('wiki/concepts')).toBe(false);
  });

  it('row 12, another document with images arriving under the same root: #748 opens its way, the rest kept', async () => {
    await theIssue();
    state.referencesImage = true;
    await arrive(`${ROOT}/wiki/concepts/skills.md`, MARKDOWN);
    expect(openFolders()).toEqual([
      'skills',
      'skills/code-review',
      'wiki',
      'wiki/concepts',
      'wiki/concepts/assets',
    ]);
  });

  it('row 13, a redraw of the same document that draws a new root: #748 opens the assets folder, as today', async () => {
    await openByHandOn(`${ROOT}/README.md`);
    state.referencesImage = true;
    // Save As from the root into wiki/concepts, no root kept by a click.
    state.filePath = AGENTS;
    await redrawSame();
    expect(sidebar.listedRoot()?.path).toBe(`${ROOT}/wiki/concepts`);
    expect(openFolders()).toEqual(['assets']);
  });
});

describe('#846: what is forgotten', () => {
  it('row 14, a folder no longer in the tree is forgotten without a word, and stays closed when it is back', async () => {
    await theIssue();
    files = FILES.filter((f) => !f.startsWith('skills/'));
    await redrawSame();
    expect(openFolders()).toEqual([]);
    files = FILES;
    await redrawSame();
    expect(openFolders()).toEqual([]);
  });

  it('row 15, the same path drawn as another kind of tree: forgotten', async () => {
    await theIssue();
    const nodes = [
      {
        name: 'skills',
        path: 'skills',
        kind: 'directory' as const,
        children: [{ name: 'a.png', path: 'skills/a.png', kind: 'file' as const, children: [] }],
      },
    ];
    sidebar.showTree(nodes, 'demo', ROOT, true);
    expect(openFolders()).toEqual([]);
  });
});

function rowOpen(path: string): boolean {
  return openFolders().includes(path);
}
