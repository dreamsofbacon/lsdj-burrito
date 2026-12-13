// SPDX-License-Identifier: GPL-3.0-only
// Cartridges: the user's LSDj files kept in this browser (kit-library.js, kind 'rom'), each with what the page
// knows about it: a name of its own, which kits Install puts on the FM-1 (chosen once, kept), and where it came
// from (a file, read from an FM-1, or a kit edit of another cartridge: `parent`). Install, Songs and kits,
// Studio › Build and the crate all choose from these (the cartridge plan, phase 2). Older entries have none of
// the new fields and read as files.
import {libraryFiles, addToLibrary, updateLibrary, removeFromLibrary} from './kit-library.js';
import {checkRomFile, buildSlot, listKits, crc32} from './lsdj-rom.js';
import {KEY as CRATE_KEY, loadItems} from './crate.js';
import {SAV_SIZE, savBody, parseSav} from './lsdj-sav.js';

const INSTALL = 'burrito-install-cart';
const store = {get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* not kept */ } }};

/* a cartridge's own name ('label', typed by the user) or its file's */
export const cartName = c => c.label || c.name;
/* where it came from, in words */
export function originText(c, byId = new Map()) {
  if (c.from === 'edited') { const p = byId.get(c.parent); return p ? `kits changed from ${cartName(p)}` : 'kits changed from another cartridge'; }
  if (c.from === 'fm1') return `read from ${c.fm1 || 'an FM-1'}`;
  if (c.from === 'set') return 'made in Sets';
  if (c.from === 'made') return 'made for a DJ crate cartridge (only its songs\' kits)';
  return 'a file';
}

/* the cartridges, newest first */
export async function cartridges() {
  return (await libraryFiles()).filter(f => f.kind === 'rom').sort((a, b) => b.added - a.added);
}
/* keeps an LSDj as a cartridge (checked first: the same check everywhere) -> its entry. Already kept (the same
   bytes): that entry, its name and origin unchanged. from: 'file' | 'fm1' | 'edited' | 'set'; parent: the
   cartridge an edit came from; fm1: the FM-1 it was read from */
export async function addCartridge(bytes, name, {from = 'file', parent = null, fm1 = null, sav = null} = {}) {
  checkRomFile(bytes, name);
  const songs = sav ? {sav: savEntry(checkSav(sav.bytes, sav.name), sav.name)} : {};
  /* (the songs in the same write: a new cartridge is announced whole) */
  const c = await addToLibrary('rom', name, bytes, {from, ...(parent ? {parent} : {}), ...(fm1 ? {fm1} : {}), ...songs});
  return sav && c.sav?.crc !== songs.sav.crc ? (await updateLibrary(c.id, songs)) ?? c : c;   /* kept already: its songs replaced */
}
/* from: the FM-1 they were read from ({uid, name}: its number, firmware 0.9.98-dev.56 on, and its name here), none
   for a .sav chosen as a file */
const savEntry = (body, name, from = null) => ({bytes: body.slice(), name, at: Date.now(), crc: crc32(body) >>> 0, ...(from ? {from} : {})});
/* (dev.56) songs read from another FM-1 than target ({uid, name}) -> that FM-1's name, else null (theirs, a file, or
   unknown). Colin's set, 2026-12-12: FM-1 1's songs went onto FM-1 2 with its cartridge, not a word said. */
export function songsFromElsewhere(sav, target) {
  const f = sav?.from;
  if (!f || !target) return null;
  if (f.uid && target.uid) return f.uid === target.uid ? null : f.name || 'another FM-1';
  return f.name && target.name && f.name !== target.name ? f.name : null;
}

/* ---- a cartridge's songs (Colin, 2026-11-29: virtual cartridges) ----
   Like a real cartridge's battery save, a cartridge kept here holds its songs: a .sav chosen with its .gb, read from
   the FM-1 with its LSDj, or added in Cartridges. Install swaps them as cartridges are swapped (carts-ui.js
   keepSongsBeforeSwap): the FM-1's songs go back into the cartridge it has, then the new one's songs go on.
   -> {bytes, name, at, crc} or null */
export const cartSave = c => c?.sav?.bytes?.length ? c.sav : null;
/* a .sav checked (LSDj has set it up; the 16-byte footer some emulators add dropped) -> its 128 KiB */
export function checkSav(bytes, name) {
  const body = savBody(bytes);
  if (!(body instanceof Uint8Array) || body.length !== SAV_SIZE) throw Error(`${name} isn't an LSDj .sav: one is 128 KiB.`);
  try { parseSav(body); } catch (e) { throw Error(`${name} isn't an LSDj .sav (${e.message})`); }
  return body;
}
/* keeps songs with a cartridge (replacing the ones it had) -> the entry, or null if it isn't kept */
export async function setCartSave(id, bytes, name, from = null) {
  return updateLibrary(id, {sav: savEntry(checkSav(bytes, name), name, from)});
}
export const clearCartSave = id => updateLibrary(id, {sav: null});
/* LSDj files and .savs chosen together: each .sav with the .gb of the same name, or a lone .sav with a lone .gb
   -> {pairs: Map(gb file -> sav file), loose: the .savs with no .gb} */
export function pairSaves(files) {
  const savs = files.filter(f => /\.sav$/i.test(f.name)), gbs = files.filter(f => /\.gbc?$/i.test(f.name));
  const base = f => f.name.replace(/\.[^.]*$/, '').toLowerCase(), pairs = new Map(), used = new Set();
  for (const g of gbs) { const s = savs.find(x => !used.has(x) && base(x) === base(g)); if (s) { pairs.set(g, s); used.add(s); } }
  if (gbs.length === 1 && savs.length === 1 && !pairs.size) { pairs.set(gbs[0], savs[0]); used.add(savs[0]); }
  return {pairs, loose: savs.filter(s => !used.has(s))};
}
export const renameCartridge = (id, label) => updateLibrary(id, {label: String(label || '').trim().slice(0, 60)});
/* its label (cart-face.js): a colour (a preset or #rrggbb; none chosen: one of the presets, steady from its id) and
   its artwork (a library id, kind 'img', or null) */
const LOOK = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple'];
export const cartColor = c => c?.color || LOOK[[...String(c?.id || '')].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % LOOK.length];
export const setCartColor = (id, color) => updateLibrary(id, {color});
export const setCartArt = (id, art) => updateLibrary(id, {art: art || null});
/* the kits Install puts on the FM-1 from this cartridge (logical bank numbers) */
export const saveKitChoice = (id, banks) => updateLibrary(id, {kits: [...banks].sort((a, b) => a - b)});

/* the cartridge Install used last: chosen again when Install opens */
export const installCart = () => store.get(INSTALL);
export const rememberInstallCart = id => store.set(INSTALL, id);

/* crate cards whose LSDj is this cartridge */
export function crateUses(id, text = store.get(CRATE_KEY)) {
  return loadItems(text || '[]').filter(i => i.rom === id);
}

/* kit edits leave a copy at each step: the copies another edit was made from, that nothing uses (not a crate
   card, not Install's cartridge) and that have no name of their own. The first cartridge of a chain (a file, a
   read) always stays. -> the entries */
export function inBetweenCopies(list, {inUse = new Set()} = {}) {
  const parents = new Set(list.filter(c => c.from === 'edited' && c.parent).map(c => c.parent));
  return list.filter(c => c.from === 'edited' && parents.has(c.id) && !inUse.has(c.id) && !c.label);
}
/* forgets the in-between copies (asked first by the caller): their children point at the copy they came from */
export async function cleanUp(copies, list) {
  const gone = new Set(copies.map(c => c.id)), byId = new Map(list.map(c => [c.id, c]));
  const root = id => { while (gone.has(id)) id = byId.get(id)?.parent; return id; };
  for (const c of list) if (!gone.has(c.id) && gone.has(c.parent)) await updateLibrary(c.id, {parent: root(c.parent)});
  for (const c of copies) await removeFromLibrary(c.id);
}
/* forgets a cartridge: not one a crate card plays (the card would lose its LSDj) */
export async function forgetCartridge(id) {
  const n = crateUses(id).length;
  if (n) throw Error(`${n} DJ crate card${n === 1 ? ' plays' : 's play'} this LSDj: remove ${n === 1 ? 'it' : 'them'} from the crate first. Nothing was forgotten.`);
  if (installCart() === id) rememberInstallCart(null);
  await removeFromLibrary(id);
}

/* ---- which cartridge an FM-1 has (phase 3) ----
   An FM-1 reports its LSDj as the CRC of its slot data (link.js cartridgeInfo: dataCrc): the LSDj with the kits
   installed. Each cartridge keeps the CRCs it was prepared (Install) or read (from an FM-1) with: 'prints',
   [{dataCrc, kits}], the newest last. */
const PRINTS = 12;
export async function notePrint(id, dataCrc, kits) {
  const c = (await cartridges()).find(x => x.id === id);
  if (!c || !Number.isInteger(dataCrc)) return null;
  const prints = (c.prints || []).filter(p => p.dataCrc !== dataCrc).concat({dataCrc, kits: [...kits].sort((a, b) => a - b)}).slice(-PRINTS);
  return updateLibrary(id, {prints});
}
/* the slot data CRC of an LSDj with these kits, as Install builds it (the slot's size doesn't change it) */
export async function dataCrcOf(rom, kits) {
  const {slot} = await buildSlot(rom, kits, 0x7fffffff);
  return new DataView(slot.buffer, slot.byteOffset).getUint32(16, true) >>> 0;
}
/* the cartridge an FM-1 has (its dataCrc) -> {cart, kits} or null. A CRC kept with a cartridge first; else each
   cartridge with the kits it's set to install, then with all its kits (installs from before cartridges kept CRCs),
   and a match found that way is kept. only: work out just these cartridge ids (saved CRCs are always looked at). */
export async function matchCart(dataCrc, list = null, {only = null} = {}) {
  list ??= await cartridges();
  dataCrc >>>= 0;
  for (const c of list) { const p = (c.prints || []).find(x => x.dataCrc >>> 0 === dataCrc); if (p) return {cart: c, kits: p.kits}; }
  /* only: the ids worth working out (the DJ crate: just the card's own, so a playing deck's clock isn't held up) */
  for (const c of only ? list.filter(x => only.includes(x.id)) : list) {
    const all = listKits(c.bytes).map(k => k.bank);
    for (const kits of c.kits && c.kits.join() !== all.join() ? [c.kits, all] : [all]) {
      let crc = null;
      try { crc = await dataCrcOf(c.bytes, kits); } catch { continue; }
      if (crc === dataCrc) { await notePrint(c.id, dataCrc, kits); return {cart: c, kits}; }
    }
  }
  return null;
}
