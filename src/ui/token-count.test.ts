import { describe, expect, it } from 'vitest';
import { parseMarkdown, saveMarkdown } from '../formats/plain';
import type { PlatformIO } from '../platform/types';
import {
  COUNT_BOUND_MS,
  fileAsSaved,
  movedFigure,
  OPEN_BOUND_MS,
  TokenFigure,
  tooltipFor,
} from './token-count';

/** A platform that keeps the one text a save writes. */
function writer(): { io: PlatformIO; written: () => string } {
  let text = '';
  const io = {
    saveFile: async (_path: string, content: string) => {
      text = content;
    },
    canWriteCompanions: async () => true,
  } as unknown as PlatformIO;
  return { io, written: () => text };
}

describe('fileAsSaved — the text a save writes (#848)', () => {
  const FILES: Array<[string, string]> = [
    ['LF', '---\ntitle: A\n---\n\n# Head\n\nText.\n'],
    ['CRLF', '---\r\ntitle: A\r\n---\r\n\r\n# Head\r\n\r\nText.\r\n'],
    ['a byte order mark', '﻿# Head\n\nText.\n'],
    ['no final newline', '# Head\n\nText.'],
  ];
  for (const [name, text] of FILES) {
    it(`is the text saveMarkdown writes, with ${name}`, async () => {
      const { document } = parseMarkdown(text, '/d/a.md');
      const { io, written } = writer();
      const result = await saveMarkdown(document, io);
      expect(fileAsSaved(document)).toBe(result.writtenText);
      expect(written()).toBe(text);
    });
  }
});

describe('movedFigure — the last count moved by the quick count (#848, route D)', () => {
  const base = { exact: 919, quick: { all: 589, block: 0 } };

  it('reads the count itself when nothing moved, as after an undo back to it', () => {
    expect(movedFigure(base, { all: 589, block: 0 })).toBe(919);
  });

  it('adds what the quick count gained', () => {
    expect(movedFigure(base, { all: 604, block: 0 })).toBe(934);
  });

  it('shrinks the text part in proportion when the quick count falls', () => {
    expect(movedFigure(base, { all: 374, block: 0 })).toBe(Math.round((919 * 374) / 589));
  });

  it('reads 0 for a document emptied, with no block', () => {
    expect(movedFigure(base, { all: 0, block: 0 })).toBe(0);
  });

  it('reads the block alone for a document emptied under a block', () => {
    const withBlock = { exact: 700, quick: { all: 600, block: 60 } };
    expect(movedFigure(withBlock, { all: 60, block: 60 })).toBe(60);
  });

  it('follows a block written in the panel exactly', () => {
    const withBlock = { exact: 700, quick: { all: 600, block: 60 } };
    expect(movedFigure(withBlock, { all: 610, block: 70 })).toBe(710);
  });
});

describe('TokenFigure — the states of the figure (#848)', () => {
  const quick = { all: 100, block: 0 };

  it('has no figure before the count at open, then the count', () => {
    const figure = new TokenFigure();
    figure.arrive(5);
    expect(figure.figure(quick, true)).toEqual({ tokens: null, state: 'counted' });
    expect(figure.mayCount()).toBe(true);
    figure.counted(130, 3, quick, false);
    expect(figure.figure(quick, true)).toEqual({ tokens: 130, state: 'counted' });
  });

  it('is moved after an edit, and counted again after the next count', () => {
    const figure = new TokenFigure();
    figure.arrive(5);
    figure.counted(130, 3, quick, false);
    figure.edit();
    expect(figure.figure({ all: 110, block: 0 }, true)).toEqual({ tokens: 140, state: 'moved' });
    figure.counted(141, 3, { all: 110, block: 0 }, false);
    expect(figure.figure({ all: 110, block: 0 }, true)).toEqual({ tokens: 141, state: 'counted' });
  });

  it('a slow open makes the file large: the quick count until a save', () => {
    const figure = new TokenFigure();
    figure.arrive(OPEN_BOUND_MS + 1);
    expect(figure.mayCount()).toBe(false);
    expect(figure.figure(quick, true)).toEqual({ tokens: 100, state: 'large-unsaved' });
  });

  it('an open of exactly the bound is not large', () => {
    const figure = new TokenFigure();
    figure.arrive(OPEN_BOUND_MS);
    expect(figure.mayCount()).toBe(true);
  });

  it('a large file saved: counted, then moved with the words of a save', () => {
    const figure = new TokenFigure();
    figure.arrive(OPEN_BOUND_MS + 1);
    figure.counted(130, COUNT_BOUND_MS + 1, quick, false);
    expect(figure.figure(quick, true)).toEqual({ tokens: 130, state: 'counted' });
    figure.edit();
    expect(figure.mayCount()).toBe(false);
    expect(figure.figure({ all: 110, block: 0 }, true)).toEqual({
      tokens: 140,
      state: 'large-saved',
    });
  });

  it('a large file whose count at a save took less than the bound is no longer large', () => {
    const figure = new TokenFigure();
    figure.arrive(OPEN_BOUND_MS + 1);
    figure.counted(130, COUNT_BOUND_MS, quick, false);
    figure.edit();
    expect(figure.mayCount()).toBe(true);
  });

  it('a count past the bound stops the counts at a pause', () => {
    const figure = new TokenFigure();
    figure.arrive(5);
    figure.counted(130, COUNT_BOUND_MS + 1, quick, false);
    figure.edit();
    expect(figure.mayCount()).toBe(false);
  });

  it('a paste or a drop that took longer than the bound of an open makes the file large', () => {
    const figure = new TokenFigure();
    figure.arrive(5);
    figure.counted(130, 1, quick, false);
    figure.pasted(OPEN_BOUND_MS);
    expect(figure.mayCount()).toBe(true);
    figure.pasted(OPEN_BOUND_MS + 1);
    figure.edit();
    expect(figure.mayCount()).toBe(false);
    expect(figure.figure({ all: 9000, block: 0 }, true).state).toBe('large-saved');
  });

  it('says the figure is estimated while the encoder is not loaded', () => {
    const figure = new TokenFigure();
    figure.arrive(5);
    expect(figure.figure(quick, false)).toEqual({ tokens: 100, state: 'estimated' });
  });
});

describe('tooltipFor — the words approved on 2026-12-17 (#848)', () => {
  it('says each state word for word', () => {
    expect(tooltipFor('counted', '919', 'cl100k_base')).toBe(
      '919 tokens (cl100k_base) in the file as it would be saved',
    );
    expect(tooltipFor('moved', '935', 'cl100k_base')).toBe(
      'About 935 tokens (cl100k_base) in the file as it would be saved, counted again when you pause',
    );
    expect(tooltipFor('large-unsaved', '3,922', 'cl100k_base')).toBe(
      'About 3,922 tokens (cl100k_base) in the metadata and the text shown. The whole file is counted when you save',
    );
    expect(tooltipFor('large-saved', '75,081', 'cl100k_base')).toBe(
      'About 75,081 tokens (cl100k_base) in the file as it would be saved, counted again when you save',
    );
    expect(tooltipFor('estimated', '230', 'cl100k_base')).toBe(
      'About 230 tokens, estimated from the length of the text',
    );
  });
});
