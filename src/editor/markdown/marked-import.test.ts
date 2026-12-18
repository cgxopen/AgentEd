import { marked } from 'marked';
import { describe, expect, it } from 'vitest';

// This file imports `marked` and nothing of AgentEd, as a module that lexes
// before `parse.ts` has run would. The `marked-through-the-repair` plugin of
// `vite.config.ts` resolves that import to `code-span-mask.ts`, so the repair
// of #870 is in place here too. On #870 a test shaped like this one,
// `kept-raw-html-scan.test.ts`, lexed with the rules of `marked` 15.
describe('an import of marked reads with the repair of the code-span mask (#870)', () => {
  it('holds the repaired rules on every flavour', () => {
    for (const rules of Object.values(marked.Lexer.rules.inline)) {
      const escapes = (rules as unknown as Record<string, RegExp>).anyPunctuation;
      expect(escapes.constructor.name).toBe('EscapeOutsideCode');
    }
  });

  it('reads the bold after a run of three backticks left open', () => {
    expect(marked.parseInline('```**d**`')).toBe('```<strong>d</strong>`');
  });
});
