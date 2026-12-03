/**
 * One document at a time (#838): a save, a rename or a second open that
 * starts while a document is still arriving, or an open that starts while a
 * save or a rename is still running. Each test holds one await of the open or
 * the save route open, starts the second operation, lets the first go, and
 * reads what the disk, the state and the editor hold.
 *
 * The routes and the cells are those of the step one of #838, comments
 * 7370772753 and 7370878577: routes 1 to 7, and the defect cells (a) to (h)
 * of its table. The awaits are those of point 3 of that report. The
 * question asked again at the landing of an open (E) is in
 * `open-asks-again.test.ts`.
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
  IMAGE_A,
  IMAGE_B,
  settle,
  TEXT_A,
  TEXT_A_WITH_IMAGE,
  TEXT_B,
  TEXT_C,
  type World,
  whose,
} from '../test-support/held-documents';

vi.mock('../ui/toast', () => ({ showToast: vi.fn() }));
vi.mock('../ui/confirm-dialog', () => ({
  showConfirmDialog: vi.fn((options: { title: string }) => confirm(options)),
}));
vi.mock('../platform/index', () => ({ getPlatformIO: vi.fn(async () => heldIO) }));

const SAVED_AS = `${DIR}/saved-as.md`;

let w: World;

beforeEach(async () => {
  w = createWorld();
  await w.actions.openFilePath(A);
  w.dialogs.length = 0;
  w.writes.length = 0;
});

/** One letter and a save, as the issue does after each route. */
async function typeAndSave(): Promise<void> {
  w.typeLetter();
  await w.actions.handleSave();
}

describe('the seven routes of #838', () => {
  it('route 1: Save pressed while B arrives writes A to A, and B keeps its own file', async () => {
    const release = w.hold(`readBinary:${IMAGE_B}`);
    const opening = w.actions.openFilePath(B);
    await settle();
    expect(w.reached(`readBinary:${IMAGE_B}`)).toBe(true);
    await w.actions.handleSave();
    release();
    await opening;

    expect(w.disk.get(B)).toBe(TEXT_B);
    expect(w.writes).toEqual([A]);
    expect(w.disk.get(A)).toBe(TEXT_A);
    expect(w.state.filePath).toBe(B);
    expect(w.editorHolds()).toEqual(['b']);
    expect(w.dialogs).toEqual([]);
  });

  it('route 2: B asked, then C, the first slower: C is shown, and its file keeps its body', async () => {
    const release = w.hold(`readBinary:${IMAGE_B}`);
    const openingB = w.actions.openFilePath(B);
    await settle();
    await w.actions.openFilePath(C);
    release();
    await openingB;

    expect(w.state.filePath).toBe(C);
    expect(w.editorHolds()).toEqual(['c']);
    await typeAndSave();
    expect(whose(w.disk.get(C))).toEqual(['c']);
    expect(w.disk.get(B)).toBe(TEXT_B);
    expect(w.dialogs).toEqual([]);
  });

  it('route 3: an open during a save keeps the baseline of the document that arrived', async () => {
    const release = w.hold(`saveFile:${A}`);
    const saving = w.actions.handleSave();
    await settle();
    await w.actions.openFilePath(C);
    release();
    await saving;

    expect(w.disk.get(A)).toBe(TEXT_A);
    expect(w.state.knownDiskText).toBe(TEXT_C);
    expect(w.state.modified).toBe(false);
    await typeAndSave();
    expect(w.dialogs).toEqual([]);
    expect(whose(w.disk.get(C))).toEqual(['c']);
  });

  it('route 4: an open during the native call of a rename keeps its own path', async () => {
    const release = w.hold(`renameDocument:${A}`);
    const renaming = w.rename('a-renamed.md');
    await settle();
    await w.actions.openFilePath(C);
    release();
    await renaming;

    expect(w.state.filePath).toBe(C);
    expect(w.state.knownDiskText).toBe(TEXT_C);
    await typeAndSave();
    expect(w.dialogs).toEqual([]);
    expect(w.disk.get(`${DIR}/a-renamed.md`)).toBe(TEXT_A);
    expect(whose(w.disk.get(C))).toEqual(['c']);
  });

  it('route 5: a save held at its look at the disk writes nothing once another document arrived', async () => {
    w.typeLetter();
    const release = w.hold(`readSnapshot:${A}`);
    const saving = w.actions.handleSave();
    await settle();
    await w.actions.openFilePath(C);
    const outside = '# Gamma\n\nline c edited by another program\n';
    w.disk.set(C, outside);
    release();
    await saving;

    expect(w.dialogs).toEqual(['Unsaved changes']);
    expect(w.writes).toEqual([]);
    expect(w.disk.get(C)).toBe(outside);
    expect(w.disk.get(A)).toBe(TEXT_A);
  });

  it('route 6: a reload overtaken by an open applies nothing, and the file of C keeps its body', async () => {
    w.disk.set(A, TEXT_A_WITH_IMAGE);
    await w.actions.openFilePath(A);
    w.typeLetter();
    const changed = '# Alpha\n\n![a](assets/a.png)\n\nline a changed outside\n';
    w.disk.set(A, changed);
    w.answers['File changed on disk'] = 'reload';
    const release = w.hold(`readBinary:${IMAGE_A}`);
    const saving = w.actions.handleSave();
    await settle();
    expect(w.reached(`readBinary:${IMAGE_A}`)).toBe(true);
    w.answers['File changed on disk'] = 'cancel';
    await w.actions.openFilePath(C);
    release();
    await saving;

    expect(w.state.filePath).toBe(C);
    expect(w.editorHolds()).toEqual(['c']);
    await typeAndSave();
    expect(whose(w.disk.get(C))).toEqual(['c']);
    expect(w.disk.get(A)).toBe(changed);
  });

  it('route 7: an open that lands after New does not drop what was typed in the new document', async () => {
    const release = w.hold(`readText:${B}`);
    const opening = w.actions.openFilePath(B);
    await settle();
    await w.actions.handleNew();
    w.instance.setMarkdown('typed in the new document');
    w.state.refreshModified();
    release();
    await opening;

    expect(w.state.filePath).toBeNull();
    expect(w.instance.getMarkdown()).toContain('typed in the new document');
    expect(w.state.modified).toBe(true);
    expect(w.dialogs).toEqual([]);
  });
});

describe('the defect cells (a) to (h) of the table', () => {
  /** B asked, its image read held: the document on screen is still A. */
  async function bArriving(): Promise<{ release: () => void; opening: Promise<void> }> {
    const release = w.hold(`readBinary:${IMAGE_B}`);
    const opening = w.actions.openFilePath(B);
    await settle();
    return { release, opening };
  }

  it('(a) Save As while B arrives writes A, alone, under the new name, and B does not land after it', async () => {
    const { release, opening } = await bArriving();
    await w.actions.handleSaveAs();
    release();
    await opening;

    expect(w.disk.get(SAVED_AS)).toBe(TEXT_A);
    expect(w.state.filePath).toBe(SAVED_AS);
    expect(w.editorHolds()).toEqual(['a']);
    await typeAndSave();
    expect(w.dialogs).toEqual([]);
    expect(whose(w.disk.get(SAVED_AS))).toEqual(['a']);
  });

  it('(b) a rename while B arrives renames A, the document on screen, and B does not land after it', async () => {
    const { release, opening } = await bArriving();
    await w.rename('second.md');
    release();
    await opening;

    expect(w.disk.get(`${DIR}/second.md`)).toBe(TEXT_A);
    expect(w.disk.get(B)).toBe(TEXT_B);
    expect(w.state.filePath).toBe(`${DIR}/second.md`);
    expect(w.editorHolds()).toEqual(['a']);
  });

  it.each([
    ['New', () => w.actions.handleNew()],
    ['New from Template', () => w.actions.handleNewFromTemplate('blank')],
    ['Close', () => w.actions.handleClose()],
  ])('(c) %s while B arrives: B does not land in the emptied editor', async (_name, act) => {
    const { release, opening } = await bArriving();
    await act();
    release();
    await opening;

    expect(w.state.filePath).toBeNull();
    expect(w.state.frontmatter).toBeNull();
    expect(w.editorHolds()).toEqual([]);
  });

  it('(d) a link followed while B arrives is resolved against the document on screen', async () => {
    w.disk.set('/e/b.md', TEXT_B);
    w.disk.set('/e/assets/p.png', 'png');
    const release = w.hold('readBinary:/e/assets/p.png');
    const opening = w.actions.openFilePath('/e/b.md');
    await settle();
    expect(w.state.filePath).toBe(A);
    await w.follow('c.md');
    release();
    await opening;

    expect(w.reports).toEqual([]);
    expect(w.state.filePath).toBe(C);
    expect(w.editorHolds()).toEqual(['c']);
  });

  it.each([
    ['opened', () => w.actions.openFilePath(C)],
    ['reached by a followed link', () => w.follow('c.md')],
  ])(
    '(e) B held at its text read, then C %s: C is shown, B does not land over it',
    async (_name, act) => {
      const release = w.hold(`readText:${B}`);
      const opening = w.actions.openFilePath(B);
      await settle();
      await act();
      release();
      await opening;

      expect(w.state.filePath).toBe(C);
      expect(w.editorHolds()).toEqual(['c']);
    },
  );

  it('(f) B held at its text read, then Close: the window stays empty', async () => {
    const release = w.hold(`readText:${B}`);
    const opening = w.actions.openFilePath(B);
    await settle();
    await w.actions.handleClose();
    release();
    await opening;

    expect(w.state.filePath).toBeNull();
    expect(w.editorHolds()).toEqual([]);
  });

  it('(g) an open during the write of a Save As keeps the baseline of the document that arrived', async () => {
    const release = w.hold(`saveFile:${SAVED_AS}`);
    const saving = w.actions.handleSaveAs();
    await settle();
    await w.actions.openFilePath(C);
    release();
    await saving;

    expect(w.disk.get(SAVED_AS)).toBe(TEXT_A);
    expect(w.state.filePath).toBe(C);
    expect(w.state.knownDiskText).toBe(TEXT_C);
    await typeAndSave();
    expect(w.dialogs).toEqual([]);
  });

  it('(h) a document handed in under the Save As picker: nothing is written under the picked name', async () => {
    w.typeLetter();
    const release = w.hold('pickSavePath');
    const saving = w.actions.handleSaveAs();
    await settle();
    await w.actions.openFilePath(C);
    release();
    await saving;

    expect(w.disk.has(SAVED_AS)).toBe(false);
    expect(w.state.filePath).toBe(C);
    expect(w.state.knownDiskText).toBe(TEXT_C);
  });
});

describe('every await of the open and save routes, held (point 3 of the step one)', () => {
  it('the look of an open at its folder (canWriteCompanions): a save meanwhile writes A to A', async () => {
    const release = w.hold(`canWriteCompanions:${B}`);
    const opening = w.actions.openFilePath(B);
    await settle();
    expect(w.reached(`canWriteCompanions:${B}`)).toBe(true);
    await w.actions.handleSave();
    release();
    await opening;

    expect(w.writes).toEqual([A]);
    expect(w.disk.get(B)).toBe(TEXT_B);
    expect(w.state.filePath).toBe(B);
  });

  it('the redraw of the panel after a landing: an open meanwhile is the one shown', async () => {
    const release = w.hold('refreshSidebar');
    const openingB = w.actions.openFilePath(B);
    await settle();
    expect(w.reached('refreshSidebar')).toBe(true);
    await w.actions.openFilePath(C);
    release();
    await openingB;

    expect(w.state.filePath).toBe(C);
    expect(w.editorHolds()).toEqual(['c']);
    await typeAndSave();
    expect(w.writes).toEqual([C]);
  });

  it('the question of a changed file, open: an open meanwhile is refused by the dialog, and the answer saves A', async () => {
    w.typeLetter();
    w.disk.set(A, '# Alpha\n\nline a changed outside\n');
    w.answers['File changed on disk'] = 'overwrite';
    const release = w.hold('dialog:File changed on disk');
    const saving = w.actions.handleSave();
    await settle();
    await w.actions.openFilePath(C);
    release();
    await saving;

    expect(w.dialogs).toEqual(['File changed on disk', 'Unsaved changes']);
    expect(w.state.filePath).toBe(A);
    expect(whose(w.disk.get(A))).toEqual(['a']);
    expect(w.disk.get(A)).toContain('[to c](c.md)Z');
  });

  it('the picker asked by the question of a changed file: a document that arrived meanwhile is not written', async () => {
    w.typeLetter();
    w.disk.set(A, '# Alpha\n\nline a changed outside\n');
    w.answers['File changed on disk'] = 'save-as';
    const release = w.hold('pickSavePath');
    const saving = w.actions.handleSave();
    await settle();
    await w.actions.openFilePath(C);
    release();
    await saving;

    expect(w.disk.has(`${DIR}/saved-as.md`)).toBe(false);
    expect(w.writes).toEqual([]);
    expect(w.state.filePath).toBe(C);
  });

  it.each([
    ['the write of the text, before its images', `saveFile:${A}`],
    ['the folder of the images', `mkdir:${DIR}/assets`],
    ['the write of an image', `writeBinary:${IMAGE_A}`],
  ])(
    '%s, held: the save finishes its file and its images, and an open meanwhile keeps its own baseline',
    async (_name, key) => {
      w.disk.set(A, TEXT_A_WITH_IMAGE);
      await w.actions.openFilePath(A);
      w.typeLetter();
      const release = w.hold(key);
      const saving = w.actions.handleSave();
      await settle();
      expect(w.reached(key)).toBe(true);
      await w.actions.openFilePath(C);
      release();
      await saving;

      // Left between its text and its images, the save finishes both, to the
      // file it was asked for, though the landing of C cleared the registry
      // (#838, owner rule of 2026-12-03): no file holds text naming images that
      // were never written.
      expect(w.writes).toEqual([A]);
      expect(w.disk.get(A)).toContain('line aZ');
      expect(w.imageWrites).toEqual([IMAGE_A]);
      expect(w.state.filePath).toBe(C);
      expect(w.state.knownDiskText).toBe(TEXT_C);
      expect(w.state.modified).toBe(false);
      expect(w.reports).toEqual([]);
    },
  );

  it('the dialog of images not saved, held: an open meanwhile keeps its own state', async () => {
    w.disk.set(A, TEXT_A_WITH_IMAGE);
    await w.actions.openFilePath(A);
    w.typeLetter();
    w.imagesFail = true;
    const release = w.hold('report');
    const saving = w.actions.handleSave();
    await settle();
    expect(w.reached('report')).toBe(true);
    await w.actions.openFilePath(C);
    release();
    await saving;

    expect(w.state.filePath).toBe(C);
    expect(w.state.knownDiskText).toBe(TEXT_C);
    expect(w.state.modified).toBe(false);
  });

  it('the dialog of the name of a rename, held: an open meanwhile stops the rename', async () => {
    const release = w.hold('askName');
    const renaming = w.rename('a-renamed.md');
    await settle();
    await w.actions.openFilePath(C);
    release();
    await renaming;

    expect(w.disk.get(A)).toBe(TEXT_A);
    expect(w.disk.has(`${DIR}/a-renamed.md`)).toBe(false);
    expect(w.state.filePath).toBe(C);
    expect(w.dialogs).toEqual([]);
  });

  it('the look at the disk of a rename, held: an open meanwhile stops the rename', async () => {
    const release = w.hold(`readSnapshot:${A}`);
    const renaming = w.rename('a-renamed.md');
    await settle();
    expect(w.reached(`readSnapshot:${A}`)).toBe(true);
    await w.actions.openFilePath(C);
    release();
    await renaming;

    expect(w.disk.get(A)).toBe(TEXT_A);
    expect(w.state.filePath).toBe(C);
  });
});
