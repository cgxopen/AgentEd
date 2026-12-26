import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type KeyboardHandlers, setupKeyboard } from './keyboard';

let handlers: KeyboardHandlers;

function press(init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  document.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  handlers = {
    onSave: vi.fn(),
    onOpen: vi.fn(),
    onLink: vi.fn(),
    onCodeBlock: vi.fn(),
    onToggleSidebar: vi.fn(),
    onPrint: vi.fn(),
    onCopyAsMarkdown: vi.fn(),
  };
  setupKeyboard(handlers);
});

describe('Ctrl+P prints (#725)', () => {
  it('fires on Ctrl+P and claims the key, so WebView2 does not open its own dialog too', () => {
    const event = press({ key: 'p', code: 'KeyP', ctrlKey: true });
    expect(handlers.onPrint).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('fires on a layout that reports another character for the P key', () => {
    press({ key: 'п', code: 'KeyP', ctrlKey: true });
    expect(handlers.onPrint).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Ctrl+Shift+P', { key: 'P', code: 'KeyP', ctrlKey: true, shiftKey: true }],
    ['Ctrl+Alt+P', { key: 'p', code: 'KeyP', ctrlKey: true, altKey: true }],
    ['P alone', { key: 'p', code: 'KeyP' }],
  ])('leaves %s alone', (_name, init) => {
    const event = press(init);
    expect(handlers.onPrint).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});

describe('Ctrl+Shift+C copies as Markdown (#910)', () => {
  const chord = { key: 'C', code: 'KeyC', ctrlKey: true, shiftKey: true };

  it.each([
    ['Ctrl+Shift+C', chord],
    ['Caps Lock on, which gives the lowercase letter', { ...chord, key: 'c' }],
    ['Cmd+Shift+C', { ...chord, ctrlKey: false, metaKey: true }],
    ['a layout where C is elsewhere', { ...chord, code: 'KeyI' }],
    ['a Cyrillic layout', { ...chord, key: '\u0421' }],
  ])('fires on %s, and claims the key', (_name, init) => {
    const event = press(init);
    expect(handlers.onCopyAsMarkdown).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it.each([
    ['Ctrl+Alt+Shift+C, as AltGr arrives on Windows', { ...chord, altKey: true }],
    ['Ctrl+C', { ...chord, key: 'c', shiftKey: false }],
    ['Shift+C', { ...chord, ctrlKey: false }],
    ['Ctrl+Shift+V of the Turkish F layout, at the place of C', { ...chord, key: 'V' }],
  ])('leaves %s alone', (_name, init) => {
    const event = press(init);
    expect(handlers.onCopyAsMarkdown).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});

describe('Ctrl+K opens the link dialog', () => {
  it('fires on Ctrl+K', () => {
    const event = press({ key: 'k', code: 'KeyK', ctrlKey: true });

    expect(handlers.onLink).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('fires on Cmd+K', () => {
    press({ key: 'k', code: 'KeyK', metaKey: true });
    expect(handlers.onLink).toHaveBeenCalledTimes(1);
  });

  it('fires on a layout that reports another character for the K key', () => {
    press({ key: 'ĸ', code: 'KeyK', ctrlKey: true });
    expect(handlers.onLink).toHaveBeenCalledTimes(1);
  });

  it('Ctrl+Shift+K makes a code block rather than falling through to nowhere', () => {
    // Asserted at the binding rather than in a comment (#204). This used to
    // assert the opposite — that the handler returned and left the event
    // unclaimed — with a comment beside the return saying the code block took
    // it. Nothing did: the README promised the shortcut, the one handler that
    // saw it declined, and it reached no one.
    const event = press({ key: 'K', code: 'KeyK', ctrlKey: true, shiftKey: true });

    expect(handlers.onCodeBlock).toHaveBeenCalledTimes(1);
    expect(handlers.onLink).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
  });

  it('takes Ctrl+Shift+K on a layout that reports another character for K', () => {
    press({ key: 'ĸ', code: 'KeyK', ctrlKey: true, shiftKey: true });
    expect(handlers.onCodeBlock).toHaveBeenCalledTimes(1);
  });

  it('leaves Ctrl+K to the link dialog, which is the neighbour being changed', () => {
    // The early return that used to decline Shift is gone, so both sides of
    // the branch it guarded are pinned: with Shift the block, without it the
    // link, and neither reaching the other.
    press({ key: 'k', code: 'KeyK', ctrlKey: true });

    expect(handlers.onLink).toHaveBeenCalledTimes(1);
    expect(handlers.onCodeBlock).not.toHaveBeenCalled();
  });

  it('claims neither on Shift+K with no Ctrl', () => {
    press({ key: 'K', code: 'KeyK', shiftKey: true });

    expect(handlers.onCodeBlock).not.toHaveBeenCalled();
    expect(handlers.onLink).not.toHaveBeenCalled();
  });

  it('ignores K with no modifier', () => {
    press({ key: 'k', code: 'KeyK' });
    expect(handlers.onLink).not.toHaveBeenCalled();
  });
});

describe('Ctrl+Shift+E opens the files panel, or closes it (#347)', () => {
  it('fires on the uppercase key a real keyboard reports with Shift held', () => {
    // This is the spelling a browser actually delivers: with Shift down,
    // `e.key` is the capital. A branch matching only the lowercase one is what
    // left Ctrl+Shift+V bound to nothing (#32), and what still leaves Save As
    // unreachable from the keyboard today.
    const event = press({ key: 'E', code: 'KeyE', ctrlKey: true, shiftKey: true });

    expect(handlers.onToggleSidebar).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('fires on Cmd+Shift+E', () => {
    press({ key: 'E', code: 'KeyE', metaKey: true, shiftKey: true });
    expect(handlers.onToggleSidebar).toHaveBeenCalledTimes(1);
  });

  it('fires on a layout that reports another character for the E key', () => {
    press({ key: 'Ə', code: 'KeyE', ctrlKey: true, shiftKey: true });
    expect(handlers.onToggleSidebar).toHaveBeenCalledTimes(1);
  });

  it('leaves Ctrl+E to the editor, which owns inline code', () => {
    // Without Shift this chord belongs to the `code` mark in the editor keymap,
    // and nothing here may take it: the handler below must not run, and the
    // event must reach the editor unclaimed.
    const event = press({ key: 'e', code: 'KeyE', ctrlKey: true });

    expect(handlers.onToggleSidebar).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('ignores Shift+E with no Ctrl, which is how a capital E is typed', () => {
    press({ key: 'E', code: 'KeyE', shiftKey: true });
    expect(handlers.onToggleSidebar).not.toHaveBeenCalled();
  });

  it('claims none of its neighbours', () => {
    press({ key: 'E', code: 'KeyE', ctrlKey: true, shiftKey: true });

    expect(handlers.onSave).not.toHaveBeenCalled();
    expect(handlers.onOpen).not.toHaveBeenCalled();
    expect(handlers.onLink).not.toHaveBeenCalled();
    expect(handlers.onCodeBlock).not.toHaveBeenCalled();
  });
});

describe('the shortcuts that were already there', () => {
  it('still saves on Ctrl+S', () => {
    press({ key: 's', ctrlKey: true });
    expect(handlers.onSave).toHaveBeenCalledTimes(1);
    expect(handlers.onLink).not.toHaveBeenCalled();
  });

  // Save As has no chord (owner decision of 2026-09-18), and Shift with the
  // save chord is the editor's strikethrough (#558). Both spellings are
  // pressed: Windows sends the uppercase key with Shift, and macOS sends
  // Command+Shift+S lowercase, measured on a runner, which is the one that
  // used to open Save As.
  it.each([
    ['Ctrl+Shift+S as Windows sends it', { key: 'S', ctrlKey: true, shiftKey: true }],
    ['Command+Shift+S as macOS sends it', { key: 's', metaKey: true, shiftKey: true }],
  ])('%s does not save and is left to the editor', (_name, init) => {
    const event = press(init);
    expect(handlers.onSave).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('saves on Command+S', () => {
    press({ key: 's', metaKey: true });
    expect(handlers.onSave).toHaveBeenCalledTimes(1);
  });

  it('still opens on Ctrl+O', () => {
    press({ key: 'o', ctrlKey: true });
    expect(handlers.onOpen).toHaveBeenCalledTimes(1);
  });
});

describe('a chord with Alt is not the link chord (#558)', () => {
  it.each([
    ['Ctrl+Alt+K', { key: 'k', code: 'KeyK', ctrlKey: true, altKey: true }],
    ['Command+Option+K as macOS sends it', { key: '˚', code: 'KeyK', metaKey: true, altKey: true }],
  ])('%s opens no link dialog', (_name, init) => {
    const event = press(init);
    expect(handlers.onLink).not.toHaveBeenCalled();
    expect(handlers.onCodeBlock).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});
