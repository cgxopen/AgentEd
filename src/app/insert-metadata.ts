import { splitFrontmatter } from '../formats/frontmatter';
import { basename, stripExtension } from '../platform/paths';
import { AGENT_INSTRUCTIONS_SEED, getTemplate, type MetadataBlockKind } from '../templates';
import type { FrontmatterPanel } from '../ui/frontmatter-panel';
import type { AppState } from './state';

/**
 * Insert Metadata (#297): the route that gives a document already open a
 * metadata block, which before it could only be had by starting a new document
 * from the Document with Metadata template.
 *
 * **The block is the template block, read from the template rather than
 * restated**, so the two routes cannot drift apart. The one line that differs
 * is the title, by owner decision on #297: a document that has a file takes its
 * title from the file name, and one that has no file yet keeps `Untitled`, as
 * the template writes it. `insert-metadata.test.ts` pins that every other line
 * equals the template.
 *
 * **Not empty, and measured rather than preferred.** On the #297 step zero an
 * empty block made the panel appear and wrote nothing, because `assembleMarkdown`
 * dropped a block whose text was empty. #304 made an empty block a block, so it
 * now reaches the file; the route still writes the template block, as #297
 * decided.
 *
 * **Two blocks since #715**, both chosen by the person from the menu: Document,
 * the template block above, and Agent instructions, read from its seed beside
 * the templates. Nothing here looks at the file name to choose one, and the
 * panel checks neither: the choice is an explicit command, not a detection.
 */

/**
 * The id is kept as it was through the #403 rename, deliberately: it is not
 * user-visible, and it is the seam this route reads the block by. Renaming it
 * would move this constant and three call sites in tests for nothing the person
 * sees, and the one thing that must not drift is the link itself.
 */
const TEMPLATE_ID = 'blank-frontmatter';

/** The line of the block that carries the title. */
const TITLE_LINE = /^title:.*$/m;

/** The metadata block the Document with Metadata template starts with. */
function templateBlock(): string {
  const template = getTemplate(TEMPLATE_ID);
  const block = template ? splitFrontmatter(template.body).raw : null;
  if (block === null || !TITLE_LINE.test(block)) {
    throw new Error(
      'the Document with Metadata template no longer starts with a block holding a title',
    );
  }
  return block;
}

/**
 * The Agent instructions block (#715), `name:` and `description:` with no value.
 * `name` is not taken from the file name, unlike the title of the document
 * block: a skill file is named `SKILL.md`, and its name is its folder.
 */
function agentBlock(): string {
  const block = splitFrontmatter(AGENT_INSTRUCTIONS_SEED).raw;
  if (block === null) throw new Error('the Agent instructions seed no longer holds a block');
  return block;
}

/** Words YAML reads as a boolean or as null rather than as text. */
const YAML_RESERVED = /^(true|false|yes|no|on|off|y|n|null|~)$/i;

/** A name YAML reads back as the same text when written plainly after `title: `. */
const YAML_PLAIN = /^\p{L}[\p{L}\p{N} _.()-]*$/u;

/**
 * The title as YAML text. Plain when YAML would read it back unchanged, and
 * single-quoted otherwise, with any single quote doubled: a name that YAML
 * would type as a boolean, a number or a date, one holding `: ` or ` #`, and one
 * starting with an indicator character are all quoted, because the route must
 * not write a line that reads back as something else. This is not validation of
 * the block; it keeps the one line the route writes itself honest.
 */
export function yamlTitle(name: string): string {
  if (YAML_PLAIN.test(name) && !/\s$/.test(name) && !YAML_RESERVED.test(name)) return name;
  return `'${name.replace(/'/g, "''")}'`;
}

/**
 * The block Insert Metadata writes for a document at `filePath`. For Document,
 * the template block, with the title taken from the file name when there is
 * one; a name with nothing left once the extension is gone keeps the template
 * title. For Agent instructions, the seed block as it is, whatever the file.
 */
export function metadataBlockFor(
  filePath: string | null,
  kind: MetadataBlockKind = 'document',
): string {
  if (kind === 'agent') return agentBlock();
  const block = templateBlock();
  const name = filePath === null ? '' : stripExtension(basename(filePath));
  if (name === '') return block;
  // A function rather than a replacement string, so a `$` in a file name is
  // written as a `$` and not read as a replacement pattern.
  return block.replace(TITLE_LINE, () => `title: ${yamlTitle(name)}`);
}

/**
 * Gives the document its block when it has none, and in either case shows the
 * panel with focus in its field. **A document that already has a block is left
 * exactly as it is** (owner decision (c) on #297), whichever block was asked
 * for: the entries stay active and open the panel, and change nothing in the
 * document.
 */
export function insertMetadata(
  state: AppState,
  panel: FrontmatterPanel,
  kind: MetadataBlockKind = 'document',
): void {
  if (state.frontmatter === null) {
    state.frontmatter = metadataBlockFor(state.filePath, kind);
    panel.refresh('block');
    // Asked rather than set (#441). A block added is always a difference,
    // and deleting it again by hand clears the mark, since this is outside
    // undo.
    state.refreshModified();
  }
  panel.reveal();
}

export interface MetadataMenuCallbacks {
  readonly onInsertMetadata: (kind: MetadataBlockKind) => void;
}

/**
 * The menu mapping, as one object `main.ts` spreads into `setupMenu`, so the
 * tests drive the same object rather than restating it.
 */
export function metadataMenuCallbacks(
  state: AppState,
  panel: FrontmatterPanel,
): MetadataMenuCallbacks {
  return { onInsertMetadata: (kind) => insertMetadata(state, panel, kind) };
}
