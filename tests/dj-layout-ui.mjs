// SPDX-License-Identifier: GPL-3.0-only
// The DJ crate on a wide screen (0.9.98-dev.32, Colin): at the bottom of the page under the decks; while it's open
// the decks take the phone's compact row (CUE, PLAY, SYNC, the tempo) in place of the jog wheel, closed the jog is
// back; Full screen over everything (Esc: back) and its own window keep the jog too.
// In the browser (harness/rt_check.html?m=dj-layout-ui&s=runDjLayoutTests), a pretend FM-1 (fx-shot.mjs).
const $ = s => document.querySelector(s);
const assert = (v, m) => { if (!v) throw Error(m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(f, m, ms = 8000) { for (const end = Date.now() + ms; Date.now() < end;) { const v = f(); if (v) return v; await sleep(50); } throw Error(typeof m === "function" ? m() : m); }

export async function runDjLayoutTests() {
  assert(innerWidth >= 961, `a wide window: ${innerWidth}`);
  try { localStorage.removeItem('dj-crate-open'); } catch {}
  const {runFxShot} = await import('./fx-shot.mjs');
  await runFxShot('FM-1_997');
  $('#stage-mode [data-mode="dj"]').click();
  await sleep(300);
  const pick = $('.dj-deck-a h4 select');
  pick.value = [...pick.options].find(o => o.value.startsWith('fm1:')).value; pick.dispatchEvent(new Event('change'));
  await until(() => $('.dj-deck-a .dj-view-box'), 'deck A shows its screen box');
  const crate = $('.dj-crate');
  const shown = s => { const e = $(s); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0; };
  /* the screen a fixed 2× (320 × 288; Perform's stage is zoomed to the window as a whole, app.js stageZoom) */
  const z = +(getComputedStyle(document.body).getPropertyValue('--stagez') || 1) || 1;
  const size = () => { const r = $('.dj-deck-a .dj-view-box').getBoundingClientRect(); return `${Math.round(r.width / z)}×${Math.round(r.height / z)}`; };
  assert(size() === '320×288', `the screen a fixed 2×: ${size()}`);
  /* never a scroll bar on a deck (Colin, 2026-11-30): nothing overflows it, and it can't scroll */
  const noScroll = when => { for (const b of document.querySelectorAll('#dj-root .dj-deck')) {
    const cs = getComputedStyle(b);
    assert(b.scrollHeight <= b.clientHeight + 1 && !/auto|scroll/.test(cs.overflowY), `${when}: deck ${b.className} overflows (${b.scrollHeight} > ${b.clientHeight}, overflow-y ${cs.overflowY})`);
  } };
  const jog = () => shown('.dj-deck-a .dj-jogwheel');
  const compact = () => !jog() && shown('.dj-deck-a .dj-play') && shown('.dj-deck-a .dj-sync') && shown('.dj-deck-a .dj-cue');
  /* at the bottom, after the decks; closed by default, the jog there */
  assert(crate.parentElement === $('.dj-grid').parentElement && crate.compareDocumentPosition($('.dj-grid')) & Node.DOCUMENT_POSITION_PRECEDING, 'the crate after the decks');
  assert(!crate.classList.contains('open') && jog(), 'closed by default, the jog wheel shown');
  /* the artist guide's deck (deck-art.js DECK) is this deck: its size and its screen's place, in the stage's pixels */
  { const {DECK} = await import('../lsdj/deck-art.js'), D = $('.dj-deck-a').getBoundingClientRect(), v = $('.dj-deck-a .dj-view-box').getBoundingClientRect();
    const near = (a, b) => Math.abs(a - b) <= 3, sc = DECK.parts.find(p => p.screen);
    assert(near(D.width / z, DECK.w) && near(D.height / z, DECK.h) && near((v.left - D.left) / z, sc.x) && near((v.top - D.top) / z, sc.y),
      `deck-art.js DECK (${DECK.w} × ${DECK.h}, screen at ${sc.x},${sc.y}) is the deck now: ${Math.round(D.width / z)} × ${Math.round(D.height / z)}, screen at ${Math.round((v.left - D.left) / z)},${Math.round((v.top - D.top) / z)}`); }
  noScroll('closed');
  /* open: the compact row; closed again: the jog */
  $('.crate-toggle').click(); await sleep(100);
  assert(crate.classList.contains('open') && compact(), 'open: the compact row, no jog');
  assert(size() === '320×288', `crate open: the screen still ${size()}`);
  noScroll('crate open');
  /* never a scroll bar on the open crate either (Colin, 2026-12-04: loading carts was awkward): as tall as its cards,
     more cards than fit: ‹ › page through them (each off at its end) */
  { const {addToCrate} = await import('../lsdj/crate-ui.js'), {lsdj} = await import('./lsdj-fixtures.mjs');
    for (let i = 0; i < 14; i++) await addToCrate({name: `CART ${i}`, rom: lsdj(`9.3.${i}`, []), color: 'blue'});
    const list = $('.dj-crate .crate-list'), body = $('.dj-crate .crate-body'), [prev, next] = [...document.querySelectorAll('.dj-crate .crate-page')];
    await until(() => list.querySelectorAll('.crate-cart').length >= 14 && list.scrollWidth > list.clientWidth && shown('.dj-crate .crate-page.next'), 'more cards than fit: the ‹ › shown');
    const bs = getComputedStyle(body), ls = getComputedStyle(list);
    assert(body.scrollHeight <= body.clientHeight + 1 && !/auto|scroll/.test(bs.overflowY), `the crate's cards: no scroll bar (${body.scrollHeight} > ${body.clientHeight}, overflow-y ${bs.overflowY})`);
    assert(list.scrollHeight <= list.clientHeight + 1 && ['none'].includes(ls.scrollbarWidth), `the row: no scroll bar (${list.scrollHeight} > ${list.clientHeight}, scrollbar-width ${ls.scrollbarWidth})`);
    assert(prev.disabled && !next.disabled, 'at the start: ‹ off, › on');
    next.click();
    await until(() => list.scrollLeft >= Math.min(list.clientWidth * 0.5, list.scrollWidth - list.clientWidth - 2) && !prev.disabled, () => `›: a page on (or to the end): ${list.scrollLeft}`);
    for (let i = 0; i < 10 && !next.disabled; i++) { next.click(); await sleep(400); }
    assert(next.disabled && list.scrollLeft + list.clientWidth >= list.scrollWidth - 2, 'at the end: › off');
    prev.click(); await until(() => !next.disabled, '‹: back a page');
    noScroll('a full crate open');
    try { localStorage.removeItem('dj-crate'); } catch {} }
  $('.crate-toggle').click(); await sleep(100);
  assert(jog(), 'closed: the jog wheel back');
  $('.crate-toggle').click(); await sleep(100);
  /* Full screen (the jog back behind it), then Esc */
  const full = [...crate.querySelectorAll('.crate-modes button')].find(b => b.textContent === 'Full screen');
  full.click(); await sleep(100);
  const r = crate.getBoundingClientRect();
  assert(crate.classList.contains('full') && getComputedStyle(crate).position === 'fixed' && r.width > innerWidth * 0.9 && r.height > innerHeight * 0.9, `full screen: ${JSON.stringify(r)}`);
  assert(jog(), 'full screen: the decks keep the jog');
  noScroll('full screen');
  document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); await sleep(100);
  assert(!crate.classList.contains('full') && full.textContent === 'Full screen' && compact(), 'Esc: back at the bottom, the compact row');
  /* its own window (popout.js): the jog back; then back */
  crate.querySelector('.crate-pop').click();
  await until(() => document.body.classList.contains('pop-dj-crate') && crate.ownerDocument !== document, 'the crate in its own window');
  assert(jog(), 'popped out: the decks keep the jog');
  noScroll('popped out');
  crate.querySelector('.crate-pop').click();
  await until(() => !document.body.classList.contains('pop-dj-crate') && crate.ownerDocument === document && crate.isConnected, 'the crate back at the bottom');
  /* a deck too short for its controls even with the jog at its smallest: the compact row, never a scroll bar; tall again: the jog */
  $('.crate-toggle').click(); await sleep(100);
  const deckA = $('.dj-deck-a'), was = deckA.style.maxHeight;
  deckA.style.maxHeight = '560px'; await sleep(150);
  assert(deckA.classList.contains('compact') && compact(), 'a short deck: the compact row');
  noScroll('a short deck');
  deckA.style.maxHeight = was; await sleep(150);
  assert(!deckA.classList.contains('compact') && jog(), 'tall again: the jog back');
  try { localStorage.removeItem('dj-crate-open'); } catch {}
  return 'PASS DJ crate (wide): no deck ever scrolls (closed, open, full screen, popped out, a short deck: the compact row); the open crate never scrolls (14 cards: ‹ › page through them); the screen a fixed 320×288 (crate open or closed); at the bottom after the decks, closed by default; open: the compact row, closed: the jog; Full screen and its own window keep the jog; Esc and back';
}
