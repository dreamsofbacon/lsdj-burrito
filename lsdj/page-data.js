// SPDX-License-Identifier: GPL-3.0-only
// Everything this page keeps in this browser, as one file, to carry to another browser, computer or the desktop
// app (Electron: its own storage, so nothing in Chrome reaches it by itself): the cartridges, songs, kits, pictures
// and backups (kit-library.js) and the page's settings (localStorage: the DJ layout's mixer and learned pads, page
// colours, views…). Nothing on the FM-1 (that is Settings › Back up settings…). Loading adds the file's library
// entries (one already here is replaced by the file's) and sets the file's settings; others here stay.
import {libraryFiles, restoreEntries} from './kit-library.js';

const FORMAT = 'lsdj-burrito-page-data', VERSION = 1;

function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(text) {
  const s = atob(text), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}

/* -> {bytes (UTF-8 JSON), name, files, settings} */
export async function savePageData() {
  const settings = {};
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); settings[k] = localStorage.getItem(k); } }
  catch { /* storage blocked: no settings */ }
  const files = (await libraryFiles()).map(({bytes, ...rest}) => ({...rest, bytes: toB64(bytes)}));
  const data = {format: FORMAT, version: VERSION, at: new Date().toISOString(), settings, library: files};
  const day = new Date().toISOString().slice(0, 10);
  return {bytes: new TextEncoder().encode(JSON.stringify(data)), name: `lsdj-burrito-page-data-${day}.json`,
    files: files.length, settings: Object.keys(settings).length};
}

/* text: the file's -> {files (entries in it), added (new here), settings} */
export async function loadPageData(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw Error('That isn\'t a page-data file (not JSON).'); }
  if (d?.format !== FORMAT || d.version !== VERSION || typeof d.settings !== 'object' || !Array.isArray(d.library))
    throw Error('That isn\'t an LSDJ Burrito page-data file (Save this page\'s data… makes one).');
  const entries = d.library.filter(e => e && typeof e.id === 'string' && typeof e.bytes === 'string')
    .map(e => ({...e, bytes: fromB64(e.bytes)}));
  const added = await restoreEntries(entries);
  let settings = 0;
  for (const [k, v] of Object.entries(d.settings)) {
    if (typeof v !== 'string') continue;
    try { localStorage.setItem(k, v); settings++; } catch { /* full or blocked: the rest still tried */ }
  }
  return {files: entries.length, added, settings};
}
