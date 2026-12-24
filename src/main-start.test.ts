/**
 * The start of the application, `src/main.ts` run whole (#907): what is on
 * screen, what the process was asked, and what a failure of it says. What
 * these rows cannot see is written at the head of `test-support/started-app.ts`.
 */
import { invoke } from '@tauri-apps/api/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  byId,
  caretAtEnd,
  choose,
  click,
  isShown,
  openTo,
  press,
  question,
  shownText,
  type,
} from './test-support/person';
import { type StartedApp, settle, startApp, stopApp } from './test-support/started-app';
import { NO_RELATED_ITEMS } from './ui/sidebar';

afterEach(stopApp);

const A = '/d/a.md';
const B = '/d/b.md';
const FILES = { [A]: '# Alpha\n\nline a\n', [B]: '# Beta\n\nline b\n' };

const commands = (app: StartedApp) => app.process.calls.map((c) => c.command);

describe('a start with nothing', () => {
  it('ends with an empty editor, the window asked to show, and no question', async () => {
    const app = await startApp();
    expect(shownText()).toBe('');
    expect(app.editor.isEditable).toBe(true);
    expect(byId('filename').textContent).toBe('Untitled');
    expect(app.process.asked('show_window_themed')).toHaveLength(1);
    expect(app.process.asked('keep_page_colour')).toHaveLength(1);
    expect(question()).toBeNull();
    expect(app.process.writes).toEqual([]);
    // `stopApp` asserts no console.error and no command the mock does not know.
  });

  it('offers no Close and no Rename, since there is no document', async () => {
    await startApp();
    expect((await openTo('menu-close')).disabled).toBe(true);
    expect(byId<HTMLButtonElement>('menu-rename').disabled).toBe(true);
  });

  it('a letter typed and taken back leaves nothing unsaved', async () => {
    const app = await startApp();
    type(app, 'Z');
    expect(isShown(byId('modified-indicator'))).toBe(true);
    app.editor.commands.undo();
    expect(isShown(byId('modified-indicator'))).toBe(false);
  });

  it('a command the process does not have is refused and kept by its name', async () => {
    const app = await startApp();
    await expect(invoke('a_command_of_tomorrow')).rejects.toThrow('a_command_of_tomorrow');
    expect(app.process.unknown.splice(0)).toEqual(['a_command_of_tomorrow']);
  });
});

describe('a start with a file', () => {
  it('shows it, and an edit and Ctrl+S write that file and no other', async () => {
    const app = await startApp({ files: FILES, launchFile: A });
    expect(shownText()).toBe('Alphaline a');
    expect(byId('filename').textContent).toBe('a.md');
    expect(isShown(byId('modified-indicator'))).toBe(false);

    caretAtEnd(app);
    type(app, 'Z');
    expect(isShown(byId('modified-indicator'))).toBe(true);
    await press('Ctrl+S');

    expect(app.process.writes).toEqual([A]);
    expect(app.process.text(A)).toBe('# Alpha\n\nline aZ\n');
    expect(app.process.text(B)).toBe(FILES[B]);
    expect(isShown(byId('modified-indicator'))).toBe(false);
    expect(question()).toBeNull();
  });

  it('shows its metadata in the panel, and counts its words', async () => {
    await startApp({ files: { [A]: '---\ntitle: One\n---\n\none two three\n' }, launchFile: A });
    expect(isShown(byId('frontmatter-panel'))).toBe(true);
    expect(byId<HTMLTextAreaElement>('frontmatter-input').value).toBe('title: One');
    expect(byId('word-count').textContent).toBe('3 words');
  });

  it('a file handed over later opens in its place', async () => {
    const app = await startApp({ files: FILES, launchFile: A });
    await app.process.send('file-open', B);
    await settle();
    expect(shownText()).toBe('Betaline b');
    expect(byId('filename').textContent).toBe('b.md');
  });

  it('a file that is not markdown is refused, and says so', async () => {
    const app = await startApp({ files: { '/d/a.exe': 'x' }, launchFile: '/d/a.exe' });
    expect(question()?.words).toContain('a.exe');
    expect(shownText()).toBe('');
    expect(app.takeErrors()).toHaveLength(1);
  });
});

describe('a window opened for a help', () => {
  it('shows it under its name, with nothing unsaved', async () => {
    const app = await startApp({ launchHelp: 'guide' });
    expect(byId('filename').textContent).toBe('User Guide');
    expect(shownText().length).toBeGreaterThan(1000);
    expect(isShown(byId('modified-indicator'))).toBe(false);
    expect(app.process.writes).toEqual([]);
  });

  it('says so where the process does not answer', async () => {
    const app = await startApp({ refuses: { take_launch_help: 'no answer' } });
    expect(question()).toEqual({
      title: 'Help',
      words: 'The help did not open in this window.\n\nno answer',
    });
    expect(app.takeErrors()).toHaveLength(1);
  });
});

describe('what the last session left', () => {
  it('the theme is on the page and the size on the window before the window is shown', async () => {
    const app = await startApp({
      stored: {
        'agented:theme': 'dark',
        'agented:palette': 'solarized',
        'agented:window-size': '{"width":900,"height":700,"maximized":false}',
      },
    });
    expect(document.documentElement.getAttribute('data-theme')).toBe('solarized-dark');
    const asked = commands(app);
    expect(asked).toContain('plugin:window|set_size');
    expect(asked.indexOf('plugin:window|set_size')).toBeLessThan(
      asked.indexOf('show_window_themed'),
    );
  });

  it('a window resized is remembered', async () => {
    const app = await startApp();
    await app.process.send('tauri://resize', { width: 1, height: 1 });
    // `WRITE_DELAY_MS` of `window-size.ts` is 500.
    await new Promise((resolve) => setTimeout(resolve, 520));
    expect(JSON.parse(localStorage.getItem('agented:window-size') ?? 'null')).toEqual({
      width: window.innerWidth,
      height: window.innerHeight,
      maximized: false,
    });
  });

  it('the keys no version reads any more are gone', async () => {
    await startApp({ stored: { 'agented:workspace': '/old' } });
    expect(localStorage.getItem('agented:workspace')).toBeNull();
  });

  it('a files panel left open is open for the document that arrives', async () => {
    await startApp({ files: FILES, launchFile: A, stored: { 'agented:sidebar-open': 'open' } });
    expect(isShown(byId('sidebar'))).toBe(true);
    expect(byId('sidebar-tree').textContent).toContain('b.md');
  });

  it('the width of the files panel is the one it was dragged to', async () => {
    await startApp({ stored: { 'agented:sidebar-width': '321' } });
    expect(byId('sidebar').style.width).toBe('321px');
  });
});

describe('the window of each system', () => {
  it('Windows: the caption buttons are drawn in the header', async () => {
    const app = await startApp({ system: 'windows' });
    expect(byId('menubar').classList.contains('window-frame-own')).toBe(true);
    document.querySelector<HTMLElement>('.window-caption-minimize')?.click();
    expect(app.process.asked('plugin:window|minimize')).toHaveLength(1);
  });

  it('Linux: the system draws them, and the header holds none', async () => {
    await startApp();
    expect(document.querySelector('.window-caption')).toBeNull();
    expect(byId('menubar').className).not.toContain('window-frame');
  });

  it('macOS: the header is the title bar, the chords are Cmd, and Cmd+S saves', async () => {
    const app = await startApp({ system: 'macos', files: FILES, launchFile: A });
    expect(byId('menubar').classList.contains('window-frame-overlay')).toBe(true);
    expect(byId('menu-save').title).toBe('Cmd+S');
    caretAtEnd(app);
    type(app, 'Z');
    await press('Cmd+S');
    expect(app.process.text(A)).toBe('# Alpha\n\nline aZ\n');
  });

  it('macOS: one window of several tells the process what it holds', async () => {
    const app = await startApp({ system: 'macos', files: FILES, launchFile: A });
    expect(app.process.asked('report_window_state')).toEqual([]);
    await app.process.send('window-coordination');
    await settle();
    expect(app.process.asked('report_window_state').at(-1)).toEqual({
      title: 'a.md',
      unsaved: false,
      untouched: false,
    });
    type(app, 'Z');
    await settle();
    expect(app.process.asked('report_window_state').at(-1)).toHaveProperty('unsaved', true);
    await app.process.send('file-open', B);
    await settle();
    expect(question()?.title).toBe('Unsaved changes');
  });

  it('macOS: a report that fails says to save before quitting', async () => {
    const app = await startApp({ system: 'macos', refuses: { report_window_state: 'gone' } });
    await app.process.send('window-coordination');
    await settle();
    expect(question()?.title).toBe('Unsaved changes not reported');
    expect(app.takeErrors()).toHaveLength(2);
  });

  it('macOS: Paste and Match Style of the Edit menu pastes the words alone', async () => {
    const app = await startApp({ system: 'macos' });
    const paste = async () => {
      const event = new Event('paste', { bubbles: true, cancelable: true });
      const data: Record<string, string> = { 'text/html': '<b>bold</b>', 'text/plain': 'bold' };
      Object.defineProperty(event, 'clipboardData', {
        value: { getData: (kind: string) => data[kind] ?? '', types: Object.keys(data), files: [] },
      });
      app.editor.view.dom.dispatchEvent(event);
      await settle();
    };
    await app.process.send('paste-as-plain-text');
    await paste();
    expect(shownText()).toBe('bold');
    expect(document.querySelector('.ProseMirror strong')).toBeNull();
    await paste();
    expect(document.querySelector('.ProseMirror strong')).not.toBeNull();
  });
});

describe('a browser tab, with no process', () => {
  /** The handles a browser gives for one document and the folder it is in. */
  function pickers(text: string, withPicture = true): void {
    const file = (name: string, content: string) => ({
      kind: 'file',
      name,
      getFile: async () => new File([content], name),
      isSameEntry: async (other: { name: string }) => other.name === name,
    });
    const folder = (name: string, entries: Array<{ name: string; kind: string }>) => {
      const named = (wanted: string, kind: string) => async () => {
        const entry = entries.find((e) => e.name === wanted && e.kind === kind);
        if (entry === undefined) throw new DOMException(wanted, 'NotFoundError');
        return entry;
      };
      return {
        kind: 'directory',
        name,
        resolve: async (other: { name: string }) => [other.name],
        getFileHandle: (wanted: string) => named(wanted, 'file')(),
        getDirectoryHandle: (wanted: string) => named(wanted, 'directory')(),
        async *values() {
          yield* entries;
        },
      };
    };
    const document = file('a.md', text);
    vi.stubGlobal('showOpenFilePicker', async () => [document]);
    vi.stubGlobal('showDirectoryPicker', async () =>
      folder('d', [document, ...(withPicture ? [folder('assets', [file('p.png', 'png')])] : [])]),
    );
  }
  afterEach(() => void vi.unstubAllGlobals());

  it('offers the folder of a document with a picture, and lists it once given', async () => {
    pickers('![p](assets/p.png)\n');
    await startApp({ web: true });
    await press('Ctrl+O');
    const offer = document.querySelector('.sidebar-access-offer');
    expect(isShown(offer)).toBe(true);
    await click(offer);
    expect(byId('sidebar-tree').textContent).toContain('p.png');
  });

  it('says so where the folder given holds nothing beside the document', async () => {
    pickers('![p](assets/p.png)\n', false);
    await startApp({ web: true });
    await press('Ctrl+O');
    await click(document.querySelector('.sidebar-access-offer'));
    expect(isShown(byId('sidebar'))).toBe(true);
    expect(document.querySelector('.sidebar-note')?.textContent).toBe(NO_RELATED_ITEMS);
  });

  it('asks the browser to hold a tab with unsaved text, and no other', async () => {
    const app = await startApp({ web: true });
    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(leave()).toBe(false);
    type(app, 'Z');
    expect(leave()).toBe(true);
  });

  it('starts with an editor, keeps no recent files and cannot rename', async () => {
    const app = await startApp({ web: true });
    expect(app.editor.isEditable).toBe(true);
    await openTo('menu-new');
    expect(byId('menu-open-recent').hidden).toBe(true);
    expect(byId<HTMLButtonElement>('menu-rename').disabled).toBe(true);
    expect(app.process.calls).toEqual([]);
    await choose('menu-insert-horizontal-rule');
    expect(document.querySelector('.ProseMirror hr')).not.toBeNull();
  });
});
