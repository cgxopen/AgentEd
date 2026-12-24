import type { MetadataBlockKind } from '../templates';
import { installHoverSwitch } from './menu-hover';
import { installMetadataMenu } from './menu-metadata';
import { installRecentMenu } from './menu-recent';

export interface MenuCallbacks {
  onNew: () => void;
  onNewFromTemplate: () => void;
  onOpen: () => void;
  /** A file chosen from Open Recent (#381). */
  onOpenRecentFile: (path: string) => void;
  onClearRecentFiles: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  /** File, Rename: the open document renamed in its folder (#752). */
  onRename: () => void;
  /** File, Export to PDF: a save dialog of ours, then the PDF written directly (#725). */
  onExportPdf: () => void;
  /** File, Print: the print dialog of the system, also Ctrl+P (#725). */
  onPrint: () => void;
  onClose: () => void;
  onFind: () => void;
  onReplace: () => void;
  onFindNext: () => void;
  onFindPrevious: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSelectAll: () => void;
  /** Edit, Copy: the copy of Ctrl+C, greyed with nothing selected (#910). */
  onCopy: () => void;
  /** Edit, Copy as Markdown: Markdown alone on the clipboard, also Ctrl+Shift+C (#910). */
  onCopyAsMarkdown: () => void;
  /** Edit, Formatting toolbar: the bar at the caret, as Ctrl+Shift+F (#809). */
  onFormattingToolbar: () => void;
  onInsertTable: () => void;
  /** Insert, Image: the picker filtered to images (#450 renamed it from Media). */
  onInsertMedia: () => void;
  /** Insert, Link: the link dialog, the same `open` the toolbar and Ctrl+K call (#450). */
  onInsertLink: () => void;
  onInsertCodeBlock: () => void;
  onInsertChecklist: () => void;
  onInsertFootnote: () => void;
  onInsertHorizontalRule: () => void;
  /** Insert, Metadata: the block chosen in its card, Document or Agent instructions (#715). */
  onInsertMetadata: (kind: MetadataBlockKind) => void;
  onInsertEmoji: () => void;
  onImageDescription: () => void;
  onToggleSpellcheck: () => void;
  onAddRowAbove: () => void;
  onAddRowBelow: () => void;
  onDeleteRow: () => void;
  onAddColumnBefore: () => void;
  onAddColumnAfter: () => void;
  onDeleteColumn: () => void;
  onDeleteTable: () => void;
  /** Help, Keyboard Shortcuts: the list, in a window of its own (#701). */
  onKeyboardShortcuts: () => void;
  /** Help, User Guide: the guide, in a window of its own (#701). */
  onUserGuide: () => void;
  onAbout: () => void;
}

/**
 * Whether the editor has a step to undo and a step to redo (#295). Read when
 * the menu opens, and only then; `historyAvailability` in
 * `editor/history-routes.ts` records why that moment was chosen.
 */
export interface HistoryAvailability {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

/**
 * Which entries can be chosen where the caret is, keyed by the entry. Read
 * when the menu opens, the way the history is (#292, #291).
 *
 * Three modules answer it and none knows about the others:
 * `tableShapeAvailability` in `editor/table-shape.ts` for the seven Table
 * entries, `imageDescriptionAvailability` in `editor/image-description.ts`
 * for the eighth entry of Edit, and `footnoteAvailability` in
 * `editor/insert-footnote.ts` for the Footnote entry of Insert, and
 * `linkAvailability` in `app/link-dialog.ts` for the Link entry (#450), and
 * `copyAvailability` in `app/copy-markdown.ts` for Copy (#910). Each records what
 * its rules refuse and why.
 */
export type EntryAvailability = Readonly<Record<string, boolean>>;

/**
 * Every entry that is greyed from that reading, with the key it is greyed
 * from — the seven of the Table section, the image description in Edit, and
 * the footnote, the code block and the link in Insert.
 * The ids are the markup's, and a key the reading does not carry greys its
 * entry: a reading that forgot one fails safe, rather than offering a route
 * that would do nothing.
 */
const GREYABLE_ENTRIES: ReadonlyArray<readonly [id: string, key: string]> = [
  ['menu-rename', 'rename'],
  ['menu-copy', 'copy'],
  ['menu-image-description', 'imageDescription'],
  ['menu-insert-footnote', 'insertFootnote'],
  ['menu-insert-link', 'insertLink'],
  ['menu-insert-code-block', 'insertCodeBlock'],
  ['menu-table-add-row-above', 'addRowAbove'],
  ['menu-table-add-row-below', 'addRowBelow'],
  ['menu-table-delete-row', 'deleteRow'],
  ['menu-table-add-column-before', 'addColumnBefore'],
  ['menu-table-add-column-after', 'addColumnAfter'],
  ['menu-table-delete-column', 'deleteColumn'],
  ['menu-table-delete-table', 'deleteTable'],
];

/** A section header and the panel below it that it opens and folds. */
interface Section {
  readonly header: HTMLElement;
  readonly panel: HTMLElement;
}

function required(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`the menu markup has no #${id}`);
  return element;
}

/**
 * The sections, read from the markup: every `.menu-section` header names its
 * panel through `aria-controls`. A header whose panel is missing is a markup
 * error and throws here, at boot, rather than leaving a header that opens
 * nothing.
 */
function readSections(dropdown: HTMLElement): Section[] {
  return Array.from(dropdown.querySelectorAll<HTMLElement>('.menu-section'), (header) => ({
    header,
    panel: required(header.getAttribute('aria-controls') as string),
  }));
}

/**
 * The hamburger menu, as an accordion (#294): five section headers, each with
 * its panel directly below it — five, then six when #292 gave the shape of a
 * table a section of its own, and five again since #347 moved the one entry of
 * View onto a header control. Pressing a header opens its section, and the
 * headers below slide down; pressing it again folds it. One section is open at
 * a time, so opening one folds any other.
 *
 * Focus follows what was opened. Opening a section moves it to the first
 * entry that can be chosen. The menu always reopens with every section folded.
 * Escape closes the whole menu, which is the owner decision recorded on #294.
 *
 * `readHistory` and `readAvailability` are required rather than optional, so a
 * caller that forgot one does not build: without them Undo, Redo, the seven
 * Table entries and the image description would stay enabled over nothing.
 */
/**
 * The recent files list as the menu is opened, newest first, or `null` where
 * this build keeps no list (#381), which hides Open Recent altogether.
 */
export type RecentFilesReading = () => readonly string[] | null;

/**
 * Print beside each entry the chord it carries (#809, owner decision of
 * 2026-11-29, which reverses that of #390): the title of the entry, which is
 * its tooltip and which `applyChordLabels` has already respelled on a Mac, so
 * the printed chord and the tooltip are one text and one spelling. Hidden from
 * a screen reader, which is told the chord by `aria-keyshortcuts`. Once only,
 * so a second setup prints nothing twice.
 */
export function printMenuChords(root: ParentNode): void {
  for (const entry of Array.from(root.querySelectorAll<HTMLElement>('[aria-keyshortcuts]'))) {
    if (entry.querySelector('.menu-chord') !== null || !entry.title) continue;
    const chord = document.createElement('span');
    chord.className = 'menu-shortcut menu-chord';
    chord.setAttribute('aria-hidden', 'true');
    chord.textContent = entry.title;
    entry.appendChild(chord);
  }
}

export function setupMenu(
  callbacks: MenuCallbacks,
  readHistory: () => HistoryAvailability,
  readAvailability: () => EntryAvailability,
  readRecentFiles: RecentFilesReading = () => null,
): void {
  const toggle = required('menu-toggle');
  const dropdown = required('menu-dropdown');
  printMenuChords(dropdown);
  const sections = readSections(dropdown);
  const undoEntry = required('menu-undo') as HTMLButtonElement;
  const redoEntry = required('menu-redo') as HTMLButtonElement;
  const openRecent = required('menu-open-recent') as HTMLButtonElement;
  const greyableEntries = GREYABLE_ENTRIES.map(
    ([id, key]) => [required(id) as HTMLButtonElement, key] as const,
  );

  function isOpen(): boolean {
    return !dropdown.classList.contains('hidden');
  }

  function syncExpanded(): void {
    toggle.setAttribute('aria-expanded', isOpen() ? 'true' : 'false');
  }

  /** Opens the one panel given and folds every other, or folds them all for null. */
  function unfold(open: HTMLElement | null): void {
    recent.hide();
    metadata.hide();
    for (const section of sections) {
      section.panel.hidden = section.panel !== open;
      section.header.setAttribute('aria-expanded', String(section.panel === open));
    }
  }

  // Hover moves between sections once one is open (#362), in its own module.
  // A switch made by hover does what a press does, except that it moves focus
  // only when focus was already in the menu, and then to the header it opened,
  // so it never lands in the panel that just folded.
  const hover = installHoverSwitch(
    dropdown,
    sections,
    (section) => {
      const focusWasInside = dropdown.contains(document.activeElement);
      unfold(section.panel);
      if (focusWasInside) section.header.focus();
    },
    () => sections.find((section) => !section.panel.hidden) ?? null,
  );

  /**
   * Greys every entry that has nothing to do, so a press is never silent (the
   * #275 shape): Undo and Redo from the history (#295), and the seven Table
   * entries and the image description from where the caret is (#292, #291).
   *
   * **It runs as the menu opens, which is before any section can be opened and
   * so before a header moves focus to the first entry that can be chosen: that
   * selector skips disabled entries, and it must read the state this sets
   * rather than the state of the last opening.** Until #292 that order had no
   * witness — recorded as such — because Undo and Redo are the fifth
   * and sixth entries of Edit, and Find is enabled whichever way they are
   * greyed. **Add Row Above is the first entry of the Table section and is
   * greyed with the caret in a header row**, so the order is asserted now: a
   * row in `menu.test.ts` opens that section and expects focus on Add Row
   * Below.
   */
  const recent = installRecentMenu({
    trigger: openRecent,
    dropdown,
    read: () => readRecentFiles() ?? [],
    onOpen: callbacks.onOpenRecentFile,
    onClear: callbacks.onClearRecentFiles,
    closeMenu: () => close(),
  });
  const metadata = installMetadataMenu({
    trigger: required('menu-insert-metadata') as HTMLButtonElement,
    dropdown,
    onChoose: callbacks.onInsertMetadata,
    closeMenu: () => close(),
  });

  function refreshEntries(): void {
    const { canUndo, canRedo } = readHistory();
    undoEntry.disabled = !canUndo;
    redoEntry.disabled = !canRedo;
    const available = readAvailability();
    for (const [entry, key] of greyableEntries) entry.disabled = available[key] !== true;
    // Absent where the build keeps no list, greyed where the list is empty,
    // since an entry with nothing to do is greyed rather than silent.
    const list = readRecentFiles();
    openRecent.hidden = list === null;
    openRecent.disabled = list !== null && list.length === 0;
    openRecent.title = openRecent.disabled ? 'No recent files' : '';
  }

  function open(): void {
    refreshEntries();
    unfold(null);
    dropdown.classList.remove('hidden');
    syncExpanded();
  }

  /**
   * Hides the menu and folds its sections while it is hidden, so a menu
   * reopened shows no fold running. When focus was inside it, focus goes back
   * to the toggle: hiding an element does not move focus off it, and before
   * #294 a chosen entry kept focus while nobody could see it, so the next Tab
   * started from an invisible place. Focus that had already left the menu
   * stays where it is.
   */
  function close(): void {
    const focusWasInside = dropdown.contains(document.activeElement);
    hover.cancel();
    recent.hide();
    metadata.hide();
    dropdown.classList.add('hidden');
    unfold(null);
    syncExpanded();
    if (focusWasInside) toggle.focus();
  }

  toggle.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isOpen()) close();
    else open();
  });

  document.addEventListener('click', () => {
    if (isOpen()) close();
  });
  dropdown.addEventListener('click', (e) => {
    e.stopPropagation();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen()) close();
  });

  for (const section of sections) {
    section.header.addEventListener('click', () => {
      if (!section.panel.hidden) {
        unfold(null);
        return;
      }
      unfold(section.panel);
      section.panel.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
    });
  }

  // The menu closes before the command runs, so a command that takes focus
  // itself (the editor, a dialog, the search field) keeps it.
  function bind(id: string, cb: () => void) {
    required(id).addEventListener('click', () => {
      close();
      cb();
    });
  }

  bind('menu-new', callbacks.onNew);
  bind('menu-new-from-template', callbacks.onNewFromTemplate);
  bind('menu-open', callbacks.onOpen);
  bind('menu-save', callbacks.onSave);
  bind('menu-save-as', callbacks.onSaveAs);
  bind('menu-rename', callbacks.onRename);
  bind('menu-export-pdf', callbacks.onExportPdf);
  bind('menu-print', callbacks.onPrint);
  bind('menu-close', callbacks.onClose);
  bind('menu-find', callbacks.onFind);
  bind('menu-replace', callbacks.onReplace);
  bind('menu-find-next', callbacks.onFindNext);
  bind('menu-find-prev', callbacks.onFindPrevious);
  bind('menu-undo', callbacks.onUndo);
  bind('menu-redo', callbacks.onRedo);
  bind('menu-select-all', callbacks.onSelectAll);
  bind('menu-copy', callbacks.onCopy);
  bind('menu-copy-markdown', callbacks.onCopyAsMarkdown);
  bind('menu-format-toolbar', callbacks.onFormattingToolbar);
  bind('menu-image-description', callbacks.onImageDescription);
  bind('menu-insert-table', callbacks.onInsertTable);
  bind('menu-insert-media', callbacks.onInsertMedia);
  bind('menu-insert-link', callbacks.onInsertLink);
  bind('menu-insert-code-block', callbacks.onInsertCodeBlock);
  bind('menu-insert-checklist', callbacks.onInsertChecklist);
  bind('menu-insert-footnote', callbacks.onInsertFootnote);
  bind('menu-insert-horizontal-rule', callbacks.onInsertHorizontalRule);
  bind('menu-insert-emoji', callbacks.onInsertEmoji);
  bind('menu-table-add-row-above', callbacks.onAddRowAbove);
  bind('menu-table-add-row-below', callbacks.onAddRowBelow);
  bind('menu-table-delete-row', callbacks.onDeleteRow);
  bind('menu-table-add-column-before', callbacks.onAddColumnBefore);
  bind('menu-table-add-column-after', callbacks.onAddColumnAfter);
  bind('menu-table-delete-column', callbacks.onDeleteColumn);
  bind('menu-table-delete-table', callbacks.onDeleteTable);
  bind('menu-help-shortcuts', callbacks.onKeyboardShortcuts);
  bind('menu-help-guide', callbacks.onUserGuide);
  bind('menu-about', callbacks.onAbout);

  // **The one entry that leaves the menu open** (#360, owner decision of
  // 2026-09-18 on the artifact): spell check is a setting read in the menu
  // rather than an act that leaves it, so choosing it turns the state over in
  // place and the person sees On become Off. The menu closes the way it always
  // does from outside — a click outside the card, or Escape — or the person
  // goes on through it. Every other entry closes the menu before its command.
  required('menu-spellcheck').addEventListener('click', () => {
    callbacks.onToggleSpellcheck();
  });
}

export function setCloseEnabled(enabled: boolean): void {
  const btn = document.getElementById('menu-close') as HTMLButtonElement;
  if (!btn) return;
  btn.disabled = !enabled;
  btn.title = enabled ? 'Close current document' : 'No document to close';
}
