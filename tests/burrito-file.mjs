// SPDX-License-Identifier: GPL-3.0-only
// lsdj/burrito-file.js: a cartridge shared as a .burrito never holds LSDj's code or the samples of LSDj's own kits,
// and comes back byte for byte from the person's own LSDj; its own (custom) kits travel in it; a missing LSDj sample
// is silent and said; another LSDj gets the kits in its slots; a deck template alone; damaged files refused.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lsdj, kitOf, blank} from './lsdj-fixtures.mjs';
import {BANK, kitSampleNibbles} from '../lsdj/lsdj-kit.js';
import {zipStore} from '../lsdj/zip.js';
import {unzip} from '../lsdj/unzip.js';
import {packBurrito, readBurrito, rebuildRom, placeKits, sampleHash, BurritoError} from '../lsdj/burrito-file.js';

const has = (hay, needle) => { outer: for (let i = 0; i + needle.length <= hay.length; i++) { for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer; return true; } return false; };
const stockKit = kitOf('STOCK', [3, 4], true, 3), mine = kitOf('MINE', [2, 5], true, 90);
const stock = {samples: new Set()};
for (const k of [0, 1]) stock.samples.add(await sampleHash(kitSampleNibbles(stockKit, k)));

/* the cartridge: LSDj 9.3.9 (its code banks), LSDj's STOCK kit and a kit of the person's own */
const cart = lsdj('9.3.9', [stockKit, mine]);
const png = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 1, 2, 3, 4);
const sav = blank(); sav[5] = 42;
const file = await packBurrito({name: 'FRIDAY', color: 'red', rom: cart, sav, art: Uint8Array.of(0xff, 0xd8, 1),
  deck: {bytes: png, title: 'Neon', artist: 'Some Artist', link: 'https://example.com', dim: 0.5}}, stock);

/* nothing of LSDj in it: no code bank, no LSDj sample; the person's own kit is */
for (let b = 0; b < 8; b++) assert(!has(file, cart.subarray(b * BANK + 0x200, b * BANK + 0x260)), `code bank ${b} not in the file`);
const stockData = stockKit.subarray(0x60, 0x60 + 3 * 16);
assert(!has(file, stockData), 'LSDj\'s own samples not in the file');
assert(has(file, mine.subarray(0x60, 0x60 + 64)), 'the person\'s own kit is in it');
assert(file.length < sav.length + 2 * BANK, `small (the songs and two kits at most): ${file.length}`);

const read = await readBurrito(file);
const m = read.manifest;
assert.equal(m.type, 'cart'); assert.equal(m.name, 'FRIDAY'); assert.equal(m.color, 'red');
assert.equal(m.lsdj.version, '9.3.9'); assert.equal(m.lsdj.map.slice(0, 10), 'ppppppppkk');
assert.deepEqual(m.kits.map(k => [k.bank, k.name, k.refs.length]), [[8, 'STOCK', 2], [9, 'MINE', 0]]);
assert.deepEqual(m.deck, {file: 'deck.png', title: 'Neon', artist: 'Some Artist', link: 'https://example.com', dim: 0.5});
assert.deepEqual(read.files.get('songs.sav'), sav);

/* back from the person's own stock LSDj 9.3.9 (which has the STOCK kit, not MINE): byte for byte */
const theirs = lsdj('9.3.9', [stockKit]), other = lsdj('9.4.0', [stockKit]);
const r = await rebuildRom(read, [other, theirs]);
assert(r && r.exact && !r.missing.length, 'rebuilt exactly');
assert.deepEqual(r.rom, cart);

/* their LSDj without the STOCK kit (another copy): its samples silent, and said */
const bare = lsdj('9.3.9', []);
const r2 = await rebuildRom(read, [bare]);
assert(r2 && !r2.exact); assert.deepEqual(r2.missing.map(x => [x.kit, x.index]), [['STOCK', 0], ['STOCK', 1]]);
assert.deepEqual(r2.rom.subarray(9 * BANK, 10 * BANK), mine, 'its own kit there all the same');

/* not the LSDj it was made with: null; then their chosen LSDj gets the kits in the same slots */
assert.equal(await rebuildRom(read, [other]), null);
const p = await placeKits(read, other);
assert.deepEqual(p.missing, []); assert.deepEqual(p.skipped, []);
assert.deepEqual(p.rom.subarray(8 * BANK, 10 * BANK), cart.subarray(8 * BANK, 10 * BANK));
assert.equal(String.fromCharCode(...p.rom.subarray(0x134, 0x13f)), 'LSDj-v9.4.0', 'still their LSDj');

/* a deck template alone */
const t = await readBurrito(await packBurrito({name: 'Neon', deck: {bytes: png, title: 'Neon', artist: 'Some Artist'}}));
assert.equal(t.manifest.type, 'template'); assert.deepEqual(t.files.get('deck.png'), png); assert.equal(t.manifest.lsdj, undefined);
await assert.rejects(packBurrito({name: 'x'}), BurritoError);
await assert.rejects(packBurrito({name: 'x', deck: {bytes: Uint8Array.of(1, 2, 3)}}), /PNG, JPEG/);

/* refused: not a zip, no burrito.json, a newer format, a file it names missing */
const json = o => ({name: 'burrito.json', bytes: new TextEncoder().encode(JSON.stringify(o))});
await assert.rejects(readBurrito(Uint8Array.of(1, 2, 3)), /Not a .burrito/);
await assert.rejects(readBurrito(zipStore([{name: 'x', bytes: png}])), /no burrito.json/);
await assert.rejects(readBurrito(zipStore([json({format: 'lsdj-burrito', version: 9, type: 'cart'})])), /newer/);
await assert.rejects(readBurrito(zipStore([json({format: 'lsdj-burrito', version: 1, type: 'template', deck: {file: 'deck.png'}})])), /missing deck.png/);
const files = await unzip(file); files.delete('kits/09.kit');
await assert.rejects(readBurrito(zipStore([...files].map(([name, bytes]) => ({name, bytes})))), /missing kits\/09.kit/);

/* the published list of LSDj's own samples: hashes only */
const list = JSON.parse(readFileSync(new URL('../lsdj/stock-samples.json', import.meta.url)));
assert(list.samples.length > 1000 && list.samples.every(h => /^[0-9a-f]{16}$/.test(h)) && list.roms.every(h => /^[0-9a-f]{16}$/.test(h)));
console.log('PASS .burrito: no LSDj code or LSDj samples in it, the person\'s own kits in it; back byte for byte from their LSDj; a missing LSDj sample silent and said; another LSDj gets the kits; a template alone; damaged files refused');
