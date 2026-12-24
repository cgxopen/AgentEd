import type { Editor } from '@tiptap/core';
import { aboveTheCopyBounds, clipboardMarkdown } from '../editor/clipboard-text';
import type { MarkdownDocument } from '../formats/types';
import { copyTextMadeBy } from '../ui/clipboard';
import { showToast } from '../ui/toast';
import { fileAsSaved } from '../ui/token-count';

/**
 * Edit, Copy and Edit, Copy as Markdown (#910, owner decisions of 2026-12-24).
 *
 * An ordinary copy puts two flavours on the clipboard, and the program that
 * receives it chooses. Some take the HTML and damage it: the release notes
 * field of GitHub was seen writing its tags into the text. Copy as Markdown
 * puts the plain text there alone, so there is nothing to choose.
 *
 * Nothing here dispatches a transaction, writes a file or touches the image
 * registry: both entries read the document. A picture not yet saved is named
 * by the address its save will write.
 */

/** What is said when nothing was copied. A copy that went well says nothing, as Ctrl+C. */
export const COPY_MESSAGES = {
  tooLarge:
    'Not copied — the selection is too large to copy as Markdown. Select less, or click in the text to select nothing and copy the whole document.',
  emptyDocument: 'Nothing to copy — the document is empty.',
  emptySelection: 'Nothing to copy — the selection holds no text.',
  refused: 'Could not copy to the clipboard.',
} as const;

export interface CopyDeps {
  readonly editor: Editor;
  /** The document as a save would build it now, metadata block included. */
  readonly document: () => MarkdownDocument;
}

/**
 * The whole document as a save would write it, without the byte order mark: a
 * mark says how a file is read, and in the middle of a text it is a stray
 * character. The line endings handed over are those of the file; WebView2 was
 * measured writing LF as CRLF on the Windows clipboard (#910).
 */
function wholeDocument(document: MarkdownDocument): string {
  return fileAsSaved({ ...document, byteOrderMark: false });
}

/**
 * The plain text Ctrl+C writes for the selection, which never holds the
 * metadata block: no selection of the editor reaches it.
 *
 * `clipboardMarkdown` answers the empty string for a selection it has no
 * markdown for, a single space for instance, and a copy then carries the words
 * TipTap writes; the clipboard serializer of the view is asked for those.
 */
function selectionAsMarkdown({ state, view }: Editor): string {
  const slice = state.selection.content();
  return clipboardMarkdown(slice, state) || view.serializeForClipboard(slice).text;
}

/** Copy the selection, or the whole document with nothing selected, as Markdown alone. */
export async function copyAsMarkdown({ editor, document }: CopyDeps): Promise<void> {
  const whole = editor.state.selection.empty;
  if (!whole && aboveTheCopyBounds(editor.state.selection.content())) {
    showToast(COPY_MESSAGES.tooLarge, 'warn');
    return;
  }
  let empty = false;
  const copied = await copyTextMadeBy(() => {
    const text = whole ? wholeDocument(document()) : selectionAsMarkdown(editor);
    empty = text === '';
    return text;
  });
  if (copied) return;
  if (!empty) showToast(COPY_MESSAGES.refused, 'warn');
  else showToast(whole ? COPY_MESSAGES.emptyDocument : COPY_MESSAGES.emptySelection, 'warn');
}

/**
 * The two entries. Each gives the focus back to the document first, without
 * scrolling it, as the other Edit entries do.
 *
 * Copy asks the browser for its own copy command rather than writing the
 * clipboard: the command raises the copy event Ctrl+C raises, so the editor
 * writes both flavours and the token of #447 in the one place that does.
 * Measured on #910 from a click on the entry, in Chromium, WebView2, WKWebView
 * and WebKitGTK.
 */
export function copyMenuCallbacks(deps: CopyDeps): {
  readonly onCopy: () => void;
  readonly onCopyAsMarkdown: () => void;
} {
  const { editor } = deps;
  return {
    onCopy: () => {
      editor.view.focus();
      if (!document.execCommand('copy')) showToast(COPY_MESSAGES.refused, 'warn');
    },
    onCopyAsMarkdown: () => {
      editor.view.focus();
      void copyAsMarkdown(deps);
    },
  };
}

/** Copy is greyed with nothing selected; Copy as Markdown then takes the whole document. */
export function copyAvailability(editor: Editor): { readonly copy: boolean } {
  return { copy: !editor.state.selection.empty };
}
