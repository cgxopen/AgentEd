/**
 * #812 — a box typed in a bullet item that holds nothing else makes that item
 * a checklist at its level, as a file spelled that way opens.
 *
 * Every character goes through `handleTextInput` and every key through
 * `handleKeyDown`, the props ProseMirror calls for typing, so the **real input
 * rules** run in the real editor. `insertContent` would reach neither.
 *
 * **What this harness does not raise** is the browser input before those
 * props. On the step one of #812 its 30 typed rows were run here and in
 * Chromium over the built page, and agreed on every result. Text entered
 * through an IME, WebView2 and WebKit are not reached here.
 *
 * Each row reads the document, the saved markdown, what that markdown opens
 * as, and whether a save with no edit writes the same bytes. The rows of #816,
 * a box ticked with a capital X, read the caret too.
 */
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { afterEach, describe, expect, it } from 'vitest';
import { createEditor, type EditorInstance } from './setup';

let instance: EditorInstance | null = null;

afterEach(() => {
  instance?.destroy();
  instance = null;
  document.body.innerHTML = '';
});

function open(markdown = ''): EditorInstance {
  instance?.destroy();
  const host = document.createElement('div');
  document.body.appendChild(host);
  instance = createEditor(host);
  instance.setMarkdown(markdown);
  return instance;
}

/** Keys that are not characters: the rest of a step is typed as it stands. */
type Step =
  | string
  | { key: 'Enter' | 'Tab' | 'Backspace' | 'Ctrl+Shift+8' }
  | { end: string }
  | { start: string };

const ENTER: Step = { key: 'Enter' };

function press(e: EditorInstance, key: string): void {
  const init: KeyboardEventInit =
    key === 'Ctrl+Shift+8' ? { key: '*', code: 'Digit8', ctrlKey: true, shiftKey: true } : { key };
  const event = new KeyboardEvent('keydown', init);
  // The key code a browser sends, which the keymap matches a Shift chord by.
  if (key === 'Ctrl+Shift+8') Object.defineProperty(event, 'keyCode', { value: 56 });
  const { view } = e.editor;
  const handled = view.someProp('handleKeyDown', (handler) => handler(view, event));
  if (!handled) throw new Error(`nothing answered ${key}`);
}

function caretAt(e: EditorInstance, pos: number): void {
  const { state, view } = e.editor;
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos)));
}

/** Put the caret at the end of the textblock reading `text`, the first one. */
function caretAtEndOf(e: EditorInstance, text: string): void {
  let at = -1;
  e.editor.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isTextblock && node.textContent === text) at = pos + 1 + node.content.size;
  });
  if (at < 0) throw new Error(`no textblock reading "${text}"`);
  caretAt(e, at);
}

/** The text before the caret in its textblock, and the text after it. */
function caret(e: EditorInstance): [string, string] {
  const { $from } = e.editor.state.selection;
  const text = $from.parent.textContent;
  return [text.slice(0, $from.parentOffset), text.slice($from.parentOffset)];
}

function play(e: EditorInstance, steps: readonly Step[]): void {
  for (const step of steps) {
    if (typeof step !== 'string') {
      if ('end' in step) caretAtEndOf(e, step.end);
      else if ('start' in step) {
        caretAtEndOf(e, step.start);
        caretAt(e, e.editor.state.selection.$from.start());
      } else press(e, step.key);
      continue;
    }
    for (const character of step) {
      const { view } = e.editor;
      const { from, to } = e.editor.state.selection;
      const handled = view.someProp('handleTextInput', (handler) =>
        handler(view, from, to, character, () => e.editor.state.tr),
      );
      if (!handled) view.dispatch(e.editor.state.tr.insertText(character, from, to));
    }
  }
}

/** The document in one line. A list with a blank line between its items wears `~`. */
function outline(node: ProseMirrorNode): string {
  const parts: string[] = [];
  node.forEach((child) => {
    parts.push(outline(child));
  });
  const list = (name: string) =>
    `${name}${node.attrs.marker ?? ''}${node.attrs.loose ? '~' : ''}(${parts.join(', ')})`;
  switch (node.type.name) {
    case 'doc':
    case 'listItem':
      return parts.join(' ');
    case 'taskItem':
      return `${node.attrs.checked ? '[x]' : '[ ]'} ${parts.join(' ')}`;
    case 'taskList':
      return list('task');
    case 'bulletList':
      return list('bullet');
    case 'orderedList':
      return `numbered(${parts.join(', ')})`;
    case 'blockquote':
      return `quote(${parts.join(' ')})`;
    default:
      return node.textContent;
  }
}

const shape = (e: EditorInstance) => outline(e.editor.state.doc);

interface Row {
  readonly name: string;
  /** The file opened first, an empty document where absent. */
  readonly file?: string;
  readonly keys: readonly Step[];
  readonly got: string;
  readonly saved: string;
  /** The text on each side of the caret, where the row reads it. */
  readonly caret?: readonly [before: string, after: string];
}

/** Play the row, then hold its file: it opens as what was got, and holds still. */
function check({ file, keys, got, saved, caret: at }: Row): void {
  const e = open(file);
  play(e, keys);
  e.editor.state.doc.check();
  expect(shape(e)).toBe(got);
  if (at) expect(caret(e)).toEqual(at);
  const written = e.getMarkdown();
  expect(written).toBe(saved);

  const again = open(written);
  expect(shape(again), 'what the saved file opens as').toBe(got);
  expect(again.getMarkdown(), 'a save with no edit').toBe(saved);
}

/** One test a row, titled in full: `it.each` cuts a long `$name` short. */
function rows(list: readonly Row[], prefix = ''): void {
  for (const row of list) it(`${prefix}${row.name}`, () => check(row));
}

describe('a marker, a space and a box on an empty line make a checklist', () => {
  for (const marker of ['-', '*', '+']) {
    for (const box of ['[ ]', '[x]']) {
      it(`${marker} ${box}`, () => {
        check({
          name: '',
          keys: [`${marker} ${box} a`],
          got: `task(${box} a)`,
          saved: `- ${box} a`,
        });
      });
    }
  }

  rows([
    {
      name: 'in a quote',
      keys: ['> - [ ] a'],
      got: 'quote(task([ ] a))',
      saved: '> - [ ] a',
    },
    {
      name: 'on the line after a paragraph',
      keys: ['p', ENTER, '- [ ] a'],
      got: 'p task([ ] a)',
      saved: 'p\n\n- [ ] a',
    },
    {
      name: 'on the line after a bullet list, with a hyphen',
      keys: ['- one', ENTER, ENTER, '- [ ] two'],
      got: 'bullet(one) task([ ] two)',
      saved: '- one\n- [ ] two',
    },
    {
      name: 'on the line after a bullet list, with an asterisk',
      keys: ['- one', ENTER, ENTER, '* [ ] two'],
      got: 'bullet(one) task([ ] two)',
      saved: '- one\n- [ ] two',
    },
    {
      name: 'at the start of an empty item of a bullet list, one level down',
      keys: ['- one', ENTER, '- [ ] two'],
      got: 'bullet(one, task([ ] two))',
      saved: '- one\n- - [ ] two',
    },
    {
      name: 'in the next item of a checklist, the checklist the box alone makes there',
      keys: ['[ ] one', ENTER, '- [ ] two'],
      got: 'task([ ] one, [ ] task([ ] two))',
      saved: '- [ ] one\n- [ ] - [ ] two',
    },
  ]);
});

describe('the three cases the owner decision changes, and the split of a list', () => {
  rows([
    {
      name: 'an empty item made by Enter becomes a checklist after the list',
      keys: ['- one', ENTER, '[ ] two'],
      got: 'bullet(one) task([ ] two)',
      saved: '- one\n- [ ] two',
    },
    {
      name: 'Ctrl+Shift+8 and then the box make a checklist',
      keys: [{ key: 'Ctrl+Shift+8' }, '[ ] a'],
      got: 'task([ ] a)',
      saved: '- [ ] a',
    },
    {
      name: 'an item indented by Tab becomes a checklist under the item above',
      keys: ['- one', ENTER, { key: 'Tab' }, '[ ] two'],
      got: 'bullet(one task([ ] two))',
      saved: '- one\n  - [ ] two',
    },
    {
      name: 'a list with items on both sides is split',
      file: '- one\n-\n- three',
      keys: [{ end: '' }, '[x] two'],
      got: 'bullet(one) task([x] two) bullet(three)',
      saved: '- one\n- [x] two\n- three',
    },
    {
      name: 'the first item leaves the rest of its list below',
      file: '-\n- two\n- three',
      keys: [{ end: '' }, '[ ] one'],
      got: 'task([ ] one) bullet(two, three)',
      saved: '- [ ] one\n- two\n- three',
    },
    {
      name: 'the lists on both sides keep the marker of the file, the checklist a hyphen',
      file: '* one\n* three',
      keys: [{ end: 'one' }, ENTER, '[ ] two'],
      got: 'bullet*(one) task([ ] two) bullet*(three)',
      saved: '* one\n- [ ] two\n* three',
    },
  ]);
});

describe('what must not change', () => {
  // The rows of table 3 of the step one where the item holds text: the box
  // typed at its start keeps nesting the checklist, as on `09f307c`.
  it.each([
    ['the only item', '- one', 'one', 'bullet(task([ ] one))', '- - [ ] one'],
    ['the second item', '- one\n- two', 'two', 'bullet(one, task([ ] two))', '- one\n- - [ ] two'],
    [
      'the middle item of three',
      '- one\n- two\n- three',
      'two',
      'bullet(one, task([ ] two), three)',
      '- one\n- - [ ] two\n- three',
    ],
  ])('an item that holds text: %s', (_name, file, text, got, saved) => {
    const e = open(file);
    caretAtEndOf(e, text);
    caretAt(e, e.editor.state.selection.$from.start());
    play(e, ['[ ] ']);
    expect(shape(e)).toBe(got);
    expect(e.getMarkdown()).toBe(saved);
    const again = open(saved);
    expect(shape(again)).toBe(got);
    expect(again.getMarkdown()).toBe(saved);
  });

  it('an item that holds a nested list under its empty line', () => {
    const e = open('- one\n- t\n  - sub');
    caretAtEndOf(e, 't');
    const { from } = e.editor.state.selection;
    e.editor.view.dispatch(e.editor.state.tr.delete(from - 1, from));
    play(e, ['[ ] x']);
    expect(shape(e)).toBe('bullet(one, task([ ] x) bullet(sub))');
  });

  rows([
    { name: 'the box alone', keys: ['[ ] a'], got: 'task([ ] a)', saved: '- [ ] a' },
    { name: 'the ticked box alone', keys: ['[x] a'], got: 'task([x] a)', saved: '- [x] a' },
    {
      name: 'the box in a quote',
      keys: ['> [ ] a'],
      got: 'quote(task([ ] a))',
      saved: '> - [ ] a',
    },
    {
      name: 'the box in a numbered list',
      keys: ['1. [ ] a'],
      got: 'numbered(task([ ] a))',
      saved: '1. - [ ] a',
    },
    {
      name: 'the box on the line after a bullet list',
      keys: ['- one', ENTER, ENTER, '[ ] two'],
      got: 'bullet(one) task([ ] two)',
      saved: '- one\n- [ ] two',
    },
  ]);
});

describe('beside a checklist written with a hyphen the two are one', () => {
  rows([
    {
      name: 'the line after a checklist',
      keys: ['[ ] one', ENTER, ENTER, '- [ ] two'],
      got: 'task([ ] one, [ ] two)',
      saved: '- [ ] one\n- [ ] two',
    },
    {
      name: 'the line after a loose checklist, whose spacing is kept',
      file: '- [ ] one\n\n- [ ] two',
      keys: [{ end: 'two' }, ENTER, ENTER, '- [ ] three'],
      got: 'task~([ ] one, [ ] two, [ ] three)',
      saved: '- [ ] one\n\n- [ ] two\n\n- [ ] three',
    },
    {
      name: 'the second item, then the line after it',
      keys: ['- one', ENTER, '[ ] two', ENTER, ENTER, '- [ ] three'],
      got: 'bullet(one) task([ ] two, [ ] three)',
      saved: '- one\n- [ ] two\n- [ ] three',
    },
    {
      name: 'two empty items, the upper one first',
      file: '- one\n-\n-\n- four',
      keys: [{ end: '' }, '[ ] two', { end: '' }, '[ ] three'],
      got: 'bullet(one) task([ ] two, [ ] three) bullet(four)',
      saved: '- one\n- [ ] two\n- [ ] three\n- four',
    },
    {
      name: 'an empty item over a checklist of the file',
      file: '- one\n-\n- [ ] three',
      keys: [{ end: '' }, '[ ] two'],
      got: 'bullet(one) task([ ] two, [ ] three)',
      saved: '- one\n- [ ] two\n- [ ] three',
    },
    {
      name: 'a checklist on each side',
      file: '- [ ] one\n-\n- [x] three',
      keys: [{ end: '' }, '[ ] two'],
      got: 'task([ ] one, [ ] two, [x] three)',
      saved: '- [ ] one\n- [ ] two\n- [x] three',
    },
  ]);

  it('two empty items, the lower one first', () => {
    const e = open('- one\n-\n-\n- four');
    const empty: number[] = [];
    e.editor.state.doc.descendants((node, pos) => {
      if (node.isTextblock && node.content.size === 0) empty.push(pos + 1);
    });
    caretAt(e, empty[1]);
    play(e, ['[ ] three', { end: '' }, '[ ] two']);
    const got = 'bullet(one) task([ ] two, [ ] three) bullet(four)';
    const saved = '- one\n- [ ] two\n- [ ] three\n- four';
    expect(shape(e)).toBe(got);
    expect(e.getMarkdown()).toBe(saved);
    const again = open(saved);
    expect(shape(again)).toBe(got);
    expect(again.getMarkdown()).toBe(saved);
  });

  // A file cannot spell a loose checklist directly under an empty bullet item
  // and keep both, so the list is made loose on the document.
  const looseAt = (e: EditorInstance, text: string) => {
    e.editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'taskList' && node.textContent === text)
        e.editor.view.dispatch(e.editor.state.tr.setNodeAttribute(pos, 'loose', true));
    });
  };

  it('a loose checklist below keeps its spacing', () => {
    const e = open('- one\n-\n- [ ] three\n- [ ] four');
    looseAt(e, 'threefour');
    play(e, [{ end: '' }, '[ ] two']);
    expect(shape(e)).toBe('bullet(one) task~([ ] two, [ ] three, [ ] four)');
  });

  it.each([
    ['above', 'one'],
    ['below', 'three'],
  ])('with one on each side and the one %s loose, the list is loose', (_side, text) => {
    const e = open('- [ ] one\n-\n- [x] three');
    looseAt(e, text);
    play(e, [{ end: '' }, '[ ] two']);
    expect(shape(e)).toBe('task~([ ] one, [ ] two, [x] three)');
  });
});

describe('a checklist written with another marker is left apart', () => {
  for (const marker of ['*', '+']) {
    rows(
      [
        {
          name: 'above',
          file: `${marker} [ ] one`,
          keys: [{ end: 'one' }, ENTER, ENTER, '- [ ] two'],
          got: `task${marker}([ ] one) task([ ] two)`,
          saved: `${marker} [ ] one\n\n- [ ] two`,
        },
        {
          name: 'below',
          file: `- one\n-\n\n${marker} [ ] three`,
          keys: [{ end: '' }, '[ ] two'],
          got: `bullet(one) task([ ] two) task${marker}([ ] three)`,
          saved: `- one\n- [ ] two\n\n${marker} [ ] three`,
        },
      ],
      `${marker}, `,
    );
  }
});

describe('the part under the box does not take the place of the list (#819)', () => {
  rows([
    {
      name: 'one blank line above a list in a task item',
      file: '- [ ] p\n\n  - a\n  - b',
      keys: [{ end: 'a' }, ENTER, '[ ] x'],
      got: 'task([ ] p bullet(a) task([ ] x) bullet(b))',
      saved: '- [ ] p\n\n  - a\n  - [ ] x\n  - b',
    },
    {
      name: 'two blank lines above it',
      file: '- [ ] p\n\n\n  - a\n  - b',
      keys: [{ end: 'a' }, ENTER, '[ ] x'],
      got: 'task([ ] p bullet(a) task([ ] x) bullet(b))',
      saved: '- [ ] p\n\n\n  - a\n  - [ ] x\n  - b',
    },
    {
      name: 'the task item in a quote',
      file: '> - [ ] p\n>\n>   - a\n>   - b',
      keys: [{ end: 'a' }, ENTER, '[ ] x'],
      got: 'quote(task([ ] p bullet(a) task([ ] x) bullet(b)))',
      saved: '> - [ ] p\n>\n>   - a\n>   - [ ] x\n>   - b',
    },
    {
      name: 'a mixed list, whose first run carries the place',
      file: '- [ ] p\n\n  - a\n  - b\n  - [ ] c',
      keys: [{ end: 'a' }, ENTER, '[ ] x'],
      got: 'task([ ] p bullet(a) task([ ] x) bullet(b) task([ ] c))',
      saved: '- [ ] p\n\n  - a\n  - [ ] x\n  - b\n  - [ ] c',
    },
    {
      name: 'a list written with an asterisk',
      file: '- [ ] p\n\n  * a\n  * b',
      keys: [{ end: 'a' }, ENTER, '[ ] x'],
      got: 'task([ ] p bullet*(a) task([ ] x) bullet*(b))',
      saved: '- [ ] p\n\n  * a\n  - [ ] x\n  * b',
    },
    {
      name: 'a box in the first item, where the place is dropped',
      file: '- [ ] p\n\n  -\n  - b',
      keys: [{ end: '' }, '[ ] x'],
      got: 'task([ ] p task([ ] x) bullet(b))',
      saved: '- [ ] p\n  - [ ] x\n  - b',
    },
    {
      name: 'as before: a box in the last item, with no part under it',
      file: '- [ ] p\n\n  - a',
      keys: [{ end: 'a' }, ENTER, '[ ] x'],
      got: 'task([ ] p bullet(a) task([ ] x))',
      saved: '- [ ] p\n\n  - a\n  - [ ] x',
    },
  ]);

  /** The place of each bullet list, from the top. */
  const places = (e: EditorInstance) => {
    const found: unknown[] = [];
    e.editor.state.doc.descendants((node) => {
      if (node.type.name === 'bulletList') found.push(node.attrs.adjacent);
    });
    return found;
  };

  // Outside a task item the saved text does not show the place of the part
  // under the box, so it is read in the document.
  it.each([
    ['directly under a paragraph', 'Text:\n- a\n- b', true],
    ['two blank lines under a paragraph', 'Text\n\n\n- a\n- b', 2],
    ['one blank line under the text of a task item', '- [ ] p\n\n  - a\n  - b', 1],
  ])('the part above the box alone keeps it: %s', (_name, file, place) => {
    const e = open(file);
    expect(places(e)).toEqual([place]);
    play(e, [{ end: 'a' }, ENTER, '[ ] x']);
    expect(places(e)).toEqual([place, false]);
  });

  it.each([
    ['one Backspace', (e: EditorInstance) => press(e, 'Backspace'), '[ ] '],
    ['one undo', (e: EditorInstance) => e.editor.commands.undo(), ''],
  ])('%s gives the list back with its place', (_name, takeBack, text) => {
    const e = open('- [ ] p\n\n  - a\n  -\n  - b');
    play(e, [{ end: '' }, '[ ] ']);
    expect(shape(e)).toBe('task([ ] p bullet(a) task([ ] ) bullet(b))');
    takeBack(e);
    expect(shape(e)).toBe(`task([ ] p bullet(a, ${text}, b))`);
    expect(places(e)).toEqual([1]);
  });
});

describe('taking the rule back', () => {
  const CASES: ReadonlyArray<
    readonly [name: string, file: string, keys: readonly Step[], ruled: string, back: string]
  > = [
    ['on an empty line', '', ['- [ ] '], 'task([ ] )', 'bullet([ ] )'],
    [
      'the last item',
      '- one',
      [{ end: 'one' }, ENTER, '[ ] '],
      'bullet(one) task([ ] )',
      'bullet(one, [ ] )',
    ],
    [
      'the first item',
      '-\n- two',
      [{ end: '' }, '[ ] '],
      'task([ ] ) bullet(two)',
      'bullet([ ] , two)',
    ],
    [
      'a list split in two',
      '- one\n-\n- three',
      [{ end: '' }, '[ ] '],
      'bullet(one) task([ ] ) bullet(three)',
      'bullet(one, [ ] , three)',
    ],
    [
      'joined to the checklist below',
      '- one\n-\n- [ ] three',
      [{ end: '' }, '[ ] '],
      'bullet(one) task([ ] , [ ] three)',
      'bullet(one, [ ] ) task([ ] three)',
    ],
    [
      'joined to the checklist above',
      '- [ ] one\n-',
      [{ end: '' }, '[ ] '],
      'task([ ] one, [ ] )',
      'task([ ] one) bullet([ ] )',
    ],
    [
      'joined on both sides',
      '- [ ] one\n-\n- [ ] three',
      [{ end: '' }, '[ ] '],
      'task([ ] one, [ ] , [ ] three)',
      'task([ ] one) bullet([ ] ) task([ ] three)',
    ],
  ];

  it.each(CASES)(
    'one Backspace gives back the box as typed, the caret after it: %s',
    (_name, file, keys, ruled, back) => {
      const e = open(file);
      play(e, keys);
      expect(shape(e)).toBe(ruled);
      expect(caret(e)).toEqual(['', '']);
      expect(e.editor.state.selection.$from.node(-1).type.name).toBe('taskItem');

      press(e, 'Backspace');
      e.editor.state.doc.check();
      expect(shape(e)).toBe(back);
      expect(caret(e)).toEqual(['[ ] ', '']);
      expect(e.editor.state.selection.$from.node(-1).type.name).toBe('listItem');
    },
  );

  it('one undo takes the typed box back, in one list again', () => {
    const e = open('- one\n-\n- three');
    play(e, [{ end: '' }, '[ ] ']);
    expect(shape(e)).toBe('bullet(one) task([ ] ) bullet(three)');
    e.editor.commands.undo();
    expect(shape(e)).toBe('bullet(one, , three)');
    expect(caret(e)).toEqual(['', '']);
    expect(e.editor.state.selection.$from.index(-2)).toBe(1);
  });
});

describe('a box ticked with a capital X is ticked, as with a lower case x (#816)', () => {
  for (const x of ['X', 'x']) {
    rows(
      ['', '- ', '* ', '+ '].map((marker) => ({
        name: marker === '' ? 'alone' : `after ${marker.trim()}`,
        keys: [`${marker}[${x}] a`],
        got: 'task([x] a)',
        saved: '- [x] a',
        caret: ['a', ''] as const,
      })),
      `[${x}], `,
    );
  }

  rows([
    {
      name: 'the only item, which holds text',
      file: '- one',
      keys: [{ start: 'one' }, '[X] '],
      got: 'bullet(task([x] one))',
      saved: '- - [x] one',
      caret: ['', 'one'],
    },
    {
      name: 'the second item, which holds text',
      file: '- one\n- two',
      keys: [{ start: 'two' }, '[X] '],
      got: 'bullet(one, task([x] two))',
      saved: '- one\n- - [x] two',
      caret: ['', 'two'],
    },
    {
      name: 'the middle item of three, which holds text',
      file: '- one\n- two\n- three',
      keys: [{ start: 'two' }, '[X] '],
      got: 'bullet(one, task([x] two), three)',
      saved: '- one\n- - [x] two\n- three',
      caret: ['', 'two'],
    },
    {
      name: 'an empty item made by Enter',
      keys: ['- one', ENTER, '[X] two'],
      got: 'bullet(one) task([x] two)',
      saved: '- one\n- [x] two',
      caret: ['two', ''],
    },
    {
      name: 'between two task runs of a list written with an asterisk, left apart',
      file: '* [ ] one\n* mid\n* [ ] three',
      keys: [{ end: 'mid' }, ENTER, '[X] new'],
      got: 'task*([ ] one) bullet*(mid) task([x] new) task*([ ] three)',
      saved: '* [ ] one\n* mid\n- [x] new\n\n* [ ] three',
      caret: ['new', ''],
    },
    {
      name: 'between two task runs of a list written with a plus sign, left apart',
      file: '+ [ ] one\n+ mid\n+ [ ] three',
      keys: [{ end: 'mid' }, ENTER, '[X] new'],
      got: 'task+([ ] one) bullet+(mid) task([x] new) task+([ ] three)',
      saved: '+ [ ] one\n+ mid\n- [x] new\n\n+ [ ] three',
      caret: ['new', ''],
    },
    {
      name: 'between two task runs of a list written with a hyphen, joined below',
      file: '- [ ] one\n- mid\n- [ ] three',
      keys: [{ end: 'mid' }, ENTER, '[X] new'],
      got: 'task([ ] one) bullet(mid) task([x] new, [ ] three)',
      saved: '- [ ] one\n- mid\n- [x] new\n- [ ] three',
      caret: ['new', ''],
    },
    {
      name: 'between two plain items of a list written with an asterisk',
      file: '* one\n* three',
      keys: [{ end: 'one' }, ENTER, '[X] new'],
      got: 'bullet*(one) task([x] new) bullet*(three)',
      saved: '* one\n- [x] new\n* three',
      caret: ['new', ''],
    },
    {
      name: 'the line after a checklist written with a hyphen, joined above',
      keys: ['[ ] one', ENTER, ENTER, '- [X] two'],
      got: 'task([ ] one, [x] two)',
      saved: '- [ ] one\n- [x] two',
      caret: ['two', ''],
    },
    {
      name: 'in a quote',
      keys: ['> [X] a'],
      got: 'quote(task([x] a))',
      saved: '> - [x] a',
      caret: ['a', ''],
    },
    {
      name: 'in a numbered list, as the lower case x there',
      keys: ['1. [X] a'],
      got: 'numbered(task([x] a))',
      saved: '1. - [x] a',
      caret: ['a', ''],
    },
  ]);

  it.each([
    ['alone', '[X] ', '[X] '],
    ['after a hyphen', '- [X] ', 'bullet([X] )'],
  ])('%s, one Backspace gives back the capital as typed', (_name, keys, back) => {
    const e = open();
    play(e, [keys]);
    expect(shape(e)).toBe('task([x] )');
    press(e, 'Backspace');
    e.editor.state.doc.check();
    expect(shape(e)).toBe(back);
    expect(caret(e)).toEqual(['[X] ', '']);
  });

  it.each([
    ['alone', '[X] ', ''],
    ['after a hyphen', '- [X] ', 'bullet()'],
  ])('%s, one undo takes the typed box back', (_name, keys, back) => {
    const e = open();
    play(e, [keys]);
    expect(shape(e)).toBe('task([x] )');
    e.editor.commands.undo();
    expect(shape(e)).toBe(back);
    expect(caret(e)).toEqual(['', '']);
  });

  // What such a file is saved as is held by four rows in `roundtrip.test.ts`.
  it.each([
    ['in a bullet list it opens ticked', '- [X] a', 'task([x] a)'],
    ['in a numbered list it opens as text, in lower case', '1. [X] a', 'numbered([x] a)'],
  ])('a file that holds the capital: %s', (_name, file, opened) => {
    expect(shape(open(file))).toBe(opened);
  });
});
