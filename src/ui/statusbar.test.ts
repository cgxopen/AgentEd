import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
// Vite's ?raw import — the shipped page as text, no Node APIs and no new dependency.
import shippedPage from '../../index.html?raw';
import { AppState } from '../app/state';
import type { PredictablePasteStorage } from '../editor/paste';
import { createEditor, type EditorInstance } from '../editor/setup';
import { assembleMarkdown } from '../formats/frontmatter';
import { DEFAULT_LINE_CONVENTIONS } from '../formats/line-conventions';
import {
  countDocument,
  type MetadataSource,
  metadataBlockText,
  setupStatusbar,
  shownText,
} from './statusbar';

// Deterministic, fast stand-in for the real BPE data (~2 MB): one token per
// whitespace-separated chunk. Every row but one counts through it; the row
// under `the real encoder` below takes it away and counts with cl100k_base.
vi.mock('gpt-tokenizer/encoding/cl100k_base', () => ({
  encode: (text: string) => (text.trim() === '' ? [] : text.trim().split(/\s+/)),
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
// counts fall back to a length estimate: `alpha` reads 2 there and 1 through
// the stand-in. Waited for here, so no row depends on the order of the rows.
beforeAll(async () => {
  document.body.innerHTML = HEADER_MARKUP;
  setupStatusbar(editorWith('alpha').editor, noBlock());
  await vi.waitFor(() => expect(el('token-number').textContent).toBe('1'));
});

afterEach(() => {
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

describe('setupStatusbar — R-C12 counts', () => {
  it('renders token, word and character counts as visible text', () => {
    setupStatusbar(editorWith('alpha beta gamma').editor, noBlock());

    expect(el('token-number').textContent).not.toBe('–');
    expect(el('word-count').textContent).toBe('3 words');
    expect(el('char-count').textContent).toBe('16 characters');
  });

  it('counts a heading and two paragraphs as six words in the header (#843)', () => {
    setupStatusbar(editorWith(HEADING_AND_TWO).editor, noBlock());

    expect(el('token-number').textContent).toBe('6');
    expect(el('word-count').textContent).toBe('6 words');
    expect(el('char-count').textContent).toBe('31 characters');
  });

  it('updates all three counts at a keystroke', () => {
    const instance = editorWith('alpha');
    setupStatusbar(instance.editor, noBlock());

    typeAtEndOfFirstBlock(instance, ' beta');

    expect(el('token-number').textContent).toBe('2');
    expect(el('word-count').textContent).toBe('2 words');
    expect(el('char-count').textContent).toBe('10 characters');
  });

  it('a heading of one word typed above a paragraph adds one word (#843)', () => {
    const instance = editorWith('# \n\nalpha beta');
    setupStatusbar(instance.editor, noBlock());
    expect(el('word-count').textContent).toBe('2 words');

    typeAtEndOfFirstBlock(instance, 'Titlu');

    expect(el('word-count').textContent).toBe('3 words');
  });

  it('shows zeroes on an empty document rather than a placeholder', () => {
    setupStatusbar(editorWith('').editor, noBlock());

    expect(el('token-number').textContent).toBe('0');
    expect(el('word-count').textContent).toBe('0 words');
    expect(el('char-count').textContent).toBe('0 characters');
  });

  it('refresh() recomputes on demand, for callers that load a document', () => {
    const instance = editorWith('alpha beta gamma');
    const statusbar = setupStatusbar(instance.editor, noBlock());

    // Simulates document-actions/editor-document, which refresh outside editor updates.
    instance.setMarkdown('one two');
    statusbar.refresh();

    expect(el('word-count').textContent).toBe('2 words');
  });

  it('names the encoding and what is counted in the token tooltip (#843)', () => {
    setupStatusbar(editorWith('alpha').editor, noBlock());

    const tooltip = '1 tokens (cl100k_base) in the metadata and the text shown';
    expect(el('token-number').title).toBe(tooltip);
    expect(el('token-unit').title).toBe(tooltip);
  });
});

describe('setupStatusbar — the metadata block written outside the editor (#843)', () => {
  it('a block added, typed in and removed through AppState moves the token count', async () => {
    const state = new AppState();
    setupStatusbar(editorWith('alpha beta').editor, state);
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
    const statusbar = setupStatusbar(editorWith('alpha').editor, metadata);
    // The refresh that follows the encoder load is taken first.
    await new Promise((resolve) => setTimeout(resolve, 0));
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

describe('the real encoder (#843)', () => {
  it('counts cl100k_base tokens of the block and the parted text of a real document', async () => {
    vi.doUnmock('gpt-tokenizer/encoding/cl100k_base');
    vi.resetModules();
    const real = await import('./statusbar');
    real.setupStatusbar(editorWith(HEADING_AND_TWO).editor, noBlock('title: Titlu'));

    // 21 is cl100k_base over `---\ntitle: Titlu\n---\nTitlu\nUn paragraf
    // scurt\nAl doilea`; the joined text of before #843 gives 12 with the
    // block left out, and the length estimate before the encoder loads, 14.
    await vi.waitFor(() => expect(el('token-number').textContent).toBe('21'), { timeout: 10000 });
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
