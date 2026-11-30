// SPDX-License-Identifier: GPL-3.0-only
// The DJ layout on a wide screen (0.9.98-dev.32, Colin): each deck's screen a fixed 320 × 288 that doesn't change when
// the crate opens or closes; the crate open by default, a band right under the screens and above the decks' controls;
// Full screen over everything (Esc: back); the compact row (CUE, PLAY, SYNC, tempo) in place of the jog wheel.
// In the browser (harness/rt_check.html?m=dj-layout-ui&s=runDjLayoutTests), a pretend FM-1 (fx-shot.mjs).
const $ = s => document.querySelector(s);
const assert = (v, m) => { if (!v) throw Error(m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(f, m, ms = 8000) { for (const end = Date.now() + ms; Date.now() < end;) { const v = f(); if (v) return v; await sleep(50); } throw Error(m); }

export async function runDjLayoutTests() {
  assert(innerWidth >= 961, `a wide window: ${innerWidth}`);
  try { localStorage.removeItem('dj-crate-shown'); } catch {}
  const {runFxShot} = await import('./fx-shot.mjs');
  await runFxShot('FM-1_997');
  $('#stage-mode [data-mode="dj"]').click();
  await sleep(300);
  const pick = $('.dj-deck-a h4 select');
  pick.value = [...pick.options].find(o => o.value.startsWith('fm1:')).value; pick.dispatchEvent(new Event('change'));
  const box = await until(() => $('.dj-deck-a .dj-view-box'), 'deck A shows its screen box');
  /* (Perform's stage is laid out at 1920 × 1080 and zoomed to the window as a whole, app.js stageZoom: 320 × 288 there) */
  const z = +(getComputedStyle(document.body).getPropertyValue('--stagez') || 1) || 1;
  const crate = $('.dj-crate'), size = () => { const r = $('.dj-deck-a .dj-view-box').getBoundingClientRect(); return `${Math.round(r.width / z)}×${Math.round(r.height / z)}`; };
  await until(() => crate.classList.contains('open'), 'the crate open by default');
  assert(size() === '320×288', `the screen a fixed 2×: ${size()}`);
  const below = (a, b) => a.getBoundingClientRect().bottom <= b.getBoundingClientRect().top + 1;
  const pads = $('.dj-deck-a .dj-pads');
  assert(below(box, crate) && below(crate, pads), `the crate between the screen and the pads: screen ${box.getBoundingClientRect().bottom}, crate ${crate.getBoundingClientRect().top}–${crate.getBoundingClientRect().bottom}, pads ${pads.getBoundingClientRect().top}`);
  /* closed and open again: the screen keeps its size */
  $('.crate-toggle').click(); await sleep(100);
  assert(!crate.classList.contains('open') && size() === '320×288', `closed: the screen ${size()}`);
  $('.crate-toggle').click(); await sleep(100);
  /* Full screen, then Esc */
  const full = [...crate.querySelectorAll('.crate-modes button')].find(b => b.textContent === 'Full screen');
  full.click(); await sleep(100);
  const r = crate.getBoundingClientRect();
  assert(crate.classList.contains('full') && getComputedStyle(crate).position === 'fixed' && r.width > innerWidth * 0.9 && r.height > innerHeight * 0.9, `full screen: ${JSON.stringify(r)}`);
  document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); await sleep(100);
  assert(!crate.classList.contains('full') && full.textContent === 'Full screen', 'Esc: back under the screens');
  /* its own window (popout.js), and back */
  crate.querySelector('.crate-pop').click();
  await until(() => document.body.classList.contains('pop-dj-crate') && crate.ownerDocument !== document, 'the crate in its own window');
  crate.querySelector('.crate-pop').click();
  await until(() => !document.body.classList.contains('pop-dj-crate') && crate.ownerDocument === document && crate.isConnected, 'the crate back under the screens');
  /* the compact row: CUE and PLAY and SYNC shown, no jog wheel */
  const shown = s => { const e = $(s); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0; };
  assert(!shown('.dj-deck-a .dj-jogwheel') && shown('.dj-deck-a .dj-play') && shown('.dj-deck-a .dj-sync') && shown('.dj-deck-a .dj-cue'), 'the compact row, no jog');
  return 'PASS DJ layout (wide): the screen a fixed 320×288 (crate open or closed), the crate open by default between the screens and the pads, Full screen over everything and Esc back, its own window and back, the compact row in place of the jog';
}
