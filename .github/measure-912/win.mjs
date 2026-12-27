// Throwaway for #912. usage: node win.mjs <exes> <shots>. Drives the built application in WebView2 through its debugging port.
import { spawn, execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
const [exes, shots] = process.argv.slice(2).map((p) => resolve(p));
mkdirSync(shots, { recursive: true });
const docs = resolve('docs'); mkdirSync(docs, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
let port = 9300;
const write = (name, raw, eol = '\n') => { const p = `${docs}\\${name}.md`; writeFileSync(p, `---\n${raw}\n---\n\n# Title\n\nBody text.\n`.replace(/\n/g, eol)); return p; };
async function start(kind, file) {
  port += 1;
  const at = Date.now();
  const p = spawn(`${exes}\\${kind}.exe`, file ? [file] : [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`, WEBVIEW2_USER_DATA_FOLDER: `${docs}\\data-${kind}` } });
  let b = null;
  for (let i = 0; i < 100 && !b; i += 1) { await wait(100); b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 2000 }).catch(() => null); }
  if (!b) throw new Error('no debugging port');
  let page; for (let i = 0; i < 50 && !page; i += 1) { page = b.contexts()[0]?.pages().find((x) => x.url().includes('tauri')); if (!page) await wait(100); }
  await page.waitForFunction(() => document.querySelector('#editor .tiptap'));
  return { page, at, stop: async () => { await b.close().catch(() => {}); try { execSync(`taskkill /PID ${p.pid} /T /F`, { stdio: 'ignore' }); } catch {} await wait(400); } };
}
const real = (n) => { let s = 'name: a\ndescription: Use when the user asks for it\ntags: [a, b, c]\n', i = 0; while (s.length < n) s += `field${i++}:\n  owner: someone\n  note: "a value of some words, quoted"\n  items: [one, two, three]\n`; s = s.slice(0, n); return s.slice(0, s.lastIndexOf('\nfield') > 0 ? s.lastIndexOf('\nfield') : n); };
const state = (page) => page.evaluate(() => ({ note: document.getElementById('metadata-note').hidden ? null : document.getElementById('metadata-note').textContent.trim().slice(0, 90), rows: document.querySelectorAll('#metadata-table tbody tr').length, marked: !document.getElementById('modified-indicator').classList.contains('hidden'), m: window.__m912 }));
const log = (...a) => console.log(...a);
const part = async (name, f) => { try { log(`\n## ${name}`); await f(); } catch (e) { log('FAILED', name, e.message.slice(0, 300)); } };

await part('start, ms from the spawn, 12 launches each, interleaved; the first of each left out', async () => {
  const file = write('start', real(266)); const plain = `${docs}\\plain.md`; writeFileSync(plain, '# Title\n\nBody.\n'); const t = {};
  for (let r = 0; r < 13; r += 1) for (const kind of ['main', 'lazy', 'eager']) for (const [w, f] of [['block', file], ['plain', plain]]) {
    if (w === 'plain' && r % 2) continue;
    const a = await start(kind, f); await wait(500);
    const m = await a.page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; const s = performance.getEntriesByType('resource').filter((x) => /metadata-reading/.test(x.name))[0]; return { o: performance.timeOrigin, dcl: n.domContentLoadedEventEnd, di: n.domInteractive, fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0, load: window.__m912?.load ?? 0, read: window.__m912?.read ?? 0, draw: window.__m912?.draw ?? 0, res: s ? s.responseEnd - s.startTime : 0 }; });
    if (r > 0) { const k = `${kind} ${w}`; t[k] ??= { fcp: [], dcl: [], script: [], load: [], read: [], draw: [] }; t[k].fcp.push(m.o + m.fcp - a.at); t[k].dcl.push(m.o + m.dcl - a.at); t[k].script.push(m.dcl - m.di); t[k].load.push(m.load); t[k].read.push(m.read); t[k].draw.push(m.draw); }
    await a.stop();
  }
  for (const [k, v] of Object.entries(t)) log(k, Object.entries(v).map(([n, a]) => `${n} ${med(a).toFixed(1)} (${Math.min(...a).toFixed(0)}-${Math.max(...a).toFixed(0)})`).join('  '), `n=${v.fcp.length}`);
});
await part('read and draw by size, ms, 15 each, median (min-max)', async () => {
  const a = await start('lazy', write('sizes', 'name: a')); await wait(800); await a.page.evaluate(() => { window.__m912max = 1e9; document.getElementById('frontmatter-panel').open = true; });
  log('userAgent', await a.page.evaluate(() => navigator.userAgent));
  const set = (raw) => a.page.evaluate(async (v) => { window.__m912 = null; const t = document.getElementById('frontmatter-input'); t.value = v; t.dispatchEvent(new Event('input')); const s = performance.now(); t.dispatchEvent(new Event('change')); while (!window.__m912 && performance.now() - s < 60000) await new Promise((r) => setTimeout(r, 5)); return window.__m912; }, raw);
  const shapes = { real, brackets: (n) => '[]'.repeat(n / 2), pipes: (n) => `a: ${'|\n'.repeat(n / 2)}`, keys: (n) => { let s = '', i = 0; while (s.length < n - 12) s += `k${i++}: 1\n`; return s.trim(); }, dashes: (n) => '- '.repeat(n / 2), questions: (n) => '? '.repeat(n / 2) };
  for (const [name, f] of Object.entries(shapes)) for (const n of name === 'real' ? [266, 5120, 16384, 65536] : [16384, 65536]) {
    const r = [], d = []; let is, k; for (let i = 0; i < (n > 20000 ? 5 : 15); i += 1) { const m = await set(f(n) + (i % 2 ? '' : ' ')); r.push(m.read); d.push(m.draw); is = m.is; k = m.bytes; }
    log(`${name} ${k} chars ${is}: read ${med(r).toFixed(1)} (${Math.min(...r).toFixed(1)}-${Math.max(...r).toFixed(1)})  draw ${med(d).toFixed(1)} (${Math.min(...d).toFixed(1)}-${Math.max(...d).toFixed(1)}) rows ${await a.page.evaluate(() => document.querySelectorAll('#metadata-table tbody tr').length)}`);
  }
  await a.stop();
});
let laughs = 'a0: &a0 [x,x,x,x,x,x,x,x,x]\n'; for (let i = 1; i < 9; i += 1) laughs += `a${i}: &a${i} [${Array(9).fill(`*a${i - 1}`).join(',')}]\n`;
await part('hostile files opened from the command line, bound at 16 KB; then a key typed in the document', async () => {
  for (const [name, raw] of Object.entries({ laughs: laughs.trim(), dash5000: '- '.repeat(5000), dash20000: '- '.repeat(20000), question1000: '? '.repeat(1000), line16k: `a: ${'x'.repeat(16000)}`, line1M: `a: ${'x'.repeat(1048576)}`, brackets16k: '[]'.repeat(8190) })) {
    const f = write(`h-${name}`, raw); const a = await start('lazy', f); await wait(1500); const t = Date.now();
    await a.page.focus('#editor .tiptap'); await a.page.keyboard.type('Q'); const alive = await a.page.evaluate(() => document.querySelector('#editor .tiptap').textContent.includes('Q'));
    log(name, raw.length, 'key answered', alive, `${Date.now() - t} ms`, JSON.stringify(await state(a.page))); await a.stop();
  }
});
await part('a save after one edit undone by hand, bytes against the file as it was', async () => {
  const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 12);
  for (const [name, raw, eol] of [['s-good', 'name: a\nversion: 1.10  # c\ntags:   [a,b]'], ['s-crlf', 'name: a\ntags: x', '\r\n'], ['s-space', 'name: a\ndescription:Use it'], ['s-semi', 'name; a\nb: 1'], ['s-quote', 'name: "a\nb: 1'], ['s-twice', 'name: a\nname: b'], ['s-list', '- a\n- b'], ['s-text', 'just words'], ['s-comment', '# only']]) {
    const f = write(name, raw, eol); const before = sha(f); const a = await start('lazy', f); await wait(700); const arrived = (await state(a.page)).marked;
    await a.page.focus('#editor .tiptap'); await a.page.keyboard.press('Control+z'); const afterUndo = (await state(a.page)).marked;
    await a.page.keyboard.press('Control+s'); await wait(700); const s = await state(a.page); log(name, 'marked at open', arrived, 'after Ctrl+Z', afterUndo, 'same bytes after save', sha(f) === before, 'note', s.note); await a.stop();
  }
});
await part('captures', async () => {
  for (const [name, raw] of [['table', 'name: word-of-the-day\ndescription: Use when the user asks for the word of the day\nversion: 1.10\ntags: docs\nrelease: 2026-12-27\npublished: no\nmetadata:\n  author: me'], ['note', 'name: word-of-the-day\ndescription:Use when the user asks for the word of the day\nversion: 1.10']]) {
    const a = await start('lazy', write(`c-${name}`, raw)); await wait(900); await a.page.screenshot({ path: `${shots}/${name}-folded.png` }); await a.page.evaluate(() => { document.getElementById('frontmatter-panel').open = true; document.getElementById('metadata-read-as').open = true; }); await wait(300); await a.page.screenshot({ path: `${shots}/${name}-open.png` }); await a.stop();
  }
});
process.exit(0);
