/**
 * The bounds of the reading of a metadata block (#912, owner decisions of
 * 2026-12-28). In a module of their own because the panel asks the first one
 * before it loads the reader, and importing it from the reader would bring
 * `yaml` into the main script.
 */

/**
 * The largest block that is read: 16 KB, counted in **bytes of UTF-8**, with
 * the line endings of the field, `\n`. Measured on #912 in WebView2, the worst
 * shape found took about 0.2 s to read and draw at this size, and 0.8 s at
 * 64 KB; the largest block of 2537 public files is 5043 bytes.
 */
export const MAX_BLOCK_BYTES = 16 * 1024;

/** The rows of the table; the longest real block measured on #912 needs 139. */
export const MAX_ROWS = 200;

/** The characters shown of one value. */
export const MAX_VALUE = 500;

/** The characters shown of one key. */
export const MAX_KEY = 100;

/** The items shown of a list written on one row. */
export const MAX_ITEMS = 50;

/** The levels of groups the table opens, the first one included. */
export const MAX_LEVELS = 5;

/**
 * How deep a block may be nested to be read at all, past which it is one that
 * could not be read. The part of `yaml` that builds the tree is recursive, and
 * a block nested some hundreds deep reaches the end of the stack; see
 * `nestedPastBound` in `metadata-reading.ts` for what that can do.
 */
export const MAX_NESTING = 64;

/**
 * The nodes, or the tokens, one walk of a block may meet. Over 3570 generated
 * shapes of 16 KB the most met was 1.5 a byte, on #912, so no block tried
 * reaches this; it is here so that a walk ends by a number in the code.
 */
export const MAX_NODES = 4 * MAX_BLOCK_BYTES;

/** Whether a block is over `MAX_BLOCK_BYTES`. A character is one byte or more. */
export function isOverBound(raw: string): boolean {
  if (raw.length > MAX_BLOCK_BYTES) return true;
  return new TextEncoder().encode(raw).length > MAX_BLOCK_BYTES;
}
