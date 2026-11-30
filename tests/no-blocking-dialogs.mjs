// SPDX-License-Identifier: GPL-3.0-only
// No confirm(), prompt() or alert() in the page (node tests/no-blocking-dialogs.mjs): each stops the whole page while
// it's open, a playing deck's MIDI clock with it, and the desktop app can't show prompt() at all. Two presses or a
// text field in place instead (lsdj/arm.js); a real choice: a <dialog> (choose-fm1.js).
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join, relative} from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const files = [];
const walk = dir => {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { if (n !== 'vendor') walk(p); }
    else if (/\.(m?js|html)$/.test(n)) files.push(p);
  }
};
walk(join(root, 'lsdj')); walk(join(root, 'emulator')); files.push(join(root, 'index.html'));
const found = [];
for (const f of files) {
  const text = readFileSync(f, 'utf8'), lines = text.split('\n');
  /* block comments out (their lines kept, for the line numbers) */
  text.replace(/\/\*[\s\S]*?\*\//g, c => '\n'.repeat(c.split('\n').length - 1)).split('\n').forEach((stripped, i) => {
    const line = lines[i];
    const code = stripped.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""').replace(/\/\/.*$/, '');
    if (/(^|[^.\w])(window\.|globalThis\.)?(confirm|prompt|alert)\s*\(/.test(code)) found.push(`${relative(root, f)}:${i + 1}: ${line.trim()}`);
  });
}
assert.deepEqual(found, [], `blocking dialogs left:\n${found.join('\n')}`);
console.log(`PASS no-blocking-dialogs: none in ${files.length} files`);
