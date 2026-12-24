// Throwaway for #910: the documents of the run.
import { mkdirSync, writeFileSync } from 'node:fs';
const dir = process.argv[2]; mkdirSync(dir, { recursive: true });
const a = '---\ntitle: Clip\n---\n\n# A heading\n\nPlain **bold** word.\n\n| H1 | H2 |\n| --- | --- |\n| a1 | b1 |\n';
writeFileSync(`${dir}/a.md`, a);
writeFileSync(`${dir}/crlf.md`, `\ufeff${a.replace(/\n/g, '\r\n')}`);
let big = '% Notes\n';
for (let v = 0; v < 1300; v += 1) {
  big += `\n# Version ${v}\n\n## Language\n\n`;
  for (let i = 0; i < 9; i += 1) big += `- [Fix \`std::item::${v}_${i}\` on a target](https://example.com/pull/${v}${i}) with some words after it\n`;
}
writeFileSync(`${dir}/big.md`, big); console.log('big', big.length);
