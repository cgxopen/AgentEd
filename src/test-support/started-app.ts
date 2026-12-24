/**
 * The whole application, started the way the page starts it (#907): the body
 * of the shipped `index.html`, the process answered at the IPC by
 * `process-mock.ts`, then `src/main.ts` imported. No part of it is replaced.
 *
 * **What a test over this cannot see**, and a green one does not say: the Rust
 * side, the capabilities and the scopes, the CSP, WebView2 and the other web
 * views, layout and drawing, and what the bundler does. The first Windows
 * build of #881 held no repair while every test was green, and a test over
 * this would have been green too. What it sees is the joins `main.ts` makes.
 *
 * **Two starts in one file are kept apart by `stopApp`.** A start leaves
 * listeners on the window, on the document and on the media query, and
 * observers on the page; left there, the next Ctrl+S would reach both
 * applications. The page has no way to take itself down, since closing the
 * window ends it, so each start records what is added and the stop removes it,
 * and the modules are loaded again for the next one.
 *
 * **Letters are typed by a transaction** (`type`): happy-dom does not edit a
 * page on a key press. Entries and chords are real events.
 */
import type { Editor } from '@tiptap/core';
import { expect, type Mock, vi } from 'vitest';
import shippedPage from '../../index.html?raw';
import { mockProcess, type ProcessMock, type ProcessOptions } from './process-mock';

export interface StartOptions extends ProcessOptions {
  /** The local storage the start finds. */
  readonly stored?: Readonly<Record<string, string>>;
  /** Start as a browser tab does, with no process at all. */
  readonly web?: boolean;
}

export interface StartedApp {
  readonly process: ProcessMock;
  readonly editor: Editor;
  /** The print dialog of the system, `window.print`, which happy-dom does not have. */
  readonly print: Mock<() => void>;
  /** Every `console.error`, joined; `stopApp` asserts it empty. */
  readonly errors: string[];
  /** The errors so far, taken: a test that expects one names it. */
  takeErrors(): string[];
}

type Added = () => void;

let undo: Added[] = [];
let running: StartedApp | null = null;

/** The body the page ships, without the script that would load `main.ts` a second time. */
function shippedBody(): string {
  const body = /<body>([\s\S]*)<\/body>/.exec(shippedPage)?.[1];
  if (body === undefined) throw new Error('index.html no longer has a body');
  const script = '<script type="module" src="/src/main.ts"></script>';
  if (!body.includes(script)) throw new Error('index.html no longer starts src/main.ts');
  return body.replace(script, '');
}

/** Record every listener put on what outlives the body, so the stop can remove it. */
function recordListeners(target: EventTarget): void {
  const add = target.addEventListener;
  const own = Object.getOwnPropertyDescriptor(target, 'addEventListener');
  target.addEventListener = function (
    this: EventTarget,
    ...args: Parameters<EventTarget['addEventListener']>
  ) {
    undo.push(() => target.removeEventListener(args[0], args[1], args[2]));
    add.apply(target, args);
  };
  undo.push(() => {
    if (own) Object.defineProperty(target, 'addEventListener', own);
    else delete (target as Partial<EventTarget>).addEventListener;
  });
}

/** The name of the platform the chords are spelled from, `chord-label.ts`. */
function onMac(): void {
  const own = Object.getOwnPropertyDescriptor(navigator, 'platform');
  Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true });
  undo.push(() => {
    if (own) Object.defineProperty(navigator, 'platform', own);
    else Reflect.deleteProperty(navigator, 'platform');
  });
}

function recordPage(): void {
  recordListeners(window);
  recordListeners(document);
  const media = window.matchMedia.bind(window);
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
    const list = media(query);
    recordListeners(list);
    return list;
  });
  const Real = globalThis.MutationObserver;
  globalThis.MutationObserver = class extends Real {
    constructor(callback: MutationCallback) {
      super(callback);
      undo.push(() => this.disconnect());
    }
  };
  undo.push(() => {
    globalThis.MutationObserver = Real;
  });
}

/** Let every import, promise and short timer under way end. */
export async function settle(rounds = 12): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await vi.dynamicImportSettled();
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

export async function startApp(options: StartOptions = {}): Promise<StartedApp> {
  if (running) throw new Error('the last application was not stopped');
  vi.resetModules();
  localStorage.clear();
  for (const [key, value] of Object.entries(options.stored ?? {})) localStorage.setItem(key, value);
  document.body.innerHTML = shippedBody();
  recordPage();
  if (options.system === 'macos') onMac();
  const errors: string[] = [];
  vi.spyOn(console, 'error').mockImplementation((...parts: unknown[]) => {
    errors.push(parts.map(String).join(' '));
  });
  const print = vi.fn<() => void>();
  Object.defineProperty(window, 'print', { value: print, configurable: true });
  undo.push(() => void Reflect.deleteProperty(window, 'print'));
  const process = mockProcess(options);
  // `detect.ts` asks whether the name is there at all, so a tab has it deleted.
  if (options.web) Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
  await import('../main');
  await settle();
  const surface = document.querySelector('.ProseMirror') as (Element & { editor: Editor }) | null;
  if (surface === null) throw new Error('main.ts started no editor');
  running = {
    process,
    editor: surface.editor,
    print,
    errors,
    takeErrors: () => errors.splice(0),
  };
  return running;
}

/** Take the application down, then say what no test may leave behind it. */
export async function stopApp(): Promise<void> {
  const app = running;
  running = null;
  if (app) await settle(3);
  app?.editor.destroy();
  for (const remove of undo.reverse()) remove();
  undo = [];
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('data-theme');
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
  expect(app?.process.unknown ?? [], 'commands the mock of the process does not know').toEqual([]);
  expect(app?.errors ?? [], 'console.error').toEqual([]);
}
