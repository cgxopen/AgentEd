// Spike for step zero of #912, never merged. The only module that imports yaml.
import {
  type Document,
  isAlias,
  isMap,
  isScalar,
  isSeq,
  LineCounter,
  type Node,
  type Pair,
  parseDocument,
} from 'yaml';

export type Kind = 'text' | 'number' | 'true/false' | 'list' | 'empty' | 'group of keys';
export interface Row {
  readonly depth: number;
  readonly key: string;
  readonly kind: Kind;
  readonly value: string;
}
export type Reading =
  | { readonly is: 'table'; readonly rows: readonly Row[]; readonly more: boolean }
  | { readonly is: 'nothing' }
  | { readonly is: 'not-keys' }
  | { readonly is: 'unreadable'; readonly line: number };

export const MAX_ROWS = 200;
export const MAX_VALUE = 500;
export const MAX_KEY = 100;
export const MAX_DEPTH = 5;
export const MAX_ITEMS = 50;

export const cut = (text: string, max: number): string =>
  text.length <= max ? text : `${text.slice(0, max)}…`;

/** Every node of the tree, in the order of the text, with a stack of its own. */
function* nodesOf(doc: Document): Generator<Node> {
  const stack: unknown[] = [doc.contents];
  while (stack.length > 0) {
    const node = stack.pop();
    if (isMap(node)) {
      yield node;
      for (let i = node.items.length - 1; i >= 0; i -= 1) {
        const pair = node.items[i] as Pair;
        stack.push(pair.value, pair.key);
      }
    } else if (isSeq(node)) {
      yield node;
      for (let i = node.items.length - 1; i >= 0; i -= 1) stack.push(node.items[i]);
    } else if (isScalar(node) || isAlias(node)) yield node;
  }
}

/**
 * Where the first error is. An open quote is reported where the text ends, so
 * the start of the quoted value is taken instead.
 */
function errorAt(doc: Document): number {
  let at = Number.POSITIVE_INFINITY;
  for (const error of doc.errors) {
    let pos = error.pos[0];
    if (error.code === 'MISSING_CHAR' && error.message.startsWith('Missing closing')) {
      for (const node of nodesOf(doc)) {
        const start = node.range?.[0] ?? pos;
        if (isScalar(node) && String(node.type).startsWith('QUOTE') && start < error.pos[0]) {
          pos = start;
        }
      }
    }
    at = Math.min(at, pos);
    if (at === 0) break;
  }
  return at;
}

/** Reads `text`, which ends with a line ending. Never calls `toJS`: `? ` a thousand times holds it for minutes. */
export function readMetadata(text: string): Reading {
  const lines = new LineCounter();
  const doc = parseDocument(text, {
    lineCounter: lines,
    prettyErrors: false,
    logLevel: 'silent',
    intAsBigInt: true,
  });
  if (doc.errors.length > 0) return { is: 'unreadable', line: lines.linePos(errorAt(doc)).line };
  const anchors = new Map<string, Node>();
  const targets = new Map<Node, Node>();
  for (const node of nodesOf(doc)) {
    if (isAlias(node)) {
      const target = anchors.get(node.source);
      if (!target) return { is: 'unreadable', line: lines.linePos(node.range?.[0] ?? 0).line };
      targets.set(node, target);
    } else if (node.anchor) anchors.set(node.anchor, node);
  }
  const contents = doc.contents;
  if (contents === null || (isScalar(contents) && contents.value === null)) {
    return { is: 'nothing' };
  }
  if (!isMap(contents)) return { is: 'not-keys' };
  return new Table(targets).of(contents);
}

class Table {
  private readonly rows: Row[] = [];
  private more = false;
  private readonly targets: ReadonlyMap<Node, Node>;
  constructor(targets: ReadonlyMap<Node, Node>) {
    this.targets = targets;
  }

  of(map: Node): Reading {
    this.under(map, 0);
    return { is: 'table', rows: this.rows, more: this.more };
  }

  private real(node: unknown): unknown {
    return isAlias(node) ? this.targets.get(node) : node;
  }

  private under(node: unknown, depth: number): void {
    if (isMap(node)) {
      for (const item of node.items) {
        if (!this.add(this.keyText(item.key), item.value, depth)) return;
      }
    } else if (isSeq(node)) {
      for (let i = 0; i < node.items.length; i += 1) {
        if (!this.add(String(i + 1), node.items[i], depth)) return;
      }
    }
  }

  private add(key: string, raw: unknown, depth: number): boolean {
    if (this.rows.length >= MAX_ROWS) {
      this.more = true;
      return false;
    }
    const node = this.real(raw);
    const push = (kind: Kind, value: string) => this.rows.push({ depth, key, kind, value });
    if (isMap(node) || isSeq(node)) {
      const kind = isMap(node) ? 'group of keys' : 'list';
      const n = node.items.length;
      const plain = isSeq(node) && node.items.every((item) => isScalar(this.real(item)));
      if (plain) push(kind, this.listText(node.items));
      else if (depth + 1 >= MAX_DEPTH) push(kind, `${n} inside, not shown`);
      else {
        push(kind, '');
        this.under(node, depth + 1);
      }
    } else if (isScalar(node)) push(...scalarText(node.value, node.source));
    else push('empty', '');
    return true;
  }

  private listText(items: readonly unknown[]): string {
    const shown = items.slice(0, MAX_ITEMS).map((item) => {
      const node = this.real(item);
      const text = isScalar(node) ? scalarText(node.value, node.source)[1] : '';
      return /[,\n]|^$/.test(text) ? JSON.stringify(text) : text;
    });
    const left = items.length - shown.length;
    return cut(shown.join(', '), MAX_VALUE) + (left > 0 ? ` and ${left} more` : '');
  }

  private keyText(raw: unknown): string {
    const node = this.real(raw);
    if (isScalar(node)) return cut(scalarText(node.value, node.source)[1], MAX_KEY);
    return isMap(node) || isSeq(node) ? '(a group or a list)' : '';
  }
}

function scalarText(value: unknown, source: string | undefined): [Kind, string] {
  if (value === null || value === undefined) return ['empty', ''];
  if (typeof value === 'boolean') return ['true/false', String(value)];
  if (typeof value === 'number' || typeof value === 'bigint') return ['number', String(value)];
  return ['text', cut(typeof value === 'string' ? value : (source ?? ''), MAX_VALUE)];
}
