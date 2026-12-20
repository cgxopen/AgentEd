import { BUILD_INFO, type BuildInfo, describeBuildInfo, formatBuildInfo } from '../app/build-info';
import { reportSystemOpenFailure } from '../app/system-open-failure';
import { getPlatformIO, openThirdPartyNotices, thirdPartyNoticesFile } from '../platform';
import { copyText } from './clipboard';
import { showConfirmDialog } from './confirm-dialog';
import { showToast } from './toast';

/** The label of the control that opens the notices (#549). */
export const NOTICES_LABEL = 'Third-party notices';

/** The label of the control that opens the page of the repository (#882). */
export const STAR_LABEL = 'Star on GitHub';

/** The line that asks for a star, in the words of the owner (#882). */
export const STAR_LINE =
  'If AgentEd is useful to you, a star on GitHub helps other people find it.';

/**
 * The page of the repository. The shell open scope admits it: it is
 * `repositoryAddress` in `src-tauri/shell-open-cases.json`, matched against the
 * scope by `shell_scope.rs`.
 */
export const REPOSITORY_ADDRESS = 'https://github.com/cgxopen/AgentEd';

export const NOTICES_MISSING_MESSAGE =
  'Could not open the third-party notices: the file is not in the folder AgentEd is installed in.';
export const NOTICES_FAILED_MESSAGE =
  'Could not open the third-party notices: the system did not open the file.';

/**
 * About AgentEd — version and build commit, two clicks from anywhere
 * (hamburger → About) and one click to copy into a bug report (Q5, #31).
 *
 * Q5 also says what this dialog must *not* grow into: it states the build to
 * the user and sends nothing anywhere. No update check, no report button.
 * **Star on GitHub (#882) is a link the person follows**: pressed, it hands one
 * fixed address to the browser of the system, as a Ctrl+click on a link in a
 * document does, and that browser loads the page. AgentEd itself requests
 * nothing, at open or at the press, and shows no count of stars, which it
 * would have to fetch (Q3). The line above it is always there: nothing is
 * counted or stored to decide when it shows.
 *
 * Built on `showConfirmDialog` rather than as a dialog of its own: the focus
 * handling, Escape, Tab trap and styling already exist there, and an About box
 * has nothing to add to them.
 *
 * Every build, the web build included, names the licence of AgentEd itself in
 * one static line, in the words of the owner (#716). Copy does not take it:
 * what Copy puts on the clipboard is the build, for a report, and nothing else.
 * The line asking for a star (#882) is the last paragraph, after the licence
 * and the notices line, so the two lines on licences stay together; Copy does
 * not take it either.
 *
 * On a build that installs third-party notices (#475) it offers to open them
 * with the default application of the system (#549), rather than saying where
 * the file is: on macOS it sits inside the `.app`, where Finder does not look.
 */
export async function showAboutDialog(
  info: BuildInfo = BUILD_INFO,
  notices: string | null = thirdPartyNoticesFile(),
  openNotices: () => Promise<'opened' | 'missing' | 'none'> = openThirdPartyNotices,
  openAddress: (address: string) => Promise<void> = openWithSystem,
): Promise<void> {
  const summary = formatBuildInfo(info);
  const noticesLine = notices
    ? '\n\nAgentEd includes software by others, under their own licences.'
    : '';
  const choice = await showConfirmDialog({
    title: 'About AgentEd',
    message: `${describeBuildInfo(info)}\n\nVisual Markdown editor for the generative AI era.\nPlain files, offline, no account.\n\nFree and open source, under the MIT License.${noticesLine}\n\n${STAR_LINE}`,
    // Copy first and primary, the notices where they were, Close last and the
    // default; the star sits between the notices and Close, beside the other
    // control that opens something outside AgentEd.
    actions: [
      { label: 'Copy', value: 'copy', variant: 'primary' },
      ...(notices ? [{ label: NOTICES_LABEL, value: 'notices' as const }] : []),
      { label: STAR_LABEL, value: 'star' },
      { label: 'Close', value: 'close' },
    ],
    defaultAction: 'close',
  });

  if (choice === 'notices') {
    await openNoticesAndReport(openNotices);
    return;
  }
  if (choice === 'star') {
    await openAddressAndReport(openAddress);
    return;
  }
  if (choice !== 'copy') return;

  const copied = await copyText(summary);
  showToast(
    copied
      ? `Copied: ${summary}`
      : `Could not copy — this build is ${summary}. Open About again to select the text.`,
    copied ? 'info' : 'warn',
  );
}

/**
 * Open the notices and say so when that fails. Nothing is said on success:
 * the file opening in another window is the answer.
 */
async function openNoticesAndReport(
  openNotices: () => Promise<'opened' | 'missing' | 'none'>,
): Promise<void> {
  try {
    if ((await openNotices()) === 'missing') showToast(NOTICES_MISSING_MESSAGE, 'warn');
  } catch (e) {
    console.error('[about] opening the third-party notices failed:', e);
    showToast(NOTICES_FAILED_MESSAGE, 'warn');
  }
}

/** The default route: the opener of the platform, as for a link (#882). */
async function openWithSystem(address: string): Promise<void> {
  const io = await getPlatformIO();
  await io.openWithSystem(address);
}

/**
 * Hand the page of the repository to the browser and say so when that fails,
 * in the words a link that does not open uses (#448). Nothing is said on
 * success: the browser coming forward is the answer. On the web build a tab a
 * popup blocker refused cannot be told from one that opened (`web.ts`).
 */
async function openAddressAndReport(
  openAddress: (address: string) => Promise<void>,
): Promise<void> {
  try {
    await openAddress(REPOSITORY_ADDRESS);
  } catch (e) {
    reportSystemOpenFailure(REPOSITORY_ADDRESS, e);
  }
}
