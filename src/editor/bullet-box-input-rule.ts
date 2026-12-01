import { type ExtendedRegExpMatchArray, InputRule, wrappingInputRule } from '@tiptap/core';
import { inputRegex } from '@tiptap/extension-task-item';
import { Fragment, type NodeType, type Node as ProseMirrorNode, Slice } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { canJoin, ReplaceAroundStep } from '@tiptap/pm/transform';
import { markerFor } from './markdown/list-marker';

/**
 * The boxes of the shipped rule with case ignored, so `[X]` is one too (#816).
 * Both rules of this module take their boxes from here, so they cannot come to
 * accept different ones, and a box the shipped rule takes is one of them.
 */
const boxRegex = new RegExp(inputRegex.source, 'i');

/** Whether the box is ticked, with either letter. `[]` holds no character at all. */
function isTicked(match: ExtendedRegExpMatchArray): boolean {
  return match[match.length - 1]?.toLowerCase() === 'x';
}

/**
 * A box typed anywhere else, for the boxes the shipped rule does not take:
 * the ones ticked with a capital X (#816, owner decision of 2026-12-01).
 *
 * The shipped rule is left as it is, and this one is registered after it. Its
 * expression alone could not be exchanged: it ticks the item for a lower case
 * `x` only, in the rule itself (`task-item.ts` 240 of
 * `@tiptap/extension-task-item` 2.27.3), so `[X]` made an item that is not
 * ticked, measured on a prototype.
 */
export function boxInputRule(type: NodeType): InputRule {
  return wrappingInputRule({
    find: boxRegex,
    type,
    getAttributes: (match) => ({ checked: isTicked(match) }),
  });
}

/**
 * A box typed in an item of a bullet list that holds nothing else makes that
 * item a checklist at its level (#812, owner decisions of 2026-11-30).
 *
 * ── What the shipped rule did ──
 *
 * `- [ ] a` typed on an empty line nested the checklist: the hyphen and the
 * space make a bullet list first, and the box rule of
 * `@tiptap/extension-task-item` 2.27.3 then wraps the paragraph where it
 * stands, inside the item. It was saved as `- - [ ] a`, measured on `09f307c`
 * in the harness and in Chromium, where a file holding `- [ ] a` opens as a
 * checklist.
 *
 * ── Why it reads the document and not what was typed ──
 *
 * A hyphen and a space on an empty line leave the same document and selection
 * as `Ctrl+Shift+8` there, and on the line after a bullet list the same as an
 * empty item made by Enter. An input rule is given only those, so it cannot
 * tell them apart. Option B takes them all: what is typed gives what a file of
 * that spelling opens as, and one document always gives one answer. **An item
 * that holds anything besides the box, text or a second block, is left to the
 * shipped rule and `boxInputRule`**, which are registered after this one.
 *
 * ── Beside another checklist ──
 *
 * The new checklist joins one directly above or below it that is written with
 * a hyphen. Two such checklists left side by side are written a blank line
 * apart and open as one, and between two bullet lists the file was then
 * written otherwise by a save with no edit. A checklist written with `*` or
 * `+` is left apart, as a file spelled that way opens; `markerFor` is what the
 * serializer asks too. The spacing kept is that of the checklist joined. With
 * one on each side it is loose if either is, since a list opens as loose for a
 * single blank line between its items.
 *
 * ── The place of the list ──
 *
 * How the file spaced the list from the block above it is its `adjacent`
 * value (#568, #590, #601). The part above the box keeps it, and the part
 * under the box does not take it, since the block above that part is the new
 * checklist (#819, owner decision of 2026-12-01). With the value copied, a
 * list in a task item was saved with blank lines under the box, and where the
 * markers let the two parts open as one list the next save took them out with
 * no edit. A box in the first item leaves no part above it, and the value is
 * dropped.
 *
 * ── Why the paragraph stays in place ──
 *
 * Only what stands around it is replaced, so the caret maps through the steps
 * and back: a Backspace right after the rule gives back the text as typed with
 * the caret after it. Replacing the item whole left the caret in the item
 * below, measured on the prototype.
 */
export function bulletBoxInputRule(type: NodeType): InputRule {
  return new InputRule({
    find: boxRegex,
    handler: ({ state, range, match }) => {
      const $box = state.doc.resolve(range.from);
      const { bulletList, listItem, paragraph, taskList } = state.schema.nodes;
      if ($box.depth < 3 || $box.parent.type !== paragraph) return null;
      const item = $box.node(-1);
      const list = $box.node(-2);
      if (item.type !== listItem || list.type !== bulletList) return null;
      // Nothing in the item but the box: one paragraph, and the box all of it.
      if (item.childCount !== 1) return null;
      if (range.from !== $box.start() || range.to !== $box.end()) return null;

      const checklist = taskList.create(null, type.create({ checked: isTicked(match) }));
      const first = $box.index(-2) === 0;
      const last = $box.index(-2) === list.childCount - 1;
      // The items on each side stay in a list of their own, with its
      // attributes; the place of the list is kept above the box alone.
      const above = list.copy(Fragment.empty);
      const below = list.type.create({ ...list.attrs, adjacent: false });
      const parts = [...(first ? [] : [above]), checklist, ...(last ? [] : [below])];
      const index = $box.index(-3);
      if (!$box.node(-3).canReplace(index, index + 1, Fragment.from(parts))) return null;

      const itemStart = $box.before(-1);
      const { tr } = state;
      tr.delete(range.from, range.to);
      const gap = itemStart + 1;
      const gapEnd = gap + 2; // the paragraph, empty now
      tr.step(
        new ReplaceAroundStep(
          first ? itemStart - 1 : itemStart,
          last ? gapEnd + 2 : gapEnd + 1,
          gap,
          gapEnd,
          new Slice(Fragment.from(parts), first ? 0 : 1, last ? 0 : 1),
          // Inside the new item, counted as `Slice.insertAt` counts.
          first ? 2 : 3,
          true,
        ),
      );
      joinChecklists(tr, first ? itemStart - 1 : itemStart + 1);
    },
  });
}

/** A checklist the serializer writes with a hyphen. */
function writtenWithAHyphen(
  node: ProseMirrorNode | null,
  taskList: NodeType,
): node is ProseMirrorNode {
  return node?.type === taskList && markerFor(node.attrs.marker as string | null, false) === '-';
}

/** Join the checklist at `pos` to the one above it and the one below it. */
function joinChecklists(tr: Transaction, pos: number): void {
  const made = tr.doc.nodeAt(pos);
  if (made === null) return;
  const end = pos + made.nodeSize;
  const above = tr.doc.resolve(pos).nodeBefore;
  const below = tr.doc.resolve(end).nodeAfter;
  const joinsAbove = writtenWithAHyphen(above, made.type) && canJoin(tr.doc, pos);
  const joinsBelow = writtenWithAHyphen(below, made.type) && canJoin(tr.doc, end);
  const joined = [...(joinsAbove ? [above] : []), ...(joinsBelow ? [below] : [])];
  if (joined.length === 0) return;

  // A join keeps the attributes of the upper list, so they are set there.
  const upper = joinsAbove ? pos - above.nodeSize : pos;
  const attrs = { ...joined[0].attrs, loose: joined.some((list) => list.attrs.loose) };
  tr.setNodeMarkup(upper, undefined, attrs);
  // The lower join first, so the upper position still holds.
  if (joinsBelow) tr.join(end);
  if (joinsAbove) tr.join(pos);
}
