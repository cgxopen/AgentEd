/**
 * What each chord does in the whole application (#907): the commands
 * `src/main.ts` hands `setupKeyboard`, and the listeners of the search it
 * installs. `keyboard.test.ts` holds which handler each chord calls. Row 2 of
 * the start, Ctrl+S over a file handed over, is in `main-start.test.ts`.
 */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { byId, caretAtEnd, isShown, press, question, shownText, type } from './test-support/person';
import { type StartedApp, startApp, stopApp } from './test-support/started-app';

const A = '/d/a.md';
const TEXT = '---\ntitle: One\n---\n\nline a\n';

let app: StartedApp;

beforeEach(async () => {
  app = await startApp({ files: { [A]: TEXT, '/d/b.md': '# Beta\n' }, launchFile: A });
  caretAtEnd(app);
});
afterEach(stopApp);

it('Ctrl+S writes the file, and opens no dialog', async () => {
  type(app, 'Z');
  await press('Ctrl+S');
  expect(app.process.text(A)).toBe('---\ntitle: One\n---\n\nline aZ\n');
  expect(app.process.asked('plugin:dialog|open')).toEqual([]);
  expect(question()).toBeNull();
});

it('Ctrl+S on a document with no file asks where, once', async () => {
  await stopApp();
  app = await startApp();
  type(app, 'new');
  app.process.savePicks.push('/d/new.md');
  await press('Ctrl+S');
  expect(app.process.asked('plugin:dialog|save')).toHaveLength(1);
  expect(app.process.text('/d/new.md')).toBe('new\n');
});

it('Ctrl+O shows the file chosen, and writes none', async () => {
  app.process.openPicks.push('/d/b.md');
  await press('Ctrl+O');
  expect(shownText()).toBe('Beta');
  expect(app.process.writes).toEqual([]);
});

it('Ctrl+K opens the link dialog', async () => {
  await press('Ctrl+K');
  expect(isShown(byId('link-dialog'))).toBe(true);
  expect(document.querySelector('.ProseMirror pre')).toBeNull();
});

it('Ctrl+Shift+K makes a code block, and takes it away again', async () => {
  await press('Ctrl+Shift+K');
  expect(document.querySelector('.ProseMirror pre')?.textContent).toContain('line a');
  await press('Ctrl+Shift+K');
  expect(document.querySelector('.ProseMirror pre')).toBeNull();
  expect(shownText()).toBe('line a');
});

it('Ctrl+P prints with the metadata open, and folds it after', async () => {
  const panel = byId<HTMLDetailsElement>('frontmatter-panel');
  let openAtPrint: boolean | null = null;
  app.print.mockImplementation(() => {
    openAtPrint = panel.open;
  });
  panel.open = false;
  await press('Ctrl+P');
  expect(openAtPrint).toBe(true);
  window.dispatchEvent(new Event('afterprint'));
  expect(panel.open).toBe(false);
});

it('Ctrl+Shift+E opens the files panel over the folder, and shuts it', async () => {
  await press('Ctrl+Shift+E');
  expect(isShown(byId('sidebar'))).toBe(true);
  expect(byId('sidebar-tree').textContent).toContain('b.md');
  expect(localStorage.getItem('agented:sidebar-open')).toBe('open');
  await press('Ctrl+Shift+E');
  expect(isShown(byId('sidebar'))).toBe(false);
  expect(localStorage.getItem('agented:sidebar-open')).toBe('shut');
});

it('Ctrl+F opens the search', async () => {
  await press('Ctrl+F');
  expect(isShown(byId('search-panel'))).toBe(true);
});
