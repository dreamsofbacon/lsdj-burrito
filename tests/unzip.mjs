// SPDX-License-Identifier: GPL-3.0-only
// lsdj/unzip.js: what zip.js writes comes back; a deflated entry (a ZIP made elsewhere); unsafe names, damage and
// size limits refused.
import assert from 'node:assert/strict';
import {deflateRawSync} from 'node:zlib';
import {zipStore, crc32} from '../lsdj/zip.js';
import {unzip, ZipError} from '../lsdj/unzip.js';

const enc = new TextEncoder();
const a = enc.encode('hello burrito'), b = Uint8Array.from({length: 5000}, (_, i) => i * 7 & 255);
const back = await unzip(zipStore([{name: 'burrito.json', bytes: a}, {name: 'kits/08.kit', bytes: b}]));
assert.deepEqual([...back.keys()], ['burrito.json', 'kits/08.kit']);
assert.deepEqual(back.get('kits/08.kit'), b);

/* one deflated entry, as another zip program writes it */
function zipDeflated(name, data) {
  const n = enc.encode(name), packed = deflateRawSync(data), crc = crc32(data);
  const loc = Buffer.alloc(30), dir = Buffer.alloc(46), end = Buffer.alloc(22);
  loc.writeUInt32LE(0x04034B50, 0); loc.writeUInt16LE(20, 4); loc.writeUInt16LE(8, 8); loc.writeUInt32LE(crc, 14);
  loc.writeUInt32LE(packed.length, 18); loc.writeUInt32LE(data.length, 22); loc.writeUInt16LE(n.length, 26);
  dir.writeUInt32LE(0x02014B50, 0); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6); dir.writeUInt16LE(8, 10); dir.writeUInt32LE(crc, 16);
  dir.writeUInt32LE(packed.length, 20); dir.writeUInt32LE(data.length, 24); dir.writeUInt16LE(n.length, 28); dir.writeUInt32LE(0, 42);
  const dirAt = 30 + n.length + packed.length;
  end.writeUInt32LE(0x06054B50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + n.length, 12); end.writeUInt32LE(dirAt, 16);
  return new Uint8Array(Buffer.concat([loc, n, packed, dir, n, end]));
}
const big = Uint8Array.from({length: 40000}, (_, i) => (i >> 4) & 255);
assert.deepEqual((await unzip(zipDeflated('deck.png', big))).get('deck.png'), big);

const refused = async (bytes, re) => assert.rejects(unzip(bytes), e => e instanceof ZipError && re.test(e.message));
for (const bad of ['../evil.txt', '/abs.txt', 'a\\b.txt', 'kits/../../x', 'C:x'])
  await refused(zipStore([{name: bad, bytes: a}]), /isn't allowed/);
await refused(enc.encode('not a zip at all'), /not a ZIP/);
const broken = zipStore([{name: 'x.bin', bytes: b}]); broken[40] ^= 0xff;
await refused(broken, /damaged/);
await refused(zipStore(Array.from({length: 201}, (_, i) => ({name: `f${i}`, bytes: a}))), /at most 200/);
console.log('PASS unzip: stored and deflated entries back, unsafe names / damage / too many files refused');
