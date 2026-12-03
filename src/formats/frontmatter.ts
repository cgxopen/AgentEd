import type { MarkdownDocument } from './types';

/**
 * The spelling a rule is given when `---` would open a metadata block.
 * CommonMark reads it as a thematic break, and no front-matter reader takes
 * it for a fence.
 */
const RULE_THAT_OPENS_NO_BLOCK = '***';

/**
 * Reconstruct full markdown from frontmatter + body.
 *
 * **An empty block is a block** (#304). `null` means the document has no
 * metadata block and `''` means it has one with nothing in it; the two used
 * to be written alike, so a file holding only an opening and a closing
 * delimiter was saved as an empty file.
 */
export function assembleMarkdown(document: MarkdownDocument): string {
  if (document.frontmatterRaw === null) return bodyThatOpensNoBlock(document.markdownBody);
  // **Where the two ends meet, the end wins** (#841, R-C2): under a block whose
  // body is gone, nothing is put back, and the final newline stands alone.
  const lead = holdsText(document.markdownBody) ? document.bodyLead : '';
  return `---\n${document.frontmatterRaw}\n---\n${lead}${document.markdownBody}`;
}

/** Whether `text` holds anything but blank lines. */
function holdsText(text: string): boolean {
  return /[^ \t\r\n]/.test(text);
}

/**
 * Take what stands between the closing `---` of a metadata block and the
 * first line of the document off the body (#841): the blank lines there, and
 * lines of spaces or tabs, exactly as `text` spells them, with `\n` endings.
 *
 * **The editor has no node for a blank line**, so a body handed to it with
 * this text at its start came back without it, and every untouched save of a
 * file with a blank line under its block lost that line. Taken off here, it
 * is a property of the document, beside its line endings and its byte order
 * mark, and `assembleMarkdown` puts it back at every save, whatever was
 * edited. The body handed on starts at its first line, so the route that
 * never meets the editor writes the text once, not twice.
 *
 * `split` is what `splitFrontmatter` answered for `text`; the reading of the
 * block is not asked again. Nothing is taken where there is no block, where
 * the body does not start on a line of its own, or where only blank lines
 * follow the block: the end of the document wins there, as it did before.
 */
export function takeBodyLead(
  text: string,
  split: { readonly raw: string | null; readonly body: string },
): { lead: string; body: string } {
  const { raw, body } = split;
  const none = { lead: '', body };
  if (raw === null || text.charAt(text.length - body.length - 1) !== '\n') return none;
  const lead = (body.match(/^(?:[ \t]*\r?\n)*/) as RegExpMatchArray)[0];
  const rest = body.slice(lead.length);
  if (lead === '' || !holdsText(rest)) return none;
  return { lead: lead.replace(/\r\n/g, '\n'), body: rest };
}

/**
 * A body written for a document with no metadata block, spelled so that it is
 * not read back as one (#304).
 *
 * A document that opens with a rule and holds a second one further down is
 * written `---` … `---` by the serializer, and that is exactly what a metadata
 * block looks like: `splitFrontmatter` took the text between the two rules
 * out of the document on the next open, and so do `gray-matter` and remark.
 * Where that would happen, the first line is written as a rule of the other
 * spelling instead, and the file reads back as the document it was.
 *
 * **Whether the body would be read as a block is asked of `splitFrontmatter`**
 * and of nothing else, so the writer cannot disagree with the reader about
 * what a block is. The first line is then the opening delimiter by that
 * function's own answer, and in a body the editor wrote it is a rule: a
 * paragraph holding three hyphens is written escaped.
 *
 * A rule is written `---` where the editor made it or its file spelled it so,
 * and in the spelling of its file otherwise (#744). Whatever spelling it
 * carries, the question is asked of the body once it is written, so a carried
 * spelling cannot open a block this does not see. A file already on disk
 * spelled `---` … `---` is read as metadata before this runs, and is not
 * reached by it.
 */
function bodyThatOpensNoBlock(body: string): string {
  if (splitFrontmatter(body).raw === null) return body;
  return body.replace(/^[^\r\n]*/, RULE_THAT_OPENS_NO_BLOCK);
}

/**
 * Split frontmatter from markdown text.
 *
 * The raw block comes back with `\n` line endings whatever the file
 * used: it is handed to a `<textarea>`, which normalises to `\n` the
 * moment the user edits it anyway, so a CRLF document would otherwise
 * show — and store — stray `\r` until the first edit. This is **not**
 * where the file's line endings are preserved: the write path re-applies
 * them to the whole assembled text and does not depend on what this
 * function does (#79).
 */
export function splitFrontmatter(text: string): { raw: string | null; body: string } {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { raw: null, body: text };
  return { raw: match[1].replace(/\r\n/g, '\n'), body: match[2] };
}
