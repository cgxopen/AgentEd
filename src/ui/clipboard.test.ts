import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { systemClipboard } from '../test-support/system-clipboard';
import { copyText, copyTextMadeBy } from './clipboard';

const originalClipboard = navigator.clipboard;

function stubClipboard(writeText: (text: string) => Promise<void>): void {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  Object.defineProperty(navigator, 'clipboard', {
    value: originalClipboard,
    configurable: true,
  });
  vi.restoreAllMocks();
});

describe('copyText', () => {
  it('writes the text and reports success', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);

    await expect(copyText('AgentEd 0.2.0 (a1b2c3d)')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('AgentEd 0.2.0 (a1b2c3d)');
  });

  it('reports failure instead of throwing when the write is refused', async () => {
    stubClipboard(() => Promise.reject(new Error('denied')));
    await expect(copyText('anything')).resolves.toBe(false);
  });

  it('survives a platform with no clipboard API at all', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    await expect(copyText('anything')).resolves.toBe(false);
  });

  it('does not put an empty string on the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);

    await expect(copyText('')).resolves.toBe(false);
    expect(writeText).not.toHaveBeenCalled();
  });
});

describe('copyTextMadeBy (#910)', () => {
  let clipboard: ReturnType<typeof systemClipboard>;
  beforeEach(() => {
    clipboard = systemClipboard();
  });
  afterEach(() => clipboard.remove());

  it('asks for the clipboard before the text is made, and writes plain text alone', async () => {
    const order: string[] = [];
    const write = navigator.clipboard.write.bind(navigator.clipboard);
    navigator.clipboard.write = (items) => {
      order.push('asked');
      return write(items);
    };
    const copied = copyTextMadeBy(() => {
      order.push('made');
      return '# A';
    });
    await expect(copied).resolves.toBe(true);
    expect(order).toEqual(['asked', 'made']);
    expect(clipboard.held()).toEqual({ 'text/plain': '# A' });
  });

  it.each([
    ['the write is refused', () => 'text', true],
    ['there is nothing to copy', () => '', false],
    [
      'the text cannot be made',
      () => {
        throw new Error('no');
      },
      false,
    ],
  ])('answers false and leaves the clipboard when %s', async (_name, make, refused) => {
    if (refused) clipboard.refuse();
    await expect(copyTextMadeBy(make)).resolves.toBe(false);
    expect(clipboard.held()).toEqual({ 'text/plain': 'as it was' });
  });
});
