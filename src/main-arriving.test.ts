/**
 * Routes 1 and 2 of #838 through the whole application (#907): a save, and a
 * second open, while a document is still arriving. The window is the read of
 * its image, held open here. `one-document-at-a-time.test.ts` holds every
 * route over the parts; these two hold that the application is made of them.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { byId, caretAtEnd, press, question, shownText, type } from './test-support/person';
import { settle, startApp, stopApp } from './test-support/started-app';

afterEach(stopApp);

const [A, B, C, IMAGE] = ['/d/a.md', '/d/b.md', '/d/c.md', '/d/assets/p.png'];
const FILES = {
  [A]: '# Alpha\n\nline a\n',
  [B]: '---\ntitle: Beta\n---\n# Beta\n\n![p](assets/p.png)\n\nline b\n',
  [C]: '# Gamma\n\nline c\n',
  [IMAGE]: 'png',
};

describe('while a document with an image arrives', () => {
  it('route 1: Ctrl+S writes nothing of the document on screen into its file', async () => {
    const app = await startApp({ files: FILES, launchFile: A });
    app.process.openPicks.push(B);
    const arrive = app.process.holdRead(IMAGE);
    await press('Ctrl+O');
    expect(shownText()).toBe('Alphaline a');

    await press('Ctrl+S');
    expect(app.process.text(B)).toBe(FILES[B]);
    expect(app.process.text(A)).toBe(FILES[A]);

    arrive();
    await settle();
    expect(shownText()).toBe('Betaline b');
    expect(byId('filename').textContent).toBe('b.md');
    expect(app.process.text(B)).toBe(FILES[B]);
    expect(question()).toBeNull();
  });

  it('route 2: a second open wins, and its file never holds the first', async () => {
    const app = await startApp({ files: FILES, launchFile: A });
    app.process.openPicks.push(B, C);
    const arrive = app.process.holdRead(IMAGE);
    await press('Ctrl+O');
    await press('Ctrl+O');
    expect(shownText()).toBe('Gammaline c');

    arrive();
    await settle();
    caretAtEnd(app);
    type(app, 'Z');
    await press('Ctrl+S');

    expect(app.process.text(C)).toBe('# Gamma\n\nline cZ\n');
    expect(app.process.text(B)).toBe(FILES[B]);
    expect(app.process.writes).toEqual([C]);
    expect(shownText()).toBe('Gammaline cZ');
    expect(question()).toBeNull();
  });
});
