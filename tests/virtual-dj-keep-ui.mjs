// SPDX-License-Identifier: GPL-3.0-only
// Each deck on its own (0.9.98-dev.60; Colin, 2026-12-16: "the other deck just stops playing" while a song is sent to
// the other one, and "sometimes it seems to just restart the song"): two virtual FM-1s, deck A playing while a crate
// cartridge loads onto deck B (B starts again with it). Deck A's FM-1 gets no Start, Stop or Continue meanwhile, it
// never stops, and its song never goes back to the top. Needs the local roms/ (lsdj9_3_9.gb, singles.sav, jelly.sav),
// never published; no device is touched.
//   harness/rig/cdp_shot.ps1 -Page 'harness/rt_check.html?m=virtual-dj-keep-ui&s=runVirtualDjKeepTests'
import {addToCrate, loadOnto} from '../lsdj/crate-ui.js';
import {virtualDecks, virtualDeckLink, virtualDeckOutput} from '../emulator/virtual-decks.js';

const $ = s => document.querySelector(s);
const assert = (v, message) => { if (!v) throw Error(message); };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, message, ms = 20000) {
  for (const end = Date.now() + ms; Date.now() < end;) { if (await check()) return; await sleep(200); }
  throw Error(typeof message === 'function' ? message() : message);
}
let step = '';
export async function runVirtualDjKeepTests() {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(Error(`stuck at: ${step} | ${$('#dj-root .dj-status')?.textContent || ''}`)), 300000); });
  try { return await Promise.race([keep(), limit]); } finally { clearTimeout(timer); }
}
async function keep() {
  step = 'DJ without an FM-1';
  location.hash = '#connect'; $('#stage-mode [data-mode="fx"]').click(); await sleep(200);
  $('#dj-nodev').click(); await sleep(500);
  const picks = [...document.querySelectorAll('#dj-root .dj-deck select')].filter(s => [...s.options].some(o => o.value.startsWith('vstart:')));
  assert(picks.length === 2, `each deck offers a virtual FM-1: ${picks.length}`);
  step = 'start two';
  for (const [i, s] of picks.entries()) { s.value = `vstart:${i + 1}`; s.dispatchEvent(new Event('change')); }
  await until(() => picks.every((s, i) => s.value === `fm1:virtual-dj-${i + 1}`), `both decks on their virtual FM-1: ${picks.map(s => s.value)}`, 90000);
  step = 'a cartridge on deck A';
  const [rom, ...savs] = await Promise.all(['../roms/lsdj9_3_9.gb', '../roms/singles.sav', '../roms/jelly.sav'].map(async p => new Uint8Array(await (await fetch(p)).arrayBuffer())));
  const itemA = await addToCrate({name: 'keep test A', rom, sav: savs[1]});
  await loadOnto(itemA.id, 0);
  assert(virtualDecks().find(x => x.n === 1)?.info.title, 'deck A has an LSDj');
  const itemB = await addToCrate({name: 'keep test B', rom, sav: savs[0]});
  step = 'deck A plays';
  await sleep(1500);
  const deckA = () => [...document.querySelectorAll('#dj-root .dj-deck')][0];
  const early = [], eo = virtualDeckOutput('virtual-dj-1'), esend = eo.send.bind(eo);
  eo.send = (m, ts) => { early.push(m[0] === 0xF8 ? 'F8' : [...m].map(b => b.toString(16)).join(' ')); return esend(m, ts); };
  deckA().querySelector('.dj-play').click();
  const linkA = () => virtualDeckLink('virtual-dj-1') || {live: async () => ({error: 'no link (not running)'})};
  let last = null;
  await until(async () => (last = await linkA().live().catch(e => ({error: e.message})))?.playing, () => `deck A plays: ${JSON.stringify(last)} | ${$('#dj-root .dj-status')?.textContent} | play ${deckA().querySelector('.dj-play').ariaLabel} | sent ${early.filter(x => x !== 'F8').slice(0, 12).join(', ')} + ${early.filter(x => x === 'F8').length} clocks`, 15000);
  eo.send = esend;
  await sleep(4000);
  /* from here: every message to deck A's FM-1, and its LIVE every 150 ms */
  const toA = [], o = virtualDeckOutput('virtual-dj-1'), send = o.send.bind(o);
  o.send = (m, ts) => { if (m[0] === 0xFA || m[0] === 0xFB || m[0] === 0xFC) toA.push([m[0], step]); return send(m, ts); };
  const lives = []; let watching = true;
  const watch = (async () => { while (watching) { const l = await linkA().live().catch(() => null); if (l) lives.push({t: Date.now(), playing: l.playing, rows: l.songRows ?? l.rows, stop: l.stop}); await sleep(150); } })();
  step = 'a cartridge onto deck B while A plays';
  const t = Date.now(); await loadOnto(itemB.id, 1); const loadS = ((Date.now() - t) / 1000).toFixed(1);
  assert(virtualDecks().find(x => x.n === 2)?.info.title, 'deck B has its LSDj');
  step = 'deck A after';
  await sleep(4000);
  watching = false; await watch;
  o.send = send;
  const stops = lives.filter(l => !l.playing);
  assert(lives.length > 20, `deck A's LIVE read meanwhile: ${lives.length}`);
  assert(!toA.length, `deck A's FM-1 got no Start / Stop / Continue: ${JSON.stringify(toA)}`);
  assert(!stops.length, `deck A never stopped: ${stops.length} of ${lives.length} reads stopped, first ${JSON.stringify(stops[0])}`);
  const back = lives.slice(1).filter((l, i) => Array.isArray(l.rows) && Array.isArray(lives[i].rows) && l.rows[0] < lives[i].rows[0] && l.rows[0] === 0 && lives[i].rows[0] > 1);
  assert(!back.length, `deck A's song never went back to the top: ${JSON.stringify(back[0])}`);
  step = 'deck B plays too';
  const deckB = () => [...document.querySelectorAll('#dj-root .dj-deck')][1];
  const sentB = [], ob = virtualDeckOutput('virtual-dj-2'), sendB = ob.send.bind(ob);
  ob.send = (m, ts) => { sentB.push(m[0] === 0xF8 ? 'F8' : [...m].map(b => b.toString(16)).join(' ')); return sendB(m, ts); };
  await sleep(1500);
  deckB().querySelector('.dj-play').click();
  let lb = null;
  await until(async () => (lb = await (virtualDeckLink('virtual-dj-2') || {live: async () => null}).live().catch(e => ({error: e.message})))?.playing, () => `deck B plays: ${JSON.stringify(lb)} | play ${deckB().querySelector('.dj-play').ariaLabel} | ${$('#dj-root .dj-status')?.textContent} | sent ${sentB.filter(x => x !== 'F8').slice(0, 8).join(', ')} + ${sentB.filter(x => x === 'F8').length} clocks`, 15000);
  ob.send = sendB;
  step = 'empty';
  for (const p of picks.reverse()) { p.value = ''; p.dispatchEvent(new Event('change')); }
  await until(() => virtualDecks().length === 0, 'both stopped', 5000);
  return `PASS each deck on its own: deck A played on through a crate load onto deck B (${loadS} s; ${lives.length} LIVE reads, all playing), no Start / Stop / Continue reached it, its song never went back to the top`;
}
