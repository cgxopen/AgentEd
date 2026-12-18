/**
 * A window with three documents on a disk held in a map, where any one call
 * of the platform layer can be held open and let go (#838). Built over the
 * real `createDocumentActions`, `createEditor`, `AppState`, `renameDocument`
 * and `followRelativeLink`, in the shape of `links-section-flow.test.ts`.
 *
 * **What it is for.** The defects of #838 lived in the order in which two
 * operations start and end: a save or an open started while a document was
 * still arriving. A harness that answers every call at once cannot see that,
 * so here every call can wait. A hold is armed by its key, the name of the
 * call and its path (`readBinary:/d/assets/p.png`, `saveFile:/d/a.md`), or a
 * name of its own for what is not a platform call (`refreshSidebar`,
 * `askName`, `report`, `dialog:<title>`); the next call with that key waits
 * until the hold is let go, and the calls after it do not.
 *
 * The editor is wired for images as `main.ts` wires it (#855), so a paste, a
 * drop and Insert, Image reach the real insert route; a folder lists what
 * `listings` names for it, and nothing when it names nothing.
 *
 * The test file mocks `../platform/index` to `heldIO` and
 * `../ui/confirm-dialog` to `confirm`, since a mock is hoisted in the file
 * that declares it. The dialog keeps the rule of the real one: a second
 * dialog while one is open answers `null`, which is Cancel
 * (`src/ui/confirm-dialog.ts`).
 */
import { confirmAssetsDir } from '../app/assets-dir';
import type { AppContext } from '../app/context';
import { createDocumentActions, type DocumentActions } from '../app/document-actions';
import { insertMedia } from '../app/media-picker';
import { followRelativeLink } from '../app/relative-link';
import { renameDocument } from '../app/rename-flow';
import { AppState } from '../app/state';
import type { ImageInsertOutcome } from '../editor/image-insert-outcome';
import { clearImages, getAllImages } from '../editor/image-registry';
import { createEditor, type EditorInstance } from '../editor/setup';
import type {
  EntryPresence,
  FileEntry,
  FileSnapshot,
  PickedFile,
  PlatformIO,
} from '../platform/types';
import type { Statusbar } from '../ui/statusbar';

export const DIR = '/d';
export const A = `${DIR}/a.md`;
export const B = `${DIR}/b.md`;
export const C = `${DIR}/c.md`;
export const IMAGE_A = `${DIR}/assets/a.png`;
export const IMAGE_B = `${DIR}/assets/p.png`;

/** Each document carries one line no other holds, to tell whose text a file holds. */
export const TEXT_A = '# Alpha\n\nline a [to c](c.md)\n';
export const TEXT_A_WITH_IMAGE = '# Alpha\n\n![a](assets/a.png)\n\nline a\n';
export const TEXT_B = '---\ntitle: Beta\n---\n# Beta\n\n![p](assets/p.png)\n\nline b\n';
export const TEXT_C = '# Gamma\n\nline c\n';
const LINES: Record<string, string> = { a: 'line a', b: 'line b', c: 'line c' };

/** Which documents a text holds, by their lines. */
export function whose(text: string | undefined): string[] {
  if (text === undefined) return [];
  return Object.entries(LINES)
    .filter(([, line]) => text.includes(line))
    .map(([name]) => name);
}

interface Hold {
  promise: Promise<void>;
  release: () => void;
}

export interface World {
  readonly state: AppState;
  readonly instance: EditorInstance;
  readonly actions: DocumentActions;
  readonly disk: Map<string, string>;
  /** The title of every dialog asked, in order. */
  readonly dialogs: string[];
  /** The answer by dialog title; a title not listed answers Cancel. */
  readonly answers: Record<string, string>;
  /** Every path `saveFile` wrote, in order. */
  readonly writes: string[];
  /** Every path `writeBinary` wrote, in order. */
  readonly imageWrites: string[];
  /** Every message `reporter.dialog` showed. */
  readonly reports: string[];
  /** The calls a rename made beside the state: the recent list, the folder report, the panel. */
  readonly renameEffects: string[];
  /** Where Save As answers; `null` is Cancel. */
  savePick: string | null;
  /** How many times the Save As picker was opened. */
  savePicks: number;
  /** What `listDir` answers, by folder; a folder not named lists nothing. */
  readonly listings: Map<string, FileEntry[]>;
  /** Folders `listDir` cannot read: it throws for them. */
  readonly unreadable: Set<string>;
  /** Every outcome an image insert reported, in order (#61). */
  readonly imageOutcomes: ImageInsertOutcome[];
  /** What the picker of Insert, Image answers; `null` is Cancel. */
  imagePick: PickedFile | null;
  /** A paste carrying these files, delivered to the editor as the browser does. */
  paste(files: File[]): void;
  /** A drop carrying these files, delivered the same way. */
  drop(files: File[]): void;
  /** Insert, Image, from the menu. */
  insertImage(): Promise<void>;
  /** `writeBinary` throws when true. */
  imagesFail: boolean;
  /** Arm a hold on the next call with this key. */
  hold(key: string): () => void;
  /** Whether a call met its hold. */
  reached(key: string): boolean;
  typeLetter(): void;
  editorHolds(): string[];
  registryHolds(): string[];
  rename(name: string): Promise<void>;
  follow(address: string): Promise<void>;
}

let world: World;
const holds = new Map<string, Hold>();
const met = new Set<string>();

async function wait(key: string): Promise<void> {
  const hold = holds.get(key);
  if (hold === undefined) return;
  holds.delete(key);
  met.add(key);
  await hold.promise;
}

/** The platform layer every test of this harness reaches. */
export const heldIO = {
  pathsOutliveSession: true,
  canWriteCompanions: async (path: string) => {
    await wait(`canWriteCompanions:${path}`);
    return true;
  },
  readText: async (path: string) => {
    await wait(`readText:${path}`);
    const text = world.disk.get(path);
    if (text === undefined) throw new Error(`no such file: ${path}`);
    return text;
  },
  saveFile: async (path: string, content: string) => {
    await wait(`saveFile:${path}`);
    world.writes.push(path);
    world.disk.set(path, content);
  },
  readSnapshot: async (path: string): Promise<FileSnapshot> => {
    await wait(`readSnapshot:${path}`);
    const text = world.disk.get(path);
    return text === undefined ? { kind: 'absent' } : { kind: 'file', text };
  },
  pickSavePath: async () => {
    world.savePicks += 1;
    await wait('pickSavePath');
    return world.savePick;
  },
  pickFile: async () => {
    await wait('pickFile');
    return world.imagePick;
  },
  readBinary: async (path: string) => {
    await wait(`readBinary:${path}`);
    if (!world.disk.has(path)) throw new Error(`no such file: ${path}`);
    return new Uint8Array([137, 80, 78, 71]);
  },
  writeBinary: async (path: string) => {
    await wait(`writeBinary:${path}`);
    if (world.imagesFail) throw new Error(`disk full: ${path}`);
    world.imageWrites.push(path);
  },
  mkdir: async (path: string) => {
    await wait(`mkdir:${path}`);
  },
  entryPresence: async (path: string): Promise<EntryPresence> => {
    await wait(`entryPresence:${path}`);
    return world.disk.has(path) || path === DIR ? 'present' : 'absent';
  },
  listDir: async (path: string): Promise<FileEntry[]> => {
    await wait(`listDir:${path}`);
    if (world.unreadable.has(path)) throw new Error(`access denied: ${path}`);
    return world.listings.get(path) ?? [];
  },
  renameDocument: async (from: string, name: string) => {
    await wait(`renameDocument:${from}`);
    const to = `${DIR}/${name}`;
    const text = world.disk.get(from);
    if (text === undefined) throw new Error(`no such file: ${from}`);
    world.disk.delete(from);
    world.disk.set(to, text);
    return to;
  },
  openWithSystem: async () => {},
} as unknown as PlatformIO;

/** The mock of `showConfirmDialog`: answers by title, holds by title, one dialog at a time. */
let dialogOpen = false;
export async function confirm(options: { title: string }): Promise<string | null> {
  world.dialogs.push(options.title);
  if (dialogOpen) return null;
  dialogOpen = true;
  try {
    await wait(`dialog:${options.title}`);
    return world.answers[options.title] ?? null;
  } finally {
    dialogOpen = false;
  }
}

/** Let every pending promise and timer run. */
export async function settle(rounds = 30): Promise<void> {
  for (let i = 0; i < rounds; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

/** What a world may take in place of its stand-ins. */
export interface WorldOptions {
  /**
   * The statusbar of the window, built over its editor and state. Left out,
   * one that does nothing; the rows of #848 give the real one.
   */
  readonly statusbar?: (instance: EditorInstance, state: AppState) => Statusbar;
}

export function createWorld(options: WorldOptions = {}): World {
  holds.clear();
  met.clear();
  dialogOpen = false;
  clearImages();
  document.body.innerHTML = '';
  const state = new AppState();
  const host = document.createElement('div');
  document.body.appendChild(host);
  const imageOutcomes: ImageInsertOutcome[] = [];
  const report = (outcome: ImageInsertOutcome) => imageOutcomes.push(outcome);
  // The wiring of `main.ts`, with `actions` read late: it is built below.
  const instance = createEditor(host, () => state.refreshModified(), {
    getFilePath: () => state.filePath,
    requestSaveAs: () => actions.requestSaveAs(),
    confirmAssetsDir: async () => {
      const path = state.filePath;
      if (!path) return null;
      return confirmAssetsDir(path, heldIO, state);
    },
    canWriteCompanions: async () => {
      const path = state.filePath;
      if (!path) return false;
      return heldIO.canWriteCompanions(path);
    },
    report,
    documentOnScreen: () => state.documentOnScreen,
  });
  state.readEditorDocument = () => instance.editor.state.doc;
  const reports: string[] = [];
  const renameEffects: string[] = [];
  const actions = createDocumentActions({
    state,
    reporter: {
      silent: () => {},
      toast: () => {},
      dialog: async (message: string) => {
        reports.push(message);
        await wait('report');
      },
    },
    editor: instance.editor,
    getMarkdown: instance.getMarkdown,
    setMarkdown: instance.setMarkdown,
    refreshSidebar: async () => {
      await wait('refreshSidebar');
    },
    setFilename: () => {},
    updateCloseEnabled: () => {},
    checkLinks: () => {},
    sidebar: { hide: () => {} },
    statusbar: options.statusbar?.(instance, state) ?? {
      refresh: () => {},
      documentArrived: () => {},
      saving: () => () => {},
    },
    frontmatterPanel: { refresh: () => {}, setVisible: () => {} },
  } as unknown as AppContext);
  world = {
    state,
    instance,
    actions,
    disk: new Map([
      [A, TEXT_A],
      [B, TEXT_B],
      [C, TEXT_C],
      [IMAGE_A, 'png'],
      [IMAGE_B, 'png'],
    ]),
    dialogs: [],
    answers: { 'Unsaved changes': 'discard', 'File changed on disk': 'cancel' },
    writes: [],
    imageWrites: [],
    reports,
    renameEffects,
    savePick: `${DIR}/saved-as.md`,
    savePicks: 0,
    listings: new Map(),
    unreadable: new Set(),
    imageOutcomes,
    imagePick: null,
    paste: (files) => deliver('handlePaste', files),
    drop: (files) => deliver('handleDrop', files),
    insertImage: () =>
      insertMedia({
        state,
        editor: instance.editor,
        requestSaveAs: actions.requestSaveAs,
        reporter: { dialog: async (message: string) => reports.push(message) },
        report,
      } as unknown as Parameters<typeof insertMedia>[0]),
    imagesFail: false,
    hold(key) {
      let release = () => {};
      const promise = new Promise<void>((resolve) => {
        release = resolve;
      });
      holds.set(key, { promise, release });
      return release;
    },
    reached: (key) => met.has(key),
    typeLetter() {
      const end = instance.editor.state.doc.content.size - 1;
      instance.editor.chain().insertContentAt(end, 'Z').run();
    },
    editorHolds: () => whose(instance.getMarkdown()),
    registryHolds: () => getAllImages().map((image) => image.relativePath),
    rename: (name) =>
      renameDocument({
        state,
        io: async () => heldIO,
        askName: async () => {
          await wait('askName');
          return name;
        },
        readyToRename: actions.readyToRename,
        setFilename: () => {},
        redrawPanel: async () => {
          renameEffects.push('panel');
        },
        renamed: (from, to) => renameEffects.push(`folder ${from} ${to}`),
        replaceRecent: (from, to) => renameEffects.push(`recent ${from} ${to}`),
        tell: async (message) => {
          reports.push(message);
        },
      }),
    follow: (address) =>
      followRelativeLink(
        {
          documentPath: () => state.filePath,
          panelRoot: () => null,
          io: async () => heldIO,
          openFilePath: actions.openFilePath,
          tell: (message) => reports.push(message),
        },
        address,
      ),
  };

  function deliver(prop: 'handlePaste' | 'handleDrop', files: File[]): void {
    const transfer = { files, types: ['Files'], getData: () => '' };
    const event = {
      dataTransfer: transfer,
      clipboardData: transfer,
      preventDefault: () => undefined,
    } as unknown as DragEvent & ClipboardEvent;
    const { view } = instance.editor;
    view.someProp(prop, (handler) => handler(view, event, view.state.selection.content(), false));
  }

  return world;
}
