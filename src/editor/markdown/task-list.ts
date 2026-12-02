import { ADJACENT_ATTRIBUTE } from './adjacency';
import { inertTemplate } from './inert-html';
import { LIST_MARKER_ATTRIBUTE } from './list-marker';
import { LIST_SPACING_ATTRIBUTE } from './list-spacing';

/**
 * Which `<ul>` is a task list, said in the one spelling TipTap reads (#110).
 *
 * `marked` writes a GFM task list as an ordinary `<ul>` whose items open with
 * a checkbox input; `parse.ts` rewrites those inputs into the
 * `<li data-type="taskItem">` the TipTap extension parses. **The list around
 * them was never rewritten**, and `TaskList.parseHTML` matches only
 * `ul[data-type="taskList"]` — so ProseMirror opened a `bulletList` for the
 * `<ul>`, found an item that cannot live in one, and closed it again,
 * **leaving an empty `listItem` behind** before every task list in the
 * document. Measured on `7d6cb13`: `- [ ] a` parses to
 * `bulletList(listItem(paragraph)) | taskList(taskItem(paragraph("a")))`.
 *
 * That leftover was invisible in the bytes for as long as `listItem` took
 * `paragraph block*`, because an empty item wrote nothing and the task list
 * beside it wrote itself. It stops being invisible the moment `listItem`
 * admits a leading block: the empty item can then *hold* the task list, and
 * `- [ ] a` saves as `- - [ ] a` — a bullet the user never typed, which is
 * R-C2. So this is not a fix travelling with #110 for convenience; it is the
 * defect that makes #110's own fix safe, and neither may be removed while
 * reading only the other.
 *
 * **A list with only some items checked is split rather than marked.** A
 * `taskList` takes `taskItem+` and nothing else, so marking a mixed list
 * would refuse its plain items exactly as the unmarked list refused its task
 * items — the same defect with the roles swapped. Each run of consecutive
 * items of one kind becomes its own list, which is what the document model
 * can hold and what `7d6cb13` already wrote for such a list anyway: measured,
 * `- [ ] a\n- b` saved as `- [ ] a\n\n- b` before this change and after it.
 *
 * Whitespace between the items of a split list is dropped with the list that
 * held it — `marked` puts a newline there, and ProseMirror ignores a
 * whitespace-only text node outside inline context anyway. Measured rather
 * than assumed: a mixed list saves the same bytes before this change and
 * after it.
 *
 * Only `<ul>` is considered. A checkbox inside an ordered list is left
 * exactly as it was, because `TaskList` renders as a `<ul>` and marking an
 * `<ol>` would claim a shape this cannot honestly write back.
 */

/** The attribute `TaskList.parseHTML` matches on, and `TaskItem` already carries. */
const TASK_LIST_TYPE = 'taskList';
const TASK_ITEM_TYPE = 'taskItem';

function isTaskItem(element: Element): boolean {
  return element.getAttribute('data-type') === TASK_ITEM_TYPE;
}

/**
 * Drop the empty paragraph a loose task item opens with, when a block follows
 * it (#686).
 *
 * **Where it comes from: the checkbox rewrite of `parse.ts`.** In a loose list
 * `marked` writes an item that opens with a block, a heading or a code block
 * for instance, as a paragraph holding only the checkbox and its space, then
 * the block: `<p><input> </p><h2>H</h2>`. The rewrite takes the checkbox and
 * the space out, as it must, and the paragraph is left with nothing in it. The
 * editor held it, drew it as an empty line beside the checkbox with the block
 * below it, and the first Backspace at the start of the block removed it and
 * nothing else. A tight item puts the checkbox straight in the `<li>`, so it
 * never had one.
 *
 * **Removed here rather than there**, by owner decision on #686: the shape of a
 * task item has lived in this file since #110, the pass that already tidies
 * what the rewrite leaves, and `parse.ts` is over the module size guideline.
 * The step zero measured both places and could not tell them apart.
 *
 * Nothing written depends on it: the writer skips a block that writes nothing,
 * measured on #686 with the paragraph deleted by hand from every shape. An
 * item with nothing after its paragraph, `- [ ] ` alone in a loose list, keeps
 * it, since that paragraph is the whole of the item.
 */
function dropEmptyOpeningParagraph(item: Element): void {
  const first = item.firstElementChild;
  if (first?.tagName !== 'P' || first.nextElementSibling === null) return;
  if (first.children.length > 0 || (first.textContent ?? '').trim() !== '') return;
  item.removeChild(first);
}

/**
 * Give `run` the value `list` has for `attribute`, the empty value included,
 * and nothing where the list has none.
 */
function carry(attribute: string, list: Element, run: Element): void {
  const value = list.getAttribute(attribute);
  if (value !== null) run.setAttribute(attribute, value);
}

/**
 * Regroup one list's direct items into consecutive runs of a single kind,
 * each in its own `<ul>`, and mark the task-item runs.
 *
 * The item elements are **moved**, not cloned, so whatever they contain —
 * nested lists included — travels with them untouched.
 *
 * **Each run takes the spacing of its own items** (#817): it is loose when a
 * blank line stood between two of them, which the item above that line carries
 * as far as here (`itemSpacingStamp` in `list-spacing.ts`). A blank line where
 * the kind changes stands inside no run and makes none loose, so a run of one
 * item is never loose. Until #817 no run was, and the file lost the line at
 * the first save with no edit.
 *
 * **Each run takes the marker of the list, and the first run its place under
 * the block above** (#819). The file wrote one list with one marker, so every
 * run needs it to be written back as that list. Until #819 each was written
 * with a hyphen, and where the marker alone kept the list apart from another,
 * a save with no edit could make the two one, as before #431. The place, or
 * the count of blank lines the same attribute holds (#568, #590, #601), is
 * about the block above the list, and only the first run stands under it.
 * Until #819 it was lost, and the first save added a blank line or lost some.
 *
 * A document or a page cannot supply either: both names are taken out of the
 * raw HTML of a file and out of pasted HTML before the list is split
 * (`stamped-attributes.ts`).
 */
function splitMixedList(list: Element, items: readonly Element[]): void {
  // Every list reached here came from `querySelectorAll` on a container this
  // function built, so it has a parent by construction. The check is a type
  // narrowing rather than a handled error path, and it returns instead of
  // throwing on purpose: this runs while a document is being opened, and an
  // impossible DOM state is not worth refusing to open a file over. If it
  // ever fires, the list is left unmarked and the leftover empty item comes
  // back — visible, not silent.
  const parent = list.parentNode;
  if (!parent) return;

  let run: Element | null = null;
  let runIsTask: boolean | null = null;

  for (const item of items) {
    const itemIsTask = isTaskItem(item);
    if (run === null || runIsTask !== itemIsTask) {
      const isFirstRun = run === null;
      run = list.ownerDocument.createElement('ul');
      carry(LIST_MARKER_ATTRIBUTE, list, run);
      if (isFirstRun) carry(ADJACENT_ATTRIBUTE, list, run);
      if (itemIsTask) run.setAttribute('data-type', TASK_LIST_TYPE);
      parent.insertBefore(run, list);
      runIsTask = itemIsTask;
    } else if (run.lastElementChild?.hasAttribute(LIST_SPACING_ATTRIBUTE)) {
      run.setAttribute(LIST_SPACING_ATTRIBUTE, 'true');
    }
    run.appendChild(item);
  }

  parent.removeChild(list);
}

/**
 * Mark every task list in `html` so TipTap parses it as one.
 *
 * Runs after the checkbox rewrite in `parse.ts` and before sanitization, in
 * the inert template of `inert-html.ts`, as that rewrite does. The scan is bounded
 * by the number of `<ul>` elements the parsed document has: the list is taken
 * as a snapshot first, and an item is only ever moved between lists, so no
 * list is visited twice and nothing is created that is then re-scanned.
 */
export function markTaskLists(html: string): string {
  const template = inertTemplate(html);
  const lists = Array.from(template.content.querySelectorAll('ul'));
  if (lists.length === 0) return html;

  let changed = false;
  for (const list of lists) {
    const items = Array.from(list.children).filter((child) => child.tagName === 'LI');
    if (items.length === 0 || !items.some(isTaskItem)) continue;

    changed = true;
    for (const item of items) if (isTaskItem(item)) dropEmptyOpeningParagraph(item);
    if (items.every(isTaskItem)) {
      list.setAttribute('data-type', TASK_LIST_TYPE);
    } else {
      splitMixedList(list, items);
    }
  }

  // Read by the split and by nothing after it (#817), so it goes from every
  // item, in a list that was not split too.
  for (const item of template.content.querySelectorAll(`li[${LIST_SPACING_ATTRIBUTE}]`)) {
    item.removeAttribute(LIST_SPACING_ATTRIBUTE);
    changed = true;
  }

  return changed ? template.innerHTML : html;
}
