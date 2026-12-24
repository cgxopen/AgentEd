/**
 * The joins `src/main.ts` makes outside the menu and the chords (#907): the
 * editor to the image folder and to the links, the header, the files panel,
 * the badges and their lists, the toolbar, the drop. One row or two for each;
 * the parts have their own tests. Not here, since layout decides them: the
 * room of the header (`watchHeaderRoom`) and the toolbar put right after the
 * panel is dragged.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  answer,
  byId,
  caretAtEnd,
  choose,
  click,
  isShown,
  press,
  question,
  select,
  selectImage,
  shownText,
  toasts,
  type,
} from './test-support/person';
import {
  type StartedApp,
  type StartOptions,
  settle,
  startApp,
  stopApp,
} from './test-support/started-app';

afterEach(stopApp);

const A = '/d/a.md';
const B = '/d/b.md';

async function start(text: string, options: StartOptions = {}): Promise<StartedApp> {
  const files = { [A]: text, [B]: '# Beta\n\n[back](a.md)\n', ...options.files };
  const app = await startApp({ ...options, files, launchFile: A });
  caretAtEnd(app);
  return app;
}

async function pastePicture(app: StartedApp): Promise<void> {
  const file = new File(['cat'], 'cat.png', { type: 'image/png' });
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: { files: [file], items: [], types: ['Files'], getData: () => '' },
  });
  app.editor.view.dom.dispatchEvent(event);
  await settle();
}

const link = () => document.querySelector('.ProseMirror a');
const treeRow = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('.sidebar-file-entry')].find((row) =>
    row.textContent?.endsWith(name),
  ) ?? null;
const buttonReading = (words: string, within = 'sidebar') =>
  [...byId(within).querySelectorAll('button')].find((b) => b.textContent === words) ?? null;

describe('a picture pasted into the document', () => {
  it('asks for the folder once, and a save writes the picture beside the file', async () => {
    const app = await start('line a\n');
    await pastePicture(app);
    expect(question()?.title).toBe('Create assets folder?');
    await answer('Continue');
    await press('Ctrl+S');
    const picture = app.process.paths().find((path) => path.startsWith('/d/assets/'));
    expect(app.process.text(picture as string)).toBe('cat');
    expect(app.process.text(A)).toContain(`](${(picture as string).slice('/d/'.length)})`);
  });

  it('in a document with no file asks where first, and says what to press next', async () => {
    const app = await startApp();
    app.process.savePicks.push('/d/new.md');
    await pastePicture(app);
    expect(byId('filename').textContent).toBe('new.md');
    await answer('Continue');
    expect(toasts()).toContain('Destination set');
    expect(app.process.writes).toEqual([]);
  });
});

describe('a picture chosen from Insert, Image', () => {
  it('in a document with no file asks where first, and says what to press next', async () => {
    const app = await startApp({ files: { '/pictures/cat.png': 'cat' } });
    app.process.openPicks.push('/pictures/cat.png');
    app.process.savePicks.push('/d/new.md');
    await choose('menu-insert-media');
    expect(byId('filename').textContent).toBe('new.md');
    await answer('Continue');
    expect(toasts()).toContain('Destination set');
    await press('Ctrl+S');
    expect(app.process.writes.sort()).toEqual(['/d/assets/cat.png', '/d/new.md']);
  });
});

describe('a link in the document', () => {
  it('Ctrl+click on a web address hands it to the system; a plain click does not', async () => {
    const app = await start('[web](https://example.com/)\n');
    await click(link());
    expect(app.process.asked('plugin:shell|open')).toEqual([]);
    await click(link(), { ctrlKey: true });
    expect(app.process.asked('plugin:shell|open')).toMatchObject([
      { path: 'https://example.com/' },
    ]);
  });

  it('Ctrl+click on a file opens it here; with Shift, in a window of its own', async () => {
    const app = await start('[to b](b.md)\n');
    await click(link(), { ctrlKey: true, shiftKey: true });
    expect(app.process.asked('open_document_window')).toEqual([{ path: B }]);
    expect(shownText()).toBe('to b');
    await click(link(), { ctrlKey: true });
    expect(shownText()).toBe('Betaback');
    expect(byId('filename').textContent).toBe('b.md');
  });

  it('a broken one is counted at the open, listed by the badge, and gone after a repair', async () => {
    const app = await start('text [gone](gone.md) end\n');
    await vi.waitFor(() => expect(byId('badge-links').textContent).toBe('Links: 1 broken'));
    await click(byId('badge-links'));
    expect(isShown(byId('links-popover'))).toBe(true);
    await click(byId('links-popover').querySelector('.links-row'));
    const { from, to } = app.editor.state.selection;
    expect(app.editor.state.doc.textBetween(from, to)).toBe('gone');

    await click(byId('badge-links'));
    // The search shuts the list, so one thing floats at a time.
    await press('Ctrl+F');
    expect(isShown(byId('links-popover'))).toBe(false);

    app.process.put('/d/gone.md', 'here');
    await press('Ctrl+S');
    expect(isShown(byId('badge-links'))).toBe(false);
  });

  it('followed into a folder below, it keeps the panel on the folder it lists', async () => {
    await start('[down](sub/c.md)\n', { files: { '/d/sub/c.md': 'deep\n' } });
    await click(byId('sidebar-toggle'));
    await click(link(), { ctrlKey: true });
    expect(shownText()).toBe('deep');
    expect(treeRow('b.md')).not.toBeNull();
  });
});

describe('the files panel', () => {
  it('its button opens it, and a file pressed opens in the window', async () => {
    await start('line a\n');
    await click(byId('sidebar-toggle'));
    expect(byId('sidebar-toggle').getAttribute('aria-expanded')).toBe('true');
    await click(treeRow('b.md'));
    expect(shownText()).toBe('Betaback');
  });

  it('checks the links of the folder and shows the links of the document', async () => {
    const app = await start('[to b](b.md)\n', { files: { '/d/c.md': '[no](none.md)\n' } });
    await click(byId('sidebar-toggle'));
    await click(buttonReading('Check links in this folder'));
    await vi.waitFor(() =>
      expect(byId('sidebar-links-status').textContent).toBe('1 broken link in 1 of 3 files'),
    );
    await click(buttonReading('Show links'));
    const section = byId('sidebar-links-section');
    expect(section.textContent).toContain('Links to · 1');
    expect(section.textContent).toContain('Linked from · 1');
    // Links to follows the link; Linked from opens the file that holds one.
    await click(section.querySelector('.links-section-row'));
    expect(shownText()).toBe('Betaback');

    await click(document.querySelector('.links-folder-file'));
    await click(byId('sidebar-tree').querySelector('.links-row'));
    expect(byId('filename').textContent).toBe('c.md');
    const { from, to } = app.editor.state.selection;
    expect(app.editor.state.doc.textBetween(from, to)).toBe('no');
  });

  it('its check of the folder follows a link repaired in the open document', async () => {
    const app = await start('[gone](gone.md)\n');
    await click(byId('sidebar-toggle'));
    await click(buttonReading('Check links in this folder'));
    const tree = byId('sidebar-tree');
    await vi.waitFor(() => expect(tree.textContent).toContain('1 broken link in 1 of 2 files'));
    app.process.put('/d/gone.md', 'here');
    await press('Ctrl+S');
    await vi.waitFor(() => expect(tree.textContent).toContain('No broken links in 2 files'));
  });

  it('follows a rename, and so do the links: one to the old name is broken', async () => {
    await start('[me](a.md)\n');
    await click(byId('sidebar-toggle'));
    await click(buttonReading('Check links in this folder'));
    await vi.waitFor(() => expect(buttonReading('Check again')).not.toBeNull());
    expect(isShown(byId('badge-links'))).toBe(false);

    await choose('menu-rename');
    byId<HTMLInputElement>('rename-name').value = 'z.md';
    await click(byId('rename-confirm'));
    expect(treeRow('z.md')).not.toBeNull();
    expect(treeRow('a.md')).toBeNull();
    expect(byId('sidebar-tree').textContent).toContain('A file was renamed since this check.');
    expect(byId('badge-links').textContent).toBe('Links: 1 broken');
  });

  it('its edge moved with the keys is remembered', async () => {
    await start('line a\n');
    const edge = byId('sidebar').querySelector('[role="separator"]');
    edge?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(`${localStorage.getItem('agented:sidebar-width')}px`).toBe(byId('sidebar').style.width);
  });
});

const PICTURE = '![p](assets/p.png)\n\nline a\n';
const files = { '/d/assets/p.png': 'png', '/d/assets/q.png': 'png' };

describe('a document that holds a picture', () => {
  it('looks at its folder once as it arrives', async () => {
    const app = await start(PICTURE, { files });
    expect(app.process.asked('plugin:fs|exists')).toEqual([
      { path: '/d/assets', options: undefined },
    ]);
  });

  it('shows the badge and the panel, with the picture it does not use in grey', async () => {
    await start(PICTURE, { files });
    expect(isShown(byId('badge-images'))).toBe(true);
    expect(isShown(byId('sidebar'))).toBe(true);
    expect(treeRow('p.png')?.className).not.toContain('sidebar-file-unused');
    expect(treeRow('q.png')?.className).toContain('sidebar-file-unused');
    await click(byId('badge-images'));
    expect(byId('assets-popover').textContent).toContain('holds 1 more file');
    // The search shuts it, so one thing floats at a time.
    await press('Ctrl+F');
    expect(isShown(byId('assets-popover'))).toBe(false);
  });

  it('the panel shut and opened again from its button keeps that picture in grey', async () => {
    await start(PICTURE, { files });
    await click(byId('sidebar-toggle'));
    expect(isShown(byId('sidebar'))).toBe(false);
    await click(byId('sidebar-toggle'));
    expect(isShown(byId('sidebar'))).toBe(true);
    expect(treeRow('p.png')?.className).not.toContain('sidebar-file-unused');
    expect(treeRow('q.png')?.className).toContain('sidebar-file-unused');
  });

  it('one of two pictures deleted turns grey at once, and the folder is not read again', async () => {
    const app = await start('![q](assets/q.png)\n\n![p](assets/p.png)\n', { files });
    const asked = app.process.asked('markdown_tree').length;
    expect(treeRow('q.png')?.className).not.toContain('sidebar-file-unused');
    selectImage(app);
    app.editor.commands.deleteSelection();
    expect(treeRow('q.png')?.className).toContain('sidebar-file-unused');
    await settle();
    expect(app.process.asked('markdown_tree')).toHaveLength(asked);
  });

  it('its last picture deleted: the badge goes, and the panel is drawn again', async () => {
    const app = await start(PICTURE, { files });
    const asked = app.process.asked('markdown_tree').length;
    type(app, 'Z');
    await settle();
    expect(app.process.asked('markdown_tree')).toHaveLength(asked);
    selectImage(app);
    app.editor.commands.deleteSelection();
    await settle();
    expect(isShown(byId('badge-images'))).toBe(false);
    expect(app.process.asked('markdown_tree')).toHaveLength(asked + 1);
    expect(treeRow('p.png')?.className).toContain('sidebar-file-unused');
  });
});

describe('the header and the bar over the text', () => {
  it('the search button opens the search', async () => {
    await start('line a\n');
    await click(byId('indicator-search'));
    expect(isShown(byId('search-panel'))).toBe(true);
  });

  it('Appearance draws the page in the mode pressed, and tells the process', async () => {
    const app = await start('line a\n', { stored: { 'agented:palette': 'default' } });
    await click(byId('appearance-menu-trigger'));
    await click(document.querySelector('[data-mode="dark"]'));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(app.process.asked('keep_page_colour')).toHaveLength(2);
  });

  it('the bar over a selection opens the link dialog, and the one of a picture', async () => {
    const app = await start(PICTURE, { files });
    const button = (title: string) =>
      document.querySelector(`#floating-toolbar button[title^="${title}"]`);
    const down = () => new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    select(app, 'line');
    expect(isShown(byId('floating-toolbar'))).toBe(true);
    button('Link')?.dispatchEvent(down());
    expect(isShown(byId('link-dialog'))).toBe(true);
    await click(byId('link-cancel'));
    selectImage(app);
    button('Image description')?.dispatchEvent(down());
    expect(isShown(byId('image-description-dialog'))).toBe(true);
  });

  it('a file dropped on the header does not take the page away', async () => {
    await start('line a\n');
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    byId('menubar').dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);
  });

  it('the tokens are those of the file, its metadata counted', async () => {
    await start('---\ntitle: One\n---\n\nline a\n');
    // The tokenizer is a chunk of its own, loaded after the start.
    await vi.waitFor(() => expect(byId('token-number').title).not.toContain('estimate'), 5000);
    const { encode } = await import('gpt-tokenizer/encoding/cl100k_base');
    const tokens = encode('---\ntitle: One\n---\n\nline a\n').length;
    await vi.waitFor(() => expect(byId('token-number').textContent).toBe(String(tokens)));
  });
});
