import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
// Vite's ?raw import — the shipped page as text, no Node APIs and no new dependency.
import shippedPage from '../../index.html?raw';
import { AppState } from '../app/state';
import type { PredictablePasteStorage } from '../editor/paste';
import { createEditor, type EditorInstance } from '../editor/setup';
import { assembleMarkdown } from '../formats/frontmatter';
import { DEFAULT_LINE_CONVENTIONS } from '../formats/line-conventions';
import { drivenClock } from '../test-support/count-clock';
import {
  countDocument,
  type MetadataSource,
  metadataBlockText,
  setupStatusbar,
  shownText,
} from './statusbar';
import { COUNT_BOUND_MS, OPEN_BOUND_MS, PAUSE_MS } from './token-count';

// Deterministic, fast stand-in for the real BPE data (~2 MB): one token per
// whitespace-separated chunk. Every row but one counts through it; the row
// under `the real encoder` below takes it away and counts with cl100k_base.
// `cost.spend` is called at every encode, so a row can make a count take as
// long as it needs on its driven clock (#848).
const cost = vi.hoisted(() => ({ spend: (_text: string): void => {} }));
vi.mock('gpt-tokenizer/encoding/cl100k_base', () => ({
  encode: (text: string) => {
    cost.spend(text);
    return text.trim() === '' ? [] : text.trim().split(/\s+/);
  },
}));

const HEADER_MARKUP = `
  <span id="token-number" class="indicator indicator-primary">–</span>
  <span id="token-unit" class="indicator">tokens</span>
  <span id="word-count" class="indicator">– words</span>
  <span id="char-count" class="indicator">– characters</span>
`;

/** A heading and two paragraphs: the document of pass 1 of the owner (#843). */
const HEADING_AND_TWO = '# Titlu\n\nUn paragraf scurt\n\nAl doilea';

let instances: EditorInstance[] = [];

/** A real editor holding `markdown`, opened as a file is. */
function editorWith(markdown: string): EditorInstance {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const instance = createEditor(host);
  (instance.editor.storage.predictablePaste as PredictablePasteStorage).plainPasteRequestedAt = 0;
  instance.setMarkdown(markdown);
  instances.push(instance);
  return instance;
}

const docOf = (markdown: string) => editorWith(markdown).editor.state.doc;

/** A metadata block with no listener, for the rows that need none. */
function noBlock(frontmatter: string | null = null): MetadataSource {
  return { frontmatter, onFrontmatterChange: () => {} };
}

/** Type `text` at the end of the first block, as a keystroke does. */
function typeAtEndOfFirstBlock(instance: EditorInstance, text: string): void {
  const { state, view } = instance.editor;
  const first = state.doc.firstChild;
  if (!first) throw new Error('the document is empty');
  view.dispatch(state.tr.insertText(text, first.nodeSize - 1));
}

const el = (id: string) => document.getElementById(id) as HTMLElement;

beforeEach(() => {
  document.body.innerHTML = HEADER_MARKUP;
});

// The encoder loads once per module, at the first statusbar, and until then the
// figure is a length estimate. Waited for here, so no row depends on the order of the rows.
beforeAll(async () => {
  document.body.innerHTML = HEADER_MARKUP;
  setupStatusbar(editorWith('alpha').editor, noBlock(), { clock: drivenClock().clock });
  // Loaded, the figure waits for a frame no one draws here: the placeholder.
  await vi.waitFor(() => expect(el('token-number').title).toBe('– tokens'));
});

afterEach(() => {
  cost.spend = () => {};
  for (const instance of instances) instance.destroy();
  instances = [];
  document.body.innerHTML = '';
});

describe('countDocument — over a real editor document', () => {
  it('counts words and characters of a plain sentence', () => {
    const counts = countDocument(docOf('one two three'), null);
    expect(counts.words).toBe(3);
    expect(counts.chars).toBe(13);
  });

  it('reports zero of each on an empty document', () => {
    expect(countDocument(docOf(''), null)).toEqual({ tokens: 0, words: 0, chars: 0 });
  });

  it('does not inflate the word count on runs of white space', () => {
    expect(countDocument(docOf('```\n  one   two  \n```'), null).words).toBe(2);
  });
});

describe('countDocument — every block parted from the next (#843)', () => {
  it('a heading and two paragraphs are six words, and 31 characters as before', () => {
    const doc = docOf(HEADING_AND_TWO);
    expect(shownText(doc)).toBe('Titlu\nUn paragraf scurt\nAl doilea');
    expect(countDocument(doc, null)).toEqual({ tokens: 6, words: 6, chars: 31 });
  });

  it.each([
    ['two list items and a nested one', '- one\n- two\n  - three', 3],
    ['four table cells', '| a | b |\n| --- | --- |\n| c | d |', 4],
    ['a quote and the paragraph under it', '> one two\n\nthree', 3],
  ])('%s', (_label, markdown, words) => {
    const counts = countDocument(docOf(markdown), null);
    expect(counts.words).toBe(words);
    expect(counts.tokens).toBe(words);
  });

  it('a code block typed in the editor and the paragraph after it', () => {
    // A code block read from a file ends with its line break, and so never
    // joined the block after it; one typed in the editor holds none.
    const { editor } = editorWith('');
    editor.commands.setCodeBlock();
    editor.commands.insertContent('typed');
    editor.commands.exitCode();
    editor.commands.insertContent('after');
    expect(editor.state.doc.textContent).toBe('typedafter');
    expect(countDocument(editor.state.doc, null).words).toBe(2);
  });

  it('a hard break ends a word and is not a character', () => {
    const doc = docOf('one two  \nthree four');
    expect(shownText(doc)).toBe('one two\nthree four');
    expect(countDocument(doc, null)).toEqual({ tokens: 4, words: 4, chars: 17 });
  });

  it('the characters are those of the text shown, the partings not counted', () => {
    const doc = docOf('- one\n- two\n\n| a | b |\n| --- | --- |\n| c | d |');
    expect(countDocument(doc, null).chars).toBe(doc.textContent.length);
    expect(countDocument(doc, null).chars).toBe('onetwoabcd'.length);
  });
});

describe('countDocument — the metadata block in the token count (#843)', () => {
  it('counts the block as the file writes it, then the text shown', () => {
    const counts = countDocument(docOf(HEADING_AND_TWO), 'title: Titlu');
    // `---`, `title:`, `Titlu`, `---`, then the six words.
    expect(counts.tokens).toBe(10);
    expect(counts.words).toBe(6);
    expect(counts.chars).toBe(31);
  });

  it('a block alone in a document gives tokens and no word or character', () => {
    expect(countDocument(docOf(''), 'title: x')).toEqual({ tokens: 4, words: 0, chars: 0 });
  });

  it.each([
    ['a block', 'name: x\ndescription: y'],
    ['an empty block', ''],
    ['no block', null],
  ])('the block text is what assembleMarkdown writes above an empty body: %s', (_l, raw) => {
    const written = assembleMarkdown({
      frontmatterRaw: raw,
      markdownBody: '',
      images: [],
      rootPath: 'test.md',
      byteOrderMark: false,
      bodyLead: '',
      lineConventions: DEFAULT_LINE_CONVENTIONS,
    });
    expect(metadataBlockText(raw)).toBe(written);
  });
});

/**
 * A statusbar over a real editor holding `markdown`, on a clock the row
 * drives (#848). The encoder of the module is loaded by `beforeAll`; its
 * `then` still waits for a turn, and the count it asks for waits for a frame,
 * which `draw` gives.
 */
async function shown(markdown: string, metadata: MetadataSource = noBlock()) {
  const driven = drivenClock();
  const instance = editorWith(markdown);
  const statusbar = setupStatusbar(instance.editor, metadata, { clock: driven.clock });
  await new Promise((resolve) => setTimeout(resolve, 0));
  driven.draw();
  return { instance, statusbar, driven };
}

/**
 * The text of a count of the file, not of the quick count of a keystroke:
 * only the file holds the mark of the heading of `HEADING_AND_TWO`.
 */
const isFile = (text: string) => text.includes('# Titlu');

/** How many times the file of `HEADING_AND_TWO` is counted from now on. */
function encodes(): { count: number } {
  const seen = { count: 0 };
  cost.spend = (text) => {
    if (isFile(text)) seen.count += 1;
  };
  return seen;
}

/** Each count of the file takes `ms` on the driven clock. */
function filesTake(driven: ReturnType<typeof drivenClock>, ms: number): void {
  cost.spend = (text) => {
    if (isFile(text)) driven.spend(ms);
  };
}

const tooltip = () => el('token-number').title;

describe('setupStatusbar — R-C12 counts', () => {
  it('renders token, word and character counts as visible text', async () => {
    await shown('alpha beta gamma');

    expect(el('token-number').textContent).not.toBe('–');
    expect(el('word-count').textContent).toBe('3 words');
    expect(el('char-count').textContent).toBe('16 characters');
  });

  it('counts a heading and two paragraphs as six words, and the file as seven tokens (#843, #848)', async () => {
    await shown(HEADING_AND_TWO);

    // The stand-in counts `#` of the heading too: the file, not the text shown.
    expect(el('token-number').textContent).toBe('7');
    expect(el('word-count').textContent).toBe('6 words');
    expect(el('char-count').textContent).toBe('31 characters');
  });

  it('updates all three counts at a keystroke', async () => {
    const { instance } = await shown('alpha');

    typeAtEndOfFirstBlock(instance, ' beta');

    expect(el('token-number').textContent).toBe('2');
    expect(el('word-count').textContent).toBe('2 words');
    expect(el('char-count').textContent).toBe('10 characters');
  });

  it('a heading of one word typed above a paragraph adds one word (#843)', async () => {
    const { instance } = await shown('# \n\nalpha beta');
    expect(el('word-count').textContent).toBe('2 words');

    typeAtEndOfFirstBlock(instance, 'Titlu');

    expect(el('word-count').textContent).toBe('3 words');
  });

  it('shows zeroes on an empty document rather than a placeholder', async () => {
    await shown('');

    expect(el('token-number').textContent).toBe('0');
    expect(el('word-count').textContent).toBe('0 words');
    expect(el('char-count').textContent).toBe('0 characters');
  });

  it('refresh() recomputes on demand, for callers that load a document', async () => {
    const { instance, statusbar } = await shown('alpha beta gamma');

    instance.setMarkdown('one two');
    statusbar.refresh();

    expect(el('word-count').textContent).toBe('2 words');
  });

  it('names the encoding and what is counted in the token tooltip (#843, #848)', async () => {
    await shown('alpha');

    const words = '1 tokens (cl100k_base) in the file as it would be saved';
    expect(el('token-number').title).toBe(words);
    expect(el('token-unit').title).toBe(words);
  });
});

describe('setupStatusbar — the metadata block written outside the editor (#843)', () => {
  it('a block added, typed in and removed through AppState moves the token count', async () => {
    const state = new AppState();
    await shown('alpha beta', state);
    expect(el('token-number').textContent).toBe('2');

    state.frontmatter = 'title: x';
    await Promise.resolve();
    expect(el('token-number').textContent).toBe('6');

    state.frontmatter = 'title: x y';
    await Promise.resolve();
    expect(el('token-number').textContent).toBe('7');

    // The panel writes null when its field is cleared.
    state.frontmatter = null;
    await Promise.resolve();
    expect(el('token-number').textContent).toBe('2');
    expect(el('word-count').textContent).toBe('2 words');
  });

  it('a writer that refreshes itself is not counted a second time', async () => {
    let reads = 0;
    let listener: () => void = () => {};
    const metadata: MetadataSource = {
      get frontmatter() {
        reads += 1;
        return 'title: x';
      },
      onFrontmatterChange: (cb) => {
        listener = cb;
      },
    };
    const { statusbar } = await shown('alpha', metadata);
    reads = 0;

    // As an open does: the block is written, then the route refreshes.
    listener();
    statusbar.refresh();
    await Promise.resolve();

    expect(reads).toBe(1);
  });

  it('AppState tells no listener of a write that changes nothing', () => {
    const state = new AppState();
    const heard = vi.fn();
    state.onFrontmatterChange(heard);

    state.frontmatter = null;
    state.frontmatter = 'a: b';
    state.frontmatter = 'a: b';

    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe('the figure of the file and its states (#848)', () => {
  it('a document just arrived shows the placeholder until its first frame is drawn', async () => {
    const { statusbar, driven } = await shown(HEADING_AND_TWO);

    statusbar.documentArrived(10);
    expect(el('token-number').textContent).toBe('–');
    expect(tooltip()).toBe('– tokens');

    driven.draw();
    expect(el('token-number').textContent).toBe('7');
    expect(tooltip()).toBe('7 tokens (cl100k_base) in the file as it would be saved');
  });

  it('a keystroke moves the figure and says so, and a pause counts the file again', async () => {
    const { instance, driven } = await shown(HEADING_AND_TWO);

    typeAtEndOfFirstBlock(instance, ' nou');
    expect(el('token-number').textContent).toBe('8');
    expect(tooltip()).toBe(
      'About 8 tokens (cl100k_base) in the file as it would be saved, counted again when you pause',
    );

    driven.advance(PAUSE_MS - 1);
    expect(tooltip()).toMatch(/^About /);

    driven.advance(1);
    expect(tooltip()).toBe('8 tokens (cl100k_base) in the file as it would be saved');
  });

  it('a keystroke inside the pause starts it again', async () => {
    const { instance, driven } = await shown(HEADING_AND_TWO);
    const seen = encodes();

    typeAtEndOfFirstBlock(instance, ' b');
    driven.advance(PAUSE_MS - 1);
    typeAtEndOfFirstBlock(instance, 'c');
    driven.advance(PAUSE_MS - 1);
    expect(seen.count).toBe(0);

    driven.advance(1);
    expect(seen.count).toBe(1);
  });

  it('an open past its bound is large: the quick count, and no count after the frame', async () => {
    const { statusbar, driven } = await shown(HEADING_AND_TWO);
    const seen = encodes();

    statusbar.documentArrived(OPEN_BOUND_MS + 1);
    driven.draw();

    expect(seen.count).toBe(0);
    expect(el('token-number').textContent).toBe('6');
    expect(tooltip()).toBe(
      'About 6 tokens (cl100k_base) in the metadata and the text shown. The whole file is counted when you save',
    );
  });

  it('an open of exactly its bound is counted after the frame', async () => {
    const { statusbar, driven } = await shown(HEADING_AND_TWO);

    statusbar.documentArrived(OPEN_BOUND_MS);
    driven.draw();

    expect(el('token-number').textContent).toBe('7');
  });

  it('a large document is not counted at a pause', async () => {
    const { instance, statusbar, driven } = await shown(HEADING_AND_TWO);
    statusbar.documentArrived(OPEN_BOUND_MS + 1);
    driven.draw();
    const seen = encodes();

    typeAtEndOfFirstBlock(instance, ' nou');
    driven.advance(PAUSE_MS);

    expect(seen.count).toBe(0);
    expect(tooltip()).toMatch(/in the metadata and the text shown/);
  });

  it('a save counts the text it wrote, at the next turn, and a slow count keeps it large', async () => {
    const { instance, statusbar, driven } = await shown(HEADING_AND_TWO);
    statusbar.documentArrived(OPEN_BOUND_MS + 1);
    driven.draw();

    const written = statusbar.saving(COUNT_BOUND_MS - 5);
    written('# Titlu\n\nUn paragraf scurt\n\nAl doilea\n');
    expect(tooltip()).toMatch(/in the metadata and the text shown/);
    filesTake(driven, 10);
    driven.advance(0);
    expect(el('token-number').textContent).toBe('7');
    expect(tooltip()).toBe('7 tokens (cl100k_base) in the file as it would be saved');

    typeAtEndOfFirstBlock(instance, ' nou');
    expect(tooltip()).toBe(
      'About 8 tokens (cl100k_base) in the file as it would be saved, counted again when you save',
    );
  });

  it('a save whose count takes no longer than the bound ends the large state', async () => {
    const { instance, statusbar, driven } = await shown(HEADING_AND_TWO);
    statusbar.documentArrived(OPEN_BOUND_MS + 1);
    driven.draw();

    statusbar.saving(COUNT_BOUND_MS - 5)('# Titlu\n\nUn paragraf scurt\n\nAl doilea\n');
    filesTake(driven, 5);
    driven.advance(0);
    typeAtEndOfFirstBlock(instance, ' nou');

    expect(tooltip()).toMatch(/counted again when you pause$/);
  });

  it('a count at a pause past the bound stops the counts at the next pauses', async () => {
    const { instance, driven } = await shown(HEADING_AND_TWO);
    filesTake(driven, COUNT_BOUND_MS + 1);
    typeAtEndOfFirstBlock(instance, ' nou');
    driven.advance(PAUSE_MS);
    const seen = encodes();

    typeAtEndOfFirstBlock(instance, ' alt');
    driven.advance(PAUSE_MS);

    expect(seen.count).toBe(0);
    expect(el('token-number').textContent).toBe('9');
    expect(tooltip()).toMatch(/counted again when you save$/);
  });

  it('a paste that takes longer than the bound of an open makes the document large', async () => {
    const { instance, driven } = await shown(HEADING_AND_TWO);
    const seen = encodes();

    instance.editor.view.dom.parentElement?.dispatchEvent(new Event('paste'));
    driven.spend(OPEN_BOUND_MS + 1);
    typeAtEndOfFirstBlock(instance, ' lipit');
    driven.advance(PAUSE_MS);

    expect(seen.count).toBe(0);
    expect(tooltip()).toMatch(/counted again when you save$/);
  });

  it('a paste within the bound is counted at the pause', async () => {
    const { instance, driven } = await shown(HEADING_AND_TWO);

    instance.editor.view.dom.parentElement?.dispatchEvent(new Event('drop'));
    driven.spend(OPEN_BOUND_MS);
    typeAtEndOfFirstBlock(instance, ' lipit');
    driven.advance(PAUSE_MS);

    expect(tooltip()).toBe('8 tokens (cl100k_base) in the file as it would be saved');
  });

  it('a document emptied reads 0, and the undo back reads the figure counted', async () => {
    const { instance } = await shown(HEADING_AND_TWO);
    const { state, view } = instance.editor;

    view.dispatch(state.tr.delete(0, state.doc.content.size));
    expect(el('token-number').textContent).toBe('0');

    instance.editor.commands.undo();
    expect(el('token-number').textContent).toBe('7');
  });
});

describe('the guards of a count that waits for a turn (#848)', () => {
  it('a save count that lands after another document arrived is not the figure of that document', async () => {
    const { instance, statusbar, driven } = await shown(HEADING_AND_TWO);

    // Save chosen in the Unsaved changes dialog, then the next document
    // shown: it arrives before the turn the save count waits for.
    statusbar.saving(5)('# Titlu\n\nUn paragraf scurt\n\nAl doilea\n');
    instance.setMarkdown('one two');
    statusbar.documentArrived(10);
    driven.advance(0);

    expect(el('token-number').textContent).toBe('–');
    expect(tooltip()).toBe('– tokens');

    driven.draw();
    expect(el('token-number').textContent).toBe('2');
  });

  it('a keystroke while the write of a save is in flight leaves the figure moved, and the pause still runs', async () => {
    const { instance, statusbar, driven } = await shown(HEADING_AND_TWO);
    typeAtEndOfFirstBlock(instance, ' nou');

    const written = statusbar.saving(5);
    typeAtEndOfFirstBlock(instance, ' alt');
    written('# Titlu nou\n\nUn paragraf scurt\n\nAl doilea\n');
    driven.advance(0);

    expect(el('token-number').textContent).toBe('9');
    expect(tooltip()).toMatch(/counted again when you pause$/);

    driven.advance(PAUSE_MS);
    expect(tooltip()).toBe('9 tokens (cl100k_base) in the file as it would be saved');
  });

  it('a paste that brings no update in its own turn does not time the next keystroke', async () => {
    const { instance, driven } = await shown(HEADING_AND_TWO);
    const seen = encodes();

    // An image pasted, or a paste the editor refused: no update follows.
    instance.editor.view.dom.parentElement?.dispatchEvent(new Event('paste'));
    driven.advance(0);
    driven.spend(OPEN_BOUND_MS + 1);
    typeAtEndOfFirstBlock(instance, ' Z');
    driven.advance(PAUSE_MS);

    expect(seen.count).toBe(1);
    expect(tooltip()).toBe('8 tokens (cl100k_base) in the file as it would be saved');
  });
});

describe('the real encoder (#843, #848)', () => {
  it('estimates from the length before it loads, then counts the file as saved', async () => {
    vi.doUnmock('gpt-tokenizer/encoding/cl100k_base');
    vi.resetModules();
    const real = await import('./statusbar');
    const driven = drivenClock();
    real.setupStatusbar(editorWith(HEADING_AND_TWO).editor, noBlock('title: Titlu'), {
      clock: driven.clock,
    });
    expect(tooltip()).toMatch(/^About \d+ tokens, estimated from the length of the text$/);

    // 23 is cl100k_base over the file `---\ntitle: Titlu\n---\n# Titlu\n\nUn
    // paragraf scurt\n\nAl doilea\n`; the block and the parted text of #843
    // give 21, the joined text of before #843 12.
    await vi.waitFor(
      () => {
        driven.draw();
        expect(el('token-number').textContent).toBe('23');
      },
      { timeout: 10000 },
    );
  });
});

// The defect in #33 was not a broken computation — the counts were computed and
// then only written into a tooltip, with no element to render them. A unit test
// on a fabricated DOM cannot catch an element missing from the real page, so
// this asserts the shipped markup directly.
describe('index.html header markup', () => {
  it.each(['token-number', 'token-unit', 'word-count', 'char-count'])(
    'ships the "%s" indicator in the header',
    (id) => {
      expect(shippedPage).toContain(`id="${id}"`);
    },
  );
});
