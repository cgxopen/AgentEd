/**
 * The question about unsaved changes asked again at the landing of an open
 * (#838, E, owner decision of 2026-12-03, comment 7370978019): an open that
 * lands on a document changed since its question was passed does not replace
 * it in silence. And the points P1 to P5 settled on the issue before the
 * diff (comment 7371100158): what counts as changed (P1), an open overtaken
 * while that question is on screen (P2), a document handed in during a save
 * (P3), the images of the document on screen while another is read (P4), and
 * a rename whose document was left during its native call (P5).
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

const QUESTION = 'Unsaved changes';

let w: World;

beforeEach(async () => {
  w = createWorld();
  await w.actions.openFilePath(A);
  w.dialogs.length = 0;
  w.writes.length = 0;
});

/** B asked and held at its image read, `during` run, then B let go. */
async function whileBArrives(during: () => Promise<void> | void): Promise<void> {
  const release = w.hold(`readBinary:${IMAGE_B}`);
  const opening = w.actions.openFilePath(B);
  await settle();
  await during();
  release();
  await opening;
  await settle();
}

describe('(E) typed into the document on screen while another arrives', () => {
  it('asks the question again; Cancel keeps the typing, and B does not land', async () => {
    w.answers[QUESTION] = 'cancel';
    await whileBArrives(() => w.typeLetter());

    expect(w.dialogs).toEqual([QUESTION]);
    expect(w.state.filePath).toBe(A);
    expect(w.instance.getMarkdown()).toContain('Z');
    expect(w.state.modified).toBe(true);
    expect(w.registryHolds()).toEqual([]);
  });

  it('Discard at that question lets B land', async () => {
    await whileBArrives(() => w.typeLetter());

    expect(w.dialogs).toEqual([QUESTION]);
    expect(w.state.filePath).toBe(B);
    expect(w.editorHolds()).toEqual(['b']);
    expect(w.disk.get(A)).toBe(TEXT_A);
  });

  it('Save at that question writes the typing into A, then B lands', async () => {
    w.answers[QUESTION] = 'save';
    await whileBArrives(() => w.typeLetter());

    expect(w.writes).toEqual([A]);
    expect(whose(w.disk.get(A))).toEqual(['a']);
    expect(w.disk.get(A)).toContain('Z');
    expect(w.disk.get(B)).toBe(TEXT_B);
    expect(w.state.filePath).toBe(B);
  });

  it('typed while the text of B is still read: asked as well', async () => {
    w.answers[QUESTION] = 'cancel';
    const release = w.hold(`readText:${B}`);
    const opening = w.actions.openFilePath(B);
    await settle();
    w.typeLetter();
    release();
    await opening;

    expect(w.dialogs).toEqual([QUESTION]);
    expect(w.state.filePath).toBe(A);
    expect(w.instance.getMarkdown()).toContain('Z');
  });

  it('nothing typed: not asked', async () => {
    await whileBArrives(() => {});

    expect(w.dialogs).toEqual([]);
    expect(w.state.filePath).toBe(B);
  });

  it('a reload is not asked again: Reload was itself the choice to drop the changes', async () => {
    w.disk.set(A, TEXT_A_WITH_IMAGE);
    await w.actions.openFilePath(A);
    w.typeLetter();
    const changed = '# Alpha\n\n![a](assets/a.png)\n\nline a changed outside\n';
    w.disk.set(A, changed);
    w.answers['File changed on disk'] = 'reload';
    const release = w.hold(`readBinary:${IMAGE_A}`);
    const saving = w.actions.handleSave();
    await settle();
    w.typeLetter();
    release();
    await saving;

    expect(w.dialogs).toEqual(['File changed on disk']);
    expect(w.instance.getMarkdown()).toContain('changed outside');
  });
});

describe('P1, what counts as changed since the question was passed', () => {
  beforeEach(() => {
    w.typeLetter();
  });

  it('Discard at the question, then more typed before the landing: asked again', async () => {
    await whileBArrives(() => w.typeLetter());
    expect(w.dialogs).toEqual([QUESTION, QUESTION]);
    expect(w.state.filePath).toBe(B);
  });

  it('Save at the question, then more typed before the landing: asked again', async () => {
    w.answers[QUESTION] = 'save';
    await whileBArrives(() => w.typeLetter());
    expect(w.dialogs).toEqual([QUESTION, QUESTION]);
    expect(w.writes).toEqual([A, A]);
    expect(w.disk.get(A)).toContain('ZZ');
  });

  it('Discard at the question and nothing typed after: not asked again', async () => {
    await whileBArrives(() => {});
    expect(w.dialogs).toEqual([QUESTION]);
    expect(w.state.filePath).toBe(B);
  });

  it('typed and taken out again, back to the saved text, before the landing: not asked again', async () => {
    w.answers[QUESTION] = 'save';
    await whileBArrives(() => {
      w.typeLetter();
      // The letter just typed taken out by hand: an undo would also take the
      // one typed before the save, the history grouping the two.
      const end = w.instance.editor.state.doc.content.size - 1;
      w.instance.editor.commands.deleteRange({ from: end - 1, to: end });
    });
    expect(w.dialogs).toEqual([QUESTION]);
    expect(w.state.filePath).toBe(B);
  });
});

describe('P2, an open overtaken while its second question is on screen', () => {
  it('a Save As made under the question: the open applies nothing after it', async () => {
    const releaseQuestion = w.hold(`dialog:${QUESTION}`);
    const releaseImage = w.hold(`readBinary:${IMAGE_B}`);
    const opening = w.actions.openFilePath(B);
    await settle();
    w.typeLetter();
    releaseImage();
    await settle();
    // The question is on screen now, held: the landing waits on it.
    expect(w.reached(`dialog:${QUESTION}`)).toBe(true);
    await w.actions.handleSaveAs();
    releaseQuestion();
    await opening;

    expect(w.dialogs).toEqual([QUESTION]);
    expect(w.state.filePath).toBe(`${DIR}/saved-as.md`);
    expect(w.editorHolds()).toEqual(['a']);
    expect(w.disk.get(B)).toBe(TEXT_B);
  });

  it('Save at that question on a document with no file goes through the picker, and the open still lands', async () => {
    await w.actions.handleNew();
    w.instance.setMarkdown('line a, never saved');
    w.state.markSaved(null);
    w.answers[QUESTION] = 'save';
    await whileBArrives(() => w.typeLetter());

    expect(w.dialogs).toEqual([QUESTION]);
    expect(w.disk.get(`${DIR}/saved-as.md`)).toContain('never saved');
    expect(w.state.filePath).toBe(B);
  });
});

describe('P3, a document handed in by the system while a save is in flight', () => {
  it('goes through the question as any open and lands; the save writes nothing more for the document left', async () => {
    w.typeLetter();
    const release = w.hold(`saveFile:${A}`);
    const saving = w.actions.handleSave();
    await settle();
    await w.actions.openFilePath(C);
    release();
    await saving;

    expect(w.dialogs).toEqual([QUESTION]);
    // Left while it wrote, the save finished its own file.
    expect(w.disk.get(A)).toContain('[to c](c.md)Z');
    expect(w.state.filePath).toBe(C);
    expect(w.state.knownDiskText).toBe(TEXT_C);
    expect(w.state.modified).toBe(false);
  });
});

describe('P4, the images of the document on screen while another is read', () => {
  beforeEach(async () => {
    w.disk.set(A, TEXT_A_WITH_IMAGE);
    await w.actions.openFilePath(A);
    w.dialogs.length = 0;
  });

  it('the registry holds the images of A until B lands, so a save meanwhile writes only those', async () => {
    let during: string[] = [];
    w.answers[QUESTION] = 'save';
    await whileBArrives(async () => {
      during = w.registryHolds();
      w.typeLetter();
      await w.actions.handleSave();
    });

    expect(during).toEqual(['assets/a.png']);
    expect(w.imageWrites).toEqual([IMAGE_A]);
    expect(w.registryHolds()).toEqual(['assets/p.png']);
  });

  it('an open overtaken lets go of the images it read', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    await whileBArrives(() => w.actions.openFilePath(C));
    const revoked = revoke.mock.calls.length;
    revoke.mockRestore();

    expect(w.state.filePath).toBe(C);
    expect(w.registryHolds()).toEqual([]);
    // Two: the image of A, at the landing of C, and the one B read and
    // never registered.
    expect(revoked).toBe(2);
  });
});

describe('P5, a rename whose document was left during its native call', () => {
  it('the file is renamed; the recent list, the folder report and the panel follow it, the document on screen keeps its path', async () => {
    const release = w.hold(`renameDocument:${A}`);
    const renaming = w.rename('a-renamed.md');
    await settle();
    await w.actions.openFilePath(C);
    release();
    await renaming;

    expect(w.disk.get(`${DIR}/a-renamed.md`)).toBe(TEXT_A);
    expect(w.renameEffects).toEqual([
      `folder ${A} ${DIR}/a-renamed.md`,
      `recent ${A} ${DIR}/a-renamed.md`,
      'panel',
    ]);
    expect(w.state.filePath).toBe(C);
    expect(w.state.knownDiskText).toBe(TEXT_C);
    expect(w.disk.get(C)).toBe(TEXT_C);
  });
});
