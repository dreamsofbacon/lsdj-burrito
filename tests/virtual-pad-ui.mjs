// SPDX-License-Identifier: GPL-3.0-only
// A game controller in a 3D FM-1 window (lsdj/pad-ui.js) on the DJ decks' virtual FM-1s: a made-up controller
// (navigator.getGamepads) is chosen in deck A's Pad panel; the FM-1 panel layout turns KNOB1 on deck A's FM-1 (its
// effects change), the Game Boy layout sends PAD_SET, an input set to a MIDI note sends it to the deck's FM-1, and the
// DJ layout's A button starts the deck. Needs the local roms/ (lsdj9_3_9.gb, singles.sav), never published.
// harness/rig/cdp_shot.ps1 -Page 'harness/rt_check.html?m=virtual-pad-ui&s=runVirtualPadUiTests' -Want '^DONE'
import {addToCrate, loadOnto} from '../lsdj/crate-ui.js';
import {unpackFx} from '../lsdj/fx-model.js';
import {virtualDecks, virtualDeckLink, virtualDeckOutput} from '../emulator/virtual-decks.js';
import {claimedBy} from '../lsdj/gamepad.js';
import {Link} from '../lsdj/link.js';

const $ = s => document.querySelector(s);
const assert = (v, message) => { if (!v) throw Error(message); };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, message, ms = 20000) {
  for (const end = Date.now() + ms; Date.now() < end;) { if (await check()) return; await sleep(100); }
  throw Error(typeof message === 'function' ? message() : message);
}
let step = '';
export async function runVirtualPadUiTests() {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(Error(`stuck at: ${step} | ${$('#dj-root .dj-status')?.textContent || ''}`)), 300000); });
  try { return await Promise.race([run(), limit]); } finally { clearTimeout(timer); }
}
/* the made-up controller: a standard layout, 17 buttons, 4 axes */
const pad = {id: 'Test Pad (STANDARD GAMEPAD Vendor: 0000 Product: 0000)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
  buttons: Array.from({length: 17}, () => ({pressed: false, value: 0}))};
const press = (i, v = 1) => { pad.buttons[i] = {pressed: v > 0.5, value: v}; };
const free = i => { pad.buttons[i] = {pressed: false, value: 0}; };
async function run() {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('lsdj-burrito-pad')) localStorage.removeItem(k); } catch { /* none */ }
  Object.defineProperty(Navigator.prototype, 'getGamepads', {value: () => [pad], configurable: true});
  const warns = []; { const w = console.warn.bind(console); console.warn = (...a) => { warns.push(a.map(x => String(x?.stack || x)).join(' ')); w(...a); }; }
  step = 'DJ, virtual decks';
  location.hash = '#connect'; $('#stage-mode [data-mode="fx"]').click(); await sleep(200);
  $('#dj-nodev').click(); await sleep(500);
  const picks = [...document.querySelectorAll('#dj-root .dj-deck select')].filter(s => [...s.options].some(o => o.value.startsWith('vstart:')));
  assert(picks.length === 2, `each deck offers a virtual FM-1: ${picks.length}`);
  for (const [i, s] of picks.entries()) { s.value = `vstart:${i + 1}`; s.dispatchEvent(new Event('change')); }
  await until(() => picks.every((s, i) => s.value === `fm1:virtual-dj-${i + 1}`), 'both decks on their virtual FM-1', 90000);
  step = 'a cartridge on deck A';
  const [rom, sav] = await Promise.all(['../roms/lsdj9_3_9.gb', '../roms/singles.sav'].map(async p => new Uint8Array(await (await fetch(p)).arrayBuffer())));
  const item = await addToCrate({name: 'pad test', rom, sav});
  await loadOnto(item.id, 0);
  await until(() => virtualDecks().find(x => x.n === 1)?.info?.title, 'deck A has an LSDj', 60000);
  const link = {fxGet: () => virtualDeckLink('virtual-dj-1').fxGet(), live: () => virtualDeckLink('virtual-dj-1').live()}, ops = [];
  { const req = Link.prototype.req; Link.prototype.req = function (op, data, o) { if (this === virtualDeckLink('virtual-dj-1')) ops.push([op, [...(data || [])]]); return req.call(this, op, data, o); }; }
  const sent = []; { const o = virtualDeckOutput('virtual-dj-1'), send = o.send.bind(o); o.send = m => { sent.push([...m]); return send(m); }; }

  step = '3D tray, Pad panel';
  const toggle = [...document.querySelectorAll('#dj-root button')].find(b => /^3D [▸▾]/.test(b.textContent));
  assert(toggle, 'the 3D button');
  if (!/▾/.test(toggle.textContent)) toggle.click();
  const win = () => document.querySelectorAll('#dj-root .dj-3d')[0];
  await until(() => [...(win()?.querySelectorAll('.d3-bar button') || [])].some(b => /^Pad/.test(b.textContent)), 'deck A\'s 3D FM-1 has a Pad button', 30000);
  const padBtn = [...win().querySelectorAll('.d3-bar button')].find(b => /^Pad/.test(b.textContent));
  padBtn.click();
  await until(() => win().querySelector('.d3-pad'), 'the Pad panel opens');
  const panel = () => win().querySelector('.d3-pad');
  const button = text => [...(panel()?.querySelectorAll('button') || [])].find(b => b.textContent.trim().startsWith(text));
  const btnWait = async text => { await until(() => button(text), `${text} in the panel: ${panel()?.textContent} | windows ${document.querySelectorAll("#dj-root .dj-3d").length}: ${win()?.textContent?.slice(0, 200)} | bar ${[...(win()?.querySelectorAll(".d3-bar button") || [])].map(b => b.textContent)} | claim ${claimedBy("0|" + pad.id)} | ${$("#dj-root .dj-status")?.textContent}`, 8000); return button(text); };
  await until(() => button('Use here'), `the controller is listed: ${panel().textContent}`, 5000);
  button('Use here').click();
  await until(() => claimedBy('0|' + pad.id) === 'Deck A', 'deck A takes it (the page\'s Controller leaves it)', 3000);
  assert(/Pad ●/.test(padBtn.textContent), `the Pad button says it plays: ${padBtn.textContent}`);

  const w0 = win();
  await until(() => ops.some(([op]) => op === 0x07), "the 3D FM-1 is running (it asks for its lights)", 30000);
  step = "Game Boy layout: PAD_SET";
  press(0); await sleep(300);
  assert(ops.some(([op, d]) => op === 0x2C && d[0] === 1), `A held: PAD_SET 1 sent: ${JSON.stringify(ops.slice(-3))} warns: ${warns.slice(-3).join(' // ')} panel: ${panel()?.textContent.slice(0, 300)} pad btn: ${[...win().querySelectorAll(".d3-bar button")].map(b => b.textContent)} same window: ${win() === w0} claim: ${claimedBy("0|" + pad.id)}`);
  free(0); await until(() => ops.some(([op, d]) => op === 0x2C && d[0] === 0), 'let go: PAD_SET 0', 2000);

  step = 'FM-1 panel layout: KNOB1 on the right trigger';
  (await btnWait('FM-1 panel')).click();
  await until(() => /Layout: FM-1 panel/.test(panel().textContent), 'the FM-1 panel layout', 2000);
  if (/shot/.test(top.location.search)) { press(0); top.document.title = 'SHOT ok'; await new Promise(() => {}); }   /* (a picture of the panel: cdp_shot -Out) */
  const fx0 = unpackFx(await link.fxGet());
  press(11); await sleep(150); free(11); await sleep(150);   /* SELECT: the effects panel shows */
  press(7, 1); await sleep(1500); free(7);
  assert(ops.some(([op, d]) => op === 0x07 && d.slice(6, 13).some(v => v !== 0)), `REMOTE with knob detents: ${JSON.stringify(ops.filter(o => o[0] === 7).slice(-3))}`);
  let fx1 = null;
  let fxErr = "";
  await until(async () => { try { return JSON.stringify(fx1 = unpackFx(await link.fxGet())) !== JSON.stringify(fx0); } catch (e) { fxErr = e.message; return false; } }, () => `KNOB1 changed deck A's effects: ${JSON.stringify(fx1)} was ${JSON.stringify(fx0)} ${fxErr}`, 10000);
  press(0); await sleep(300);
  assert(ops.some(([op, d]) => op === 0x07 && ((d[0] | d[1] << 8 | d[2] << 16 | d[3] << 24) >>> 0) & (1 << 26)), 'the A button holds the FM-1\'s A key (G5)');
  free(0); await sleep(200);

  step = 'an input set to a MIDI note';
  (await btnWait('+ Set an input')).click();
  await until(() => /Press a button/.test(panel().textContent), 'it waits for an input', 2000);
  press(4); await until(() => /now click a key/.test(panel().textContent), 'LB learned', 2000); free(4);
  const midiRow = [...panel().querySelectorAll('.d3-pad-row')].find(r => r.firstChild?.textContent === 'MIDI');
  const [kind] = midiRow.querySelectorAll('select'), [ch, num] = midiRow.querySelectorAll('input');
  kind.value = 'note'; ch.value = '3'; num.value = '64';
  [...midiRow.querySelectorAll('button')].find(b => b.textContent === 'Set').click();
  await until(() => /LB \/ L1 → MIDI note 64 ch 3/.test(panel().textContent), `listed: ${panel().textContent}`, 2000);
  sent.length = 0;
  press(4); await sleep(200); free(4); await sleep(200);
  assert(sent.some(m => m[0] === 0x92 && m[1] === 64) && sent.some(m => m[0] === 0x82 && m[1] === 64), `note on / off to deck A's FM-1: ${JSON.stringify(sent)}`);

  step = 'DJ layout: A starts the deck';
  const dj = await btnWait('DJ controls'); dj.click();
  if (!/Layout: DJ/.test(panel().textContent)) dj.click();   /* (its own settings: a second press) */
  await until(() => /Layout: DJ controls/.test(panel().textContent), 'the DJ layout', 2000);
  press(0); await sleep(200); free(0);
  let live = null;
  await until(async () => (live = await link.live())?.playing, `deck A plays: ${JSON.stringify(live && {playing: live.playing})} | ${$('#dj-root .dj-status')?.textContent}`, 15000);

  step = 'given back';
  (await btnWait('Stop using')).click();
  assert(claimedBy('0|' + pad.id) === null, 'the controller given back');
  for (const s of picks) { s.value = ''; s.dispatchEvent(new Event('change')); }
  await until(() => virtualDecks().length === 0, 'both stopped', 5000);
  return 'PASS a game controller in a 3D FM-1 window: chosen in its Pad panel (taken from the page\'s Controller), Game Boy buttons (PAD_SET), the FM-1 panel layout (KNOB1 on a trigger changed the effects; A held the A key), an input set to a MIDI note (to the deck\'s FM-1), the DJ layout (A started the deck), given back';
}
