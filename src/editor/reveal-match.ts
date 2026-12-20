import type { EditorView } from '@tiptap/pm/view';

/**
 * Bring a match of Find into view by its own coordinates (#883).
 *
 * Until #883 the search scrolled the node `domAtPos(from)` returned, centred
 * whole. A match begins at the edge of its own highlight, so that node was
 * never the text of the match but the element around it, a paragraph, a
 * heading or a bold: measured in Chromium on `REQUIREMENTS.md`, every one of
 * 40 presses got an element. Where the element is taller than the window, its
 * centre is anywhere but at the match: a paragraph of 3398 px held 28 of the
 * 40 matches of `The` after the first, and none of them was on screen once
 * reached.
 *
 * Here the position of the match is asked of the editor view, with
 * `coordsAtPos`, and the scroll container of the editor is moved by the
 * distance between the match and the middle of its visible part. The match is
 * centred because a centre shows the text on both sides of it, which is what
 * a person reading a find result looks for, and it is what the old code meant
 * to do. A match already wholly inside the visible part moves nothing, so a
 * walk through the matches of one screen reads without the page jumping.
 *
 * The header and the search panel sit outside the scroll container, above it
 * (`index.html`, `#editor-stack`), so its visible part is never under them.
 * Only the vertical scroll is moved: a match far to the right in a code block
 * or a table that scrolls sideways is not brought in sideways, as it was not
 * before.
 *
 * Nothing here touches the selection or the focus: finding moves the index of
 * the current match, and the focus stays in the find field.
 */
export function revealMatch(view: EditorView, from: number): void {
  const box = scrollContainer(view.dom);
  if (!box) return;
  const match = view.coordsAtPos(from);
  const frame = box.getBoundingClientRect();
  // The visible part, the horizontal scrollbar left out.
  const top = frame.top + box.clientTop;
  const bottom = top + box.clientHeight;
  if (match.top >= top && match.bottom <= bottom) return;
  const offset = (match.top + match.bottom) / 2 - (top + bottom) / 2;
  box.scrollTop += offset;
}

/**
 * The nearest ancestor of the editor that scrolls vertically, `#editor` in the
 * application. Bounded by the depth of the page: each step goes one parent up
 * and the walk ends at the root.
 */
function scrollContainer(start: HTMLElement): HTMLElement | null {
  for (let el = start.parentElement; el; el = el.parentElement) {
    const overflow = getComputedStyle(el).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return el;
  }
  return null;
}
