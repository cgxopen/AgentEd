/**
 * What a person does to the application `started-app.ts` started, and what
 * that person sees (#907). Each gesture ends when what it set going has ended.
 */
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { type StartedApp, settle } from './started-app';

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`the page has no #${id}`);
  return found as T;
}

/** Whether nothing on the way up to the page hides it. Layout is not asked: there is none here. */
export function isShown(element: Element | null): boolean {
  if (element === null) return false;
  return element.closest('[hidden], .hidden, [style*="display: none"]') === null;
}

/** An entry of the menu, reached as a person reaches it: the button, the section, the entry. */
export async function choose(id: string): Promise<void> {
  const entry = await openTo(id);
  if (entry.disabled) throw new Error(`#${id} is greyed`);
  entry.click();
  await settle();
}

/** The menu open at the section that holds the entry. */
export async function openTo(id: string): Promise<HTMLButtonElement> {
  if (!isShown(byId('menu-dropdown'))) byId('menu-toggle').click();
  const entry = byId<HTMLButtonElement>(id);
  const panel = entry.closest<HTMLElement>('.menu-panel');
  if (panel?.hidden) {
    document.querySelector<HTMLElement>(`.menu-section[aria-controls="${panel.id}"]`)?.click();
  }
  await settle(1);
  return entry;
}

/** `Ctrl+S`, `Ctrl+Shift+K`, `F3`: the key pressed where the focus is. Answers the event. */
export async function press(chord: string): Promise<KeyboardEvent> {
  const parts = chord.split('+');
  const key = parts.pop() as string;
  const shift = parts.includes('Shift');
  const letter = key.length === 1;
  const event = new KeyboardEvent('keydown', {
    key: letter && !shift ? key.toLowerCase() : key,
    code: letter ? `Key${key.toUpperCase()}` : key,
    ctrlKey: parts.includes('Ctrl'),
    metaKey: parts.includes('Cmd'),
    shiftKey: shift,
    bubbles: true,
    cancelable: true,
  });
  (document.activeElement ?? document.body).dispatchEvent(event);
  await settle();
  return event;
}

export async function click(target: Element | null, init: MouseEventInit = {}): Promise<Event> {
  if (target === null) throw new Error('there is nothing to click');
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  await settle();
  return event;
}

/** Letters typed where the caret is. */
export function type(app: StartedApp, text: string): void {
  const { view } = app.editor;
  view.dispatch(view.state.tr.insertText(text));
}

/** The caret put at the end of the document. */
export function caretAtEnd(app: StartedApp): void {
  const { view } = app.editor;
  view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
}

/** The first `words` of the document selected, as a drag of the pointer leaves them. */
export function select(app: StartedApp, words: string): void {
  const { view } = app.editor;
  let at = -1;
  view.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text?.includes(words)) at = pos + node.text.indexOf(words);
  });
  if (at < 0) throw new Error(`the editor does not hold: ${words}`);
  view.focus();
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, at, at + words.length)),
  );
}

/** The first image of the document selected, as a click on it leaves it. */
export function selectImage(app: StartedApp): void {
  const { view } = app.editor;
  let at = -1;
  view.state.doc.descendants((node, pos) => {
    if (at < 0 && node.type.name === 'image') at = pos;
  });
  if (at < 0) throw new Error('the editor holds no image');
  view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, at)));
}

/** The text the editor shows. */
export function shownText(): string {
  return document.querySelector('.ProseMirror')?.textContent ?? '';
}

/** The question or the notice on screen: its title and its words, or `null` where there is none. */
export function question(): { title: string; words: string } | null {
  const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
  if (dialog === null) return null;
  return {
    title: dialog.querySelector('.dialog-title')?.textContent ?? '',
    words: dialog.querySelector('.dialog-message')?.textContent ?? '',
  };
}

/** Press the button of the question on screen that carries this word. */
export async function answer(label: string): Promise<void> {
  const buttons = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="dialog"][aria-modal="true"] button'),
  ];
  const button = buttons.find((b) => b.textContent === label);
  if (button === undefined) throw new Error(`no question on screen offers ${label}`);
  button.click();
  await settle();
}

/** The short notices on screen. */
export function toasts(): string {
  return [...document.querySelectorAll('[class*="toast"]')].map((t) => t.textContent).join(' | ');
}
