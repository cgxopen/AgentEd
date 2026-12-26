/**
 * Edit, Copy, Edit, Copy as Markdown and Ctrl+Shift+C in the whole application
 * (#910), asserted on what the clipboard holds and what the person reads. The
 * clipboard is the one of `test-support/system-clipboard.ts`, which says what
 * it cannot show.
 */
import { undoDepth } from '@tiptap/pm/history';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COPY_MESSAGES } from './app/copy-markdown';
import { MAX_MARKDOWN_COPY_BLOCKS } from './editor/clipboard-text';
import {
  byId,
  caretAtEnd,
  choose,
  click,
  isShown,
  openTo,
  press,
  select,
  selectImage,
  toasts,
  type,
} from './test-support/person';
import { type StartedApp, startApp, stopApp } from './test-support/started-app';
import { raiseCopy, systemClipboard } from './test-support/system-clipboard';

const A = '/d/a.md';
const BODY = '# Alpha\n\nline **bold** end\n\n![old](assets/p.png)\n';
const TEXT = `---\ntitle: One\n---\n\n${BODY}`;
const UNTOUCHED = { 'text/plain': 'as it was' };

let app: StartedApp;
let clipboard: ReturnType<typeof systemClipboard>;

async function start(text: string): Promise<void> {
  app = await startApp({ files: { [A]: text, '/d/assets/p.png': 'png' }, launchFile: A });
  clipboard = systemClipboard();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
}

const restart = async (text: string) => {
  clipboard.remove();
  await stopApp();
  await start(text);
};

/** What the person could lose to a command that only reads. */
const document_ = () => ({
  doc: app.editor.state.doc.toJSON(),
  selection: app.editor.state.selection.toJSON(),
  undo: undoDepth(app.editor.state),
  modified: isShown(byId('modified-indicator')),
  writes: [...app.process.writes],
});

beforeEach(() => start(TEXT));
afterEach(async () => {
  clipboard.remove();
  await stopApp();
});

describe('Copy as Markdown with nothing selected', () => {
  it.each([
    ['the entry', () => choose('menu-copy-markdown')],
    ['the chord', () => press('Ctrl+Shift+C')],
  ])('%s copies the whole file, metadata included, as text alone', async (_name, copy) => {
    caretAtEnd(app);
    await copy();
    expect(clipboard.held()).toEqual({ 'text/plain': TEXT });
    expect(toasts()).toBe('');
  });

  it('copies the document as it stands, not as it was saved', async () => {
    caretAtEnd(app);
    type(app, 'Z');
    await press('Ctrl+Shift+C');
    expect(clipboard.held()['text/plain']).toBe(`${TEXT.trimEnd()}Z\n`);
    expect(app.process.text(A)).toBe(TEXT);
  });

  it('keeps the line endings of the file and leaves its byte order mark out', async () => {
    const windows = TEXT.replace(/\n/g, '\r\n');
    await restart(`\ufeff${windows}`);
    await press('Ctrl+Shift+C');
    expect(clipboard.held()).toEqual({ 'text/plain': windows });
  });

  it('has no bound', async () => {
    const long = 'word\n\n'.repeat(MAX_MARKDOWN_COPY_BLOCKS + 1).trimEnd();
    await restart(`${long}\n`);
    await press('Ctrl+Shift+C');
    expect(clipboard.held()['text/plain'].length).toBe(long.length + 1);
  });

  it('an empty document says so, and the clipboard stays as it was', async () => {
    await restart('');
    await press('Ctrl+Shift+C');
    expect(clipboard.held()).toEqual(UNTOUCHED);
    expect(toasts()).toBe(COPY_MESSAGES.emptyDocument);
  });
});

describe('Copy as Markdown with a selection', () => {
  const plainOfCtrlC = () => raiseCopy()?.['text/plain'];

  it.each([
    ['a bold word', () => select(app, 'bold'), '**bold**'],
    ['a picture', () => selectImage(app), '![old](assets/p.png)'],
    [
      'Select All, without the metadata',
      () => void app.editor.chain().focus().selectAll().run(),
      BODY.trimEnd(),
    ],
  ])('%s: the text Ctrl+C writes, alone', async (_name, choice, expected) => {
    choice();
    app.editor.view.focus();
    expect(plainOfCtrlC()).toBe(expected);
    await press('Ctrl+Shift+C');
    expect(clipboard.held()).toEqual({ 'text/plain': expected });
    clipboard.held()['text/plain'] = 'other';
    await choose('menu-copy-markdown');
    expect(clipboard.held()).toEqual({ 'text/plain': expected });
  });

  it('a space alone is copied, as Ctrl+C copies it', async () => {
    select(app, ' ');
    expect(plainOfCtrlC()).toBe(' ');
    await press('Ctrl+Shift+C');
    expect(clipboard.held()).toEqual({ 'text/plain': ' ' });
  });

  it('has no bound, where Ctrl+C writes the words alone', async () => {
    const long = '**word**\n\n'.repeat(MAX_MARKDOWN_COPY_BLOCKS + 1).trimEnd();
    await restart(`${long}\n`);
    app.editor.chain().focus().selectAll().run();
    expect(plainOfCtrlC()).toBe(long.replaceAll('**', ''));
    await press('Ctrl+Shift+C');
    expect(clipboard.held()).toEqual({ 'text/plain': long });
    expect(toasts()).toBe('');
  });

  it('one that holds no text says so', async () => {
    await restart('');
    app.editor.chain().focus().selectAll().run();
    await press('Ctrl+Shift+C');
    expect(clipboard.held()).toEqual(UNTOUCHED);
    expect(toasts()).toBe(COPY_MESSAGES.emptySelection);
  });
});

describe('Copy', () => {
  it('puts both flavours there, those of Ctrl+C, and keeps the selection', async () => {
    select(app, 'bold');
    const ctrlC = raiseCopy();
    expect(Object.keys(ctrlC ?? {}).sort()).toEqual(['text/html', 'text/plain']);
    expect(ctrlC?.['text/html']).toContain('data-agented-copy=');
    const before = document_();
    await choose('menu-copy');
    expect(clipboard.held()).toEqual(ctrlC);
    expect(document_()).toEqual(before);
    expect(document.activeElement).toBe(app.editor.view.dom);
  });

  it('is greyed with nothing selected, and Copy as Markdown is not', async () => {
    caretAtEnd(app);
    expect((await openTo('menu-copy')).disabled).toBe(true);
    expect(byId<HTMLButtonElement>('menu-copy-markdown').disabled).toBe(false);
  });

  it('says so when the system refuses', async () => {
    select(app, 'bold');
    clipboard.refuse();
    await choose('menu-copy');
    expect(toasts()).toBe(COPY_MESSAGES.refused);
  });
});

describe('what the commands leave alone', () => {
  it('the text, the selection, the undo history, the modified state and the disk', async () => {
    caretAtEnd(app);
    type(app, 'Z');
    select(app, 'bold');
    const before = document_();
    await choose('menu-copy-markdown');
    await press('Ctrl+Shift+C');
    await choose('menu-copy');
    expect(document_()).toEqual(before);
  });

  it('a refusal is said, and the clipboard stays as it was', async () => {
    clipboard.refuse();
    await press('Ctrl+Shift+C');
    expect(clipboard.held()).toEqual(UNTOUCHED);
    expect(toasts()).toBe(COPY_MESSAGES.refused);
  });

  it.each([
    ['the metadata', () => byId('frontmatter-input').focus()],
    [
      'the Find field',
      async () => {
        await press('Ctrl+F');
        byId('search-input').focus();
      },
    ],
    ['the field of the link dialog', () => press('Ctrl+K')],
    [
      'a button of a dialog',
      async () => {
        await press('Ctrl+K');
        byId('link-cancel').focus();
      },
    ],
    ['a button of About', () => choose('menu-about')],
  ])('the chord does nothing in %s, and is claimed', async (_name, go) => {
    await go();
    const event = await press('Ctrl+Shift+C');
    expect(event.defaultPrevented).toBe(true);
    expect(clipboard.held()).toEqual(UNTOUCHED);
    expect(toasts()).toBe('');
  });

  it('the entry chosen from the metadata acts on the document', async () => {
    await click(byId('frontmatter-input'));
    byId('frontmatter-input').focus();
    await choose('menu-copy-markdown');
    expect(clipboard.held()).toEqual({ 'text/plain': TEXT });
  });
});
