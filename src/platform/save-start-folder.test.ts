/**
 * #886 - where a Save dialog opens when the document has no folder. In an
 * AppImage the current folder is inside the mounted image, so the process is
 * asked for the folder the person started it in; `start_folder.rs` holds the
 * rows of that answer. **Where the dialog then opens is not observable
 * here**: these rows hold what it is handed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { invoke, save } = vi.hoisted(() => ({ invoke: vi.fn(), save: vi.fn(async () => null) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({}) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save }));
vi.mock('@tauri-apps/plugin-shell', () => ({ open: vi.fn() }));
vi.mock('@tauri-apps/plugin-fs', () => ({}));

import { TauriIO } from './tauri';

async function handed(proposed?: string): Promise<unknown> {
  await new TauriIO().pickSavePath('Markdown', ['md'], proposed);
  expect(save).toHaveBeenCalledTimes(1);
  return (save.mock.calls as unknown as Array<[{ defaultPath?: string }]>)[0][0].defaultPath;
}

beforeEach(() => {
  vi.clearAllMocks();
  invoke.mockReset();
});

describe('the folder a Save dialog opens on (#886)', () => {
  it('is the one an AppImage was started in, with the proposed name in it', async () => {
    invoke.mockResolvedValue('/home/a/docs');
    expect(await handed()).toBe('/home/a/docs');
    expect(invoke).toHaveBeenCalledWith('save_start_folder');
    save.mockClear();
    expect(await handed('Untitled.pdf')).toBe('/home/a/docs/Untitled.pdf');
  });

  it('is left to the dialog in every other build', async () => {
    invoke.mockResolvedValue(null);
    expect(await handed()).toBeUndefined();
    save.mockClear();
    expect(await handed('Untitled.pdf')).toBe('Untitled.pdf');
  });

  it('is the folder of the document where the proposal has one, with nothing asked', async () => {
    expect(await handed('/work/notes.pdf')).toBe('/work/notes.pdf');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('a question that fails still opens the dialog', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    invoke.mockRejectedValue(new Error('no command'));
    expect(await handed()).toBeUndefined();
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });
});
