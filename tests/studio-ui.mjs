// SPDX-License-Identifier: GPL-3.0-only
// The Cartridge Studio in the browser (lsdj/studio-ui.js and its worker), with made-up files only: run in a fresh local
// preview (rt_check.html?m=studio-ui&s=runStudioUiTests,runStudioFullSaveTests,runStudioDupTests,runStudioCrateEditTests).
// runStudioUiTests: files go in through the picker as a person's would; the songs are sorted into a card named after
// their save, a song dragged into another card, moved back out and in with its menu, reordered, several ticked and
// moved at once, a missing kit left silent, both cards made and added to the crate; then 40 songs in one card: it
// makes two cartridges, or ("Start a new card") its songs past 32 move into a new card.
// runStudioFullSaveTests: Songs & kits, a save that is full: the songs that didn't go in are offered to Build, which
// sorts them all into cartridges; and the DJ crate's "Make carts in Build →" opens Build.
// runStudioDupTests: songs in more than one file: a file dropped twice skipped; the copies asked about before sorting
// (the newest ticked), the others leaving Build; a later file with a lower version (check), kept in place of the copy
// in its card; every copy kept, then chosen from the song's "2 copies"; the list A to Z, with each song's file and date.
import {mountStudio, studioState} from '../lsdj/studio-ui.js';
import {loadItems} from '../lsdj/crate.js';
import {buildSav, writeLsdsng} from '../lsdj/lsdj-sav.js';
import {kitOf, lsdj, song, blank} from './lsdj-fixtures.mjs';
import {clearLibrary} from '../lsdj/kit-library.js';
import {mountCrate} from '../lsdj/crate-ui.js';

const assert = (v, m) => { if (!v) throw Error(typeof m === 'function' ? m() : m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(f, m, ms = 8000) { for (const end = Date.now() + ms; Date.now() < end;) { if (f()) return; await sleep(50); } throw Error(typeof m === 'function' ? m() : m); }
const KA = kitOf('ALPHA', [4, 5], true, 1), KB = kitOf('BRAVO', [3, 3, 3], true, 7);
const savOf = (prefix, list) => buildSav(blank(), list[0], list.map((s, i) => ({slot: i, name: `${prefix}${i}`, song: s})), 0);
const fresh = async () => {
  assert(['localhost', '127.0.0.1'].includes(location.hostname), 'Use a fresh local preview, never a real device');
  await clearLibrary();
  try { for (const k of ['cart-built', 'dj-crate', 'studio-full', 'studio-by', 'studio-sort']) localStorage.removeItem(k); } catch {}
};

export async function runStudioDupTests() {
  await fresh();
  localStorage.setItem('studio-sort', 'sort');   /* (New songs: Sort them into cartridges) */
  const box = Object.assign(document.createElement('div'), {id: 'studio'}); document.body.append(box);
  await mountStudio(box);
  const JAN = new Date(2026, 0, 12, 10).getTime(), MAR = new Date(2026, 2, 3, 10).getTime(), APR = new Date(2026, 3, 1, 10).getTime();
  const day = t => new Date(t).toLocaleDateString([], {dateStyle: 'medium'});
  const pick = list => {
    const dt = new DataTransfer();
    for (const [name, bytes, t] of list) dt.items.add(new File([bytes], name, {lastModified: t}));
    const input = box.querySelector('input[type=file]:not([webkitdirectory])');
    input.files = dt.files; input.dispatchEvent(new Event('change'));
  };
  const status = () => box.querySelector('.studio-status').textContent;
  const panel = () => box.querySelector('.studio-dups');
  const dup = n => [...(panel()?.querySelectorAll('.studio-dup') ?? [])].find(g => g.querySelector('.studio-dup-head b').textContent === n);
  const copies = n => [...dup(n).querySelectorAll('li')].map(li => [li.querySelector('.studio-dup-file').textContent, li.querySelector('input').checked]);
  const copy = (n, file) => [...dup(n).querySelectorAll('li')].find(li => li.querySelector('.studio-dup-file').textContent === file).querySelector('input');
  const button = (t, within = box) => [...within.querySelectorAll('button')].find(b => typeof t === 'string' ? b.textContent === t : t.test(b.textContent));
  const row = (n, file) => [...box.querySelectorAll('.studio-song')].find(r => r.querySelector('.studio-song-name').textContent === n && (!file || studioState().view.songs.find(s => s.id === r.dataset.id)?.from === file));
  const inCards = () => studioState().carts.flatMap(c => c.songIds.map(id => studioState().view.songs.find(s => s.id === id)).map(s => `${s.name}@${s.from}`)).join();

  const fri5 = song([{ins: 0, k1: 0}], [0x10, 0x11]), fri9 = song([{ins: 0, k1: 0}], [0x10, 0x12]), fri7 = song([{ins: 0, k1: 0}], [0x10, 0x13]);
  const house = song([{ins: 0, k1: 1}], [0x30, 0x31]), solo = song([{ins: 0, k1: 1}], [0x40, 0x41]);
  const jan = buildSav(blank(), fri5, [{slot: 0, name: 'FRIDAY', version: 5, song: fri5}, {slot: 1, name: 'HOUSE', version: 2, song: house}], 0);
  const mar = buildSav(blank(), fri9, [{slot: 0, name: 'FRIDAY', version: 9, song: fri9}, {slot: 1, name: 'HOUSE', version: 2, song: house}, {slot: 2, name: 'SOLO', version: 1, song: solo}], 0);
  pick([['v939.gb', lsdj('9.3.9', [KA, KB]), JAN], ['gig-jan.sav', jan, JAN], ['gig-mar.sav', mar, MAR], ['gig-mar (1).sav', mar, APR]]);

  /* asked before anything is sorted: the newest of each ticked */
  await until(() => panel() && dup('FRIDAY') && dup('HOUSE'), () => `asked about FRIDAY and HOUSE: ${status()}`, 15000);
  assert(/2 songs are in more than one file/.test(panel().textContent), () => `the panel says how many: ${panel().textContent.slice(0, 120)}`);
  assert(/Skipped 1 file: gig-mar \(1\)\.sav \(the same file as gig-mar\.sav\)/.test(status()), () => `the same file twice: skipped: ${status()}`);
  assert(!studioState().carts.length, 'nothing sorted while asking');
  assert(copies('FRIDAY').join() === 'gig-mar.sav,true,gig-jan.sav,false', () => `FRIDAY: v09 (March) ticked, v05 not: ${copies('FRIDAY')}`);
  assert(/2 different versions/.test(dup('FRIDAY').textContent) && /newest/.test(dup('FRIDAY').querySelector('li').textContent) && /v09/.test(dup('FRIDAY').textContent), 'FRIDAY: versions, the newest said');
  assert(/the same in both/.test(dup('HOUSE').textContent) && /same as gig-mar\.sav/.test(dup('HOUSE').textContent), 'HOUSE: the same in both');
  assert(dup('FRIDAY').textContent.includes(day(MAR)) && dup('FRIDAY').textContent.includes(day(JAN)), 'each copy\'s file date');
  button('Keep these (2 leave)').click();
  await until(() => !panel() && studioState().carts.length === 1, () => `kept, then sorted: ${status()}`);
  assert(/2 copies left Build/.test(status()) && /sorted into 1 cartridge/.test(status()), () => `said so: ${status()}`);
  assert(inCards() === 'FRIDAY@gig-mar.sav,HOUSE@gig-mar.sav,SOLO@gig-mar.sav', () => `the March copies in the card: ${inCards()}`);
  assert(/v09/.test(row('FRIDAY').textContent), 'the row shows its version');
  assert(box.querySelector('.studio-group-date')?.textContent === day(MAR), 'the save\'s date on its group');

  /* a later file with a lower version: check; kept instead, it takes the March copy's place in the card */
  pick([['friday-apr.lsdsng', writeLsdsng({name: 'FRIDAY', version: 7, song: fri7}), APR]]);
  await until(() => panel() && dup('FRIDAY'), 'asked about the April FRIDAY');
  assert(/friday-apr\.lsdsng is the newest file but holds a lower version/.test(dup('FRIDAY').textContent), () => `unsure: ${dup('FRIDAY').textContent}`);
  assert(copies('FRIDAY').join() === 'gig-mar.sav,true,friday-apr.lsdsng,false', () => `the higher version ticked: ${copies('FRIDAY')}`);
  copy('FRIDAY', 'gig-mar.sav').click(); copy('FRIDAY', 'friday-apr.lsdsng').click();
  button('Keep these (1 leave)').click();
  await until(() => !panel() && inCards() === 'FRIDAY@friday-apr.lsdsng,HOUSE@gig-mar.sav,SOLO@gig-mar.sav', () => `the April FRIDAY in the March one's place: ${inCards()}`);

  /* every copy kept; later, chosen from the song's "2 copies" */
  pick([['gig-jan.sav', jan, JAN]]);
  await until(() => panel() && dup('HOUSE'), 'asked again about the January save');
  button('Keep them all').click();
  await until(() => !panel() && /Every copy kept/.test(status()), () => `all kept: ${status()}`);
  assert(button(/^In more than one file 4$/), 'the filter: 4 songs in more than one file');
  button('2 copies', row('HOUSE', 'gig-jan.sav')).click();
  await until(() => panel() && dup('HOUSE') && !dup('FRIDAY'), 'only HOUSE asked about');
  button(/^Keep these/).click();
  await until(() => !panel() && studioState().view.songs.filter(s => s.name === 'HOUSE').length === 1, 'one HOUSE left');

  /* A to Z: a letter each, copies of a song together, each with its file and date */
  const by = box.querySelector('.studio-by');
  by.value = 'name'; by.dispatchEvent(new Event('change'));
  await until(() => [...box.querySelectorAll('.studio-group-name')].map(g => g.textContent).join() === 'F,H,S', () => `letters: ${[...box.querySelectorAll('.studio-group-name')].map(g => g.textContent)}`);
  const fris = [...box.querySelectorAll('.studio-song')].filter(r => r.querySelector('.studio-song-name').textContent === 'FRIDAY').map(r => r.querySelector('.studio-from').textContent);
  assert(fris.join('|') === `friday-apr.lsdsng · ${day(APR)}|gig-jan.sav · ${day(JAN)}`, () => `FRIDAY's copies together, the higher version first: ${fris.join('|')}`);
  assert(localStorage.getItem('studio-by') === 'name', 'the choice kept');
  await clearLibrary();
  try { localStorage.removeItem('studio-by'); } catch {}
  return 'PASS studio duplicates: a file dropped twice skipped; copies asked about before sorting (the newest ticked, each with its date and version), the others left out; a later file with a lower version said, kept in the card\'s place; Keep them all, then chosen from a song\'s 2 copies; A to Z with files and dates';
}

export async function runStudioUiTests() {
  await fresh();
  const box = Object.assign(document.createElement('div'), {id: 'studio'}); document.body.append(box);
  await mountStudio(box);
  await until(() => /Drop everything here/.test(box.textContent) && /Drop your own LSDj ROMs/.test(box.textContent), 'empty: says what to drop');
  const pickFiles = list => {
    const dt = new DataTransfer();
    for (const [name, bytes] of list) dt.items.add(new File([bytes], name));
    const input = box.querySelector('input[type=file]:not([webkitdirectory])');
    input.files = dt.files; input.dispatchEvent(new Event('change'));
  };
  const status = () => box.querySelector('.studio-status').textContent;
  const buttons = t => [...box.querySelectorAll('button')].filter(b => typeof t === 'string' ? b.textContent === t : t.test(b.textContent));
  const cards = () => [...box.querySelectorAll('.studio-cart')];
  const names = card => [...card.querySelectorAll('.studio-slotsong b.mono')].map(b => b.textContent).join();
  const row = n => [...box.querySelectorAll('.studio-song')].find(r => r.querySelector('b.mono')?.textContent === n);
  const cardOf = n => cards().find(c => names(c).split(',').includes(n));
  const select = (sel, value) => { sel.value = value; sel.dispatchEvent(new Event('change')); };

  const rom = lsdj('9.3.9', [KA, KB]), rom2 = lsdj('9.2.0', [KA, KB]);
  const sA = song([{ins: 0, k1: 0}], [0x10, 0x20]), sB = song([{ins: 0, k1: 1}], [0x30]), sLost = song([{ins: 0, k1: 6}], [0x10]);
  const sav = buildSav(blank(), sA, [{slot: 0, name: 'ALPHASNG', song: sA}, {slot: 1, name: 'BRAVOSNG', song: sB}, {slot: 2, name: 'LOSTSNG', song: sLost}], 0);
  pickFiles([['v939.gb', rom], ['v920.gb', rom2], ['set.sav', sav], ['readme.txt', new Uint8Array(4)]]);
  /* (2026-12-09) new songs wait for you to place them: none sorted, the status says how */
  await until(() => studioState().view?.songs.length === 3 && /not in a cartridge yet/.test(status()), () => `three songs, left loose: ${status()}`);
  assert(!cards().length && /Put them in…, or drag them into a cartridge/.test(status()), () => `not sorted, said how to place them: ${cards().length}; ${status()}`);
  assert(buttons('Leave them for me to place')[0]?.getAttribute('aria-checked') === 'true', 'New songs: left for you, the default');
  /* Sort them into cartridges: kept; then the loose ones sorted with the button */
  buttons('Sort them into cartridges')[0].click();
  await until(() => localStorage.getItem('studio-sort') === 'sort' && buttons('Sort them into cartridges')[0].getAttribute('aria-checked') === 'true', 'sorting chosen, kept');
  buttons(/^Sort the 3 loose songs for me$/)[0].click();
  await until(() => cards().length === 1 && names(cards()[0]).split(',').length === 3, () => `three songs sorted into a card: ${cards().map(names)}; ${status()}`);
  assert(box.querySelectorAll('.studio-ver').length === 2, 'both LSDj versions in step 1');
  assert(/sorted into 1 cartridge/i.test(status()), `said it sorted them: ${status()}`);
  assert(cards()[0].querySelector('.cm-cartname').value === 'SET', `the card is named after its save: ${cards()[0].querySelector('.cm-cartname').value}`);
  assert(/kit missing/.test(row('LOSTSNG').textContent), 'LOSTSNG: its kit is missing');
  assert(/isn't in your LSDj files/.test(cards()[0].textContent), 'the card says LOSTSNG is missing a kit');
  assert(/in SET/.test(box.querySelector('.studio-group').textContent), 'the save\'s group says where its songs are');

  /* a new card; a song dragged into it */
  buttons('New cartridge')[0].click();
  await until(() => cards().length === 2, 'a second card');
  const drag = (el, type, data) => el.dispatchEvent(new DragEvent(type, {bubbles: true, cancelable: true, dataTransfer: data}));
  const t = new DataTransfer();
  drag(row('BRAVOSNG'), 'dragstart', t); drag(cards()[1], 'dragover', t); drag(cards()[1], 'drop', t);
  await until(() => cardOf('BRAVOSNG') === cards()[1], 'BRAVOSNG dragged into the new card');
  assert(cardOf('ALPHASNG') === cards()[0], 'ALPHASNG stays in the first');

  /* out with its menu, then into card 2, then up */
  select(row('ALPHASNG').querySelector('.studio-move'), '-');
  await until(() => !cardOf('ALPHASNG') && /not in a cartridge/.test(row('ALPHASNG').textContent), 'ALPHASNG back with the loose songs');
  select(row('ALPHASNG').querySelector('.studio-move'), cards()[1].dataset.id);
  await until(() => names(cards()[1]) === 'BRAVOSNG,ALPHASNG', () => `ALPHASNG into card 2: ${names(cards()[1])}`);
  cards()[1].querySelector('button[aria-label="Move ALPHASNG up"]').click();
  await until(() => names(cards()[1]) === 'ALPHASNG,BRAVOSNG', () => `moved up: ${names(cards()[1])}`);

  /* two ticked, moved at once into a new card; the empty one removed */
  row('ALPHASNG').querySelector('input[type=checkbox]').click();
  row('BRAVOSNG').querySelector('input[type=checkbox]').click();
  await until(() => /2 ticked/.test(box.querySelector('.studio-selbar')?.textContent ?? ''), 'two ticked');
  [...box.querySelector('.studio-selbar').querySelectorAll('button')].find(b => b.textContent === 'New cartridge').click();
  await until(() => cards().length === 3 && names(cards()[2]) === 'ALPHASNG,BRAVOSNG', () => `both into card 3: ${cards().map(names)}`);
  assert(cards()[2].querySelector('.cm-cartname').value === 'SET 2', `a new card named after its songs' save: ${cards()[2].querySelector('.cm-cartname').value}`);
  assert(cards()[1].querySelector('.cm-cartname').value === '', 'an empty new card: no name');

  /* Random colours: at once, never the browser's confirm() (it stops the page); each card a colour of its own */
  const colours = () => studioState().carts.map(c => c.label.color).join();
  const was = colours(), confirmWas = window.confirm;
  try {
    window.confirm = () => { throw Error('confirm() used'); }; buttons('Random colours')[0].click();
    await until(() => colours() !== was, 'random colours given');
  } finally { window.confirm = confirmWas; }
  const cs = studioState().carts.map(c => c.label.color);
  assert(cs.every(c => /^#[0-9a-f]{6}$/.test(c)) && new Set(cs).size === cs.length, `each card its own colour: ${cs}`);
  assert(/Gave 3 cartridges random colours/.test(status()), `said: ${status()}`);
  cards()[1].querySelector('.studio-x').click();
  await until(() => cards().length === 2, 'the empty card removed');

  /* a missing kit left silent */
  row('LOSTSNG').querySelector('.studio-note').click();
  await until(() => row('LOSTSNG').querySelector('.cm-kitpick'), 'its kits open');
  select(row('LOSTSNG').querySelector('.cm-kitpick'), 'none');
  await until(() => !row('LOSTSNG').querySelector('.studio-note') && !/isn't in your LSDj files/.test(cards()[0].textContent), 'left silent: no longer missing');

  /* what a full card does: this viewer's choice, kept */
  buttons('Start a new card')[0].click();
  await until(() => buttons('Start a new card')[0].getAttribute('aria-checked') === 'true' && localStorage.getItem('studio-full') === 'new', 'Start a new card chosen');
  buttons('It makes more cartridges')[0].click();
  await until(() => localStorage.getItem('studio-full') === 'split', 'back to It makes more cartridges');

  /* made, and into the DJ crate */
  buttons(/^Make all/)[0].click();
  await until(() => buttons('Add to the DJ crate').length === 2, 'both made', 15000);
  assert(buttons('Download .gb + .sav').length === 2 && buttons('Install on the FM-1…').length === 2, 'download and install offered');
  buttons('Install on the FM-1…')[0].click();
  await until(() => box.querySelector('.studio-ask') && buttons('Go to Install').length === 1, 'Install asks first, in the card');
  buttons('Cancel')[0].click();
  await until(() => !box.querySelector('.studio-ask'), 'Cancel: nothing installed');
  buttons('Add them all to the crate')[0].click();
  await until(() => /is in the DJ crate/.test(status()) && box.querySelector('.studio-status a[href="#live-sec"]') && [...box.querySelectorAll('.studio-cart .ok')].filter(x => x.textContent === 'In the crate.').length === 2, () => `added: ${status()}`, 15000);
  assert(loadItems(localStorage.getItem('dj-crate')).length === 2, () => 'two cards in the crate: ' + (localStorage.getItem('dj-crate') || '').slice(0, 300));

  /* (2026-12-09) made cards changed by hand: ✕ takes a song out; + ticked puts it in another card; each then says
     Make it again, and its update goes in place of its crate card (no new one) */
  const crateNow = () => loadItems(localStorage.getItem('dj-crate'));
  const before = crateNow().map(i => `${i.id}:${i.name}:${i.sav}`);
  const set2 = cardOf('ALPHASNG');
  set2.querySelector('button[aria-label^="Take ALPHASNG out"]').click();
  await until(() => !cardOf('ALPHASNG') && /not in a cartridge/.test(row('ALPHASNG').textContent), 'ALPHASNG taken out with ✕');
  await until(() => buttons('Make it again').length === 1 && /Changed since it was made/.test(cardOf('BRAVOSNG').textContent), 'that card: Make it again');
  assert(!buttons('Download .gb + .sav').some(b => cardOf('BRAVOSNG').contains(b)), 'out of date: no download of the old one');
  buttons('Untick all')[0]?.click(); await until(() => !box.querySelector('.studio-selbar'), 'none ticked');
  row('ALPHASNG').querySelector('input[type=checkbox]').click();
  await until(() => buttons('+ ticked (1)').length === 2, 'each card offers + ticked');
  buttons('+ ticked (1)').find(b => cardOf('LOSTSNG').contains(b)).click();
  await until(() => names(cardOf('LOSTSNG')) === 'LOSTSNG,ALPHASNG' && buttons('Make it again').length === 2, () => `ALPHASNG into the other card, both to make again: ${names(cardOf('LOSTSNG'))}`);
  assert(box.querySelectorAll('.studio-dropline').length === 2, 'a line to drop songs on in each card');
  buttons(/^Make all 2$/)[0].click();
  await until(() => buttons('Update it in the DJ crate').length === 2, 'made again: each updates its crate card', 15000);
  for (const b of buttons('Update it in the DJ crate')) { b.click(); await until(() => /updated in the DJ crate/.test(status()), () => `updated: ${status()}`); }
  await until(() => [...box.querySelectorAll('.studio-cart .ok')].filter(x => x.textContent === 'In the crate.').length === 2, 'both in the crate again');
  const after = crateNow();
  assert(after.length === 2 && after.map(i => i.id).join() === before.map(x => x.split(':')[0]).join(), () => `the same two crate cards: ${before} -> ${after.map(i => i.id)}`);
  assert(after.every((i, k) => i.sav !== before[k].split(':')[2]), 'each with its new songs');

  /* 40 songs in one card: two cartridges, every sample kept; or, Start a new card: the 8 past 32 in a card of their own */
  buttons('Start again')[0].click();
  await until(() => !box.querySelector('.studio-cart') && /Drop everything here/.test(box.textContent), 'started again');
  const forty = Array.from({length: 40}, (_, i) => song([{ins: 0, k1: i % 2}], [0x10 + (i % 3) * 0x10, 0x20 + i]));   /* (each its own: not copies) */
  pickFiles([['friday.sav', savOf('FRI', forty.slice(0, 32))], ...forty.slice(32).map((s, i) => [`extra${i}.lsdsng`, writeLsdsng({name: `XTRA${i}`, version: 1, song: s})])]);
  await until(() => studioState().carts.reduce((n, c) => n + c.songIds.length, 0) === 40, () => `40 songs sorted: ${status()}`, 15000);
  assert([...box.querySelectorAll('.studio-group-name')].map(g => g.textContent).join() === 'friday.sav,.lsdsng songs', 'a group for the save, one for the .lsdsng songs');
  for (const g of box.querySelectorAll('.studio-group-head input[type=checkbox]')) g.click();
  await until(() => /40 ticked/.test(box.querySelector('.studio-selbar')?.textContent ?? ''), 'all 40 ticked');
  [...box.querySelector('.studio-selbar').querySelectorAll('button')].find(b => b.textContent === 'New cartridge').click();
  await until(() => box.querySelector('.studio-many')?.textContent === 'makes 2 cartridges', () => `one card of 40 makes two: ${box.querySelector('.studio-many')?.textContent}`);
  const big = studioState().carts.find(c => c.songIds.length === 40);
  assert(big, 'one card holds all 40');
  assert(/^FRIDAY( \d+)?$/.test(big.name), `songs from a .sav and .lsdsng files: named after the .sav: ${big.name}`);
  buttons('Start a new card')[0].click();
  await until(() => studioState().carts.filter(c => c.songIds.length).map(c => c.songIds.length).join() === '32,8', () => `split into 32 + 8: ${studioState().carts.map(c => c.songIds.length)}`);
  await until(() => !box.querySelector('.studio-many'), () => `no card makes several now: ${box.querySelector('.studio-many')?.textContent} ${studioState().carts.map(c => c.songIds.length)}`);
  await clearLibrary();
  try { localStorage.removeItem('studio-full'); } catch {}
  return 'PASS studio: LSDj versions and songs dropped (a stray file skipped), sorted into a card named after its save, a song dragged into another card, moved out and back with its menu, reordered, two ticked and moved at once (the card named after their save), random colours (at once, never confirm()), an empty card removed, a missing kit left silent, the full-card choice kept, both made (Install asks in the card), added to the DJ crate; 40 songs in one card make two cartridges, or split 32 + 8 into two cards';
}

export async function runStudioFullSaveTests() {
  await fresh();
  const {openSave, addLsdsng, useRom} = await import('../lsdj/songs-ui.js');
  const studio = document.getElementById('studio'), tools = document.getElementById('songtools');
  location.hash = '#songtools';
  const songs = Array.from({length: 35}, (_, i) => song([{ins: 0, k1: i % 2}], [0x10 + (i % 3) * 0x10, 0x20 + i]));
  openSave(savOf('FULL', songs.slice(0, 32)), 'gig.sav');
  useRom(lsdj('9.3.9', [KA, KB]), 'v939.gb');
  await addLsdsng(songs.slice(32).map((s, i) => new File([writeLsdsng({name: `MORE${i}`, version: 1, song: s})], `more${i}.lsdsng`)));
  const note = () => tools.querySelector('.st-full');
  await until(() => note() && /This save is full: 32 of 32 songs/.test(note().textContent) && /MORE0, MORE1, MORE2/.test(note().textContent), () => `the full note: ${note()?.textContent}`);
  [...note().querySelectorAll('button')].find(b => b.textContent === 'Make cartridges from all 35 in Build →').click();
  await until(() => location.hash === '#studio', () => `Build opens: ${location.hash}; Songs & kits says: ${document.getElementById('st-status')?.textContent}; note: ${!!note()}`);
  await until(() => studioState().carts.reduce((n, c) => n + c.songIds.length, 0) === 35, () => `all 35 in cartridges: ${studio.querySelector('.studio-status')?.textContent}`, 15000);
  assert(!note(), 'the note is gone');
  await until(() => studio.querySelectorAll('.studio-cart').length === 2 && /sorted into 2 cartridges/.test(studio.querySelector('.studio-status').textContent),
    () => `two cartridges (32 + 3): ${studio.querySelectorAll('.studio-cart').length}; ${studio.querySelector('.studio-status').textContent}`);
  assert(studioState().carts.map(c => c.songIds.length).join() === '32,3', () => `32 + 3: ${studioState().carts.map(c => c.songIds.length)}`);
  /* the DJ crate makes no cartridges of its own: its button opens Build */
  location.hash = '#live-sec';
  const crate = document.createElement('div'); document.body.append(crate);
  await mountCrate(crate);
  const go = [...crate.querySelectorAll('button')].find(b => b.textContent === 'Make carts in Build →');
  assert(go, () => `the crate's button: ${[...crate.querySelectorAll('button')].map(b => b.textContent)}`);
  go.click();
  await until(() => location.hash === '#studio' && !document.getElementById('studio-sec').hidden, () => `Build opens from the crate: ${location.hash}`);
  crate.remove();
  await clearLibrary();
  return "PASS Songs & kits, a full save: the 3 songs that did not fit offered to Build, which puts all 35 into two cartridges; the DJ crate's Make carts in Build opens Build";
}

/* runStudioCrateEditTests (2026-12-09, Colin: "once a cart is made, I want the ability to remove and drag and drop
   songs into them"): a DJ crate cartridge's ⋯ › Change its songs in Build… opens it in Build as a card of its own
   (its name, colour, songs); a song taken out (✕), another dragged in; Make it again, Update it in the DJ crate: the
   same crate card (its id, name, colour, place) now holds the new songs, and no other card was added */
export async function runStudioCrateEditTests() {
  await fresh();
  const {addToCrate} = await import('../lsdj/crate-ui.js');
  const {libraryFiles} = await import('../lsdj/kit-library.js');
  const {parseSav} = await import('../lsdj/lsdj-sav.js');
  const box = Object.assign(document.createElement('div'), {id: 'studio'}); document.body.append(box);
  await mountStudio(box);
  const crate = document.createElement('div'); crate.className = 'dj-crate'; document.body.append(crate);
  await mountCrate(crate);
  const status = () => box.querySelector('.studio-status').textContent;
  const buttons = (t, within = box) => [...within.querySelectorAll('button')].filter(b => typeof t === 'string' ? b.textContent === t : t.test(b.textContent));
  const cards = () => [...box.querySelectorAll('.studio-cart')];
  const names = card => [...card.querySelectorAll('.studio-slotsong b.mono')].map(b => b.textContent).join();
  const row = n => [...box.querySelectorAll('.studio-song')].find(r => r.querySelector('b.mono')?.textContent === n);

  const sA = song([{ins: 0, k1: 0}], [0x10, 0x20]), sB = song([{ins: 0, k1: 1}], [0x30]), sC = song([{ins: 0, k1: 0}], [0x40, 0x41]);
  const rom = lsdj('9.3.9', [KA, KB]);
  const sav = buildSav(blank(), sA, [{slot: 0, name: 'OPENER', song: sA}, {slot: 1, name: 'CLOSER', song: sB}], 0);
  const crateNow = () => loadItems(localStorage.getItem('dj-crate'));
  const it = await addToCrate({name: 'FRIDAY SET', rom, sav, color: 'teal'});
  assert(it, 'a card in the crate');
  const had = crateNow().length - 1;   /* (the crate keeps cards from earlier tests) */

  /* the crate card's ⋯: Change its songs in Build… */
  const cc = await (async () => { for (let i = 0; i < 100; i++) { const c = [...crate.querySelectorAll('.crate-cart')].find(x => x.dataset.id === it.id); if (c) return c; await sleep(50); } })();
  cc.querySelector('[data-pop=more]').click();
  const change = buttons('Change its songs in Build…', crate.querySelector('.crate-popover'))[0];
  assert(change, 'the ⋯ panel offers Change its songs in Build…');
  change.click();
  await until(() => location.hash === '#studio' && cards().length === 1 && names(cards()[0]) === 'OPENER,CLOSER', () => `open in Build: ${cards().map(names)}; ${status()}`, 15000);
  const card = cards()[0];
  assert(card.querySelector('.cm-cartname').value === 'FRIDAY SET' && card.dataset.color === 'teal', () => `its name and colour: ${card.querySelector('.cm-cartname').value} ${card.dataset.color}`);
  assert(/From the DJ crate/.test(card.textContent), 'says it came from the crate');

  /* CLOSER out; a new song dragged in */
  card.querySelector('button[aria-label^="Take CLOSER out"]').click();
  await until(() => names(cards()[0]) === 'OPENER', () => `CLOSER out: ${names(cards()[0])}`);
  const dt = new DataTransfer(); dt.items.add(new File([writeLsdsng({name: 'ENCORE', version: 1, song: sC})], 'encore.lsdsng'));
  const input = box.querySelector('input[type=file]:not([webkitdirectory])'); input.files = dt.files; input.dispatchEvent(new Event('change'));
  await until(() => row('ENCORE'), 'ENCORE added (left loose)');
  assert(names(cards()[0]) === 'OPENER', 'a new song is not sorted into the card by itself');
  const drag = (el, type, data) => el.dispatchEvent(new DragEvent(type, {bubbles: true, cancelable: true, dataTransfer: data}));
  const t = new DataTransfer(), line = cards()[0].querySelector('.studio-dropline');
  drag(row('ENCORE'), 'dragstart', t); drag(line, 'dragover', t); drag(line, 'drop', t);
  await until(() => names(cards()[0]) === 'OPENER,ENCORE', () => `ENCORE dropped in: ${names(cards()[0])}`);

  /* made; its update in place of the crate card */
  buttons(/^Make this cartridge$/)[0].click();
  await until(() => buttons('Update it in the DJ crate').length === 1, 'made: Update it in the DJ crate', 15000);
  buttons('Update it in the DJ crate')[0].click();
  await until(() => /updated in the DJ crate/.test(status()), () => `updated: ${status()}`, 15000);
  const list = crateNow(), mine = list.find(i => i.id === it.id);
  assert(list.length === had + 1 && mine?.name === 'FRIDAY SET' && mine.color === 'teal' && list.at(-1) === mine, () => `the same crate card, nothing added: ${had} -> ${list.length}; ${JSON.stringify(mine)}`);
  const f = (await libraryFiles()).find(x => x.id === mine.sav);
  const songsNow = parseSav(f.bytes.slice()).songs.map(x => x.name).join();
  assert(songsNow === 'OPENER,ENCORE', () => `its new songs: ${songsNow}`);
  crate.remove();
  await clearLibrary();
  return 'PASS a DJ crate cartridge changed in Build: ⋯ Change its songs in Build… opens it as a card (its name, colour, songs, From the DJ crate); a song out with ✕, a new one left loose then dropped in; made again and updated in place (the same crate card, the new songs)';
}
