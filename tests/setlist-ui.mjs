// SPDX-License-Identifier: GPL-3.0-only
// The DJ crate's Set view (crate-ui.js, setlist.js) on two virtual FM-1s: songs added with "+ Set" in Songs, a note,
// Up next and Load next (onto deck A, then onto B, as A was just loaded), each ticked when it's in, Set done, Start
// over, a placeholder for a song on another device (up next, Played), the set as a .txt. Needs the local roms/ (lsdj9_3_9.gb, singles.sav, jelly.sav), never published; no device is touched.
// harness/rig/cdp_shot.ps1 -Page 'harness/rt_check.html?m=setlist-ui&s=runSetlistUiTests'
import {addToCrate} from '../lsdj/crate-ui.js';
import {virtualDecks} from '../emulator/virtual-decks.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const assert = (v, message) => { if (!v) throw Error(message); };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, message, ms = 20000) {
  for (const end = Date.now() + ms; Date.now() < end;) { if (await check()) return; await sleep(200); }
  throw Error(message);
}
let step = '';
export async function runSetlistUiTests() {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(Error(`stuck at: ${step} | ${$('.crate-status')?.textContent || ''}`)), 240000); });
  try { return await Promise.race([setlist(), limit]); } finally { clearTimeout(timer); }
}
const status = () => $('#dj-root .crate-status')?.textContent || '';
const view = v => { $(`#dj-root [data-crate-view="${v}"]`).click(); };
const rows = () => $$('#dj-root .set-list .set-entry');
const nextBtn = () => $('#dj-root .set-load-next');
async function setlist() {
  step = 'DJ, two virtual FM-1s';
  location.hash = '#connect'; $('#stage-mode [data-mode="fx"]').click(); await sleep(200);
  $('#dj-nodev').click(); await sleep(500);
  const picks = $$('#dj-root .dj-deck select').filter(s => [...s.options].some(o => o.value.startsWith('vstart:')));
  assert(picks.length === 2, `each deck offers a virtual FM-1: ${picks.length}`);
  for (const [i, s] of picks.entries()) { s.value = `vstart:${i + 1}`; s.dispatchEvent(new Event('change')); }
  await until(() => picks.every((s, i) => s.value === `fm1:virtual-dj-${i + 1}`), 'both decks on their virtual FM-1', 90000);

  step = 'two cards';
  const [rom, ...savs] = await Promise.all(['../roms/lsdj9_3_9.gb', '../roms/singles.sav', '../roms/jelly.sav'].map(async p => new Uint8Array(await (await fetch(p)).arrayBuffer())));
  const stamp = Date.now().toString(36), names = [`set A ${stamp}`, `set B ${stamp}`];
  for (const i of [0, 1]) assert(await addToCrate({name: names[i], rom, sav: savs[i]}), 'in the crate');
  const toggle = $('#dj-root .crate-toggle'); if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();

  step = 'a new set';
  view('set'); await sleep(100);
  assert($('#dj-root .set-view'), 'the Set view shows');
  $$('#dj-root .set-bar button').find(b => b.textContent === 'New set').click(); await sleep(50);
  assert(rows().length === 0 && /Empty set/.test($('#dj-root .set-next')?.textContent), 'a new set is empty');
  assert(nextBtn().disabled, 'Load next waits for songs');
  const setName = $('#dj-root .set-name').value;

  step = '+ Set in Songs';
  view('songs'); await sleep(100);
  const songRows = $$('#dj-root .crate-songview .crate-song');
  const of = n => songRows.find(r => r.querySelector('.crate-song-card')?.textContent === n);
  const r1 = of(names[1]), r0 = of(names[0]);   /* B's song first: the set's order is the user's */
  assert(r0 && r1, `both cards' songs listed: ${songRows.length}`);
  const song = r => r.querySelector('.crate-song-name').textContent;
  const want = [song(r1), song(r0)];
  r1.querySelector('.crate-addset').click(); r0.querySelector('.crate-addset').click();
  assert(status().includes(setName), `said which set: ${status()}`);

  step = 'the set';
  view('set'); await sleep(100);
  assert(rows().length === 2, `two songs in the set: ${rows().length}`);
  assert(rows().map(r => r.querySelector('.crate-song-name').textContent).join() === want.join(), `in the order added: ${want}`);
  const note = rows()[0].querySelector('.set-note'); note.value = 'drop on the 1'; note.dispatchEvent(new Event('change'));
  view('cards'); view('set'); await sleep(50);
  assert(rows()[0].querySelector('.set-note').value === 'drop on the 1', 'the note kept');
  assert(rows()[0].classList.contains('next') && $('#dj-root .set-next-song strong').textContent === want[0], 'up next: the first');
  assert(/drop on the 1/.test($('#dj-root .set-next').textContent), 'up next shows its note');
  /* moved: the second up, then back */
  rows()[1].querySelector('.crate-song-acts button[aria-label^="Move"][aria-label$="earlier"]').click(); await sleep(50);
  assert(rows()[0].querySelector('.crate-song-name').textContent === want[1], 'moved earlier');
  rows()[0].querySelector('.crate-song-acts button[aria-label$="later"]').click(); await sleep(50);
  assert(rows()[0].querySelector('.crate-song-name').textContent === want[0], 'and back');

  step = 'Load next onto A';
  assert(/on A$/.test(nextBtn().textContent) && !nextBtn().disabled, `Load next on A: ${nextBtn().textContent} ${nextBtn().title}`);
  nextBtn().click();
  await until(() => rows()[0]?.classList.contains('played') && !$('#dj-root .dj-deck.loading'), `the first ticked when it's in: ${status()}`, 60000);
  assert(virtualDecks().find(v => v.n === 1)?.info.title, `deck A's virtual FM-1 has the LSDj: ${status()}`);
  assert(rows()[0].querySelector('.crate-on')?.textContent === 'ON A', 'ON A on the first');
  assert(rows()[1].classList.contains('next'), 'up next: the second');

  step = 'Load next onto B';
  assert(/on B$/.test(nextBtn().textContent), `then onto the other deck: ${nextBtn().textContent}`);
  nextBtn().click();
  await until(() => rows()[1]?.classList.contains('played') && !$('#dj-root .dj-deck.loading'), `the second ticked: ${status()}`, 60000);
  assert(rows()[1].querySelector('.crate-on')?.textContent === 'ON B', 'ON B on the second');
  assert(/Set done/.test($('#dj-root .set-next').textContent) && nextBtn().disabled, 'Set done');

  step = 'Start over, remove';
  $$('#dj-root .set-bar button').find(b => b.textContent === 'Start over').click(); await sleep(50);
  assert(rows().every(r => !r.classList.contains('played')) && rows()[0].classList.contains('next'), 'all back to not played');
  rows()[0].querySelector('.set-played').click(); await sleep(50);
  assert(rows()[0].classList.contains('played') && rows()[1].classList.contains('next'), 'ticked by hand');

  step = 'a placeholder';
  const setBtn = text => $$('#dj-root .set-bar button').find(b => b.textContent === text);
  setBtn('+ Placeholder').click(); await sleep(50);
  const form = $('#dj-root .set-place-form');
  assert(form && document.activeElement === form.querySelector('.set-place-device'), 'the form, its device asked first');
  form.querySelector('.set-place-device').value = 'Laptop'; form.querySelector('.set-place-device').dispatchEvent(new Event('input'));
  form.querySelector('.set-place-song').value = 'Ableton jam'; form.querySelector('.set-place-song').dispatchEvent(new Event('input'));
  form.requestSubmit(); await sleep(50);
  assert(rows().length === 3 && rows()[2].classList.contains('placeholder'), `a third row, a placeholder: ${rows().length}`);
  assert(rows()[2].querySelector('.set-place-device').value === 'Laptop' && rows()[2].querySelector('.set-place-song').value === 'Ableton jam', 'its device and song');
  assert($('#dj-root .set-place-form .set-place-device')?.value === 'Laptop' && document.activeElement === $('#dj-root .set-place-form .set-place-song'),
    'the form stays for the next one, the device kept');
  $$('#dj-root .set-place-form button').find(b => b.textContent === 'Done').click(); await sleep(50);
  assert(!$('#dj-root .set-place-form'), 'Done: the form away');
  rows()[2].querySelector('.crate-song-acts button[aria-label$="earlier"]').click(); await sleep(50);
  assert(rows()[1].classList.contains('placeholder') && rows()[1].classList.contains('next'), 'moved up: up next');
  const box = $('#dj-root .set-next');
  assert(box.classList.contains('away') && /on Laptop/.test(box.textContent) && box.querySelector('strong').textContent === 'Ableton jam', `up next on Laptop: ${box.textContent}`);
  assert(new RegExp(`^Load ${want[1]} on [AB]$`).test(nextBtn().textContent), `Load readies the crate song after it: ${nextBtn().textContent}`);
  rows()[1].querySelector('.set-place-song').value = 'Jam 2'; rows()[1].querySelector('.set-place-song').dispatchEvent(new Event('change')); await sleep(50);
  assert($('#dj-root .set-next strong').textContent === 'Jam 2', 'renamed in its row');

  step = 'as text';
  const made = [], keep = URL.createObjectURL;
  URL.createObjectURL = b => { made.push(b); return keep.call(URL, b); };
  try { setBtn('Export .txt').click(); } finally { URL.createObjectURL = keep; }
  const txt = await made[0]?.text();
  assert(made[0]?.type.startsWith('text/plain'), `a text file: ${made[0]?.type}`);
  const lines = txt.split('\r\n');
  assert(lines[3] === `1. [x] ${want[0]}  (${rows()[0].querySelector('.crate-song-card').textContent})` && lines[4] === '       drop on the 1'
    && lines[5] === '2. [ ] Jam 2  (on Laptop)' && /^3\. \[ \] /.test(lines[6]) && /3 songs, 1 on other devices/.test(txt), `the text: ${JSON.stringify(txt)}`);

  step = 'Played';
  $('#dj-root .set-played-away').click(); await sleep(50);
  assert(rows()[1].classList.contains('played') && rows()[2].classList.contains('next') && !$('#dj-root .set-next.away'), 'ticked: the set goes on');
  const shot = $('#dj-root .set-view').getBoundingClientRect();

  if (!location.search.includes('keep')) {   /* (keep: left as it is, for a screenshot) */
    for (const s of picks) { s.value = ''; s.dispatchEvent(new Event('change')); }
    await until(() => virtualDecks().length === 0, 'both stopped', 5000);
  }
  return `PASS set list: a new set, two songs added from Songs in my order, a note, moved, Load next onto A then B (each ticked, ON A / ON B), Set done, Start over, ticked by hand, a placeholder on Laptop (up next, Load readies the next, Played), Export .txt (view ${Math.round(shot.width)}x${Math.round(shot.height)})`;
}
