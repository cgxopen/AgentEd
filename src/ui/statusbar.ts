import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { AppState } from '../app/state';

type TiktokenEncoder = { encode: (text: string) => number[] };

const ENCODER_NAME = 'cl100k_base';

let encoder: TiktokenEncoder | null = null;
let encoderLoading = false;

async function loadEncoder(): Promise<void> {
  if (encoder || encoderLoading) return;
  encoderLoading = true;
  try {
    // gpt-tokenizer ships per-encoding entry points so only the
    // cl100k_base BPE data lands in the Vite bundle (1025153 bytes in
    // `dist` with gpt-tokenizer 4.1.0, measured at #652, instead of
    // js-tiktoken's all-encodings ~5.4 MB).
    const tokenizer = await import('gpt-tokenizer/encoding/cl100k_base');
    encoder = { encode: tokenizer.encode };
  } catch (e) {
    console.warn('tokenizer load failed, using estimate:', e);
  }
  encoderLoading = false;
}

function countTokens(text: string): number {
  if (!encoder) return Math.ceil(text.length / 4);
  try {
    return encoder.encode(text).length;
  } catch {
    return Math.ceil(text.length / 4);
  }
}

export interface Statusbar {
  refresh: () => void;
}

/** Counts derived from the document text, as R-C12 lists them. */
export interface DocumentCounts {
  tokens: number;
  words: number;
  chars: number;
}

/**
 * Where the counts read the metadata block, and hear that it changed (#843).
 * `AppState` in the application: the panel writes the block without any
 * editor update, so the counts could not follow it from the editor alone.
 */
export interface MetadataSource {
  readonly frontmatter: string | null;
  onFrontmatterChange: (cb: () => void) => void;
}

/**
 * The text the editor shows, each block parted from the next by one line
 * break, and a hard break read as a line break (#843, owner decision of
 * 2026-12-03). `doc.textContent`, which the counts read until then, puts
 * nothing between two blocks, so the last word of a heading and the first of
 * the paragraph under it were counted as one word, and so were two list
 * items, two table cells, and the words on either side of a hard break.
 *
 * A leaf with text of its own keeps it, the soft break its space (#571);
 * any other leaf, an image or a rule, adds nothing, as in `textContent`.
 */
export function shownText(doc: ProseMirrorNode): string {
  return doc.textBetween(0, doc.content.size, '\n', leafText);
}

function leafText(leaf: ProseMirrorNode): string {
  const own = leaf.type.spec.leafText;
  if (own) return own(leaf);
  return leaf.type.name === 'hardBreak' ? '\n' : '';
}

/**
 * The metadata block as the file writes it, or nothing when the document has
 * none (#843): the lines `assembleMarkdown` (`src/formats/frontmatter.ts`)
 * writes above an empty body, which a row of `statusbar.test.ts` compares
 * with it, so the two cannot drift apart unseen.
 */
export function metadataBlockText(frontmatter: string | null): string {
  return frontmatter === null ? '' : `---\n${frontmatter}\n---\n`;
}

/**
 * The three counts of R-C12 (#843, owner decision of 2026-12-03):
 *
 *  - **words** over the text shown, each block parted from the next;
 *  - **characters** of the text shown, the partings not counted, which is
 *    `textContent`: the same figure as before #843;
 *  - **tokens** of the metadata block as the file writes it, then the text
 *    shown (R-A1). The marks of Markdown are not counted: counting the file
 *    as saved would run the serializer at every keystroke, measured on #843
 *    at 113 ms on REQUIREMENTS.md.
 */
export function countDocument(doc: ProseMirrorNode, frontmatter: string | null): DocumentCounts {
  const shown = shownText(doc);
  const trimmed = shown.trim();
  return {
    tokens: countTokens(metadataBlockText(frontmatter) + shown),
    words: trimmed === '' ? 0 : trimmed.split(/\s+/).length,
    chars: doc.textContent.length,
  };
}

function plural(count: number, unit: string): string {
  return `${count.toLocaleString()} ${unit}${count === 1 ? '' : 's'}`;
}

export function setupStatusbar(editor: Editor, metadata: MetadataSource): Statusbar {
  // Non-null: these live in index.html, and header-button-family.test.ts reads
  // all four out of it. A missing one throws at the first refresh, below, rather
  // than silently dropping a count (#33).
  const tokenNumberEl = document.getElementById('token-number')!;
  const tokenUnitEl = document.getElementById('token-unit')!;
  const wordCountEl = document.getElementById('word-count')!;
  const charCountEl = document.getElementById('char-count')!;

  // Counted at each refresh, so a change of the block can tell whether a
  // refresh has already run since it was asked.
  let refreshes = 0;

  function refresh() {
    refreshes += 1;
    const { tokens, words, chars } = countDocument(editor.state.doc, metadata.frontmatter);

    const tokensFmt = tokens.toLocaleString();

    tokenNumberEl.textContent = tokensFmt;
    // Same tooltip on number + unit, so hovering either names the encoding
    // and what is counted (#843).
    const tooltip = `${tokensFmt} tokens (${ENCODER_NAME}) in the metadata and the text shown`;
    tokenNumberEl.title = tooltip;
    tokenUnitEl.title = tooltip;

    // Word and character counts are visible text, not tooltip-only: they are
    // part of the header per R-C12, and the overflow popover clones the label
    // when the breakpoint hides them.
    wordCountEl.textContent = plural(words, 'word');
    charCountEl.textContent = plural(chars, 'character');
  }

  void loadEncoder().then(refresh).catch(console.error);
  editor.on('update', refresh);
  // A block typed in the panel, inserted from the menu or cleared reaches no
  // editor update, so it asks for a refresh of its own (#843). Taken after the
  // writer has finished, and left out when a refresh ran meanwhile: an open,
  // New and Close write the block and then refresh themselves, and a second
  // count would cost them a whole walk and tokenization again.
  metadata.onFrontmatterChange(() => {
    const seen = refreshes;
    queueMicrotask(() => {
      if (refreshes === seen) refresh();
    });
  });
  refresh();

  return { refresh };
}

/**
 * Keep the spell-check entry of the Edit menu, and the editor, in step with
 * the session setting (#360; it was a header button until then).
 *
 *  - Reads the initial state from AppState (always `false` at boot per
 *    R-C9 — no persistence).
 *  - Mirrors changes onto the live `.ProseMirror` element via
 *    `setAttribute('spellcheck', …)` so the toggle is instant: no
 *    editor re-init, no lost selection / undo history.
 *  - Writes the state onto the entry whenever the setting changes, through
 *    `state.onSpellcheckChange`, so the entry never has to be read when the
 *    menu opens: it is never greyed, and the reading `refreshEntries` makes
 *    there exists for the focus selector, which skips greyed entries only.
 *
 * **The entry is the first checkable one in the menu, and its shape is the
 * owner decision of 2026-09-18**: the label stays **Spell check** and the
 * state is a word on the right, **On** or **Off**, in the column the shortcuts
 * use. `aria-pressed` says the same to a screen reader, the precedent of the
 * search toggles, and the word is hidden from it so the state is not read
 * twice. The click is bound by `setupMenu` to `spellcheckMenuCallbacks`
 * below, and **leaves the menu open** so the new state is seen where it was
 * chosen (owner decision of 2026-09-18, the rule for a checkable entry).
 */
export function setupSpellcheckToggle(state: AppState): void {
  const entry = document.getElementById('menu-spellcheck');
  const word = entry?.querySelector('.menu-state');
  if (!entry || !word) throw new Error('the Edit menu has no spell-check entry');

  function applyToEditor(enabled: boolean): void {
    const editorEl = document.querySelector<HTMLElement>('.ProseMirror');
    if (editorEl) {
      editorEl.setAttribute('spellcheck', enabled ? 'true' : 'false');
    }
  }

  function render(enabled: boolean): void {
    entry?.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    if (word) word.textContent = enabled ? 'On' : 'Off';
  }

  state.onSpellcheckChange((enabled) => {
    render(enabled);
    applyToEditor(enabled);
  });

  render(state.spellcheckEnabled);
  applyToEditor(state.spellcheckEnabled);
}

/**
 * What choosing the entry does: turn the session setting over (#360). Spread
 * into `setupMenu` by `main.ts`, the way the other entries that own their
 * command are, so a test reaches the command the application runs.
 */
export function spellcheckMenuCallbacks(state: AppState): { onToggleSpellcheck: () => void } {
  return {
    onToggleSpellcheck: () => state.setSpellcheck(!state.spellcheckEnabled),
  };
}
