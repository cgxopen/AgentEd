/**
 * #809 — the floating toolbar asked for at the caret, by `Ctrl+Shift+F`
 * (`Cmd+Shift+F` on a Mac) or Edit, Formatting toolbar, and its ways out.
 *
 * **Said first: what this harness cannot see.** happy-dom lays nothing out,
 * so where the bar is drawn at a caret, at the top or the foot of the window,
 * the widths of the menu with the chords printed and what scrolls at 150 per
 * cent are not observable here. They were measured in Chromium on the step
 * zero and are verified in the pass by hand of the owner on Windows. The
 * chord on a Mac is measured bound on a hosted macOS runner. What these rows
 * hold is the state of the bar, shown or hidden by its `hidden` class, read
 * over the **real editor**, the **real keymap** reached by a real keydown on
 * the editor, the **real toolbar** of `setupToolbar` and the **real menu
 * entry** clicked out of the shipped page.
 */
import { AllSelection, TextSelection } from '@tiptap/pm/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import shippedPage from '../../index.html?raw';
import { setupKeyboard } from '../app/keyboard';
import { isFindChord, isReplaceChord } from '../app/search-manager';
import mainSource from '../main.ts?raw';
import { activeHeadingLevels, HEADING_LEVEL_OPTION_CLASS } from '../ui/heading-levels';
import { type MenuCallbacks, setupMenu } from '../ui/menu';
import { setupToolbar } from '../ui/toolbar';
import { createEditor, type EditorInstance } from './setup';
import {
  formattingToolbarMenuCallbacks,
  TOOLBAR_SHORTCUT,
  toolbarAskedAtCaret,
} from './toolbar-request';

let instance: EditorInstance | null = null;
let reposition: () => void = () => {};

afterEach(() => {
  instance?.destroy();
  instance = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

/** An editor holding `markdown`, the toolbar set up over it as `main.ts` does, the caret placed. */
function open(markdown: string, caret?: (e: EditorInstance) => number): EditorInstance {
  const host = document.createElement('div');
  document.body.appendChild(host);
  instance = createEditor(host);
  instance.setMarkdown(markdown);
  reposition = setupToolbar(instance.editor, {
    onLink: vi.fn(),
    onImageDescription: vi.fn(),
  }).reposition;
  const { state, view } = instance.editor;
  const at = caret ? caret(instance) : 1;
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, at)));
  return instance;
}

/** The position just after `needle` in the document. */
function endOf(e: EditorInstance, needle: string): number {
  let found = -1;
  e.editor.state.doc.descendants((node, pos) => {
    if (found >= 0 || !node.isText || !node.text?.includes(needle)) return found < 0;
    found = pos + node.text.indexOf(needle) + needle.length;
    return false;
  });
  if (found < 0) throw new Error(`no ${needle}`);
  return found;
}

const toolbar = () => document.getElementById('floating-toolbar') as HTMLElement;
const shown = () => !toolbar().classList.contains('hidden');

/** A keydown on the editor, through ProseMirror and its keymap as a key press is. */
function press(e: EditorInstance, init: KeyboardEventInit & { keyCode?: number }): KeyboardEvent {
  const event = keydown(init);
  e.editor.view.dom.dispatchEvent(event);
  return event;
}

/**
 * A keydown as a browser sends it. **The key code is part of it**: with Shift
 * held the key reads `F`, and `prosemirror-keymap` matches `Mod-Shift-f`
 * through the key code, 70, which every browser sends and happy-dom leaves at
 * 0 unless given. Measured on the step zero: `key F code KeyF keyCode 70` on
 * the Romanian layout.
 */
function keydown(init: KeyboardEventInit & { keyCode?: number }): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  if (init.keyCode !== undefined) Object.defineProperty(event, 'keyCode', { value: init.keyCode });
  return event;
}

const CHORD = { key: 'F', code: 'KeyF', keyCode: 70, ctrlKey: true, shiftKey: true };

function moveCaret(e: EditorInstance, to: number): void {
  const { state, view } = e.editor;
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, to)));
}

function toolbarButton(title: string): HTMLButtonElement {
  const match = Array.from(
    document.querySelectorAll<HTMLButtonElement>('#floating-toolbar button'),
  ).find((b) => b.title.startsWith(title));
  if (!match) throw new Error(`no toolbar button ${title}`);
  return match;
}

describe('the chord and the entry show the bar at an empty caret', () => {
  it('Ctrl+Shift+F, through the real keymap, shows it on an empty line', () => {
    const e = open('first\n\nlast\n', (i) => endOf(i, 'first'));
    e.editor.commands.splitBlock();
    expect(shown()).toBe(false);
    const event = press(e, CHORD);
    expect(event.defaultPrevented).toBe(true);
    expect(toolbarAskedAtCaret(e.editor.state)).toBe(true);
    expect(shown()).toBe(true);
  });

  it('reads the binding the list of shortcuts names', () => {
    expect(TOOLBAR_SHORTCUT).toEqual({ binding: 'Mod-Shift-f', chord: 'Ctrl+Shift+F' });
  });

  it('Edit, Formatting toolbar, the real entry wired as main.ts wires it, shows the same bar', () => {
    document.body.innerHTML = shippedHeader();
    const e = open('alpha beta\n', (i) => endOf(i, 'al'));
    const real = formattingToolbarMenuCallbacks(e.editor).onFormattingToolbar;
    setupMenu(
      new Proxy({} as MenuCallbacks, {
        get: (_target, key) => (key === 'onFormattingToolbar' ? real : () => {}),
      }),
      () => ({ canUndo: false, canRedo: false }),
      () => ({}),
    );
    expect(shown()).toBe(false);
    document.getElementById('menu-toggle')?.click();
    document.getElementById('menu-section-edit')?.click();
    (document.getElementById('menu-format-toolbar') as HTMLButtonElement).click();
    expect(toolbarAskedAtCaret(e.editor.state)).toBe(true);
    expect(shown()).toBe(true);
  });

  it('main.ts hands the menu the callbacks of this module, and writes neither handler by hand', () => {
    // Read where it is written: the object `main.ts` gives `setupMenu`. What
    // the two entries do in the whole application is in `main-menu.test.ts`.
    const call = mainSource.slice(mainSource.indexOf('setupMenu(\n'));
    const object = call.slice(0, call.indexOf('\n  },\n'));
    expect(object).toContain('...formattingToolbarMenuCallbacks(editor),');
    expect(object).toContain('...selectAllMenuCallbacks(editor),');
    expect(object).not.toMatch(/\bonFormattingToolbar\s*:/);
    expect(object).not.toMatch(/\bonSelectAll\s*:/);
  });

  it('with text selected the chord changes nothing: the bar is there, and no request is made', () => {
    const e = open('alpha beta\n');
    const { state, view } = e.editor;
    view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, 1, 6)));
    expect(shown()).toBe(true);
    const event = press(e, CHORD);
    expect(event.defaultPrevented).toBe(false);
    expect(toolbarAskedAtCaret(e.editor.state)).toBe(false);
    expect(shown()).toBe(true);
  });
});

describe('the ways out (owner decision of 2026-11-29)', () => {
  function asked(): EditorInstance {
    const e = open('alpha beta\n\ngamma\n', (i) => endOf(i, 'al'));
    press(e, CHORD);
    expect(shown()).toBe(true);
    return e;
  }

  it('Escape ends it, and the key is taken', () => {
    const e = asked();
    const event = press(e, { key: 'Escape', code: 'Escape' });
    expect(event.defaultPrevented).toBe(true);
    expect(shown()).toBe(false);
    expect(toolbarAskedAtCaret(e.editor.state)).toBe(false);
  });

  it('an arrow key ends it, before the caret moves', () => {
    const e = asked();
    const event = press(e, { key: 'ArrowRight', code: 'ArrowRight' });
    expect(event.defaultPrevented).toBe(false);
    expect(shown()).toBe(false);
  });

  it('a letter typed ends it', () => {
    const e = asked();
    press(e, { key: 'x', code: 'KeyX' });
    expect(shown()).toBe(false);
  });

  it('Backspace and Enter end it, as any other key', () => {
    for (const key of ['Backspace', 'Enter']) {
      const e = asked();
      press(e, { key, code: key });
      expect(shown(), key).toBe(false);
      instance?.destroy();
      instance = null;
      document.body.innerHTML = '';
    }
  });

  it('a click elsewhere in the document, the caret moved, ends it', () => {
    const e = asked();
    moveCaret(e, endOf(e, 'gam'));
    expect(shown()).toBe(false);
    // and coming back to the caret it was asked at does not bring it back
    moveCaret(e, endOf(e, 'al'));
    expect(shown()).toBe(false);
  });

  it('a click outside the editor, the focus lost, ends it', () => {
    const e = asked();
    e.editor.view.dom.dispatchEvent(new FocusEvent('blur'));
    expect(shown()).toBe(false);
    expect(toolbarAskedAtCaret(e.editor.state)).toBe(false);
  });

  it('a modifier pressed alone, Shift, Ctrl, Alt or Meta, leaves it', () => {
    const e = asked();
    for (const key of ['Shift', 'Control', 'Alt', 'AltGraph', 'Meta']) {
      press(e, { key, code: `${key}Left`, shiftKey: key === 'Shift', ctrlKey: key === 'Control' });
      expect(shown(), key).toBe(true);
    }
  });

  it('a control of the bar that changes the block leaves it, so another level can be chosen', () => {
    const e = asked();
    const trigger = document.querySelector<HTMLButtonElement>(
      '#floating-toolbar .heading-levels-trigger',
    );
    trigger?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    const rows = Array.from(
      document.querySelectorAll<HTMLButtonElement>(`.${HEADING_LEVEL_OPTION_CLASS}`),
    );
    rows[1].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(e.getMarkdown()).toBe('## alpha beta\n\ngamma');
    expect(shown()).toBe(true);
    expect(trigger?.textContent).toBe('H2');
  });
});

describe('what showing it at a caret keeps (step zero, point 3)', () => {
  it('a caret that did not ask stays bare: shown on a selection, hidden again when it collapses', () => {
    const e = open('some text\n');
    const { state, view } = e.editor;
    view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, 1, 5)));
    expect(shown()).toBe(true);
    moveCaret(e, 3);
    expect(shown()).toBe(false);
    expect(toolbarAskedAtCaret(e.editor.state)).toBe(false);
  });

  it('#788: a bar hidden by the focus lost stays hidden when it is placed again', () => {
    const e = open('alpha\n', (i) => endOf(i, 'al'));
    press(e, CHORD);
    e.editor.view.dom.dispatchEvent(new FocusEvent('blur'));
    expect(shown()).toBe(false);
    reposition();
    expect(shown()).toBe(false);
  });

  it('#267: the heading list ends when the caret moves', () => {
    const e = open('alpha\n\nbeta\n', (i) => endOf(i, 'al'));
    press(e, CHORD);
    document
      .querySelector('#floating-toolbar .heading-levels-trigger')
      ?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(activeHeadingLevels()).not.toBeNull();
    moveCaret(e, endOf(e, 'be'));
    expect(activeHeadingLevels()).toBeNull();
    expect(shown()).toBe(false);
  });

  it('#267 and R4: an Escape that closes the heading list leaves the bar', () => {
    const e = open('alpha\n', (i) => endOf(i, 'al'));
    press(e, CHORD);
    document
      .querySelector('#floating-toolbar .heading-levels-trigger')
      ?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(activeHeadingLevels()).not.toBeNull();
    press(e, { key: 'Escape', code: 'Escape' });
    expect(activeHeadingLevels()).toBeNull();
    expect(shown()).toBe(true);
    press(e, { key: 'Escape', code: 'Escape' });
    expect(shown()).toBe(false);
  });

  it('#336: a whole-document selection is not a caret, so the chord asks nothing and no bar shows', () => {
    const e = open('alpha\n');
    e.editor.view.dispatch(e.editor.state.tr.setSelection(new AllSelection(e.editor.state.doc)));
    press(e, CHORD);
    expect(toolbarAskedAtCaret(e.editor.state)).toBe(false);
    expect(shown()).toBe(false);
  });

  it('#265: at a caret too the bar is revealed before it is measured', () => {
    const e = open('alpha\n', (i) => endOf(i, 'al'));
    const hiddenWhenMeasured: boolean[] = [];
    const measure = toolbar().getBoundingClientRect.bind(toolbar());
    vi.spyOn(toolbar(), 'getBoundingClientRect').mockImplementation(() => {
      hiddenWhenMeasured.push(toolbar().classList.contains('hidden'));
      return measure();
    });
    press(e, CHORD);
    expect(hiddenWhenMeasured.length).toBeGreaterThan(0);
    expect(hiddenWhenMeasured).not.toContain(true);
  });
});

describe('the chord answers in the document alone (decision 2)', () => {
  it.each([
    ['the search field', 'input', 'search-input'],
    ['a dialog', 'input', 'link-url'],
    ['the Metadata panel', 'textarea', 'frontmatter-input'],
    ['the edge of the files panel', 'div', 'sidebar-edge'],
  ])('with the focus in %s, nothing happens', (_place, tag, id) => {
    const e = open('alpha\n', (i) => endOf(i, 'al'));
    const handlers = {
      onSave: vi.fn(),
      onOpen: vi.fn(),
      onLink: vi.fn(),
      onCodeBlock: vi.fn(),
      onToggleSidebar: vi.fn(),
      onPrint: vi.fn(),
      onCopyAsMarkdown: vi.fn(),
    };
    setupKeyboard(handlers);
    const field = document.createElement(tag);
    field.id = id;
    field.tabIndex = 0;
    document.body.appendChild(field);
    field.focus();
    const event = keydown(CHORD);
    field.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    for (const handler of Object.values(handlers)) expect(handler).not.toHaveBeenCalled();
    expect(isFindChord(event)).toBe(false);
    expect(isReplaceChord(event, false)).toBe(false);
    expect(toolbarAskedAtCaret(e.editor.state)).toBe(false);
    expect(shown()).toBe(false);
    expect(e.getMarkdown()).toBe('alpha');
  });
});

describe('a mark set at a caret from the bar (R5)', () => {
  it('B sets the mark, the bar stays until a key, and the character typed is bold', () => {
    const e = open('alpha beta\n', (i) => endOf(i, 'alpha '));
    press(e, CHORD);
    toolbarButton('Bold').dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
    );
    expect(shown()).toBe(true);
    press(e, { key: 'X', code: 'KeyX', shiftKey: true });
    expect(shown()).toBe(false);
    // the character itself, as the input after that keydown writes it
    e.editor.commands.insertContent('X');
    expect(e.getMarkdown()).toBe('alpha **X**beta');
  });
});

function shippedHeader(): string {
  const open = shippedPage.indexOf('<header id="menubar">');
  const close = shippedPage.indexOf('</header>');
  if (open < 0 || close < 0) throw new Error('index.html no longer has a #menubar header');
  return shippedPage.slice(open, close + '</header>'.length);
}
