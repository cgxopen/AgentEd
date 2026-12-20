import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSearchEngine, type SearchEngine } from './search-extension';
import { createEditor, type EditorInstance } from './setup';

vi.mock('../ui/toast', () => ({ showToast: vi.fn() }));

/**
 * Find brings the match itself into view (#883). happy-dom has no layout, so
 * these rows pin what the code asks of the view: the scroll container is
 * moved by the coordinates `coordsAtPos` gives for the match, whatever the
 * element around it measures. What the person sees was measured in Chromium
 * on the built page, before and after, in the pull request of #883.
 *
 * The geometry is stubbed: the scroll container stands from 100 to 800 px on
 * the page, its middle at 450, and a match is placed by the position the
 * view is asked about.
 */

const FRAME = { top: 100, height: 700 };
const MIDDLE = FRAME.top + FRAME.height / 2;
const LINE = 20;

interface Setup {
  instance: EditorInstance;
  engine: SearchEngine;
  box: HTMLElement;
  asked: number[];
}

let instances: EditorInstance[] = [];

afterEach(() => {
  for (const instance of instances) instance.destroy();
  instances = [];
  document.body.innerHTML = '';
});

/** An editor in a scroll container, with the match at `from` drawn at `place(from)` px. */
function setUp(markdown: string, query: string, place: (from: number) => number): Setup {
  const box = document.createElement('main');
  box.style.overflowY = 'auto';
  document.body.appendChild(box);
  box.getBoundingClientRect = () =>
    new DOMRect(0, FRAME.top, 800, FRAME.height) as unknown as DOMRect;
  Object.defineProperty(box, 'clientHeight', { value: FRAME.height });
  const instance = createEditor(box);
  instances.push(instance);
  instance.setMarkdown(markdown);
  const asked: number[] = [];
  vi.spyOn(instance.editor.view, 'coordsAtPos').mockImplementation((pos: number) => {
    asked.push(pos);
    const top = place(pos);
    return { top, bottom: top + LINE, left: 40, right: 40 };
  });
  const engine = createSearchEngine(instance.editor);
  engine.search(query, { caseSensitive: true, wholeWord: false, regex: false });
  return { instance, engine, box, asked };
}

function matches(instance: EditorInstance): Array<{ from: number; to: number }> {
  return (
    instance.editor.storage.searchAndReplace as { results: Array<{ from: number; to: number }> }
  ).results;
}

/** The scroll that puts a line drawn at `top` in the middle of the frame. */
function centred(top: number): number {
  return top + LINE / 2 - MIDDLE;
}

describe('Find scrolls to the coordinates of the match (#883)', () => {
  it('a match inside a text, below the visible part, is centred by its own coordinates', () => {
    // The paragraph begins on a line at 1800 px and the match, later in its
    // text, is drawn at 2400 px.
    let target = -1;
    const { instance, engine, box, asked } = setUp(
      'One Fox here.\n\nTwo words on a line, and on the next line a Fox.',
      'Fox',
      (pos) => (pos === target ? 2400 : pos > 10 ? 1800 : 150),
    );
    const second = matches(instance)[1];
    target = second.from;
    // The element around it is an ordinary paragraph whose middle is the
    // middle of the match: centring it would be right here, and is not the
    // question of this row.
    const around = instance.editor.view.domAtPos(second.from).node as HTMLElement;
    around.getBoundingClientRect = () => new DOMRect(0, 2400 - 20, 700, 60) as unknown as DOMRect;
    engine.findNext();
    expect(asked).toContain(second.from);
    expect(box.scrollTop).toBe(centred(2400));
  });

  it('a match at the edge of an element taller than the window is centred, not the element', () => {
    const { instance, engine, box } = setUp(
      'Fox one.\n\n**Fox** two, a long paragraph.',
      'Fox',
      (pos) => (pos > 5 ? 3100 : 150),
    );
    const second = matches(instance)[1];
    // The element around the match: a bold at the start of a paragraph,
    // drawn far taller than the window, its middle 2000 px from the match.
    const around = instance.editor.view.domAtPos(second.from).node as HTMLElement;
    around.getBoundingClientRect = () => new DOMRect(0, -2000, 700, 12000) as unknown as DOMRect;
    engine.findNext();
    expect(box.scrollTop).toBe(centred(3100));
  });

  it('a match already wholly on screen does not move the view', () => {
    const { engine, box } = setUp('Fox one.\n\nFox two.', 'Fox', (pos) => (pos > 5 ? 600 : 150));
    box.scrollTop = 300;
    engine.findNext();
    expect(box.scrollTop).toBe(300);
  });

  it('finding leaves the selection of the document and the focus where they were', () => {
    const { instance, engine } = setUp('Fox one.\n\nFox two.', 'Fox', (pos) =>
      pos > 5 ? 2400 : 150,
    );
    const field = document.createElement('input');
    document.body.appendChild(field);
    field.focus();
    const before = instance.editor.state.selection.toJSON();
    engine.findNext();
    engine.findPrevious();
    expect(instance.editor.state.selection.toJSON()).toEqual(before);
    expect(document.activeElement).toBe(field);
  });
});
