import type { AppState } from '../app/state';
import type { Reading, Row } from '../formats/metadata-reading-types';
import { type Note, noteBeforeReading, noteOfReading, READER_FAILED } from './metadata-note';

/**
 * How the metadata block is read, drawn beside its raw text (#912): the note
 * on the row Metadata (YAML) and the table Read as under the field.
 *
 * **It reads the block and writes nothing back.** The value of the field, the
 * state and the modified mark are never set here, so a save, the undo of the
 * field and the mark are what they were with no reading at all.
 */

/** The pause in typing after which the block is read, that of the token count. */
export const PAUSE_MS = 1000;

/** The module that imports `yaml`, loaded when a block first needs it. */
export type Reader = Pick<typeof import('../formats/metadata-reading'), 'readMetadata'>;

const loadReader = (): Promise<Reader> => import('../formats/metadata-reading');

/**
 * What the field was filled with by code: another `document`, the same one
 * read again from the disk, or a `block` put into the document on screen.
 */
export type Arrival = 'document' | 'reload' | 'block';

export interface MetadataView {
  filled(arrival: Arrival): void;
}

interface Drawing {
  readonly note: Note | null;
  readonly reading: Reading | null;
}

const NOTHING: Drawing = { note: null, reading: null };

interface Parts {
  readonly panel: HTMLElement;
  readonly panelRow: HTMLElement;
  readonly field: HTMLTextAreaElement;
  readonly note: HTMLElement;
  readonly words: HTMLElement;
  readonly line: HTMLElement;
  readonly status: HTMLElement;
  readonly readAs: HTMLDetailsElement;
  readonly readAsRow: HTMLElement;
  readonly table: HTMLElement;
}

/** The elements `index.html` ships, or `null` on the partial page of a test. */
function findParts(panel: HTMLElement, field: HTMLTextAreaElement): Parts | null {
  const panelRow = panel.querySelector('summary');
  const note = document.getElementById('metadata-note');
  const words = document.getElementById('metadata-note-words');
  const line = document.getElementById('metadata-note-line');
  const status = document.getElementById('metadata-status');
  const readAs = document.getElementById('metadata-read-as') as HTMLDetailsElement | null;
  const readAsRow = readAs?.querySelector('summary');
  const table = document.getElementById('metadata-table');
  if (!panelRow || !note || !words || !line) return null;
  if (!status || !readAs || !readAsRow || !table) return null;
  return { panel, panelRow, field, note, words, line, status, readAs, readAsRow, table };
}

export function setupMetadataView(
  panel: HTMLElement,
  field: HTMLTextAreaElement,
  state: AppState,
  load: () => Promise<Reader> = loadReader,
): MetadataView {
  const parts = findParts(panel, field);
  if (parts === null) return { filled: () => {} };
  const { panelRow, readAs, readAsRow } = parts;
  // The row stays in view over a block that scrolls, so the engine is told how
  // much of the top it covers, or a caret moved up would go under it.
  new ResizeObserver(() => {
    panel.style.scrollPaddingTop = `${panelRow.offsetHeight}px`;
  }).observe(panelRow);

  let reader: Promise<Reader> | null = null;
  /** The text now in the field, by number: a reading that began under another draws nothing. */
  let turn = 0;
  let pause: number | null = null;
  /** Whether an edit opens the table. A table folded by hand stays so until another document. */
  let opensByItself = true;

  function endPause(): void {
    if (pause !== null) window.clearTimeout(pause);
    pause = null;
  }

  async function read(): Promise<void> {
    endPause();
    turn += 1;
    const mine = turn;
    // The text of the state and not of the field: it is what a save writes.
    const raw = state.frontmatter ?? '';
    if (raw.trim() === '') return draw(parts as Parts, NOTHING);
    const note = noteBeforeReading(raw, state);
    if (note !== null) return draw(parts as Parts, { note, reading: null });
    let drawing: Drawing;
    try {
      reader ??= load();
      const { readMetadata } = await reader;
      if (mine !== turn) return;
      const reading = readMetadata(raw);
      drawing = { note: noteOfReading(raw, reading), reading };
    } catch (e) {
      // Asked for again at the next reading: a load that failed once may not twice.
      reader = null;
      console.error('[metadata] the block could not be read:', e);
      if (mine !== turn) return;
      drawing = { note: READER_FAILED, reading: null };
    }
    draw(parts as Parts, drawing);
  }

  field.addEventListener('input', () => {
    // Nothing is redrawn while the person types; a reading on its way is late.
    turn += 1;
    endPause();
    pause = window.setTimeout(() => void read(), PAUSE_MS);
    if (opensByItself) readAs.open = true;
  });
  field.addEventListener('blur', () => {
    if (pause !== null) void read();
  });
  // The click, which a key on the row raises too, and not `toggle`, which comes
  // for a table opened by code as well. It comes before the state changes.
  readAsRow.addEventListener('click', () => {
    if (readAs.open) opensByItself = false;
  });

  return {
    filled(arrival) {
      if (arrival === 'document') {
        opensByItself = true;
        panel.scrollTop = 0;
        // What was drawn is of another document, and the reader may be a while.
        draw(parts, NOTHING);
      }
      if (arrival !== 'reload') readAs.open = false;
      void read();
    },
  };
}

function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

function draw(parts: Parts, { note, reading }: Drawing): void {
  const top = parts.field.getBoundingClientRect().top;
  setText(parts.words, note?.words ?? '');
  setText(parts.line, note?.line ?? '');
  parts.note.hidden = note === null;
  // Written only when what it says changes, so a note that stands is told once.
  setText(parts.status, note === null ? '' : `${note.words} ${note.line}`.trim());
  parts.readAs.hidden = reading?.is !== 'table' && reading?.is !== 'nothing';
  if (reading?.is === 'table') parts.table.replaceChildren(...tableOf(reading.rows, reading.more));
  else if (reading?.is === 'nothing') {
    parts.table.replaceChildren(paragraph('Nothing in this block is read.'));
  } else parts.table.replaceChildren();
  keepCaretInView(parts, parts.field.getBoundingClientRect().top - top);
}

/**
 * The note stands over the field and pushes it down as it comes, `moved`
 * pixels. In a block taller than the ceiling of the panel that takes the last
 * lines out of view, the one being typed among them, so with the caret in the
 * lower half of the text the panel scrolls by as much. In the upper half the
 * line is in view already. The place of the caret is taken from the line
 * endings before it, which is near enough to tell one half from the other.
 */
function keepCaretInView({ panel, field }: Parts, moved: number): void {
  if (moved === 0 || document.activeElement !== field) return;
  const lines = field.value.split('\n').length;
  const before = field.value.slice(0, field.selectionEnd).split('\n').length;
  if (before * 2 > lines) panel.scrollTop += moved;
}

function paragraph(text: string): HTMLElement {
  const p = document.createElement('p');
  p.textContent = text;
  return p;
}

function headerCell(text: string, scope: 'col' | 'row'): HTMLTableCellElement {
  const cell = document.createElement('th');
  cell.scope = scope;
  cell.textContent = text;
  return cell;
}

/** The table, at most `MAX_ROWS` rows of it, and a line under it where the block holds more. */
function tableOf(rows: readonly Row[], more: boolean): HTMLElement[] {
  const table = document.createElement('table');
  table.setAttribute('aria-label', 'Read as');
  table
    .createTHead()
    .insertRow()
    .append(...['Key', 'Kind', 'Value'].map((name) => headerCell(name, 'col')));
  const body = table.createTBody();
  for (const row of rows) {
    const key = headerCell(row.key, 'row');
    key.dataset.level = String(row.level);
    const line = body.insertRow();
    line.append(key);
    line.insertCell().textContent = row.kind;
    line.insertCell().textContent = row.value;
  }
  return more ? [table, paragraph(`Only the first ${rows.length} rows are shown.`)] : [table];
}
