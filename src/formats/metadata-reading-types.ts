/**
 * What the reading of a metadata block answers (#912), apart from the reader
 * so that the panel can name it without loading `yaml`.
 */

export type Kind = 'text' | 'number' | 'true/false' | 'list' | 'empty' | 'group of keys';

export interface Row {
  /** How far the key is indented: 0 for a key of the block itself. */
  readonly level: number;
  readonly key: string;
  readonly kind: Kind;
  readonly value: string;
}

export type Reading =
  /** `more` when the block holds rows past `MAX_ROWS`. */
  | { readonly is: 'table'; readonly rows: readonly Row[]; readonly more: boolean }
  /** A comment alone, or a group with no key in it. */
  | { readonly is: 'nothing' }
  | { readonly is: 'not-keys' }
  /** `line` counts from 1 in the text handed over. */
  | { readonly is: 'unreadable'; readonly line: number };

/** At most `max` characters, never half of a pair, with a mark where text is left out. */
export function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '')}…`;
}
