/**
 * A clipboard of the system for a test (#910): what a copy left on it, by
 * flavour. happy-dom has neither `document.execCommand` nor a copy event that
 * reaches a clipboard, so both are played here the way a browser plays them:
 * the copy command raises the copy event at the focused element, and what its
 * handler sets is what the clipboard holds. That a menu click may run the
 * command in each web view is not held by a test over this; it was measured
 * on #910.
 */
import { vi } from 'vitest';

export interface SystemClipboard {
  /** What the clipboard holds, by media type. */
  held(): Record<string, string>;
  /** Refuse every write from here on. */
  refuse(): void;
}

/** Raise the copy event a browser raises for Ctrl+C or its copy command. */
export function raiseCopy(): Record<string, string> | null {
  const data: Record<string, string> = {};
  const event = new Event('copy', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: {
      clearData: () => {
        for (const type of Object.keys(data)) delete data[type];
      },
      setData: (type: string, text: string) => {
        data[type] = text;
      },
      getData: (type: string) => data[type] ?? '',
    },
  });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event.defaultPrevented ? data : null;
}

/** Put the clipboard in place; `vi.unstubAllGlobals` and the returned `remove` take it away. */
export function systemClipboard(): SystemClipboard & { remove(): void } {
  let held: Record<string, string> = { 'text/plain': 'as it was' };
  let refused = false;
  vi.stubGlobal(
    'ClipboardItem',
    class {
      readonly flavours: Record<string, Promise<Blob>>;
      constructor(flavours: Record<string, Promise<Blob>>) {
        this.flavours = flavours;
      }
    },
  );
  const own = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      write: async ([item]: [{ flavours: Record<string, Promise<Blob>> }]) => {
        if (refused) throw new Error('denied');
        const next: Record<string, string> = {};
        for (const [type, blob] of Object.entries(item.flavours))
          next[type] = await (await blob).text();
        held = next;
      },
    },
  });
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: (command: string) => {
      const copied = command === 'copy' && !refused ? raiseCopy() : null;
      if (copied !== null) held = copied;
      return copied !== null;
    },
  });
  return {
    held: () => held,
    refuse: () => {
      refused = true;
    },
    remove: () => {
      vi.unstubAllGlobals();
      if (own) Object.defineProperty(navigator, 'clipboard', own);
      else Reflect.deleteProperty(navigator, 'clipboard');
      Reflect.deleteProperty(document, 'execCommand');
    },
  };
}
