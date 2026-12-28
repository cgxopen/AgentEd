/**
 * How a YAML 1.2 reader takes a metadata block (#912): the rows of the table
 * Read as, or why there is none. It reads and never writes: nothing here
 * answers a text for the file.
 *
 * **The one module that imports `yaml`**, loaded when a document with a block
 * first needs it, so the package stays out of the main script.
 *
 * **`toJS` is never called, nor anything that calls it** (`toJSON`, `parse`,
 * `JSON.stringify` of a node): on #912 a block of a question mark and a space
 * 1000 times, 2001 bytes, was parsed in about 5 ms and then held by `toJS` for
 * 257 s. The values are read off the parsed tree instead, by the walks below.
 * `metadata-reading.test.ts` holds both rules over the sources.
 */
import {
  Composer,
  type CST,
  type Document,
  isAlias,
  isMap,
  isScalar,
  isSeq,
  LineCounter,
  type Node,
  Parser,
} from 'yaml';
import {
  isOverBound,
  MAX_ITEMS,
  MAX_KEY,
  MAX_LEVELS,
  MAX_NESTING,
  MAX_NODES,
  MAX_ROWS,
  MAX_VALUE,
} from './metadata-bounds';
import { cut, type Kind, type Reading, type Row } from './metadata-reading-types';

/**
 * Read a block. **The last line needs its line ending**, which `raw` comes
 * without: a value marked to keep its final blank lines, `|+`, reads otherwise
 * without it. It is added here, so no caller can forget it.
 *
 * Throws on a block over the bound, which the caller asks before.
 */
export function readMetadata(raw: string): Reading {
  if (isOverBound(raw)) throw new RangeError('the metadata block is over the bound of its reader');
  const text = `${raw}\n`;
  const lines = new LineCounter();
  const lineAt = (offset: number) => lines.linePos(offset).line;
  const tokens = [...new Parser(lines.addNewLine).parse(text)];
  const tooDeep = nestedPastBound(tokens);
  if (tooDeep !== null) return { is: 'unreadable', line: lineAt(tooDeep) };
  const [doc, second] = documentsOf(tokens, text.length);
  // A line of `...` ends a document, and what is under it is another one.
  if (second !== undefined && doc.errors.length === 0) {
    return { is: 'unreadable', line: lineAt(second.range[0]) };
  }
  const nodes = nodesOf(doc);
  if (doc.errors.length > 0) return { is: 'unreadable', line: lineAt(firstError(doc, nodes)) };
  const targets = new Map<Node, Node>();
  const lost = resolveAliases(nodes, targets);
  if (lost !== null) return { is: 'unreadable', line: lineAt(lost) };
  const top = doc.contents;
  // `~` alone is a value somebody wrote; a comment alone has no value at all.
  if (top === null || (isScalar(top) && top.value === null && !top.source)) {
    return { is: 'nothing' };
  }
  if (!isMap(top)) return { is: 'not-keys' };
  if (top.items.length === 0) return { is: 'nothing' };
  return new TableRows(targets).of(top);
}

/**
 * Where the first token nested deeper than `MAX_NESTING` starts, or `null`.
 *
 * **Asked before the composer runs, because the composer is recursive** and
 * has no bound but the stack. `yaml` catches the overflow and reports it as an
 * error, and that is not enough: measured on #912 in Node 22, 16 KB of a dash
 * and a space, read after 16 KB of a question mark and a space, ended the
 * process ten times of ten, since the engine met the end of the stack while it
 * compiled a regular expression, which it does not throw. The same blocks did
 * not end the page in Chromium. The parser before it keeps a stack of its own.
 */
function nestedPastBound(tokens: readonly CST.Token[]): number | null {
  let first: number | null = null;
  const stack = tokens.map((token) => ({ token, depth: 0 }));
  for (let met = 0; stack.length > 0; met += 1) {
    if (met >= MAX_NODES) throw new RangeError('the metadata block holds too many tokens');
    const { token, depth } = stack.pop() as (typeof stack)[number];
    if (depth > MAX_NESTING) first = Math.min(first ?? token.offset, token.offset);
    else if (token.type === 'document') {
      if (token.value) stack.push({ token: token.value, depth });
    } else if ('items' in token) {
      for (const { key, value } of token.items) {
        if (key) stack.push({ token: key, depth: depth + 1 });
        if (value) stack.push({ token: value, depth: depth + 1 });
      }
    }
  }
  return first;
}

/** The first document of the block, and the second where there is one: the rest is not composed. */
function documentsOf(tokens: readonly CST.Token[], end: number): Document.Parsed[] {
  const documents: Document.Parsed[] = [];
  const options = { prettyErrors: false, logLevel: 'error', intAsBigInt: true } as const;
  // `true` answers a document for a text that holds none, a comment alone.
  for (const document of new Composer(options).compose(tokens, true, end)) {
    documents.push(document);
    if (documents.length === 2) break;
  }
  return documents;
}

/**
 * Every node of the tree in the order of the text, by a stack rather than by
 * recursion. An alias is a node and is not followed, so a node is met once.
 */
function nodesOf(doc: Document): Node[] {
  const found: Node[] = [];
  const stack: unknown[] = [doc.contents];
  while (stack.length > 0) {
    const node = stack.pop();
    if (isMap(node)) {
      for (let i = node.items.length - 1; i >= 0; i -= 1) {
        stack.push(node.items[i].value, node.items[i].key);
      }
    } else if (isSeq(node)) {
      for (let i = node.items.length - 1; i >= 0; i -= 1) stack.push(node.items[i]);
    } else if (!isScalar(node) && !isAlias(node)) continue;
    if (found.length >= MAX_NODES) throw new RangeError('the metadata block holds too many nodes');
    found.push(node as Node);
  }
  return found;
}

/**
 * Where the first error stands. **A quote left open is reported by `yaml`
 * where the text ends**, which is never the line to look at, so the start of
 * the quoted value is taken instead: the last one of the text, since nothing
 * opens after a quote that never closes.
 */
function firstError(doc: Document, nodes: readonly Node[]): number {
  let first = Number.POSITIVE_INFINITY;
  for (const error of doc.errors) {
    const openQuote = error.code === 'MISSING_CHAR' && /^Missing closing ["']/.test(error.message);
    first = Math.min(first, openQuote ? lastQuote(nodes, error.pos[0]) : error.pos[0]);
  }
  return first;
}

function lastQuote(nodes: readonly Node[], end: number): number {
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const node = nodes[i];
    const quoted = isScalar(node) && (node.type === 'QUOTE_DOUBLE' || node.type === 'QUOTE_SINGLE');
    if (quoted && node.range) return node.range[0];
  }
  return end;
}

/**
 * Find what each alias names, the last anchor of that name before it, and
 * write it in `targets`. Answers where the first alias that names nothing
 * stands, or `null`: `yaml` says so in `toJS` alone.
 */
function resolveAliases(nodes: readonly Node[], targets: Map<Node, Node>): number | null {
  const anchors = new Map<string, Node>();
  for (const node of nodes) {
    if (isAlias(node)) {
      const target = anchors.get(node.source);
      if (target === undefined) return node.range?.[0] ?? 0;
      targets.set(node, target);
    } else if (node.anchor) anchors.set(node.anchor, node);
  }
  return null;
}

/**
 * The rows, in the order of the block. `under` and `add` call each other, at
 * most `MAX_LEVELS` deep and for at most `MAX_ROWS` rows in all, so an alias
 * that names a group holding it ends as any deep group does.
 */
class TableRows {
  private readonly rows: Row[] = [];
  private readonly targets: ReadonlyMap<Node, Node>;
  private more = false;

  constructor(targets: ReadonlyMap<Node, Node>) {
    this.targets = targets;
  }

  of(top: Node): Reading {
    this.under(top, 0);
    return { is: 'table', rows: this.rows, more: this.more };
  }

  /** The node itself, or what it names where it is an alias. */
  private real(node: unknown): unknown {
    return isAlias(node) ? this.targets.get(node) : node;
  }

  private under(node: unknown, level: number): void {
    if (isMap(node)) {
      for (const pair of node.items) {
        if (!this.add(this.keyText(pair.key), this.real(pair.value), level)) return;
      }
    } else if (isSeq(node)) {
      for (const [i, item] of node.items.entries()) {
        if (!this.add(String(i + 1), this.real(item), level)) return;
      }
    }
  }

  /** Add one key and what is under it; `false` once the table is full. */
  private add(key: string, node: unknown, level: number): boolean {
    if (this.rows.length >= MAX_ROWS) {
      this.more = true;
      return false;
    }
    const push = (kind: Kind, value: string) => this.rows.push({ level, key, kind, value });
    if (isScalar(node)) {
      const { kind, text } = scalarText(node.value, node.source);
      push(kind, cut(text, MAX_VALUE));
    } else if (isSeq(node) && node.items.every((item) => this.isPlain(item))) {
      push('list', this.listText(node.items));
    } else if (isMap(node) || isSeq(node)) {
      const deep = level + 1 >= MAX_LEVELS && node.items.length > 0;
      push(isMap(node) ? 'group of keys' : 'list', deep ? `${node.items.length} not shown` : '');
      if (!deep) this.under(node, level + 1);
    } else push('empty', '');
    return true;
  }

  private isPlain(item: unknown): boolean {
    const node = this.real(item);
    return node === null || node === undefined || isScalar(node);
  }

  /** A list of plain values on one row; an item a comma would split is quoted. */
  private listText(items: readonly unknown[]): string {
    const shown = items.slice(0, MAX_ITEMS).map((item) => {
      const node = this.real(item);
      if (!isScalar(node)) return '';
      const { kind, text } = scalarText(node.value, node.source);
      return kind === 'text' && /^$|[,\n]/.test(text) ? quoted(text) : text;
    });
    const left = items.length - shown.length;
    return cut(shown.join(', '), MAX_VALUE) + (left > 0 ? ` and ${left} more` : '');
  }

  private keyText(key: unknown): string {
    const node = this.real(key);
    if (isScalar(node)) return cut(scalarText(node.value, node.source).text, MAX_KEY);
    return isMap(node) || isSeq(node) ? '(a group or a list)' : '';
  }
}

function scalarText(value: unknown, source: string | undefined): { kind: Kind; text: string } {
  if (value === null || value === undefined) return { kind: 'empty', text: '' };
  if (typeof value === 'boolean') return { kind: 'true/false', text: String(value) };
  if (typeof value === 'number' || typeof value === 'bigint') {
    return { kind: 'number', text: String(value) };
  }
  return { kind: 'text', text: typeof value === 'string' ? value : (source ?? '') };
}

function quoted(text: string): string {
  return `"${text.replace(/["\\]/g, '\\$&').replace(/\n/g, '\\n')}"`;
}
