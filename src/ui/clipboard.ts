/**
 * Copy text to the system clipboard.
 *
 * `navigator.clipboard` is a WebView API, identical on the desktop build and
 * on the web one, so this does not belong behind the platform layer — there is
 * no Tauri call here to abstract. Writing is the permissive half of the
 * clipboard API (reading is what needs permission), but it can still be
 * refused: an insecure context, or a WebView that denies it. Callers get a
 * boolean rather than an exception, because "the copy did not happen" is a
 * thing to tell the user, not an error to swallow.
 */
export async function copyText(text: string): Promise<boolean> {
  if (text === '') return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (error) {
    console.warn('[agented] clipboard write refused:', error);
    return false;
  }
}

/**
 * Copy the text `make` returns, asking for the clipboard before it is made.
 *
 * Chromium grants a write for five seconds after the key or the click, and a
 * whole document can take longer than that to write as markdown: on the 884 KB
 * file of the timing census `copyText` was refused every time, five of five,
 * and this was not (#910). So the clipboard is asked at once and handed a
 * promise. `make` runs in the microtask after the call, before any other
 * event, so what it reads is what stood when the person asked.
 *
 * Answers `false`, and leaves the clipboard as it was, when the write is
 * refused, when `make` throws, or when it returns nothing to copy.
 */
export async function copyTextMadeBy(make: () => string): Promise<boolean> {
  const blob = Promise.resolve().then(() => {
    const text = make();
    if (text === '') throw new Error('there is nothing to copy');
    return new Blob([text], { type: 'text/plain' });
  });
  // The write reports a failure of `make`; without this the promise is told a
  // second time, as an unhandled rejection.
  blob.catch(() => undefined);
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
    return true;
  } catch (error) {
    console.warn('[agented] clipboard write refused:', error);
    return false;
  }
}
