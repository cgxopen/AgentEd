/**
 * The joins of `metadata-view.ts` that need a reader held or refused, or a
 * layout, which happy-dom has none of (#912). What a person sees in the whole
 * application is in `src/main-metadata.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import shippedPage from '../../index.html?raw';
import { AppState } from '../app/state';
import * as realReader from '../formats/metadata-reading';
import stylesCss from '../styles.css?raw';
import { shippedElement } from '../test-support/shipped-markup';
import { reaches, stylesheetRules, valuesReaching } from '../test-support/stylesheet-rules';
import { contrast, paletteTokens, resolveColour } from '../test-support/theme-colours';
import { READER_FAILED } from './metadata-note';
import { type MetadataView, PAUSE_MS, type Reader, setupMetadataView } from './metadata-view';

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const note = () => (byId('metadata-note').hidden ? null : byId('metadata-note-words').textContent);
const table = () => byId('metadata-table').textContent ?? '';
const flush = async () => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

let state: AppState;
let field: HTMLTextAreaElement;
let panel: HTMLElement;

/** A reader that arrives when the test says so. */
function heldReader() {
  let give: (reader: Reader) => void = () => {};
  let refuse: (error: Error) => void = () => {};
  const load = vi.fn(
    () =>
      new Promise<Reader>((resolve, reject) => {
        give = resolve;
        refuse = reject;
      }),
  );
  return { load, give: () => give(realReader), refuse: () => refuse(new Error('no chunk')) };
}

function fill(view: MetadataView, raw: string | null, arrival: 'document' | 'reload' = 'document') {
  state.frontmatter = raw;
  field.value = raw ?? '';
  view.filled(arrival);
}

function typeInField(text: string): void {
  field.value = text;
  state.frontmatter = text;
  field.dispatchEvent(new Event('input'));
}

beforeEach(() => {
  document.body.innerHTML =
    shippedElement(shippedPage, '<details id="frontmatter-panel"') +
    shippedElement(shippedPage, '<div id="metadata-status"');
  panel = byId('frontmatter-panel');
  field = byId<HTMLTextAreaElement>('frontmatter-input');
  state = new AppState();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('a reading that comes late draws nothing (#912)', () => {
  it('after another document opened, with no block', async () => {
    const reader = heldReader();
    const view = setupMetadataView(panel, field, state, reader.load);
    fill(view, 'first: 1');
    fill(view, null);
    reader.give();
    await flush();
    expect(table()).toBe('');
    expect(note()).toBeNull();
    expect(byId('metadata-read-as').hidden).toBe(true);
  });

  it('after another document opened, whose own reading is the one drawn', async () => {
    const reader = heldReader();
    const view = setupMetadataView(panel, field, state, reader.load);
    fill(view, 'first: 1');
    fill(view, 'second: 2');
    reader.give();
    await flush();
    expect(table()).toContain('second');
    expect(table()).not.toContain('first');
    expect(reader.load).toHaveBeenCalledTimes(1);
  });

  it('after the text changed, until the next pause', async () => {
    vi.useFakeTimers();
    const reader = heldReader();
    const view = setupMetadataView(panel, field, state, reader.load);
    fill(view, 'first: 1');
    typeInField('first: 12');
    reader.give();
    await flush();
    expect(table()).toBe('');
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(table()).toContain('12');
  });

  it('what was drawn of the document before is gone while the reader is awaited', async () => {
    const reader = heldReader();
    let loads = 0;
    // The first answers at once and then throws, so the second is asked for.
    const throwing: Reader = {
      readMetadata: (raw) => {
        if (raw === 'throw: 1') throw new Error('asked to');
        return realReader.readMetadata(raw);
      },
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const load = () => (loads++ === 0 ? Promise.resolve(throwing) : reader.load());
    const view = setupMetadataView(panel, field, state, load);
    fill(view, 'throw: 1');
    await flush();
    expect(note()).toBe(READER_FAILED.words);
    fill(view, 'next: 1');
    await flush();
    expect(note()).toBeNull();
    reader.give();
    await flush();
    expect(table()).toContain('next');
  });
});

describe('a reader that cannot be loaded, or throws (#912)', () => {
  it('says so, keeps the block editable, and is asked for again at the next reading', async () => {
    vi.useFakeTimers();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const reader = heldReader();
    const view = setupMetadataView(panel, field, state, reader.load);
    fill(view, 'title: x');
    reader.refuse();
    await flush();
    expect(note()).toBe(READER_FAILED.words);
    expect(byId('metadata-status').textContent).toBe(READER_FAILED.words);
    expect(byId('metadata-read-as').hidden).toBe(true);
    expect(errors).toHaveBeenCalledTimes(1);
    typeInField('title: xy');
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(reader.load).toHaveBeenCalledTimes(2);
    reader.give();
    await flush();
    expect(note()).toBeNull();
    expect(table()).toContain('xy');
  });
});

describe('the panel in a small window (#912)', () => {
  /** The field stands `moved` pixels lower once the note is drawn. */
  function drawMoving(moved: number): void {
    let asked = 0;
    vi.spyOn(field, 'getBoundingClientRect').mockImplementation(
      () => ({ top: asked++ % 2 === 0 ? 0 : moved }) as DOMRect,
    );
  }

  it.each([
    ['at the end of the text', 3, 40],
    ['at its start', 0, 0],
  ])('a note that pushes the field down, with the caret %s', async (_where, line, scrolled) => {
    const view = setupMetadataView(panel, field, state, async () => realReader);
    const raw = 'a: 1\nb: 2\nc: 3\nd:4';
    fill(view, raw);
    await flush();
    field.focus();
    const caret = raw.split('\n').slice(0, line).join('\n').length + (line > 0 ? 1 : 0);
    field.setSelectionRange(caret, caret);
    drawMoving(40);
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new Event('blur'));
    await flush();
    expect(panel.scrollTop).toBe(scrolled);
  });
});

/** Read out of the sheet and run against the shipped markup; how it looks is the manual pass. */
describe('the rules that draw the note and the table (#912)', () => {
  const rules = stylesheetRules(stylesCss);
  const always = rules.filter((rule) => rule.conditions.length === 0);
  const last = (el: Element, property: string) => valuesReaching(always, el, property).at(-1);

  it('the open panel has a ceiling and a scroll of its own, and its row stays in view', () => {
    panel.setAttribute('open', '');
    expect(last(panel, 'max-height')).toBe('60%');
    expect(last(panel, 'overflow-y')).toBe('auto');
    expect(last(panel.querySelector('summary') as Element, 'position')).toBe('sticky');
  });

  it('the words of the note are in the colour of the text, and nothing cuts them', () => {
    const words = byId('metadata-note-words');
    expect(last(byId('metadata-note'), 'color')).toBe('var(--text)');
    for (const el of [words, byId('metadata-note'), panel.querySelector('summary') as Element]) {
      for (const property of ['overflow', 'text-overflow', 'white-space']) {
        expect(last(el, property)).toBeUndefined();
      }
    }
    expect(last(byId('metadata-note-line'), 'text-overflow')).toBe('ellipsis');
  });

  it('the mark is the red of each of the six palettes, at 3 to 1 or more on the page', () => {
    const mark = always.find(
      (rule) =>
        rule.selector.endsWith('::before') &&
        reaches(rule.selector.replace('::before', ''), byId('metadata-note')),
    );
    const colour = mark?.declarations.get('background') as string;
    expect(colour).toBe('var(--danger)');
    const palettes = paletteTokens(rules);
    expect(palettes.size).toBe(6);
    for (const [name, tokens] of palettes) {
      const ratio = contrast(resolveColour(colour, tokens), resolveColour('var(--bg)', tokens));
      expect(ratio, name).toBeGreaterThanOrEqual(3);
    }
  });
});
