import { afterEach, describe, expect, it, vi } from 'vitest';
import { readBuildInfo } from '../app/build-info';
import {
  NOTICES_FAILED_MESSAGE,
  NOTICES_LABEL,
  NOTICES_MISSING_MESSAGE,
  showAboutDialog,
} from './about-dialog';
import { copyText } from './clipboard';
import { showToast } from './toast';

vi.mock('./clipboard', () => ({ copyText: vi.fn().mockResolvedValue(true) }));
vi.mock('./toast', () => ({ showToast: vi.fn() }));

const copyTextMock = vi.mocked(copyText);
const showToastMock = vi.mocked(showToast);

const CI_BUILD = readBuildInfo('0.2.0', 'a1b2c3d');
const LOCAL_BUILD = readBuildInfo('0.2.0', 'dev');

function dialog(): HTMLElement {
  const el = document.querySelector<HTMLElement>('.dialog-overlay');
  if (!el) throw new Error('the About dialog is not open');
  return el;
}

function button(label: string): HTMLButtonElement {
  const match = Array.from(dialog().querySelectorAll('button')).find(
    (b) => b.textContent === label,
  );
  if (!match) throw new Error(`no "${label}" button in the dialog`);
  return match;
}

afterEach(() => {
  document.querySelector('.dialog-overlay')?.remove();
  document.body.innerHTML = '';
  vi.clearAllMocks();
  copyTextMock.mockResolvedValue(true);
});

describe('showAboutDialog', () => {
  it('shows the version and the build commit', async () => {
    const pending = showAboutDialog(CI_BUILD);
    expect(dialog().textContent).toContain('0.2.0');
    expect(dialog().textContent).toContain('a1b2c3d');
    button('Close').click();
    await pending;
  });

  it('says a local build has no commit rather than showing a wrong one', async () => {
    const pending = showAboutDialog(LOCAL_BUILD);
    const text = dialog().textContent ?? '';
    expect(text).toContain('local development build');
    expect(text).not.toMatch(/Build [0-9a-f]{7}/);
    button('Close').click();
    await pending;
  });

  it('copies a one-line summary fit for a bug report', async () => {
    const pending = showAboutDialog(CI_BUILD);
    button('Copy').click();
    await pending;

    expect(copyTextMock).toHaveBeenCalledWith('AgentEd 0.2.0 (a1b2c3d)');
    expect(showToastMock).toHaveBeenCalledWith('Copied: AgentEd 0.2.0 (a1b2c3d)', 'info');
  });

  it('copies nothing when the dialog is just closed', async () => {
    const pending = showAboutDialog(CI_BUILD);
    button('Close').click();
    await pending;

    expect(copyTextMock).not.toHaveBeenCalled();
    expect(showToastMock).not.toHaveBeenCalled();
  });

  it('still tells the user the build when the clipboard refuses', async () => {
    copyTextMock.mockResolvedValue(false);
    const pending = showAboutDialog(CI_BUILD);
    button('Copy').click();
    await pending;

    const [message, kind] = showToastMock.mock.calls[0];
    expect(message).toContain('AgentEd 0.2.0 (a1b2c3d)');
    expect(kind).toBe('warn');
  });

  it('offers the notices on a build that installs them, and says nothing of a folder (#549)', async () => {
    const pending = showAboutDialog(CI_BUILD, 'THIRD-PARTY-NOTICES.txt');
    expect(button(NOTICES_LABEL)).toBeTruthy();
    expect(dialog().textContent).toContain('includes software by others');
    expect(dialog().textContent).not.toContain('install folder');
    button('Close').click();
    await pending;
  });

  it('offers no notices on a build that has none, such as the web build', async () => {
    const pending = showAboutDialog(CI_BUILD, null);
    expect(() => button(NOTICES_LABEL)).toThrow();
    expect(dialog().textContent).not.toContain('includes software by others');
    button('Close').click();
    await pending;
  });

  // The licence line of #716, in the words of the owner. Written out here rather
  // than imported, so that a change of wording in the dialog turns these red.
  const LICENCE = 'Free and open source, under the MIT License.';
  // The line break after the first sentence is part of it (#815).
  const TAGLINE =
    'Visual Markdown editor for the generative AI era.\nPlain files, offline, no account.';
  const NOTICES_LINE = 'AgentEd includes software by others, under their own licences.';

  /** The paragraphs of the message, in order, as the dialog draws them (pre-wrap). */
  function paragraphs(): string[] {
    const message = dialog().querySelector('.dialog-message');
    if (!message) throw new Error('the About dialog has no message');
    return (message.textContent ?? '').split('\n\n');
  }

  it('names the licence after the description and before the notices line (#716)', async () => {
    const pending = showAboutDialog(CI_BUILD, 'THIRD-PARTY-NOTICES.txt');
    const drawn = paragraphs();
    button('Close').click();
    await pending;
    expect(drawn).toEqual(['Version 0.2.0\nBuild a1b2c3d', TAGLINE, LICENCE, NOTICES_LINE]);
  });

  it('names the licence on a build with no notices, such as the web build (#716)', async () => {
    const pending = showAboutDialog(CI_BUILD, null);
    const drawn = paragraphs();
    button('Close').click();
    await pending;
    expect(drawn).toEqual(['Version 0.2.0\nBuild a1b2c3d', TAGLINE, LICENCE]);
  });

  it('names the licence on a local build too (#716)', async () => {
    const pending = showAboutDialog(LOCAL_BUILD, null);
    const drawn = paragraphs();
    button('Close').click();
    await pending;
    expect(drawn.slice(1)).toEqual([TAGLINE, LICENCE]);
  });

  it('copies the build alone, not the licence line, on a build with notices (#716)', async () => {
    const pending = showAboutDialog(CI_BUILD, 'THIRD-PARTY-NOTICES.txt');
    button('Copy').click();
    await pending;

    expect(copyTextMock).toHaveBeenCalledTimes(1);
    expect(copyTextMock).toHaveBeenCalledWith('AgentEd 0.2.0 (a1b2c3d)');
    expect(showToastMock).toHaveBeenCalledWith('Copied: AgentEd 0.2.0 (a1b2c3d)', 'info');
  });

  it('opens the notices through the platform, and says nothing when they open', async () => {
    const open = vi.fn().mockResolvedValue('opened');
    const pending = showAboutDialog(CI_BUILD, 'THIRD-PARTY-NOTICES.txt', open);
    button(NOTICES_LABEL).click();
    await pending;

    expect(open).toHaveBeenCalledTimes(1);
    expect(showToastMock).not.toHaveBeenCalled();
    expect(copyTextMock).not.toHaveBeenCalled();
  });

  it('says so when the notices file is not where the build installed it', async () => {
    const open = vi.fn().mockResolvedValue('missing');
    const pending = showAboutDialog(CI_BUILD, 'THIRD-PARTY-NOTICES.txt', open);
    button(NOTICES_LABEL).click();
    await pending;

    expect(showToastMock).toHaveBeenCalledWith(NOTICES_MISSING_MESSAGE, 'warn');
  });

  it('says so when the system does not open the file', async () => {
    const open = vi.fn().mockRejectedValue(new Error('shell refused'));
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const pending = showAboutDialog(CI_BUILD, 'THIRD-PARTY-NOTICES.txt', open);
    button(NOTICES_LABEL).click();
    await pending;

    expect(showToastMock).toHaveBeenCalledWith(NOTICES_FAILED_MESSAGE, 'warn');
    quiet.mockRestore();
  });

  it('closes on Escape without copying', async () => {
    const pending = showAboutDialog(CI_BUILD);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await pending;

    expect(document.querySelector('.dialog-overlay')).toBeNull();
    expect(copyTextMock).not.toHaveBeenCalled();
  });
});
