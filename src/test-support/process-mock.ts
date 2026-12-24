/**
 * The process behind the page, answered at the IPC (#907): a disk held in a
 * map, the two file dialogs, the window, and the events the process sends.
 * `started-app.ts` starts the whole of `src/main.ts` over it.
 *
 * **It stands where Tauri stands**, under `window.__TAURI_INTERNALS__`, so the
 * real `src/platform`, `@tauri-apps/api` and the plugins run above it. It says
 * nothing about the Rust side: a command answered here may be refused by the
 * scopes, or be missing from the process, and no test over this would see it.
 *
 * **A command it does not know is refused and kept by name** in `unknown`,
 * which `stopApp` asserts empty, so a new command of the page fails the test
 * that met it even where the application catches the refusal.
 *
 * `mockIPC` of `@tauri-apps/api/mocks` keeps the callbacks and the listeners.
 * It hands its handler the command and the arguments and not the options, and
 * the path of a write travels in a header, which is an option; so `invoke` is
 * wrapped after it, and only the three commands of the events reach it.
 */
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';

/** What one start may ask of its process before the page loads. */
export interface ProcessOptions {
  /** The files on the disk, by path. */
  readonly files?: Readonly<Record<string, string>>;
  /** The document the process hands over at start, a double click on a file. */
  readonly launchFile?: string;
  /** The help this window was opened for. */
  readonly launchHelp?: 'shortcuts' | 'guide';
  /** `windows` draws no title bar of its own, `macos` draws it over the page. */
  readonly system?: 'linux' | 'windows' | 'macos';
  /** Commands the process refuses, each with its reason. */
  readonly refuses?: Readonly<Record<string, string>>;
}

export interface Call {
  readonly command: string;
  readonly args: Record<string, unknown>;
}

export interface ProcessMock {
  /** The text of a file, or `undefined` where there is none. A byte that is not UTF-8 throws. */
  text(path: string): string | undefined;
  /** Another program writes a file. */
  put(path: string, text: string): void;
  paths(): string[];
  /** Every path written, in order. */
  readonly writes: string[];
  /** Every command asked, in order, the three of the events left out. */
  readonly calls: Call[];
  /** The arguments of every call of one command. */
  asked(command: string): Array<Record<string, unknown>>;
  /** The commands asked that this mock does not know. */
  readonly unknown: string[];
  /** What the next Open dialogs answer, in order; none left is Cancel. */
  readonly openPicks: string[];
  /** What the next Save dialogs answer, in order; none left is Cancel. */
  readonly savePicks: string[];
  /** Whether the window was destroyed. */
  destroyed(): boolean;
  /** The process sends an event to the window. */
  send(event: string, payload?: unknown): Promise<void>;
  /** The next read of `path` waits until the answer of this is called. */
  holdRead(path: string): () => void;
}

interface Internals {
  invoke(command: string, args?: unknown, options?: unknown): Promise<unknown>;
}

const EVENTS = new Set(['plugin:event|listen', 'plugin:event|emit', 'plugin:event|unlisten']);

function internals(): Internals {
  return (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__;
}

function parentOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/'));
}

export function mockProcess(options: ProcessOptions = {}): ProcessMock {
  const system = options.system ?? 'linux';
  const encoder = new TextEncoder();
  const disk = new Map<string, Uint8Array>();
  for (const [path, text] of Object.entries(options.files ?? {}))
    disk.set(path, encoder.encode(text));
  const folders = new Set<string>();
  const holds = new Map<string, Promise<void>>();
  const writes: string[] = [];
  const calls: Call[] = [];
  const unknown: string[] = [];
  const openPicks: string[] = [];
  const savePicks: string[] = [];
  let launchFile = options.launchFile ?? null;
  let launchHelp: string | null = options.launchHelp ?? null;
  let destroyed = false;

  const under = (folder: string) =>
    [...disk.keys()].filter((path) => path.startsWith(`${folder}/`)).sort();
  const isFolder = (path: string) => folders.has(path) || under(path).length > 0;

  async function read(path: string): Promise<Uint8Array> {
    const held = holds.get(path);
    holds.delete(path);
    await held;
    const bytes = disk.get(path);
    if (bytes === undefined) throw new Error(`no such file: ${path}`);
    return bytes.slice();
  }

  function write(path: string, bytes: Uint8Array): null {
    writes.push(path);
    disk.set(path, bytes.slice());
    return null;
  }

  function list(folder: string): Array<Record<string, unknown>> {
    const names = new Map<string, boolean>();
    for (const path of under(folder)) {
      const [name, ...rest] = path.slice(folder.length + 1).split('/');
      names.set(name, rest.length > 0);
    }
    return [...names].map(([name, isDirectory]) => ({
      name,
      isDirectory,
      isFile: !isDirectory,
      isSymlink: false,
    }));
  }

  function rename(from: string, name: string): string {
    const bytes = disk.get(from);
    if (bytes === undefined) throw { kind: 'gone' };
    const to = `${parentOf(from)}/${name}`;
    disk.delete(from);
    disk.set(to, bytes);
    return to;
  }

  /** What the process answers, by command; `path` is the argument or the header. */
  const answers: Record<string, (args: Record<string, unknown>, path: string) => unknown> = {
    'plugin:fs|read_file': (_args, path) => read(path),
    'plugin:fs|exists': (_args, path) => disk.has(path) || isFolder(path),
    'plugin:fs|read_dir': (_args, path) => list(path),
    'plugin:fs|mkdir': (_args, path) => {
      folders.add(path);
      return null;
    },
    'plugin:dialog|open': () => openPicks.shift() ?? null,
    'plugin:dialog|save': () => savePicks.shift() ?? null,
    'plugin:shell|open': () => null,
    'plugin:path|resolve_directory': (args) => `/resources/${args.path as string}`,
    'plugin:window|is_decorated': () => system !== 'windows',
    'plugin:window|is_maximized': () => false,
    'plugin:window|is_fullscreen': () => false,
    'plugin:window|current_monitor': () => ({
      name: 'one',
      scaleFactor: 1,
      position: { x: 0, y: 0 },
      size: { width: 1920, height: 1080 },
      workArea: { position: { x: 0, y: 0 }, size: { width: 1920, height: 1040 } },
    }),
    'plugin:window|outer_position': () => ({ x: 10, y: 10 }),
    'plugin:window|outer_size': () => ({ width: 800, height: 600 }),
    'plugin:window|set_size': () => null,
    'plugin:window|minimize': () => null,
    'plugin:window|toggle_maximize': () => null,
    // `close` asks the window to close, which raises the request; `destroy` ends it.
    'plugin:window|close': () => {
      void send('tauri://close-requested');
      return null;
    },
    'plugin:window|destroy': () => {
      destroyed = true;
      return null;
    },
    take_pending_file_open: () => {
      const held = launchFile;
      launchFile = null;
      return held;
    },
    take_launch_help: () => {
      const held = launchHelp;
      launchHelp = null;
      return held;
    },
    title_bar_overlay: () => system === 'macos',
    show_window_themed: () => null,
    keep_page_colour: () => null,
    open_help_window: () => null,
    open_document_window: () => null,
    save_start_folder: () => null,
    export_pdf: () => 'A4',
    markdown_tree: (args) => {
      const root = args.root as string;
      return {
        files: under(root).map((path) => path.slice(root.length + 1)),
        reachedBound: false,
      };
    },
    rename_document: (args) => rename(args.document as string, args.name as string),
    // The two only a macOS process registers.
    ...(system === 'macos'
      ? { report_window_state: () => null, window_close_cancelled: () => null }
      : {}),
  };

  mockIPC(() => null, { shouldMockEvents: true });
  mockWindows('main');
  const events = internals().invoke;

  async function send(event: string, payload: unknown = null): Promise<void> {
    await events('plugin:event|emit', { event, payload });
  }

  internals().invoke = async (command, args, sent) => {
    const refused = options.refuses?.[command];
    if (EVENTS.has(command)) {
      const listened = (args as { event?: string } | undefined)?.event;
      const reason = options.refuses?.[`${command} ${listened}`];
      if (reason !== undefined) throw new Error(reason);
      return events(command, args);
    }
    const isBytes = args instanceof Uint8Array;
    const headers = (sent as { headers?: Record<string, string> } | undefined)?.headers;
    const named = isBytes ? {} : ((args ?? {}) as Record<string, unknown>);
    const path = headers?.path === undefined ? named.path : decodeURIComponent(headers.path);
    calls.push({ command, args: path === undefined ? named : { ...named, path } });
    if (refused !== undefined) throw new Error(refused);
    if (isBytes && /^plugin:fs\|write_(text_)?file$/.test(command))
      return write(path as string, args);
    if (!Object.hasOwn(answers, command)) {
      unknown.push(command);
      throw new Error(`the mock of the process does not know the command ${command}`);
    }
    return answers[command](named, path as string);
  };

  return {
    text(path) {
      const bytes = disk.get(path);
      if (bytes === undefined) return undefined;
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    },
    put: (path, text) => void disk.set(path, encoder.encode(text)),
    paths: () => [...disk.keys()].sort(),
    writes,
    calls,
    asked: (command) => calls.filter((c) => c.command === command).map((c) => c.args),
    unknown,
    openPicks,
    savePicks,
    destroyed: () => destroyed,
    send,
    holdRead(path) {
      let release = () => {};
      holds.set(
        path,
        new Promise<void>((resolve) => {
          release = resolve;
        }),
      );
      return release;
    },
  };
}
