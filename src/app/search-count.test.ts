/**
 * #844: the count of the search panel follows the document. The highlights
 * are redrawn by the vendored plugin on every transaction that changes the
 * document, by any route; the count used to be written only by the routes of
 * the panel itself, so an undo, a keystroke or another document arriving left
 * it naming matches that were no longer there.
 *
 * Both halves are observable here: the count is the text of an element, and
 * the highlights are decorations the editor draws as elements. Each row
 * changes the document by one route with the search open and reads the two
 * together. The manager is the real one, over a real editor and the shipped
 * panel markup.
 *
 * The Metadata panel has no row: it writes the metadata block, which is not
 * in the editor, and leaves the editor untouched (`ui/frontmatter-panel.ts`).
 */
import { redo, undo, undoDepth } from '@tiptap/pm/history';
import { TextSelection } from '@tiptap/pm/state';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import shippedPage from '../../index.html?raw';
import { createEditor, type EditorInstance } from '../editor/setup';
import { TEMPLATES } from '../templates';
import { createSearchManager, type SearchManager } from './search-manager';

function shippedFragment(from: string, to: string): string {
  const open = shippedPage.indexOf(from);
  const close = shippedPage.indexOf(to, open);
  if (open < 0 || close < 0) throw new Error(`index.html no longer has ${from} … ${to}`);
  return shippedPage.slice(open, close + to.length);
}

function element(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`the shipped page has no #${id}`);
  return found;
}

// One manager for the file: its keyboard listener has no teardown.
let instance: EditorInstance;
let manager: SearchManager;

beforeAll(() => {
  document.body.innerHTML = [
    shippedFragment('<div id="search-panel"', '<details id="frontmatter-panel"').replace(
      /<details id="frontmatter-panel"$/,
      '',
    ),
    '<div id="editor-host"></div>',
  ].join('');
  instance = createEditor(element('editor-host'));
  manager = createSearchManager({ editor: instance.editor, panelRoot: element('search-panel') });
});

afterAll(() => {
  instance.destroy();
  document.body.innerHTML = '';
});

const THREE = 'alpha one alpha two alpha three';

beforeEach(() => {
  if (manager.isOpen()) manager.close();
  findInput().value = '';
  replaceInput().value = '';
  instance.setMarkdown(THREE);
});

const findInput = () => element('search-input') as HTMLInputElement;
const replaceInput = () => element('search-replace-input') as HTMLInputElement;
const count = () => element('search-count').textContent;
const highlights = () => document.querySelectorAll('#editor-host .search-result').length;
const current = () => document.querySelectorAll('#editor-host .search-result-current');
const view = () => instance.editor.view;

/** Search `alpha` with the panel open, and stand on match `at` of three. */
function searchAlpha(at = 1): void {
  findInput().value = 'alpha';
  manager.openFind();
  for (let n = 1; n < at; n += 1) manager.findNext();
  expect(count()).toBe(`${at} of 3`);
  expect(highlights()).toBe(3);
}

/** The text of the match drawn as current, or null when none is. */
function currentText(): string | null {
  const drawn = current();
  return drawn.length === 1 ? drawn[0].textContent : null;
}

/** Type `text` at the end of the document, as the keyboard would insert it. */
function typeAtEnd(text: string): void {
  const end = instance.editor.state.doc.content.size - 1;
  view().dispatch(view().state.tr.insertText(text, end));
}

describe('the count follows the document, by every route that changes it (#844)', () => {
  it('typing a match by hand adds one to the count', () => {
    searchAlpha(2);
    typeAtEnd(' alpha');
    expect(highlights()).toBe(4);
    expect(count()).toBe('2 of 4');
  });

  it('typing that breaks a match takes one from the count', () => {
    searchAlpha(1);
    // `alpha three` becomes `alpXha three`: the last match is gone.
    const at = instance.editor.state.doc.textContent.lastIndexOf('alpha') + 1 + 3;
    view().dispatch(view().state.tr.insertText('X', at));
    expect(highlights()).toBe(2);
    expect(count()).toBe('1 of 2');
  });

  it('an undo after Replace All gives back the count of the matches it restores', async () => {
    searchAlpha(1);
    replaceInput().value = 'XYZ';
    await manager.replaceAll();
    expect(count()).toBe('No results');
    expect(undo(view().state, view().dispatch)).toBe(true);
    expect(highlights()).toBe(3);
    expect(count()).toBe('1 of 3');
    // The first match is the one drawn as current, so the next is the second.
    manager.findNext();
    expect(count()).toBe('2 of 3');
  });

  it('a redo after that undo takes the count back to no results', async () => {
    searchAlpha(1);
    replaceInput().value = 'XYZ';
    await manager.replaceAll();
    undo(view().state, view().dispatch);
    expect(count()).toBe('1 of 3');
    expect(redo(view().state, view().dispatch)).toBe(true);
    expect(highlights()).toBe(0);
    expect(count()).toBe('No results');
  });

  it('a paste of a match adds it to the count', () => {
    searchAlpha(3);
    const end = instance.editor.state.doc.content.size - 1;
    view().dispatch(view().state.tr.setSelection(TextSelection.create(view().state.doc, end)));
    expect(view().pasteText(' alpha alpha')).toBe(true);
    expect(highlights()).toBe(5);
    expect(count()).toBe('3 of 5');
  });

  it('another document arriving gives its own count', () => {
    searchAlpha(3);
    instance.setMarkdown('alpha\n\nalpha\n\nalpha\n\nalpha\n\nalpha');
    expect(highlights()).toBe(5);
    expect(count()).toBe('1 of 5');
  });

  it('a reload after an external change gives the count of the text reloaded', () => {
    // The reload reaches the same `replaceDocument` as every load (#206).
    searchAlpha(2);
    instance.setMarkdown(`${THREE} alpha four`);
    expect(highlights()).toBe(4);
    expect(count()).toBe('1 of 4');
  });

  it('New, an empty document, reads no results', () => {
    searchAlpha(2);
    instance.setMarkdown('');
    expect(highlights()).toBe(0);
    expect(count()).toBe('No results');
  });

  it('New from Template, Blank Document, reads no results', () => {
    const blank = TEMPLATES.find((t) => t.id === 'blank');
    if (!blank) throw new Error('the gallery has no Blank Document');
    searchAlpha(2);
    // The route of `newFromTemplate`: the reset to an empty document, then the seed.
    instance.setMarkdown('');
    instance.setMarkdown(blank.body);
    expect(highlights()).toBe(0);
    expect(count()).toBe('No results');
  });
});

describe('which match is current after a change (#844, owner decision of 2026-12-03)', () => {
  // Find scrolls the scroll container of the editor to the coordinates of the
  // match (#883). The host is made that container, 700 px tall, and every
  // match is drawn below it, so a scroll asked for moves `scrollTop` from 0.
  let host: HTMLElement;
  beforeEach(() => {
    host = element('editor-host');
    host.style.overflowY = 'auto';
    host.getBoundingClientRect = () => new DOMRect(0, 0, 800, 700) as unknown as DOMRect;
    Object.defineProperty(host, 'clientHeight', { value: 700, configurable: true });
    host.scrollTop = 0;
    vi.spyOn(view(), 'coordsAtPos').mockReturnValue({ top: 5000, bottom: 5020, left: 0, right: 0 });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    host.style.overflowY = '';
    delete (host as Partial<HTMLElement>).getBoundingClientRect;
    delete (host as { clientHeight?: number }).clientHeight;
  });

  /** Whether a scroll was asked for since `scrollTop` was last set to 0. */
  const scrolled = (): boolean => host.scrollTop !== 0;

  /** The place in document order of the highlight drawn as current, from 1. */
  function currentPlace(): number {
    const all = Array.from(document.querySelectorAll('#editor-host .search-result'));
    expect(current()).toHaveLength(1);
    return all.indexOf(current()[0]) + 1;
  }

  it('a document arriving makes its first match current, drawn and counted, without scrolling', () => {
    searchAlpha(3);
    host.scrollTop = 0;
    instance.setMarkdown('alpha\n\nalpha\n\nalpha\n\nalpha');
    expect(count()).toBe('1 of 4');
    expect(currentPlace()).toBe(1);
    expect(scrolled()).toBe(false);
    manager.findNext();
    expect(count()).toBe('2 of 4');
    // Next does scroll, so the reading above sees a scroll when there is one.
    expect(scrolled()).toBe(true);
  });

  it('after an empty document, the next document starts from its first match', () => {
    searchAlpha(2);
    instance.setMarkdown('');
    expect(count()).toBe('No results');
    instance.setMarkdown(THREE);
    expect(count()).toBe('1 of 3');
    expect(currentPlace()).toBe(1);
  });

  it('the current match keeps its place in the order, as the highlights always did', () => {
    searchAlpha(2);
    typeAtEnd(' alpha');
    expect(count()).toBe('2 of 4');
    expect(current()).toHaveLength(1);
    // The second highlight in document order is the one drawn as current.
    const all = Array.from(document.querySelectorAll('#editor-host .search-result'));
    expect(all.indexOf(current()[0])).toBe(1);
  });

  it('when an edit leaves fewer matches than its place, the last one becomes current, drawn and counted, without scrolling', () => {
    searchAlpha(3);
    host.scrollTop = 0;
    // `alpha three` becomes `alpXha three`: the third match is gone.
    const at = instance.editor.state.doc.textContent.lastIndexOf('alpha') + 1 + 3;
    view().dispatch(view().state.tr.insertText('X', at));
    expect(highlights()).toBe(2);
    expect(count()).toBe('2 of 2');
    expect(currentText()).toBe('alpha');
    expect(currentPlace()).toBe(2);
    expect(scrolled()).toBe(false);
    // Next wraps to the first, as it does from the last match.
    manager.findNext();
    expect(count()).toBe('1 of 2');
  });

  it('making the last match current again writes nothing to the undo history', () => {
    searchAlpha(3);
    const at = instance.editor.state.doc.textContent.lastIndexOf('alpha') + 1 + 3;
    const before = undoDepth(view().state);
    view().dispatch(view().state.tr.insertText('X', at));
    expect(count()).toBe('2 of 2');
    expect(undoDepth(view().state)).toBe(before + 1);
    // One undo takes back the keystroke and nothing else.
    undo(view().state, view().dispatch);
    expect(instance.editor.state.doc.textContent).toBe(THREE);
    expect(count()).toBe('2 of 3');
  });
});

describe('what the count does not follow (#844)', () => {
  it('a refused pattern keeps its label while the document changes', () => {
    findInput().value = '(';
    element('search-toggle-regex').click();
    manager.openFind();
    expect(count()).toBe('Pattern not valid');
    typeAtEnd(' alpha');
    expect(count()).toBe('Pattern not valid');
    element('search-toggle-regex').click();
  });

  it('a closed panel draws nothing and counts nothing while the document changes', () => {
    searchAlpha(1);
    manager.close();
    typeAtEnd(' alpha');
    expect(highlights()).toBe(0);
    expect(manager.isOpen()).toBe(false);
  });

  it('a selection move leaves the count alone', () => {
    searchAlpha(2);
    view().dispatch(view().state.tr.setSelection(TextSelection.create(view().state.doc, 1)));
    expect(count()).toBe('2 of 3');
  });
});
