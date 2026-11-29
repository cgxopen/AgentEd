import type { Editor } from '@tiptap/core';
import { Extension } from '@tiptap/core';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

/**
 * The floating toolbar asked for at the caret (#809, owner decisions of
 * 2026-11-29): with nothing selected, `Ctrl+Shift+F`, `Cmd+Shift+F` on a Mac,
 * or Edit, Formatting toolbar, shows the bar at the caret, so the heading
 * levels, the lists, the quote and the code block reach an empty line on a
 * layout where `Ctrl+Alt` types a character (the Ctrl+Alt+2 of the Romanian
 * layout, measured on the step zero).
 *
 * **What this module holds is the request, not the bar.** One plugin state,
 * the caret position the bar was asked at, mapped through every transaction;
 * `toolbar.ts` reads it in `positionToolbar`, which keeps its guard: an empty
 * selection is shown a bar only while the request stands at that very caret,
 * so a caret that did not ask stays bare. Kept apart from `toolbar.ts`, which
 * stands over the guideline (the brief of #809, reading R1); registered with
 * the other extensions rather than by the toolbar, because the chord belongs
 * in the editor keymap the list of shortcuts is held to (`shortcuts.test.ts`).
 *
 * **The ways out**, each ending the request before the bar is placed again:
 *
 * - Escape, while the request stands and no other surface took the key first:
 *   the heading list answers Escape in the capture phase and prevents it, so
 *   an Escape that closes the list leaves the bar. The menu, the popovers and
 *   the dialogs hold the focus when they are open, so the editor never sees
 *   theirs. No listener on `document` (the stop S4 of the brief).
 * - Any other key pressed in the document, before it acts: a letter, an
 *   arrow, Backspace, Enter. A modifier pressed alone does not end it: it does
 *   nothing yet.
 * - A selection that moves away from the caret it was asked at, which is a
 *   click elsewhere in the document.
 * - The editor losing the focus, which is a click outside it.
 *
 * A press on a control of the bar keeps the focus, as it always has
 * (`mousedown` prevented), so a control that changes the block, a heading
 * level or a list, leaves the request standing at the mapped caret and
 * another level can be chosen; B or I sets the mark for what is typed next
 * and the bar stays until that key.
 */
export const TOOLBAR_SHORTCUT = {
  /** The binding of the editor keymap: Ctrl, or Command alone on a Mac. */
  binding: 'Mod-Shift-f',
  /**
   * What a person reads, in the Windows spelling every label is written in:
   * `menu-shortcut-tooltips.test.ts` holds the tooltip of the menu entry in
   * `index.html` to it, and the list of `help/shortcuts.ts` names it.
   */
  chord: 'Ctrl+Shift+F',
} as const;

type Request = { readonly ask: number } | 'drop';

const KEY = new PluginKey<number | null>('toolbarRequest');

/** Keys that do nothing on their own: pressed alone, the request stands. */
const MODIFIERS = new Set([
  'Shift',
  'Control',
  'Alt',
  'AltGraph',
  'Meta',
  'OS',
  'CapsLock',
  'Fn',
  'FnLock',
  'Hyper',
  'Super',
]);

/** Whether `event` is the chord itself, which asks again rather than ending. */
function isTheChord(event: KeyboardEvent): boolean {
  return (
    (event.ctrlKey || event.metaKey) &&
    event.shiftKey &&
    !event.altKey &&
    (event.key === 'f' || event.key === 'F' || event.code === 'KeyF')
  );
}

/**
 * Ask for the bar at the caret. Refused, and nothing changes, unless the
 * selection is an empty caret: with text selected the bar is there already,
 * and a whole-document selection is never empty (#336).
 */
export function askToolbarAtCaret(editor: Editor): boolean {
  const { state, view } = editor;
  if (!state.selection.empty) return false;
  const request: Request = { ask: state.selection.from };
  view.dispatch(state.tr.setMeta(KEY, request));
  return true;
}

/** Whether the bar is asked for at the caret `state` stands at. */
export function toolbarAskedAtCaret(state: EditorState): boolean {
  const asked = KEY.getState(state);
  return (
    asked !== null && asked !== undefined && state.selection.empty && state.selection.from === asked
  );
}

/** Whether `transaction` asks for the bar or ends the request. */
export function changesToolbarRequest(transaction: Transaction): boolean {
  return transaction.getMeta(KEY) !== undefined;
}

function endRequest(view: EditorView): void {
  if (KEY.getState(view.state) === null) return;
  const request: Request = 'drop';
  view.dispatch(view.state.tr.setMeta(KEY, request));
}

/** Edit, Formatting toolbar: the editor takes the focus, then the same request as the chord. */
export function formattingToolbarMenuCallbacks(editor: Editor): {
  onFormattingToolbar: () => void;
} {
  return {
    onFormattingToolbar: () => {
      editor.commands.focus();
      askToolbarAtCaret(editor);
    },
  };
}

export const ToolbarRequest = Extension.create({
  name: 'toolbarRequest',

  addKeyboardShortcuts() {
    return {
      [TOOLBAR_SHORTCUT.binding]: () => askToolbarAtCaret(this.editor),
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<number | null>({
        key: KEY,
        state: {
          init: () => null,
          apply(tr, asked) {
            const request = tr.getMeta(KEY) as Request | undefined;
            if (request === 'drop') return null;
            if (request !== undefined) return request.ask;
            if (asked === null) return null;
            const mapped = tr.mapping.map(asked);
            return tr.selection.empty && tr.selection.from === mapped ? mapped : null;
          },
        },
        props: {
          handleKeyDown(view, event) {
            if (KEY.getState(view.state) === null) return false;
            if (MODIFIERS.has(event.key) || isTheChord(event)) return false;
            if (event.key === 'Escape') {
              if (event.defaultPrevented) return false;
              endRequest(view);
              return true;
            }
            endRequest(view);
            return false;
          },
          handleDOMEvents: {
            blur(view) {
              endRequest(view);
              return false;
            },
          },
        },
      }),
    ];
  },
});
