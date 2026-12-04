/**
 * An image goes only into the document it was given to (#855). Each row holds
 * one await of the insert open, brings another document on screen, lets the
 * insert go, and reads what the editor, the registry and the disk hold.
 *
 * The cases are those of the issue, measured by AMP on `b05fbc5`: P0, a paste
 * with nothing else, lands; P1, a paste held at the listing of the `assets`
 * folder of A while B2 is opened; P2, the same hold while New; P3, a paste
 * held at the question Create assets folder? while B2 is opened. B2 is in
 * another folder, whose `assets` folder holds `b2-01.png`, a file B2 does not
 * reference: the name an image pasted into B2 would take.
 *
 * The last block gives each check of the insert a hold that only it can see,
 * and the path its own row: A moved to another folder by Save As while the
 * paste is read. The routes the gesture causes, its own Save As (#45, #48)
 * and one question for three images (#68), are rows without a hold.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  A,
  B,
  C,
  confirm,
  createWorld,
  DIR,
  heldIO,
  settle,
  type World,
} from '../test-support/held-documents';

vi.mock('../ui/toast', () => ({ showToast: vi.fn() }));
vi.mock('../ui/confirm-dialog', () => ({
  showConfirmDialog: vi.fn((options: { title: string }) => confirm(options)),
}));
vi.mock('../platform/index', () => ({ getPlatformIO: vi.fn(async () => heldIO) }));

const ASK_FOLDER = 'Create assets folder?';
const ASSETS_A = `${DIR}/assets`;
const B2 = '/e/b2.md';
const TEXT_B2 = '# Beta two\n\nline b2\n';
const ASSETS_B2 = '/e/assets';
const TAKEN_IN_B2 = `${ASSETS_B2}/b2-01.png`;
const SAVED_AS = `${DIR}/saved-as.md`;
const LEFT = { kind: 'cancelled', at: 'document-left' };

let w: World;

/** A screenshot as the clipboard carries it: no name of its own. */
function screenshot(byte = 1): File {
  return new File([new Uint8Array([137, 80, 78, 71, byte])], 'image.png', { type: 'image/png' });
}

/** A file with a name, as a drop carries it. */
function named(name: string, byte: number): File {
  return new File([new Uint8Array([137, 80, 78, 71, byte])], name, { type: 'image/png' });
}

function editorHasImage(): boolean {
  return w.instance.getMarkdown().includes('![');
}

beforeEach(async () => {
  w = createWorld();
  w.disk.set(B2, TEXT_B2);
  w.disk.set(TAKEN_IN_B2, 'png');
  w.listings.set(ASSETS_B2, [{ name: 'b2-01.png', path: TAKEN_IN_B2, isDirectory: false }]);
  w.answers[ASK_FOLDER] = 'create';
  await w.actions.openFilePath(A);
  w.dialogs.length = 0;
  w.writes.length = 0;
});

/** What a save of the document on screen writes for its images. */
async function saveAndReadImageWrites(): Promise<string[]> {
  w.typeLetter();
  await w.actions.handleSave();
  return w.imageWrites;
}

describe('P0: a paste with nothing else still lands', () => {
  it('lands in A as assets/a-01.png, and the save writes it beside A', async () => {
    w.paste([screenshot()]);
    await settle();

    expect(w.imageOutcomes).toEqual([{ kind: 'inserted' }]);
    expect(editorHasImage()).toBe(true);
    expect(w.registryHolds()).toContain('assets/a-01.png');
    expect(await saveAndReadImageWrites()).toEqual([`${ASSETS_A}/a-01.png`]);
  });
});

describe('P1: B2 opened while the paste lists the assets folder of A', () => {
  it('lands nowhere: B2 holds no image, nothing is registered, its save writes no image', async () => {
    const release = w.hold(`listDir:${ASSETS_A}`);
    w.paste([screenshot()]);
    await settle();
    expect(w.reached(`listDir:${ASSETS_A}`)).toBe(true);

    await w.actions.openFilePath(B2);
    release();
    await settle();

    expect(w.state.filePath).toBe(B2);
    expect(w.imageOutcomes).toEqual([LEFT]);
    expect(editorHasImage()).toBe(false);
    expect(w.registryHolds()).toEqual([]);
    expect(await saveAndReadImageWrites()).toEqual([]);
    expect(w.imageWrites).not.toContain(TAKEN_IN_B2);
  });

  it('the same by a drop', async () => {
    const release = w.hold(`listDir:${ASSETS_A}`);
    w.drop([named('photo.png', 2)]);
    await settle();
    expect(w.reached(`listDir:${ASSETS_A}`)).toBe(true);

    await w.actions.openFilePath(B2);
    release();
    await settle();

    expect(w.imageOutcomes).toEqual([LEFT]);
    expect(editorHasImage()).toBe(false);
    expect(w.registryHolds()).toEqual([]);
  });

  it('the same by Insert, Image', async () => {
    w.imagePick = { ref: '/pictures/photo.png', name: 'photo.png' };
    w.disk.set('/pictures/photo.png', 'png');
    const release = w.hold(`listDir:${ASSETS_A}`);
    const inserting = w.insertImage();
    await settle();
    expect(w.reached(`listDir:${ASSETS_A}`)).toBe(true);

    await w.actions.openFilePath(B2);
    release();
    await inserting;
    await settle();

    expect(w.imageOutcomes).toEqual([LEFT]);
    expect(editorHasImage()).toBe(false);
    expect(w.registryHolds()).toEqual([]);
  });

  it('Insert, Image with B2 arriving under its picker lands nowhere either', async () => {
    w.imagePick = { ref: '/pictures/photo.png', name: 'photo.png' };
    w.disk.set('/pictures/photo.png', 'png');
    const release = w.hold('pickFile');
    const inserting = w.insertImage();
    await settle();
    expect(w.reached('pickFile')).toBe(true);

    await w.actions.openFilePath(B2);
    release();
    await inserting;
    await settle();

    expect(w.imageOutcomes).toEqual([LEFT]);
    expect(editorHasImage()).toBe(false);
    expect(w.registryHolds()).toEqual([]);
    expect(w.dialogs).toEqual([]);
  });
});

describe('P2: New while the paste lists the assets folder of A', () => {
  it('lands nowhere: the new document stays empty', async () => {
    const release = w.hold(`listDir:${ASSETS_A}`);
    w.paste([screenshot()]);
    await settle();
    expect(w.reached(`listDir:${ASSETS_A}`)).toBe(true);

    await w.actions.handleNew();
    release();
    await settle();

    expect(w.state.filePath).toBeNull();
    expect(w.imageOutcomes).toEqual([LEFT]);
    expect(w.instance.getMarkdown().trim()).toBe('');
    expect(w.registryHolds()).toEqual([]);
  });
});

describe('P3: B2 opened while the paste asks Create assets folder?', () => {
  it('lands nowhere, whatever the answer', async () => {
    const release = w.hold(`dialog:${ASK_FOLDER}`);
    w.paste([screenshot()]);
    await settle();
    expect(w.reached(`dialog:${ASK_FOLDER}`)).toBe(true);

    await w.actions.openFilePath(B2);
    release();
    await settle();

    expect(w.state.filePath).toBe(B2);
    expect(w.imageOutcomes).toEqual([LEFT]);
    expect(editorHasImage()).toBe(false);
    expect(w.registryHolds()).toEqual([]);
    expect(await saveAndReadImageWrites()).toEqual([]);
  });
});

describe('the routes the gesture itself causes still work', () => {
  it('a paste into a document never saved asks where, and lands in the saved document', async () => {
    await w.actions.handleNew();
    w.dialogs.length = 0;

    w.paste([screenshot()]);
    await settle();

    expect(w.savePicks).toBe(1);
    expect(w.state.filePath).toBe(SAVED_AS);
    expect(w.dialogs).toEqual([ASK_FOLDER]);
    expect(w.imageOutcomes).toEqual([{ kind: 'inserted' }]);
    expect(editorHasImage()).toBe(true);
    expect(w.registryHolds()).toEqual(['assets/saved-as-01.png']);
    expect(await saveAndReadImageWrites()).toEqual([`${ASSETS_A}/saved-as-01.png`]);
  });

  it('three images dropped at once into A are asked about once and all land, in order (#68)', async () => {
    w.drop([named('one.png', 1), named('two.png', 2), named('three.png', 3)]);
    await settle();

    expect(w.dialogs).toEqual([ASK_FOLDER]);
    expect(w.imageOutcomes).toEqual([
      { kind: 'inserted' },
      { kind: 'inserted' },
      { kind: 'inserted' },
    ]);
    expect(w.registryHolds()).toEqual(['assets/one.png', 'assets/two.png', 'assets/three.png']);
  });

  it('three images pasted into a document never saved: one Save As, one question, three land', async () => {
    await w.actions.handleNew();
    w.dialogs.length = 0;

    w.paste([screenshot(1), screenshot(2), screenshot(3)]);
    await settle();

    expect(w.savePicks).toBe(1);
    expect(w.dialogs).toEqual([ASK_FOLDER]);
    expect(w.registryHolds()).toEqual([
      'assets/saved-as-01.png',
      'assets/saved-as-02.png',
      'assets/saved-as-03.png',
    ]);
  });

  it('B2 opened between two images of one gesture: the first stays in A, the second goes nowhere', async () => {
    // two.png is already in the assets folder of A, so the second image reads
    // that file to compare it (#52): the last await of the insert, held here.
    w.disk.set(`${ASSETS_A}/two.png`, 'png');
    w.listings.set(ASSETS_A, [
      { name: 'two.png', path: `${ASSETS_A}/two.png`, isDirectory: false },
    ]);
    const release = w.hold(`readBinary:${ASSETS_A}/two.png`);
    w.drop([named('one.png', 1), named('two.png', 2)]);
    await settle();
    expect(w.reached(`readBinary:${ASSETS_A}/two.png`)).toBe(true);
    expect(w.imageOutcomes).toEqual([{ kind: 'inserted' }]);

    await w.actions.openFilePath(B2);
    release();
    await settle();

    expect(w.state.filePath).toBe(B2);
    expect(w.imageOutcomes).toEqual([{ kind: 'inserted' }, LEFT]);
    expect(editorHasImage()).toBe(false);
    expect(w.registryHolds()).toEqual([]);
  });
});

/** A pasted image whose bytes are read only when `release` is called. */
function heldBytes(bytes: number[]): { file: File; release: () => void } {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const file = new File([new Uint8Array(bytes)], 'image.png', { type: 'image/png' });
  const read = file.arrayBuffer.bind(file);
  Object.defineProperty(file, 'arrayBuffer', {
    value: async () => {
      await gate;
      return read();
    },
  });
  return { file, release };
}

describe('each check of the insert, with a hold only it can see', () => {
  it('New under the picker of Insert, Image: no Save As is asked and nothing lands', async () => {
    w.imagePick = { ref: '/pictures/photo.png', name: 'photo.png' };
    w.disk.set('/pictures/photo.png', 'png');
    const release = w.hold('pickFile');
    const inserting = w.insertImage();
    await settle();
    expect(w.reached('pickFile')).toBe(true);

    await w.actions.handleNew();
    release();
    await inserting;
    await settle();

    expect(w.savePicks).toBe(0);
    expect(w.state.filePath).toBeNull();
    expect(w.imageOutcomes).toEqual([LEFT]);
    expect(w.registryHolds()).toEqual([]);
  });

  it('C opened while the insert asks whether it can write beside A: no question is asked', async () => {
    const release = w.hold(`canWriteCompanions:${A}`);
    w.paste([screenshot()]);
    await settle();
    expect(w.reached(`canWriteCompanions:${A}`)).toBe(true);

    await w.actions.openFilePath(C);
    release();
    await settle();

    expect(w.state.filePath).toBe(C);
    expect(w.dialogs).toEqual([]);
    expect(w.imageOutcomes).toEqual([LEFT]);
    expect(editorHasImage()).toBe(false);
  });

  it('B opened while the bytes are read, an image B already holds: B gets nothing', async () => {
    // The bytes `readBinary` gives every image of the harness, so B, which
    // holds assets/p.png, already holds this picture (#52).
    const { file, release } = heldBytes([137, 80, 78, 71]);
    w.paste([file]);
    await settle();
    expect(w.dialogs).toEqual([ASK_FOLDER]);

    await w.actions.openFilePath(B);
    release();
    await settle();

    expect(w.state.filePath).toBe(B);
    expect(w.imageOutcomes).toEqual([LEFT]);
    expect(w.instance.getMarkdown().split('![').length - 1).toBe(1);
  });

  it('B2 opened while an unreadable assets folder of A is listed: nothing is said about it', async () => {
    w.disk.set(ASSETS_A, '');
    w.unreadable.add(ASSETS_A);
    const release = w.hold(`listDir:${ASSETS_A}`);
    w.paste([screenshot()]);
    await settle();
    expect(w.reached(`listDir:${ASSETS_A}`)).toBe(true);

    await w.actions.openFilePath(B2);
    release();
    await settle();

    expect(w.imageOutcomes).toEqual([LEFT]);
  });

  it('A saved into another folder while the paste lists its assets folder: nothing lands, nothing is written over', async () => {
    const moved = '/e/a.md';
    const taken = `${ASSETS_B2}/a-01.png`;
    w.disk.set(taken, 'png');
    w.listings.set(ASSETS_B2, [{ name: 'a-01.png', path: taken, isDirectory: false }]);
    w.savePick = moved;
    const release = w.hold(`listDir:${ASSETS_A}`);
    w.paste([screenshot()]);
    await settle();
    expect(w.reached(`listDir:${ASSETS_A}`)).toBe(true);

    await w.actions.handleSaveAs();
    release();
    await settle();

    expect(w.state.filePath).toBe(moved);
    expect(w.imageOutcomes).toEqual([LEFT]);
    expect(w.registryHolds()).toEqual([]);
    expect(await saveAndReadImageWrites()).toEqual([]);
    expect(w.imageWrites).not.toContain(taken);
  });
});
