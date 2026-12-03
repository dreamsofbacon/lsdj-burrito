// SPDX-License-Identifier: GPL-3.0-only
// Deck templates (Colin, 2026-11-30): a picture made by an artist that fills a DJ deck's background, dimmed under the
// controls, with its name, the artist and a link. Kept in this browser's library (kit-library.js, kind 'deck': the
// picture's bytes and {title, artist, link, licence, dim}); a crate card points at one (crate.js deck), and the deck
// holding that card shows it (dj-ui.js paintDeckArt). Shared in a .burrito file (burrito-file.js), alone or with a
// cartridge. The artist guide: a picture of where the screen and the controls sit, to draw around.
import {addToLibrary, updateLibrary, libraryFiles} from './kit-library.js';
import {imageExt} from './burrito-file.js';

export const KIND = 'deck', DIM = 0.55, MAX_SIDE = 2000;
/* a deck in Perform's 1920 × 1080 stage, crate closed, the mixer between (measured: tests/dj-layout-ui.mjs checks it): its size and where
   its parts sit, for the guide and the preview */
export const DECK = {w: 672, h: 789, parts: [
  {name: 'name and FM-1', x: 11, y: 9, w: 650, h: 33},
  {name: 'screen (320 × 288)', x: 208, y: 48, w: 320, h: 288, screen: true},
  {name: 'pads', x: 11, y: 344, w: 650, h: 28},
  {name: 'jog wheel', x: 201, y: 380, w: 276, h: 276, round: true},
  {name: 'CUE · PLAY', x: 11, y: 380, w: 78, h: 276},
  {name: 'SYNC · tempo', x: 589, y: 380, w: 72, h: 276},
  {name: 'tempo buttons', x: 11, y: 670, w: 650, h: 29},
  {name: 'settings', x: 11, y: 707, w: 650, h: 71}]};
const MIME = {png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif'};
export const mimeOf = bytes => MIME[imageExt(bytes)] || 'application/octet-stream';
/* a link the credit may show: http(s) only */
export const cleanLink = s => { try { const u = new URL(String(s || '').trim()); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; } };
const text = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
/* a template's words, checked: {title, artist, link, licence, dim} */
export function templateInfo(i = {}) {
  const dim = Number(i.dim);
  return {title: text(i.title || i.name, 60) || 'Deck template', artist: text(i.artist, 60), link: cleanLink(i.link), licence: text(i.licence, 80),
    dim: Number.isFinite(dim) ? Math.min(0.8, Math.max(0, dim)) : DIM};
}

/* the library's deck templates, newest first */
export async function templates() {
  return (await libraryFiles()).filter(f => f.kind === KIND).sort((a, b) => b.added - a.added);
}
/* a picture and its words into the library (the same picture again: its words updated) -> the entry */
export async function keepTemplate(bytes, info) {
  if (!imageExt(bytes)) throw Error('The picture isn\'t a PNG, JPEG, WebP or GIF.');
  const t = templateInfo(info);
  const e = await addToLibrary(KIND, `${t.title}.${imageExt(bytes)}`, bytes, t);
  return e.title === t.title && e.artist === t.artist && e.link === t.link && e.licence === t.licence && e.dim === t.dim ? e : updateLibrary(e.id, t);
}
/* a picture file -> its bytes, made no bigger than MAX_SIDE on its longest side (WebP, else JPEG); a small enough
   picture is kept as it is */
export async function fitPicture(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const bmp = await createImageBitmap(new Blob([bytes], {type: mimeOf(bytes)}));
  try {
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    if (k === 1 && imageExt(bytes) && bytes.length <= 3 << 20) return bytes;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    for (const type of ['image/webp', 'image/jpeg']) {
      const b = await new Promise(r => c.toBlob(r, type, 0.88));
      if (b && b.type === type) return new Uint8Array(await b.arrayBuffer());
    }
    throw Error('This browser couldn\'t make the picture smaller.');
  } finally { bmp.close?.(); }
}

const urls = new Map();
export function artUrl(entry) {
  if (!entry?.bytes) return null;
  if (!urls.has(entry.id)) urls.set(entry.id, URL.createObjectURL(new Blob([entry.bytes], {type: mimeOf(entry.bytes)})));
  return urls.get(entry.id);
}
/* a deck's box: its template (an entry, or null for none) as its background; credit: the link in its head */
export function paintDeckArt(box, entry, credit) {
  const url = artUrl(entry);
  box.classList.toggle('has-art', !!url);
  if (url) { box.style.setProperty('--deck-art', `url("${url}")`); box.style.setProperty('--deck-dim', String(templateInfo(entry).dim)); }
  else { box.style.removeProperty('--deck-art'); box.style.removeProperty('--deck-dim'); }
  if (!credit) return;
  const t = entry && templateInfo(entry);
  credit.hidden = !url;
  credit.textContent = t ? `art: ${t.artist || t.title}` : '';
  credit.title = t ? [`"${t.title}"${t.artist ? ` by ${t.artist}` : ''}`, t.licence, t.link].filter(Boolean).join('\n') : '';
  if (t?.link) credit.href = t.link; else credit.removeAttribute('href');
}

/* the artist guide: a PNG at 2× a deck, the parts outlined and named, with what to know under it */
const NOTES = 86;
export async function guidePng(scale = 2) {
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = DECK.w * scale; c.height = (DECK.h + NOTES) * scale;   /* (the notes in a strip under the deck) */
  g.scale(scale, scale);
  g.fillStyle = '#111217'; g.fillRect(0, 0, DECK.w, DECK.h + NOTES);
  g.fillStyle = '#20222a'; g.fillRect(0, 0, DECK.w, DECK.h);
  g.strokeStyle = '#3a3d48'; g.lineWidth = 1;
  for (let x = 0; x <= DECK.w; x += 50) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, DECK.h); g.stroke(); }
  for (let y = 0; y <= DECK.h; y += 50) { g.beginPath(); g.moveTo(0, y); g.lineTo(DECK.w, y); g.stroke(); }
  g.font = '600 12px sans-serif'; g.textBaseline = 'top';
  for (const p of DECK.parts) {
    g.fillStyle = p.screen ? '#000c' : '#ffffff14'; g.strokeStyle = p.screen ? '#ff5a5a' : '#8fd3ff'; g.lineWidth = 2;
    g.beginPath();
    if (p.round) g.arc(p.x + p.w / 2, p.y + p.h / 2, p.w / 2, 0, Math.PI * 2); else g.rect(p.x, p.y, p.w, p.h);
    g.fill(); g.stroke();
    g.fillStyle = p.screen ? '#ff8a8a' : '#bfe6ff';
    g.fillText(p.name, p.x + (p.round ? p.w / 2 - g.measureText(p.name).width / 2 : 6), p.y + (p.round ? p.h / 2 - 6 : 4));
  }
  g.fillStyle = '#ffffffd0'; g.font = '13px sans-serif';
  ['LSDJ Burrito deck template guide: a DJ deck, at 2× (draw at this size or bigger).',
    'Your picture fills the whole deck, centred, cropped to fit (cover): keep what matters near the middle.',
    'The red box is the FM-1\'s screen: it covers your picture there. Blue: controls drawn over it, dimmed.',
    'The deck changes shape a little (the crate open, effects columns): nothing important near the edges.']
    .forEach((l, k) => g.fillText(l, 12, DECK.h + 12 + k * 18));
  return new Promise(r => c.toBlob(r, 'image/png'));
}
