// SPDX-License-Identifier: GPL-3.0-only
// Two virtual FM-1s on the DJ decks (emulator/virtual-decks.js): each deck's list starts one, it answers on its
// deck, a crate cartridge (an LSDj and its songs) loads onto it (it starts again with that firmware), it plays its
// song, and emptying the deck stops it. Needs the local roms/ (lsdj9_3_9.gb, singles.sav, jelly.sav: songs that play from their cursor), never published; no
// device is touched. harness/rig/cdp_shot.ps1 -Page 'harness/rt_check.html?m=virtual-dj-ui&s=runVirtualDjUiTests'
import {addToCrate, loadOnto} from '../lsdj/crate-ui.js';
import {unpackFx} from '../lsdj/fx-model.js';
import {virtualDecks, virtualDeckLink, virtualDeckTime, virtualDeckOutput} from '../emulator/virtual-decks.js';

const $ = s => document.querySelector(s);
const assert = (v, message) => { if (!v) throw Error(message); };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, message, ms = 20000) {
  for (const end = Date.now() + ms; Date.now() < end;) { if (await check()) return; await sleep(200); }
  throw Error(message);
}
let step = '';
export async function runVirtualDjUiTests() {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(Error(`stuck at: ${step} | ${$('#dj-root .dj-status')?.textContent || ''}`)), 300000); });
  try { return await Promise.race([virtualDj(), limit]); } finally { clearTimeout(timer); }
}
async function virtualDj() {
  /* no FM-1 here (no MIDI at all): My FM-1's "DJ without an FM-1" opens Perform in the DJ layout, usable */
  step = 'no FM-1';
  assert(!document.body.classList.contains('connected'), 'no FM-1 connected');
  location.hash = '#connect'; $('#stage-mode [data-mode="fx"]').click(); await sleep(200);
  assert(getComputedStyle($('#live-sec')).display === 'none', 'Effects without an FM-1: Perform hidden');
  const entry = $('#dj-nodev');
  assert(entry && entry.offsetParent, 'My FM-1 offers DJ without an FM-1');
  entry.click(); await sleep(500);
  assert(location.hash === '#live-sec' && document.body.classList.contains('dj'), `DJ chosen: ${location.hash} ${document.body.className}`);
  assert(getComputedStyle($('#live-sec')).display !== 'none' && $('#live-sec').getAttribute('aria-disabled') === 'false', 'Perform shown and usable');
  assert(document.body.classList.contains('perform') && $('#pan-dj').offsetHeight > 100, 'the DJ stage shows');
  assert(getComputedStyle($('#stage-mode')).pointerEvents !== 'none', 'its controls take clicks');
  const picks = [...document.querySelectorAll('#dj-root .dj-deck select')].filter(s => [...s.options].some(o => o.value.startsWith('vstart:')));
  assert(picks.length === 2, `each deck offers a virtual FM-1: ${picks.length}`);
  const said = []; new MutationObserver(() => said.push($('#dj-root .dj-status').textContent)).observe($('#dj-root .dj-status'), {childList: true, characterData: true, subtree: true});
  const t0 = Date.now();
  step = 'start two';
  for (const [i, s] of picks.entries()) { s.value = `vstart:${i + 1}`; s.dispatchEvent(new Event('change')); }
  await until(() => picks.every((s, i) => s.value === `fm1:virtual-dj-${i + 1}`), `both decks on their virtual FM-1: ${picks.map(s => s.value)} | ${said.filter(Boolean).join(' / ')}`, 90000);
  const startS = ((Date.now() - t0) / 1000).toFixed(0);
  assert(virtualDecks().length === 2 && virtualDecks().every(v => !v.info.title), 'both listed, waiting for an LSDj (nothing prepared in Install)');
  assert(!picks[0].querySelector('option[value^="vstart:"]'), 'none left to start');
  step = 'load cartridges';
  const [rom, ...savs] = await Promise.all(['../roms/lsdj9_3_9.gb', '../roms/singles.sav', '../roms/jelly.sav'].map(async p => new Uint8Array(await (await fetch(p)).arrayBuffer())));
  const times = [];
  for (const i of [0, 1]) {
    const item = await addToCrate({name: `virtual test ${i}`, rom, sav: savs[i]});
    assert(item, 'in the crate');
    const t = Date.now(); await loadOnto(item.id, i); times.push(((Date.now() - t) / 1000).toFixed(0));
    const v = virtualDecks().find(x => x.n === i + 1);
    assert(v && v.info.title && /FM-1_\d+/.test(v.info.firmware), `deck ${'AB'[i]}'s virtual FM-1 has an LSDj: ${JSON.stringify(v?.info)} | ${$('#dj-root .dj-status')?.textContent}`);
    assert(picks[i].value === `fm1:virtual-dj-${i + 1}`, `deck ${'AB'[i]} kept it: ${picks[i].value}`);
  }
  step = 'presets';   /* the deck's preset strip: an empty slot's tap keeps the deck's effects there, kept in this browser */
  try { localStorage.removeItem('lsdj-burrito-virtual-presets'); } catch { /* none */ }
  const strip = () => [...document.querySelectorAll('#dj-root .dj-deck')][0]?.querySelectorAll('.dj-preset') || [];
  await until(() => strip().length === 8, `deck A shows its virtual FM-1's presets: ${strip().length}`, 10000);
  const firstEmpty = [...strip()].findIndex(b => b.classList.contains('empty'));
  assert(firstEmpty >= 0, 'an empty preset slot');
  strip()[firstEmpty].click();
  await until(() => !strip()[firstEmpty].classList.contains('empty'), `preset ${firstEmpty + 1} kept: ${$('#dj-root .dj-status')?.textContent}`, 8000);
  await until(() => { try { return !!localStorage.getItem('lsdj-burrito-virtual-presets'); } catch { return false; } }, 'kept in this browser', 5000);
  step = 'notes';   /* Notes from: computer keys, to the deck last clicked (Z = C3, Q = C4, = an octave up) */
  const sent = [[], []];
  for (const n of [0, 1]) { const o = virtualDeckOutput(`virtual-dj-${n + 1}`), send = o.send.bind(o); o.send = m => { sent[n].push([...m]); return send(m); }; }
  const notesPick = i => [...document.querySelectorAll('#dj-root .dj-deck')][i]?.querySelector('.dj-notes select');
  for (const i of [0, 1]) { const s = notesPick(i); assert(s, `deck ${i} has Notes from`); s.value = 'keys'; s.dispatchEvent(new Event('change')); }
  const deckBox = i => [...document.querySelectorAll('#dj-root .dj-deck')][i];
  const key = code => document.body.dispatchEvent(new KeyboardEvent('keydown', {code, bubbles: true}));
  deckBox(1).dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}));
  key('KeyZ');
  assert(sent[1].some(m => m[0] === 0x90 && m[1] === 48) && !sent[0].some(m => m[0] === 0x90), `Z to deck B only: ${JSON.stringify(sent)}`);
  assert(deckBox(1).classList.contains('dj-keyed') && !deckBox(0).classList.contains('dj-keyed'), 'deck B marked');
  deckBox(0).dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}));
  key('Equal'); key('KeyQ'); key('Minus');
  assert(sent[0].some(m => m[0] === 0x90 && m[1] === 72), `Q an octave up to deck A: ${JSON.stringify(sent[0])}`);
  const s0 = notesPick(0); s0.value = ''; s0.dispatchEvent(new Event('change'));
  const before = sent[1].length; key('KeyX');
  assert(sent[1].slice(before).some(m => m[0] === 0x90 && m[1] === 50), 'deck A off: the keys go to deck B');
  for (const i of [0, 1]) { const s = notesPick(i); s.value = ''; s.dispatchEvent(new Event('change')); }
  try { localStorage.removeItem('dj-notes-from-0'); localStorage.removeItem('dj-notes-from-1'); } catch { /* none */ }
  step = 'plays';
  await sleep(1500);
  for (const b of document.querySelectorAll('#dj-root .dj-play')) b.click();   /* both PLAYs */
  for (const n of [1, 2]) {
    let last = null;
    try { await until(async () => (last = await virtualDeckLink(`virtual-dj-${n}`).live().catch(e => ({error: e.message})))?.playing, '', 15000); }
    catch { throw Error(`virtual FM-1 ${n} plays: LIVE ${JSON.stringify(last)} | ${$('#dj-root .dj-status')?.textContent} | plays: ${[...document.querySelectorAll('#dj-root .dj-play')].map(b => b.ariaLabel)} | ${[...document.querySelectorAll('#dj-root .dj-warn, #dj-root .warn')].map(e => e.textContent).join(' / ')}`); }
  }
  await sleep(3000);
  step = 'on the master clock, screens';
  for (const n of [1, 2]) {
    const l = await virtualDeckLink(`virtual-dj-${n}`).live();
    assert(l.sync === 'midi' && l.playing, `virtual FM-1 ${n} plays on the DJ's MIDI clock: ${JSON.stringify({sync: l.sync, playing: l.playing, bpm: l.bpm})}`);
  }
  step = 'effects';   /* the deck's Echo throw (held) and a kill pad reach its virtual FM-1's effects */
  for (const n of [0, 1]) {
    const l = virtualDeckLink(`virtual-dj-${n + 1}`), fxNow = async () => unpackFx(await l.fxGet());
    const echo = [...deckBox(n).querySelectorAll('.dj-throw')][0];
    assert(echo && !echo.disabled, `deck ${'AB'[n]} has its Echo throw`);
    echo.dispatchEvent(new KeyboardEvent('keydown', {key: ' ', bubbles: true}));   /* (a made-up pointer can't be captured) */
    let f = null;
    try { await until(async () => (f = await fxNow()).ch.every(c => c.send === 127) && f.echo.mix > 0, '', 4000); }
    catch { throw Error(`deck ${'AB'[n]}'s Echo throw reaches its virtual FM-1: ${JSON.stringify(f && {send: f.ch.map(c => c.send), echo: f.echo})} | by ${[...deckBox(n).querySelectorAll('.dj-util select')].map(x => x.value)} | ${$('#dj-root .dj-status')?.textContent}`); }
    echo.dispatchEvent(new KeyboardEvent('keyup', {key: ' ', bubbles: true}));
    await until(async () => (f = await fxNow()).ch.every(c => c.send !== 127), `deck ${'AB'[n]}'s Echo let go: ${JSON.stringify(f?.ch.map(c => c.send))}`, 4000);
    const pu1 = deckBox(n).querySelector('.dj-kill');
    pu1.click();
    let live = null;
    try { await until(async () => ((live = await l.live()).mute & 1) === 1, '', 4000); }
    catch { throw Error(`deck ${'AB'[n]}'s PU1 kill mutes it: mute ${live?.mute} | ${$('#dj-root .dj-status')?.textContent}`); }
    pu1.click();
    await until(async () => ((live = await l.live()).mute & 1) === 0, `deck ${'AB'[n]}'s PU1 back`, 4000);
  }
  const shades = [...document.querySelectorAll('#dj-root .dj-deck canvas')].map(c => {
    const p = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data;
    return p ? new Set(Array.from({length: 400}, (_, i) => p[Math.floor(i * p.length / 400 / 4) * 4])).size : 0;
  });
  assert(shades.filter(n => n > 1).length >= 2, `both decks show their screens: ${shades}`);
  /* both playing for 15 s: how close to real time, and the gaps in their sound (the deck screens drawn meanwhile) */
  const keys = ['virtual-dj-1', 'virtual-dj-2'], at = keys.map(k => ({...virtualDeckTime(k)})), w0 = performance.now();
  await sleep(15000);
  const wall = performance.now() - w0;
  const speed = keys.map((k, i) => { const t = virtualDeckTime(k); return `${((t.ms - at[i].ms) / wall * 100).toFixed(0)}% (${t.gaps - at[i].gaps} gaps)`; }).join(' / ');
  const a = virtualDecks().find(v => v.n === 1);
  step = 'empty';
  picks[1].value = ''; picks[1].dispatchEvent(new Event('change'));
  await until(() => virtualDecks().length === 1, 'deck B emptied: its virtual FM-1 stopped', 5000);
  assert([...picks[1].options].some(o => o.value === 'vstart:2'), 'it can be started again');
  picks[0].value = ''; picks[0].dispatchEvent(new Event('change'));
  await until(() => virtualDecks().length === 0, 'both stopped', 5000);
  return `PASS virtual FM-1s on the DJ decks: two started (${startS} s), a crate cartridge loaded onto each (${times.join(' / ')} s, LSDj ${a.info.title}), both playing: ${speed} of real time on ${navigator.hardwareConcurrency} threads, stopped when emptied; a preset kept from the deck's strip; Echo throws and kills reach both`;
}
