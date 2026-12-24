/**
 * What each entry of the menu does in the whole application (#907): the
 * command `src/main.ts` hands each key of `setupMenu`. `menu.test.ts` holds
 * which key each entry calls; these rows hold what is behind the key, asserted
 * on what a person or the disk sees. An object `main.ts` spreads from another
 * module has the tests of that module, and one entry here holds that it is
 * spread. `choose` refuses a greyed entry, so each row holds its reading too.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  answer,
  byId,
  caretAtEnd,
  choose,
  click,
  isShown,
  openTo,
  question,
  select,
  selectImage,
  shownText,
  type,
} from './test-support/person';
import { type StartedApp, startApp, stopApp } from './test-support/started-app';

const A = '/d/a.md';
const B = '/d/b.md';
const TEXT = '# Alpha\n\nline a line\n';
const PICTURE = '![old](assets/p.png)\n';
const RECENT = 'agented:recent-files';

let app: StartedApp;

async function start(files: Record<string, string> = {}): Promise<void> {
  app = await startApp({
    files: { [A]: TEXT, [B]: '# Beta\n', '/d/assets/p.png': 'png', ...files },
    launchFile: A,
  });
  caretAtEnd(app);
}

const html = () => document.querySelector('.ProseMirror')?.innerHTML ?? '';
const inEditor = (selector: string) => document.querySelector(`.ProseMirror ${selector}`);
const recent = () => JSON.parse(localStorage.getItem(RECENT) ?? '[]') as string[];

afterEach(stopApp);

describe('File', () => {
  beforeEach(() => start());

  it('New empties the window', async () => {
    await choose('menu-new');
    expect(shownText()).toBe('');
    expect(byId('filename').textContent).toBe('Untitled');
    expect(app.process.writes).toEqual([]);
  });

  it('New from Template asks which one and puts it on screen', async () => {
    await choose('menu-new-from-template');
    await click(document.querySelector('[data-template="blank-frontmatter"] button'));
    expect(byId('filename').textContent).toBe('Untitled');
    expect(byId<HTMLTextAreaElement>('frontmatter-input').value).toContain('title:');
  });

  it('Open shows the file chosen', async () => {
    app.process.openPicks.push(B);
    await choose('menu-open');
    expect(shownText()).toBe('Beta');
    expect(app.process.writes).toEqual([]);
  });

  it('Open Recent opens the file pressed, and Clear forgets them all', async () => {
    app.process.openPicks.push(B);
    await choose('menu-open');
    expect(recent()).toEqual([B, A]);
    await choose('menu-open-recent');
    await click(document.querySelector('#menu-recent button[title="/d/a.md"]'));
    expect(shownText()).toBe('Alphaline a line');

    await choose('menu-open-recent');
    await click(byId('menu-recent-clear'));
    expect(recent()).toEqual([]);
    expect((await openTo('menu-open-recent')).disabled).toBe(true);
    expect(shownText()).toBe('Alphaline a line');
  });

  it('Save writes the file', async () => {
    type(app, 'Z');
    await choose('menu-save');
    expect(app.process.text(A)).toBe('# Alpha\n\nline a lineZ\n');
    expect(app.process.writes).toEqual([A]);
    expect(shownText()).toBe('Alphaline a lineZ');
  });

  it('Save As writes the file chosen and leaves the first as it was', async () => {
    type(app, 'Z');
    app.process.savePicks.push('/d/new.md');
    await choose('menu-save-as');
    expect(app.process.text('/d/new.md')).toBe('# Alpha\n\nline a lineZ\n');
    expect(app.process.text(A)).toBe(TEXT);
    expect(byId('filename').textContent).toBe('new.md');
  });

  it('Rename asks the name, renames the file and follows it', async () => {
    await choose('menu-rename');
    expect(byId<HTMLInputElement>('rename-name').value).toBe('a.md');
    byId<HTMLInputElement>('rename-name').value = 'z.md';
    await click(byId('rename-confirm'));
    expect(app.process.paths()).toEqual(['/d/assets/p.png', B, '/d/z.md']);
    expect(byId('filename').textContent).toBe('z.md');
    expect(recent()).toEqual(['/d/z.md']);
    type(app, 'Z');
    await choose('menu-save');
    expect(app.process.text('/d/z.md')).toBe('# Alpha\n\nline a lineZ\n');
  });

  it('a rename of a file another program changed asks first', async () => {
    app.process.put(A, 'changed\n');
    await choose('menu-rename');
    byId<HTMLInputElement>('rename-name').value = 'z.md';
    await click(byId('rename-confirm'));
    expect(question()?.title).toBe('File changed on disk');
    await answer('Cancel');
    expect(app.process.text(A)).toBe('changed\n');
    expect(byId('filename').textContent).toBe('a.md');
  });

  it('a rename the process refuses says why', async () => {
    await stopApp();
    app = await startApp({
      files: { [A]: TEXT },
      launchFile: A,
      refuses: { rename_document: 'the disk said no' },
    });
    await choose('menu-rename');
    await click(byId('rename-confirm'));
    expect(question()?.title).toBe('Not renamed');
    expect(byId('filename').textContent).toBe('a.md');
    app.takeErrors();
  });

  it('Export to PDF asks where and writes there, and no print dialog opens', async () => {
    app.process.savePicks.push('/d/a.pdf');
    await choose('menu-export-pdf');
    const [asked] = app.process.asked('plugin:dialog|save');
    expect(asked.options).toMatchObject({ defaultPath: '/d/a.pdf' });
    expect(app.process.asked('export_pdf')).toEqual([{ path: '/d/a.pdf' }]);
    expect(app.print).not.toHaveBeenCalled();
  });

  it('Print opens the print dialog, and asks for no file', async () => {
    await choose('menu-print');
    expect(app.print).toHaveBeenCalledTimes(1);
    expect(app.process.asked('plugin:dialog|save')).toEqual([]);
    expect(app.process.asked('export_pdf')).toEqual([]);
  });

  it('Close file empties the window and writes nothing', async () => {
    await choose('menu-close');
    expect(shownText()).toBe('');
    expect(app.process.writes).toEqual([]);
    expect(app.process.destroyed()).toBe(false);
  });
});

describe('Edit', () => {
  beforeEach(() => start());

  const find = (words: string) => {
    const input = byId<HTMLInputElement>('search-input');
    input.value = words;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    // The search waits for a pause in the typing before it counts.
    return vi.waitFor(() => expect(byId('search-count').textContent).not.toBe('No results'));
  };
  const replaceRow = () => document.querySelector('.search-row-replace');

  it('Find opens the search without the replace row', async () => {
    await choose('menu-find');
    expect(isShown(byId('search-panel'))).toBe(true);
    expect(isShown(replaceRow())).toBe(false);
  });

  it('Replace opens it with the replace row', async () => {
    await choose('menu-replace');
    expect(isShown(replaceRow())).toBe(true);
  });

  it('Find Next and Find Previous move between the matches, each its own way', async () => {
    await start3Matches();
    const first = byId('search-count').textContent;
    await choose('menu-find-next');
    const second = byId('search-count').textContent;
    expect([first, second]).toEqual(['1 of 3', '2 of 3']);
    await choose('menu-find-prev');
    expect(byId('search-count').textContent).toBe('1 of 3');
  });

  async function start3Matches(): Promise<void> {
    await stopApp();
    await start({ [A]: 'one\n\none\n\none\n' });
    await choose('menu-find');
    await find('one');
  }

  it('Undo and Redo are offered over a step, and take it back and forth', async () => {
    expect((await openTo('menu-undo')).disabled).toBe(true);
    await click(document.body);
    type(app, 'Z');
    await choose('menu-undo');
    expect(shownText()).toBe('Alphaline a line');
    // Back at the saved text, so nothing is unsaved (#441).
    expect(isShown(byId('modified-indicator'))).toBe(false);
    await choose('menu-redo');
    expect(shownText()).toBe('Alphaline a lineZ');
  });

  it('Select All takes the whole document', async () => {
    await choose('menu-select-all');
    const { from, to } = app.editor.state.selection;
    expect(app.editor.state.doc.textBetween(from, to)).toBe('Alphaline a line');
  });

  it('Formatting toolbar shows the bar at the caret', async () => {
    expect(isShown(byId('floating-toolbar'))).toBe(false);
    await choose('menu-format-toolbar');
    expect(isShown(byId('floating-toolbar'))).toBe(true);
  });

  it('Image description writes the words given to the picture', async () => {
    await stopApp();
    await start({ [A]: PICTURE });
    selectImage(app);
    await choose('menu-image-description');
    expect(byId<HTMLInputElement>('image-description-text').value).toBe('old');
    byId<HTMLInputElement>('image-description-text').value = 'new';
    await click(byId('image-description-confirm'));
    await choose('menu-save');
    expect(app.process.text(A)).toBe('![new](assets/p.png)\n');
  });

  it('Spell check turns the checking of the editor on', async () => {
    expect(document.querySelector('.ProseMirror')?.getAttribute('spellcheck')).toBe('false');
    await choose('menu-spellcheck');
    expect(document.querySelector('.ProseMirror')?.getAttribute('spellcheck')).toBe('true');
    expect(byId('menu-spellcheck').textContent).toContain('On');
  });
});

describe('Insert', () => {
  beforeEach(() => start());

  it('Table asks the size and makes it', async () => {
    await choose('menu-insert-table');
    await click(byId('table-confirm'));
    expect(document.querySelectorAll('.ProseMirror tr')).toHaveLength(3);
  });

  it('Image asks for the file, then for the folder, and a save writes both', async () => {
    await stopApp();
    app = await startApp({ files: { [A]: TEXT, '/pictures/cat.png': 'cat' }, launchFile: A });
    caretAtEnd(app);
    app.process.openPicks.push('/pictures/cat.png');
    await choose('menu-insert-media');
    expect(question()?.title).toBe('Create assets folder?');
    await answer('Continue');
    expect(inEditor('img')).not.toBeNull();
    expect(app.process.writes).toEqual([]);
    await choose('menu-save');
    expect(app.process.text('/d/assets/cat.png')).toBe('cat');
    expect(app.process.text(A)).toContain('](assets/cat.png)');
  });

  it('Link asks the address and makes the words a link', async () => {
    select(app, 'line a');
    await choose('menu-insert-link');
    expect(isShown(byId('link-dialog'))).toBe(true);
    byId<HTMLInputElement>('link-url').value = 'b.md';
    await click(byId('link-confirm'));
    await choose('menu-save');
    expect(app.process.text(A)).toBe('# Alpha\n\n[line a](b.md) line\n');
  });

  it('Code Block makes one, and inside one makes another', async () => {
    await choose('menu-insert-code-block');
    expect(document.querySelectorAll('.ProseMirror pre')).toHaveLength(1);
    await choose('menu-insert-code-block');
    expect(document.querySelectorAll('.ProseMirror pre')).toHaveLength(2);
  });

  it('Checklist makes a checklist', async () => {
    await choose('menu-insert-checklist');
    expect(inEditor('input[type="checkbox"]')).not.toBeNull();
    expect(inEditor('hr')).toBeNull();
  });

  it('Horizontal Rule makes a rule', async () => {
    await choose('menu-insert-horizontal-rule');
    expect(inEditor('hr')).not.toBeNull();
  });

  it('Footnote writes the mark and its note', async () => {
    await choose('menu-insert-footnote');
    await choose('menu-save');
    expect(app.process.text(A)).toContain('line a line[^1]\n\n[^1]:');
  });

  it('Metadata puts the block chosen in the panel, and the document is unsaved', async () => {
    await choose('menu-insert-metadata');
    await click(byId('menu-insert-metadata-document'));
    expect(byId<HTMLTextAreaElement>('frontmatter-input').value).toContain('title: a');
    expect(isShown(byId('modified-indicator'))).toBe(true);
    await choose('menu-save');
    expect(app.process.text(A)).toMatch(/^---\ntitle: a\n/);
  });

  it('Emoji opens the palette', async () => {
    expect(document.querySelector('[class*="emoji"]')).toBeNull();
    await choose('menu-insert-emoji');
    expect(document.querySelector('[class*="emoji"]')).not.toBeNull();
  });
});

describe('Table, and what is greyed', () => {
  it('outside a table nothing of it is offered; inside, Delete Table takes it away', async () => {
    await start();
    expect((await openTo('menu-table-delete-table')).disabled).toBe(true);
    expect(byId<HTMLButtonElement>('menu-image-description').disabled).toBe(true);
    await choose('menu-insert-table');
    await click(byId('table-confirm'));
    await choose('menu-table-add-row-below');
    expect(document.querySelectorAll('.ProseMirror tr')).toHaveLength(4);
    await choose('menu-table-delete-table');
    expect(html()).not.toContain('<table');
  });

  it('on a picture no code block is offered; in a code block no link and no footnote', async () => {
    await start({ [A]: `${PICTURE}\n\`\`\`\ncode\n\`\`\`\n` });
    selectImage(app);
    expect((await openTo('menu-insert-code-block')).disabled).toBe(true);
    expect(byId<HTMLButtonElement>('menu-image-description').disabled).toBe(false);
    await click(document.body);
    select(app, 'code');
    expect((await openTo('menu-insert-link')).disabled).toBe(true);
    expect(byId<HTMLButtonElement>('menu-insert-footnote').disabled).toBe(true);
    expect(byId<HTMLButtonElement>('menu-insert-code-block').disabled).toBe(false);
  });
});

describe('Help', () => {
  beforeEach(() => start());

  it('Keyboard Shortcuts opens that help in its own window, and User Guide the other', async () => {
    await choose('menu-help-shortcuts');
    expect(app.process.asked('open_help_window')).toEqual([{ name: 'shortcuts' }]);
    await choose('menu-help-guide');
    expect(app.process.asked('open_help_window')[1]).toEqual({ name: 'guide' });
    expect(shownText()).toBe('Alphaline a line');
  });

  it('a help window that did not open is said', async () => {
    await stopApp();
    app = await startApp({ refuses: { open_help_window: 'no window' } });
    await choose('menu-help-guide');
    expect(question()?.words).toBe('The help window did not open.\n\nno window');
    app.takeErrors();
  });

  it('About names the application', async () => {
    await choose('menu-about');
    expect(question()?.title).toBe('About AgentEd');
  });
});
