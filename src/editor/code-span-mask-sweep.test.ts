import { describe, expect, it } from 'vitest';
import { buildDocument } from '../app/editor-document';
import { AppState } from '../app/state';
import { loadMarkdown, saveMarkdown } from '../formats/plain';
import type { FileEntry, FileSnapshot, PlatformIO } from '../platform/types';
import { markdownToHtml } from './markdown/parse';
import { createEditor } from './setup';

/**
 * A code span beside an emphasis, opened and saved unedited (#870).
 *
 * Measured on #870: `marked` 15 hid an emphasis from `emStrong` when a code
 * span before it was a run of three backticks left open, a span holding one
 * backslash, or a span holding an odd number of backticks. The emphasis was
 * opened as text between its delimiters and written back with them escaped.
 * `code-span-mask.ts` gives the mask the reading of 18.4.2.
 *
 * The sweep: ten code spans (runs of one to four backticks, left open or
 * closed by a run as long, a span holding a backslash, a span of two holding
 * one backtick), four emphases (bold and italic, each with asterisks and with
 * underscores), the span before or after the emphasis, in a paragraph, a list
 * item, a table cell and a heading: 320 forms. Each is read as CommonMark
 * reads it, measured with markdown-it-py and cmark-gfm on #870: one emphasis,
 * except a single backtick left open before it, which pairs with the span
 * after the emphasis and holds it as code. Each form is opened, saved, and
 * saved again: the save reads back with the same emphasis, and the second
 * save writes what the first wrote.
 */

const DOCUMENT_PATH = '/doc/notes.md';

function recordingIO(disk: Map<string, string>): PlatformIO {
  return {
    // Desktop-shaped: every path carries a directory (#46).
    canWriteCompanions: async () => true,
    openFile: async () => null,
    pickFile: async () => null,
    readText: async (path: string) => {
      const text = disk.get(path);
      if (text === undefined) throw new Error(`no such file: ${path}`);
      return text;
    },
    saveFile: async (path: string, content: string) => {
      disk.set(path, content);
    },
    readSnapshot: async (path: string): Promise<FileSnapshot> => {
      const text = disk.get(path);
      return text === undefined ? { kind: 'absent' } : { kind: 'file', text };
    },
    pickSavePath: async () => null,
    installCloseGuard: async () => {},
    readBinary: async () => new Uint8Array(),
    writeBinary: async () => {},
    entryPresence: async () => 'absent' as const,
    listDir: async (): Promise<FileEntry[]> => [],
    mkdir: async () => {},
    openWithSystem: async () => {},
  };
}

/**
 * Open `text` as a file, change nothing, save — and return the bytes that
 * reached the disk. This is the whole path the user is on: `loadMarkdown`
 * (which is where the frontmatter is split and the line conventions are read)
 * → the editor → `buildDocument` → `saveMarkdown` (which is where the
 * conventions are re-applied). The serializer alone cannot see either end of
 * it, which is why #79 was invisible until it was measured here.
 */
async function openAndSaveUnedited(text: string): Promise<string> {
  const disk = new Map<string, string>([[DOCUMENT_PATH, text]]);
  const io = recordingIO(disk);
  const loaded = await loadMarkdown(DOCUMENT_PATH, io);

  const host = document.createElement('div');
  document.body.appendChild(host);
  const editor = createEditor(host);
  editor.setMarkdown(loaded.document.markdownBody);

  const state = new AppState();
  state.filePath = DOCUMENT_PATH;
  state.frontmatter = loaded.document.frontmatterRaw;
  state.lineConventions = loaded.document.lineConventions;
  state.bodyLead = loaded.document.bodyLead;

  const result = await saveMarkdown(buildDocument(state, editor.getMarkdown), io);
  editor.destroy();
  host.remove();
  return result.writtenText;
}

type Form = { name: string; text: string; emphases: number };

function forms(): Form[] {
  const emphases: Record<string, string> = {
    'bold with asterisks': '**d**',
    'italic with an asterisk': '*d*',
    'italic with an underscore': '_d_',
    'bold with underscores': '__d__',
  };
  const spans: Record<string, string> = {
    'a span holding a backslash': '`\\`',
    'a span of two holding one backtick': '`` ` ``',
  };
  for (let length = 1; length <= 4; length += 1) {
    const run = '`'.repeat(length);
    spans[`a run of ${length} left open`] = run;
    spans[`a run of ${length} closed`] = `${run}c${run}`;
  }
  const out: Form[] = [];
  for (const [spanName, span] of Object.entries(spans))
    for (const [emphasisName, emphasis] of Object.entries(emphases))
      for (const before of [true, false]) {
        const inline = before ? `${span} x ${emphasis} y \`e\`` : `\`e\` y ${emphasis} x ${span}`;
        const containers: Record<string, string> = {
          paragraph: `${inline}\n`,
          'list item': `- ${inline}\n`,
          'table cell': `| h |\n| --- |\n| ${inline} |\n`,
          heading: `## ${inline}\n`,
        };
        const emphases = before && span === '`' ? 0 : 1;
        for (const [containerName, text] of Object.entries(containers))
          out.push({
            name: `${spanName}, ${before ? 'before' : 'after'} ${emphasisName}, in a ${containerName}`,
            text,
            emphases,
          });
      }
  return out;
}

function emphasesIn(markdown: string): number {
  return (markdownToHtml(markdown).match(/<(strong|em)[\s>]/g) ?? []).length;
}

describe('a code span no longer hides the emphasis beside it (#870)', () => {
  const all = forms();

  it('sweeps 320 forms', () => {
    expect(all).toHaveLength(320);
  });

  it.each(all.map((form) => [form.name, form] as const))('%s', async (_name, form) => {
    expect(emphasesIn(form.text)).toBe(form.emphases);
    const first = await openAndSaveUnedited(form.text);
    expect(emphasesIn(first)).toBe(form.emphases);
    expect(await openAndSaveUnedited(first)).toBe(first);
  });
});
