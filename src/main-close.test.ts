/**
 * The close of the window through the whole application (#907, R-C3). The
 * close request is the event Tauri sends for the button of the title bar,
 * Alt+F4 and a quit; the row asserts the question as well as the window, since
 * a window nothing listens for is not destroyed either.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  answer,
  byId,
  caretAtEnd,
  choose,
  click,
  question,
  shownText,
  type,
} from './test-support/person';
import { type StartedApp, settle, startApp, stopApp } from './test-support/started-app';

afterEach(stopApp);

const A = '/d/a.md';
const TEXT = '# Alpha\n\nline a\n';
const ASKED = {
  title: 'Unsaved changes',
  words: 'a.md has unsaved changes.\nWhat do you want to do before closing the window?',
};

async function started(edited: boolean, system?: 'windows'): Promise<StartedApp> {
  const app = await startApp({ files: { [A]: TEXT }, launchFile: A, system });
  caretAtEnd(app);
  if (edited) type(app, 'Z');
  return app;
}

async function closeWindow(app: StartedApp): Promise<void> {
  await app.process.send('tauri://close-requested');
  await settle();
}

describe('the close of the window', () => {
  it('with nothing unsaved it closes, and nothing is asked', async () => {
    const app = await started(false);
    await closeWindow(app);
    expect(question()).toBeNull();
    expect(app.process.destroyed()).toBe(true);
    expect(app.process.writes).toEqual([]);
  });

  it('with unsaved text it asks; Cancel keeps the window and the text', async () => {
    const app = await started(true);
    await closeWindow(app);
    expect(question()).toEqual(ASKED);
    expect(app.process.destroyed()).toBe(false);

    await answer('Cancel');
    expect(question()).toBeNull();
    expect(app.process.destroyed()).toBe(false);
    expect(shownText()).toBe('Alphaline aZ');
    expect(app.process.text(A)).toBe(TEXT);

    await closeWindow(app);
    expect(question()).toEqual(ASKED);
  });

  it('Discard closes it and writes nothing', async () => {
    const app = await started(true);
    await closeWindow(app);
    await answer('Discard');
    expect(app.process.destroyed()).toBe(true);
    expect(app.process.text(A)).toBe(TEXT);
  });

  it('Save writes the file, then closes it', async () => {
    const app = await started(true);
    await closeWindow(app);
    await answer('Save');
    expect(app.process.text(A)).toBe('# Alpha\n\nline aZ\n');
    expect(app.process.destroyed()).toBe(true);
  });

  it('the button AgentEd draws on Windows asks the same', async () => {
    const app = await started(true, 'windows');
    await click(document.querySelector('.window-caption-close'));
    expect(question()).toEqual(ASKED);
    expect(app.process.destroyed()).toBe(false);
  });

  it('a guard that could not be installed is said on screen', async () => {
    const app = await startApp({
      refuses: { 'plugin:event|listen tauri://close-requested': 'refused' },
    });
    expect(question()?.title).toBe('Close protection unavailable');
    expect(question()?.words).toContain('Please save your work manually');
    expect(app.takeErrors()).toHaveLength(2);
  });
});

describe('File, Close file', () => {
  it('asks about unsaved text, and the window stays', async () => {
    const app = await started(true);
    await choose('menu-close');
    expect(question()?.words).toContain('before closing?');
    await answer('Discard');
    expect(shownText()).toBe('');
    expect(byId('filename').textContent).toBe('Untitled');
    expect(app.process.destroyed()).toBe(false);
    expect(app.process.text(A)).toBe(TEXT);
  });
});
