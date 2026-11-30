// SPDX-License-Identifier: GPL-3.0-only
// A .burrito file: a cartridge (or a deck template) to share, without LSDj in it (Colin, 2026-11-30: cartridges that
// can be handed out). A ZIP (zip.js) holding burrito.json and the files it names:
//   type 'cart':     the songs (.sav), the label art, the deck template, and the cartridge's kits. LSDj's own code is
//                    never in it, only a hash of each code bank; the samples of LSDj's own kits (stock-samples.json)
//                    aren't either, only their hash. Opening it rebuilds the cartridge from the person's own LSDj
//                    (rebuildRom): the same code banks (exact, checked by the whole file's hash), else their LSDj
//                    with the kits put in (placeKits).
//   type 'template': a deck template (deck-art.js) only.
// Pure (no DOM, no library): the crate and Studio (crate-ui.js, deck-art.js) do the asking and the storing.
import {zipStore} from './zip.js';
import {unzip, ZipError} from './unzip.js';
import {BANK, isKitBank, isEmptyKitBank, kitSampleNibbles, fixChecksums} from './lsdj-kit.js';

export const FORMAT = 'lsdj-burrito', VERSION = 1, EXT = '.burrito', MANIFEST = 'burrito.json';
export class BurritoError extends Error {}
const SILENT = 0x77;   /* (a sample LSDj has none of: silence, as lsdj-sets.js trims kits) */

const hex = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');
export const sampleHash = async nibbles => (await hex(nibbles)).slice(0, 16);
const word = (b, k) => b[2 * k] | b[2 * k + 1] << 8;
/* a kit bank's samples: [{index, start, end}] (offsets in the bank) */
function spans(bank) {
  const out = [];
  for (let k = 0; k < 15; k++) {
    const s = word(bank, k), e = word(bank, k + 1);
    if (s && e && e > s && e <= 0x8000) out.push({index: k, start: s - 0x4000, end: e - 0x4000});
  }
  return out;
}
/* 4-bit samples -> a kit's bytes (DMG polarity, high nibble first; rotated: as LSDj 9.2.0+), as lsdj-kit.js buildKit */
function encode(v, rotate) {
  const out = new Uint8Array(v.length / 2);
  const pos = (f, p) => rotate ? v[f + (p + 31) % 32] : v[f + p];
  for (let f = 0; f < v.length; f += 32) for (let p = 0; p < 32; p += 2) out[(f + p) / 2] = (15 - pos(f, p)) << 4 | (15 - pos(f, p + 1));
  return out;
}
const allFF = b => { for (let i = 0; i < b.length; i++) if (b[i] !== 0xff) return false; return true; };
const romTitle = rom => String.fromCharCode(...rom.subarray(0x134, 0x144)).replace(/[^\x20-\x7e]/g, ' ').trim();
const two = n => n.toString(16).padStart(2, '0');
/* what a bank of a cartridge is: p (LSDj's code), k (a kit), e (an empty kit slot) */
const kindOf = (rom, b) => {
  const bank = rom.subarray(b * BANK, (b + 1) * BANK);
  return !b ? 'p' : isKitBank(bank) ? 'k' : isEmptyKitBank(bank) && allFF(bank) ? 'e' : 'p';
};
export const imageExt = b => b[0] === 0x89 && b[1] === 0x50 ? 'png' : b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : b[8] === 0x57 && b[9] === 0x45 ? 'webp' : b[0] === 0x47 && b[1] === 0x49 ? 'gif' : null;
const DECK_FIELDS = ['title', 'artist', 'link', 'licence', 'dim'];
const deckInfo = deck => Object.fromEntries(DECK_FIELDS.filter(k => deck[k] != null && deck[k] !== '').map(k => [k, deck[k]]));

/* -> the .burrito's bytes.
   cart: {name, color, rom, sav?, art?, artSrc?, deck?: {bytes, title, artist, link, licence, dim}, version?}
   stock: {samples: Set} (stock-samples.json). Without rom: a template (deck only). */
export async function packBurrito(cart, stock = {samples: new Set()}) {
  const files = [], m = {format: FORMAT, version: VERSION, made: new Date().toISOString(), name: String(cart.name || 'Cartridge').slice(0, 60)};
  const add = (name, bytes) => { files.push({name, bytes}); return name; };
  if (cart.deck?.bytes) {
    const ext = imageExt(cart.deck.bytes);
    if (!ext) throw new BurritoError('The deck template\'s picture isn\'t a PNG, JPEG, WebP or GIF.');
    m.deck = {file: add(`deck.${ext}`, cart.deck.bytes), ...deckInfo(cart.deck)};
  }
  if (!cart.rom) {
    if (!m.deck) throw new BurritoError('Nothing to put in the file: no cartridge and no deck template.');
    m.type = 'template';
  } else {
    const rom = cart.rom, banks = rom.length / BANK;
    if (rom.length % BANK || banks < 2) throw new BurritoError('This cartridge\'s LSDj isn\'t a whole LSDj file.');
    m.type = 'cart';
    if (cart.color) m.color = cart.color;
    let map = '';
    const prog = {}, kits = [];
    for (let b = 0; b < banks; b++) {
      const k = kindOf(rom, b), bank = rom.subarray(b * BANK, (b + 1) * BANK);
      map += k;
      if (k === 'p') prog[b] = (await hex(b ? bank : (() => { const c = bank.slice(); c[0x14e] = c[0x14f] = 0; return c; })())).slice(0, 16);
      if (k !== 'k') continue;
      /* the kit's own bytes, its LSDj samples blanked out (their hash kept) */
      const out = bank.slice(), refs = [], blanked = new Uint8Array(BANK);
      for (const s of spans(bank)) {
        const h = await sampleHash(kitSampleNibbles(bank, s.index));
        if (stock.samples.has(h)) { refs.push({index: s.index, hash: h}); out.fill(0, s.start, s.end); blanked.fill(1, s.start, s.end); }
      }
      /* cut after its last byte that is neither blanked nor FF (put back as FF, the blanked ones from their LSDj) */
      let n = BANK; while (n > 0x60 && (blanked[n - 1] || out[n - 1] === 0xff)) n--;
      kits.push({bank: b, name: String.fromCharCode(...bank.subarray(0x52, 0x58)).replace(/[^\x20-\x7e]/g, ' ').trim(),
        file: add(`kits/${two(b)}.kit`, out.slice(0, n)), refs});
    }
    m.lsdj = {title: romTitle(rom), version: cart.version || romTitle(rom).replace(/^LSDj-?v?/i, ''), sha256: await hex(rom), banks, map, prog,
      global: rom[0x14e] << 8 | rom[0x14f]};
    m.kits = kits;
    if (cart.sav) m.sav = add('songs.sav', cart.sav);
    if (cart.art) m.art = add('label.jpg', cart.art);
    if (cart.artSrc) m.artSrc = add('label-src.jpg', cart.artSrc);
  }
  return zipStore([{name: MANIFEST, bytes: new TextEncoder().encode(JSON.stringify(m, null, 1))}, ...files]);
}

/* a .burrito's bytes -> {manifest, files: Map} (checked: its format, and every file it names there) */
export async function readBurrito(bytes) {
  let files;
  try { files = await unzip(bytes); } catch (e) { throw e instanceof ZipError ? new BurritoError(`Not a .burrito file: ${e.message}`) : e; }
  const raw = files.get(MANIFEST);
  if (!raw) throw new BurritoError('Not a .burrito file (it has no burrito.json).');
  let m;
  try { m = JSON.parse(new TextDecoder().decode(raw)); } catch { throw new BurritoError('This .burrito file\'s burrito.json is damaged.'); }
  if (m?.format !== FORMAT) throw new BurritoError('Not a .burrito file.');
  if (!(m.version <= VERSION)) throw new BurritoError(`This .burrito file is from a newer LSDJ Burrito (format ${m.version}); update the page to open it.`);
  if (!['cart', 'template'].includes(m.type)) throw new BurritoError('This .burrito file holds something this page doesn\'t know.');
  const need = n => { if (n != null && !files.has(n)) throw new BurritoError(`This .burrito file is missing ${n}.`); };
  need(m.deck?.file); need(m.sav); need(m.art); need(m.artSrc);
  if (m.type === 'template' && !m.deck) throw new BurritoError('This deck template has no picture.');
  if (m.type === 'cart') {
    const l = m.lsdj;
    if (!l || !(l.banks > 1) || typeof l.map !== 'string' || l.map.length !== l.banks || !/^[pke]+$/.test(l.map)) throw new BurritoError('This .burrito file\'s cartridge is damaged.');
    for (const k of m.kits || []) need(k.file);
  }
  return {manifest: m, files};
}

/* hashes of samples wanted -> {hash: nibbles}, from the kits in the person's LSDj files */
async function findSamples(want, roms) {
  const found = new Map();
  if (!want.size) return found;
  for (const rom of roms) {
    for (let b = 1; b < rom.length / BANK; b++) {
      const bank = rom.subarray(b * BANK, (b + 1) * BANK);
      if (!isKitBank(bank)) continue;
      for (const s of spans(bank)) {
        const n = kitSampleNibbles(bank, s.index), h = await sampleHash(n);
        if (want.has(h) && !found.has(h)) { found.set(h, n); if (found.size === want.size) return found; }
      }
    }
  }
  return found;
}
/* a kit of the .burrito back whole: its LSDj samples from the person's own (missing ones silent) */
function kitBack(k, files, found, missing) {
  const bank = new Uint8Array(BANK).fill(0xff);
  bank.set(files.get(k.file).subarray(0, BANK));
  const at = new Map(spans(bank).map(s => [s.index, s]));
  for (const r of k.refs || []) {
    const s = at.get(r.index), n = found.get(r.hash);
    if (!s) continue;
    if (n && n.length === (s.end - s.start) * 2) bank.set(encode(n, bank[0x5f] === 1), s.start);
    else { bank.fill(SILENT, s.start, s.end); missing.push({bank: k.bank, kit: k.name, index: r.index}); }
  }
  return bank;
}
/* the LSDj (one of roms) with every one of the cartridge's code banks, or null */
export async function baseLsdj(manifest, roms) {
  const l = manifest.lsdj;
  for (const rom of roms) {
    if (rom.length < l.banks * BANK) continue;
    let ok = true;
    for (const [b, h] of Object.entries(l.prog)) {
      const bank = rom.subarray(b * BANK, (+b + 1) * BANK);
      const mine = (await hex(+b ? bank : (() => { const c = bank.slice(); c[0x14e] = c[0x14f] = 0; return c; })())).slice(0, 16);
      if (mine !== h) { ok = false; break; }
    }
    if (ok) return rom;
  }
  return null;
}
/* The cartridge back from the person's own LSDj files (roms; the LSDj it was made with found among them by its code
   banks) -> {rom, exact (byte for byte the cartridge that was shared), missing: [{bank, kit, index}]}, or null when
   none of roms has its code (then placeKits on an LSDj they choose). */
export async function rebuildRom({manifest, files}, roms) {
  const l = manifest.lsdj, base = await baseLsdj(manifest, roms);
  if (!base) return null;
  const want = new Set((manifest.kits || []).flatMap(k => (k.refs || []).map(r => r.hash)));
  const found = await findSamples(want, [base, ...roms.filter(r => r !== base)]), missing = [];
  const kits = new Map((manifest.kits || []).map(k => [k.bank, k]));
  const rom = new Uint8Array(l.banks * BANK).fill(0xff);
  for (let b = 0; b < l.banks; b++) {
    const k = l.map[b];
    if (k === 'p') rom.set(base.subarray(b * BANK, (b + 1) * BANK), b * BANK);
    else if (k === 'k' && kits.has(b)) rom.set(kitBack(kits.get(b), files, found, missing), b * BANK);
  }
  rom[0x14e] = l.global >> 8; rom[0x14f] = l.global & 0xff;
  return {rom, exact: !missing.length && await hex(rom) === l.sha256, missing};
}
/* An LSDj that isn't the one the cartridge was made with (chosen by the person): its kits put in the same kit slots
   -> {rom, missing, skipped: [kit names with no kit slot there]} */
export async function placeKits({manifest, files}, lsdj, roms = []) {
  const want = new Set((manifest.kits || []).flatMap(k => (k.refs || []).map(r => r.hash)));
  const found = await findSamples(want, [lsdj, ...roms]), missing = [], skipped = [];
  let rom = lsdj.slice();
  for (const k of manifest.kits || []) {
    const slot = k.bank * BANK + BANK <= rom.length && rom.subarray(k.bank * BANK, (k.bank + 1) * BANK);
    if (!slot || !(isKitBank(slot) || isEmptyKitBank(slot))) { skipped.push(k.name); continue; }
    rom.set(kitBack(k, files, found, missing), k.bank * BANK);
  }
  rom = fixChecksums(rom);
  return {rom, missing, skipped};
}
