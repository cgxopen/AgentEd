import type { Editor } from '@tiptap/core';
import { aboveTheCopyBounds, clipboardMarkdown } from '../editor/clipboard-text';
import type { MarkdownDocument } from '../formats/types';
import { isModHeld } from '../ui/chord-label';
import { copyTextMadeBy } from '../ui/clipboard';
import { showToast } from '../ui/toast';
import { fileAsSaved } from '../ui/token-count';

export const COPY_MARKDOWN_CHORD = 'Ctrl+Shift+C';

export const COPY_MESSAGES = {
  tooLarge:
    'Not copied: the selection is too large to copy as Markdown. Select less, or select nothing to copy the whole document.',
  empty: 'Nothing to copy: the document is empty.',
  refused: 'Could not copy to the clipboard.',
} as const;

export interface CopyMarkdownDeps {
  readonly editor: Editor;
  readonly document: () => MarkdownDocument;
}

type Answer = { readonly text: string } | { readonly refused: keyof typeof COPY_MESSAGES };

export function markdownToCopy({ editor, document }: CopyMarkdownDeps): Answer {
  const { state, view } = editor;
  if (state.selection.empty) {
    const text = fileAsSaved({ ...document(), byteOrderMark: false });
    return text === '' ? { refused: 'empty' } : { text };
  }
  const slice = state.selection.content();
  if (aboveTheCopyBounds(slice)) return { refused: 'tooLarge' };
  const text = clipboardMarkdown(slice, state) || view.serializeForClipboard(slice).text;
  return text === '' ? { refused: 'empty' } : { text };
}

export async function copyAsMarkdown(deps: CopyMarkdownDeps): Promise<void> {
  let refused: keyof typeof COPY_MESSAGES = 'refused';
  const copied = await copyTextMadeBy(() => {
    const answer = markdownToCopy(deps);
    if ('text' in answer) return answer.text;
    refused = answer.refused;
    throw new Error(COPY_MESSAGES[refused]);
  });
  if (!copied) showToast(COPY_MESSAGES[refused], 'warn');
}

export function isCopyMarkdownChord(event: KeyboardEvent, command?: boolean): boolean {
  if (!isModHeld(event, command) || !event.shiftKey || event.altKey) return false;
  if (event.key.toLowerCase() === 'c') return true;
  return event.code === 'KeyC' && !/^[a-z]$/i.test(event.key);
}

export function copyMenuCallbacks(deps: CopyMarkdownDeps): {
  onCopy: () => void;
  onCopyAsMarkdown: () => void;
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

export function copyAvailability(editor: Editor): { readonly copy: boolean } {
  return { copy: !editor.state.selection.empty };
}
