/**
 * The count of the file as it would be saved, over the real document actions
 * and the real encoder (#848).
 *
 * **What a count may not do.** A count runs the serializer of a save between
 * the open and the save. Each row opens the same file in two windows, one
 * with the statusbar of the application and one with a statusbar that counts
 * nothing, makes the same edits in both, and saves both twice: the bytes, the
 * writes, the images written and the state after the saves are the same, and
 * the counts themselves change nothing the editor or the state holds. These
 * are the rows of M5 on the issue.
 *
 * Two things differ between the windows and are left out of the comparison,
 * because neither reaches a file: the address of an image held in memory,
 * made new at each paste, and the place number a kept link takes at each
 * serialization (`src/formats/kept-link.ts`), which tells two links apart
 * within one serialization and is never written.
 *
 * **What the figure reads.** The figure counted at a pause is the one the
 * save counts from what it wrote, when nothing was typed between them, with
 * LF, with CRLF and with a byte order mark.
 */
import { undoDepth } from '@tiptap/pm/history';
import { encode } from 'gpt-tokenizer/encoding/cl100k_base';
import { describe, expect, it, vi } from 'vitest';
import { getAllImages } from '../editor/image-registry';
import { drivenClock } from '../test-support/count-clock';
import {
  confirm,
  createWorld,
  DIR,
  heldIO,
  settle,
  type World,
} from '../test-support/held-documents';
import { setupStatusbar } from '../ui/statusbar';
import { PAUSE_MS } from '../ui/token-count';
import { buildDocument } from './editor-document';

vi.mock('../ui/toast', () => ({ showToast: vi.fn() }));
vi.mock('../ui/confirm-dialog', () => ({
  showConfirmDialog: vi.fn((options: { title: string }) => confirm(options)),
}));
vi.mock('../platform/index', () => ({ getPlatformIO: vi.fn(async () => heldIO) }));

const PATH = `${DIR}/counted.md`;
const LOCAL_IMAGES = '# Local\n\n![a](assets/a.png)\n\nText with ![p](assets/p.png) inline.\n';
const RAW_TABLE =
  '# Table\n\n<table>\n<tr><th>Head</th><th>Two</th></tr>\n<tr><td>a <b>b</b></td><td>c</td></tr>\n</table>\n\nAfter.\n';
const DETAILS =
  '# Details\n\n<details>\n<summary>More</summary>\n\nInside **bold** and [x](irc://host/x) and [y](irc://host/x).\n\n- one\n- two\n\n</details>\n\nAfter.\n';
const EVERYTHING = `---\ntitle: All\n---\n\n${LOCAL_IMAGES}\n${RAW_TABLE}\n${DETAILS}\n[k](irc://a) [k](irc://a)\n`;
const PNG = () =>
  new File([new Uint8Array([137, 80, 78, 71, 9])], 'image.png', { type: 'image/png' });

const HEADER_MARKUP = `
  <span id="token-number">–</span><span id="token-unit">tokens</span>
  <span id="word-count"></span><span id="char-count"></span>
`;

/** The tooltip of a figure counted, not moved, not large, not estimated. */
const COUNTED = /^\d[\d,]* tokens \(cl100k_base\) in the file as it would be saved$/;

const el = (id: string) => document.getElementById(id) as HTMLElement;

/** A window whose statusbar counts as the application's does, on a driven clock. */
function countingWorld() {
  const driven = drivenClock();
  const world = createWorld({
    statusbar: (instance, state) => {
      document.body.insertAdjacentHTML('afterbegin', HEADER_MARKUP);
      return setupStatusbar(instance.editor, state, {
        document: () => buildDocument(state, instance.getMarkdown),
        clock: driven.clock,
      });
    },
  });
  return { world, driven };
}

/** Draw frames until the file is counted: the encoder loads once, at its own pace. */
async function counted(driven: ReturnType<typeof drivenClock>): Promise<void> {
  await vi.waitFor(
    () => {
      driven.draw();
      expect(el('token-number').title).toMatch(COUNTED);
    },
    { timeout: 10000 },
  );
}

function snapshot(w: World) {
  const st = w.instance.editor.state;
  return {
    doc: JSON.stringify(st.doc.toJSON()),
    selection: JSON.stringify(st.selection.toJSON()),
    undo: undoDepth(st),
    modified: w.state.modified,
    knownDiskText: w.state.knownDiskText,
    frontmatter: w.state.frontmatter,
    registry: getAllImages().map((i) => `${i.relativePath}:${i.data.length}`),
  };
}

/** The two differences that reach no file, named in the header, taken out. */
const comparable = (value: unknown) =>
  JSON.stringify(value)
    .replace(/blob:[a-z]*:?[0-9a-f-]{36}/g, 'blob')
    .replace(/(at\\*":\\*")\d+/g, '$1N');

/** The window that counts, with three counts at three pauses. */
async function runCounting(text: string, paste: boolean) {
  const { world: w, driven } = countingWorld();
  w.answers['Create assets folder?'] = 'create';
  w.disk.set(PATH, text);
  await w.actions.openFilePath(PATH);
  await settle();
  await counted(driven);
  if (paste) {
    w.paste([PNG()]);
    await settle();
  }
  w.writes.length = 0;
  const unchanged: boolean[] = [];
  // The tooltip after each pause: a count that ran reads as a figure counted.
  const titles: string[] = [];
  const warn = vi.spyOn(console, 'warn');
  for (let i = 0; i < 3; i++) {
    w.typeLetter();
    await settle();
    const before = comparable(snapshot(w));
    driven.advance(PAUSE_MS);
    unchanged.push(comparable(snapshot(w)) === before);
    titles.push(el('token-number').title);
  }
  const warns = warn.mock.calls.length;
  warn.mockRestore();
  await w.actions.handleSave();
  await settle();
  driven.advance(0);
  await w.actions.handleSave();
  await settle();
  driven.advance(0);
  return { ...finished(w), unchanged, warns, titles };
}

function finished(w: World) {
  return {
    written: w.disk.get(PATH),
    writes: [...w.writes],
    imageWrites: [...w.imageWrites],
    afterSaves: snapshot(w),
  };
}

describe('a count between the open and the save writes nothing (#848, M5)', () => {
  it.each([
    ['local images', LOCAL_IMAGES, false],
    ['a raw HTML table', RAW_TABLE, false],
    ['a kept details block', DETAILS, false],
    ['an image pasted and not yet saved', LOCAL_IMAGES, true],
    ['everything, LF', EVERYTHING, true],
    ['everything, CRLF', EVERYTHING.replace(/\n/g, '\r\n'), true],
  ])('%s', async (_name, text, paste) => {
    const control = await runControl(text, paste);
    const counting = await runCounting(text, paste);

    for (const title of counting.titles) expect(title).toMatch(COUNTED);
    expect(counting.unchanged).toEqual([true, true, true]);
    expect(counting.warns).toBe(0);
    expect(counting.written).toBe(control.written);
    expect(comparable(counting.writes)).toBe(comparable(control.writes));
    expect(comparable(counting.imageWrites)).toBe(comparable(control.imageWrites));
    expect(comparable(counting.afterSaves)).toBe(comparable(control.afterSaves));
  });
});

/** The window that counts nothing, with the letters the counting one types. */
async function runControl(text: string, paste: boolean) {
  const w = createWorld();
  w.answers['Create assets folder?'] = 'create';
  w.disk.set(PATH, text);
  await w.actions.openFilePath(PATH);
  await settle();
  if (paste) {
    w.paste([PNG()]);
    await settle();
  }
  w.writes.length = 0;
  for (let i = 0; i < 3; i++) {
    w.typeLetter();
    await settle();
  }
  await w.actions.handleSave();
  await settle();
  await w.actions.handleSave();
  await settle();
  return finished(w);
}

describe('the figure at a pause is the figure of the save (#848)', () => {
  const FILE =
    '---\ntitle: Count\n---\n\n# Count\n\nA *short* text with a [link](b.md).\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n';
  it.each([
    ['LF', FILE],
    ['CRLF', FILE.replace(/\n/g, '\r\n')],
    ['a byte order mark', `﻿${FILE}`],
  ])('%s', async (_name, text) => {
    const { world: w, driven } = countingWorld();
    w.disk.set(PATH, text);
    await w.actions.openFilePath(PATH);
    await settle();
    await counted(driven);
    w.typeLetter();
    await settle();
    driven.advance(PAUSE_MS);
    const atPause = el('token-number').textContent;

    await w.actions.handleSave();
    await settle();
    driven.advance(0);

    const written = w.disk.get(PATH) ?? '';
    expect(el('token-number').textContent).toBe(atPause);
    expect(el('token-number').textContent).toBe(String(encode(written).length));
    expect(el('token-number').title).toMatch(/^\d+ tokens \(cl100k_base\) in the file/);
  });
});
