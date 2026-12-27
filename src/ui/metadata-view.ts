// Spike for step zero of #912, never merged.
import type { Reading, Row } from '../formats/metadata-reading';
import { assembleMarkdown, splitFrontmatter } from '../formats/frontmatter';
import { DEFAULT_LINE_CONVENTIONS } from '../formats/line-conventions';

export const MAX_BLOCK = 16 * 1024;
export const PAUSE_MS = 1000;
const MAX_QUOTED = 160;

/** The line at which the block would end at the next open, or null. Asked of splitFrontmatter alone. */
export function endsEarlyAt(raw: string): number | null {
  const file = assembleMarkdown({
    frontmatterRaw: raw,
    markdownBody: '',
    bodyLead: '',
    lineConventions: DEFAULT_LINE_CONVENTIONS,
    byteOrderMark: false,
    images: [],
    rootPath: '',
  });
  const read = splitFrontmatter(file).raw;
  return read === null || read === raw ? null : read.split('\n').length + 1;
}

const el = (id: string) => document.getElementById(id) as HTMLElement;

export function setupMetadataView(textarea: HTMLTextAreaElement) {
  const note = el('metadata-note');
  const words = el('metadata-note-words');
  const quoted = el('metadata-note-line');
  const status = el('metadata-status');
  const readAs = el('metadata-read-as') as HTMLDetailsElement;
  const box = el('metadata-table');
  let timer = 0;
  let mayOpen = true;
  let reader: Promise<typeof import('../formats/metadata-reading')> | null = null;

  function say(text: string, line: string): void {
    const short = line.trim().length > MAX_QUOTED ? `${line.trim().slice(0, MAX_QUOTED)}…` : line.trim();
    const whole = short === '' ? text.replace(/:$/, '.') : text;
    if (words.textContent !== whole) words.textContent = whole;
    if (quoted.textContent !== short) quoted.textContent = short;
    note.hidden = whole === '';
    // Told once: the region is written only when what it says changes.
    const told = `${whole} ${short}`.trim();
    if (status.textContent !== told) status.textContent = told;
  }

  function show(reading: Reading | null, raw: string): void {
    const line = (n: number) => raw.split('\n')[n - 1] ?? '';
    readAs.hidden = reading?.is !== 'table' && reading?.is !== 'nothing';
    if (reading?.is === 'unreadable') {
      say(`This block could not be read as YAML, near line ${reading.line}:`, line(reading.line));
    } else if (reading?.is === 'not-keys') say('This block is not a list of keys and values.', '');
    else say('', '');
    if (reading?.is === 'table') box.replaceChildren(tableOf(reading.rows, reading.more));
    else if (reading?.is === 'nothing') box.replaceChildren(paragraph('Nothing in this block is read.'));
    else box.replaceChildren();
  }

  async function read(): Promise<void> {
    window.clearTimeout(timer);
    const raw = textarea.value;
    if (raw.trim() === '') return show(null, '');
    const t0 = performance.now();
    if (raw.length > ((window as { __m912max?: number }).__m912max ?? MAX_BLOCK)) {
      show(null, raw);
      return say('This block is too large to be shown as a table.', '');
    }
    const early = endsEarlyAt(raw);
    if (early !== null) {
      show(null, raw);
      return say(`Line ${early} starts with --- and will end this block when the file is opened again:`, raw.split('\n')[early - 1]);
    }
    try {
      reader ??= import('../formats/metadata-reading');
      const { readMetadata } = await reader;
      if (textarea.value !== raw) return;
      const t1 = performance.now();
      const reading = readMetadata(`${raw}\n`);
      const t2 = performance.now();
      show(reading, raw);
      void box.offsetHeight;
      Object.assign(window, { __m912: { load: t1 - t0, read: t2 - t1, draw: performance.now() - t2, bytes: raw.length, is: reading.is } });
    } catch (e) {
      console.error(e);
      show(null, raw);
      say('This block could not be shown as a table.', '');
    }
  }

  textarea.addEventListener('input', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void read(), PAUSE_MS);
    if (mayOpen && !readAs.open) {
      readAs.open = true;
    }
  });
  textarea.addEventListener('change', () => void read());
  // The click and not the toggle event, which arrives later and does not say who folded it.
  (readAs.querySelector('summary') as HTMLElement).addEventListener('click', () => {
    if (readAs.open) mayOpen = false;
  });

  return {
    /** The field was filled by code: `same` for the document already on screen. */
    filled(same: boolean): void {
      if (!same) {
        readAs.open = false;
        mayOpen = true;
      }
      if (textarea.value === '') show(null, '');
      else void read();
    },
  };
}

function paragraph(text: string): HTMLElement {
  const p = document.createElement('p');
  p.textContent = text;
  return p;
}

function tableOf(rows: readonly Row[], more: boolean): DocumentFragment {
  const out = document.createDocumentFragment();
  const table = document.createElement('table');
  table.setAttribute('aria-label', 'Read as');
  const head = table.createTHead().insertRow();
  for (const name of ['Key', 'Kind', 'Value']) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = name;
    head.append(th);
  }
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = row.key;
    th.className = `metadata-depth-${row.depth}`;
    tr.append(th);
    tr.insertCell().textContent = row.kind;
    tr.insertCell().textContent = row.value;
  }
  out.append(table);
  if (more) out.append(paragraph(`Only the first ${rows.length} rows are shown.`));
  return out;
}
