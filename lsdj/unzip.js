// SPDX-License-Identifier: GPL-3.0-only
// Reading a ZIP (a .burrito file, lsdj/burrito-file.js): stored entries (as zip.js writes them) and deflated ones (a
// .burrito someone zipped again by hand), through the browser's DecompressionStream. Checked as it goes: at most
// MAX_FILES entries and MAX_BYTES in all, each name a plain relative path, each entry's CRC. -> Map(name -> bytes)
import {crc32} from './zip.js';

export const MAX_FILES = 200, MAX_BYTES = 64 << 20;
export class ZipError extends Error {}

async function inflate(bytes, size) {
  if (typeof DecompressionStream !== 'function') throw new ZipError('This browser can\'t open compressed ZIP entries.');
  const out = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  if (out.length !== size) throw new ZipError('A file in the ZIP is damaged (its size is wrong).');
  return out;
}
const safeName = n => n && !n.startsWith('/') && !n.includes('\\') && !n.split('/').some(p => p === '..' || p === '.') && !/[\x00-\x1f:]/.test(n);

export async function unzip(bytes) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) if (v.getUint32(i, true) === 0x06054B50) { end = i; break; }
  if (end < 0) throw new ZipError('This is not a ZIP file.');
  const count = v.getUint16(end + 10, true), dirAt = v.getUint32(end + 16, true);
  if (count > MAX_FILES) throw new ZipError(`The ZIP holds ${count} files; at most ${MAX_FILES}.`);
  const dec = new TextDecoder(), files = new Map();
  let at = dirAt, total = 0;
  for (let k = 0; k < count; k++) {
    if (at + 46 > bytes.length || v.getUint32(at, true) !== 0x02014B50) throw new ZipError('The ZIP\'s list of files is damaged.');
    const method = v.getUint16(at + 10, true), crc = v.getUint32(at + 16, true), packed = v.getUint32(at + 20, true), size = v.getUint32(at + 24, true);
    const nLen = v.getUint16(at + 28, true), xLen = v.getUint16(at + 30, true), cLen = v.getUint16(at + 32, true), local = v.getUint32(at + 42, true);
    const name = dec.decode(bytes.subarray(at + 46, at + 46 + nLen));
    at += 46 + nLen + xLen + cLen;
    if (name.endsWith('/')) continue;   /* a folder */
    if (!safeName(name)) throw new ZipError(`The ZIP has a file name that isn't allowed: ${name}`);
    if ((total += size) > MAX_BYTES) throw new ZipError('The ZIP is too big once unpacked.');
    if (local + 30 > bytes.length || v.getUint32(local, true) !== 0x04034B50) throw new ZipError('A file in the ZIP is damaged.');
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    if (start + packed > bytes.length) throw new ZipError('The ZIP is cut short.');
    const raw = bytes.subarray(start, start + packed);
    const data = method === 0 ? raw.slice() : method === 8 ? await inflate(raw, size) : null;
    if (!data) throw new ZipError(`A file in the ZIP is packed a way this page can't read (method ${method}).`);
    if (crc32(data) !== crc) throw new ZipError(`${name} in the ZIP is damaged (its check fails).`);
    files.set(name, data);
  }
  return files;
}
