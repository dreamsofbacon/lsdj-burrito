// SPDX-License-Identifier: GPL-3.0-only
// The Cartridges tab (#carts): every LSDj kept in this browser (cartridges.js) in one place: its version, whether
// it's a tested build, its kits (with ▶), the kits Install puts on the FM-1, where it came from; Install it, use
// it in Songs and kits, rename, download, forget; the .kit files; clean up the copies kit edits leave. And the one
// cartridge picker Install and Songs and kits use (cartPicker). The cartridge plan, phase 2.
import {cartridges, cartName, originText, addCartridge, renameCartridge, installCart, crateUses, inBetweenCopies,
  cleanUp, forgetCartridge, matchCart, notePrint, cartSave, setCartSave, songsFromElsewhere, clearCartSave, pairSaves, cartColor, setCartColor, setCartArt} from './cartridges.js';
import {cartFace} from './cart-face.js';
import {arm} from './arm.js';
import {labelEditor, imageUrl} from './cart-label.js';
import {parseSav, songsOf, nameText} from './lsdj-sav.js';
import {prune} from './backups.js';
import {libraryFiles, addToLibrary, removeFromLibrary, storageState} from './kit-library.js';
import {identifyRom, listKits, checkRomFile} from './lsdj-rom.js';
import {lsdjLabel} from './lsdj-sets.js';
import {isKitBank, parseKit, BANK} from './lsdj-kit.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null)); return e; };
const btn = (text, fn, props = {}) => el('button', {type: 'button', textContent: text, onclick: () => guard(fn), ...props});
const hex = n => n.toString(16).toUpperCase().padStart(2, '0');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
let root = null, catalog = null, connected = false;
let onFm1 = null;   /* {id, fm1}: the cartridge the FM-1 in use has, when last checked */
const ids = new Map();   /* cartridge id -> identifyRom's answer (tested or not), worked out once */

const say = (text, cls = 'hint') => { const s = root?.querySelector('#carts-status'); if (s) { s.textContent = text; s.className = cls; } };
async function guard(fn) { try { await fn(); } catch (e) { say(e.message, 'bad'); console.error(e); } }
function download(bytes, name) {
  const a = el('a', {href: URL.createObjectURL(new Blob([bytes], {type: 'application/octet-stream'})), download: name});
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const fileName = c => cartName(c).replace(/[^\w .()-]+/g, '-').replace(/(\.gbc?)?$/i, '.gb');

/* ---- the one picker: a list of the cartridges; onPick(entry) ---- */
export function cartPicker({id, label = 'From my cartridges', onPick}) {
  const sel = el('select', {id, ariaLabel: label, title: 'An LSDj kept in this browser (Cartridges)'});
  const fill = async () => {
    const list = await cartridges();
    sel.replaceChildren(el('option', {value: '', textContent: list.length ? `${label}…` : `${label}: none yet`}),
      ...list.map(c => el('option', {value: c.id, textContent: `${cartName(c)} · LSDj ${lsdjLabel(c.bytes)}`})));
    sel.disabled = !list.length;
  };
  sel.onchange = () => guard(async () => {
    const c = (await cartridges()).find(x => x.id === sel.value);
    sel.value = '';
    if (c) await onPick(c);
  });
  document.addEventListener('kit-library', () => void fill());
  void fill();
  return sel;
}

/* ---- the FM-1's cartridge (phase 3) ---- */
/* reads the LSDj on the FM-1 in use and keeps it as a cartridge, with the CRC that FM-1 reports -> the entry */
export async function readAndKeep(progress = () => {}) {
  const [{readInstalledCartridge, installedCartInfo}, {romFromSlot}] = await Promise.all([import('./app.js'), import('./lsdj-rom.js')]);
  const {fm1} = await installedCartInfo();
  const slot = await readInstalledCartridge(progress);
  const rom = romFromSlot(slot), crc = new DataView(slot.buffer, slot.byteOffset).getUint32(16, true) >>> 0;
  let c = await addCartridge(rom, `LSDj read from ${fm1.replace(/^The /, 'the ')} ${new Date().toLocaleDateString([], {dateStyle: 'medium'})}.gb`, {from: 'fm1', fm1});
  await notePrint(c.id, crc, listKits(rom).map(k => k.bank));
  onFm1 = {id: c.id, fm1};
  c = await keepFm1Songs(c, progress).catch(() => c);   /* (its songs too: a cartridge keeps its own) */
  return c;
}
/* the songs on the FM-1 in use, kept with cartridge c (the one it has), unless they're kept with it already -> the entry */
async function keepFm1Songs(c, progress = () => {}) {
  const {readInstalledSave} = await import('./app.js');
  const r = await readInstalledSave(progress, {skipCrc: cartSave(c)?.crc ?? null});
  if (!r.bytes) return c;
  const from = {uid: r.uid ?? null, name: r.fm1}, had = cartSave(c);
  /* (dev.56) another FM-1's songs kept with it: into the backups first, not lost under these */
  if (had && songsFromElsewhere(had, from)) {
    const at = Date.now(), name = `${had.from.name} · kept with ${cartName(c)} · ${new Date(had.at || at).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'})}`;
    try { await addToLibrary('backup', name, had.bytes, {fm1: had.from.name, at, title: '', crc: had.crc}); await prune(had.from.name); } catch { /* kept as it was: not replaced */ return c; }
  }
  try { return (await setCartSave(c.id, r.bytes, `songs from ${r.fm1.replace(/^The /, 'the ')} ${new Date().toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'})}.sav`, from)) ?? c; }
  catch { return c; }   /* LSDj hasn't set its save up: no songs to keep */
}
/* Install's cartridge swap (install-ui.js), before an LSDj whose cartridge has songs is installed: the songs on the
   FM-1 go back into the cartridge it has, as a real cartridge keeps its save when it's pulled out (an LSDj not kept
   here: as a backup, backups.js). newId: the cartridge going in; the FM-1 has that very one: its songs are the newer
   ones, kept with it, and nothing is sent after, unless fresh: its .sav was just chosen in Install, so it goes on and
   the FM-1's songs are kept as a backup. -> {send: whether the new cartridge's songs go on after}. Throws if
   the FM-1 has songs that couldn't be read (nothing is installed then); an FM-1 that can't tell which LSDj it has
   and has no songs to read (a first install) goes on. */
export async function keepSongsBeforeSwap(newId, log = () => {}, {fresh = false} = {}) {
  let r = null;
  try { r = await fm1Cartridge(); } catch (e) { log(`Couldn't tell which LSDj the FM-1 has (${e.message}).`); }
  if (r?.cart && !(fresh && r.cart.id === newId)) {
    const c = await keepFm1Songs(r.cart).catch(e => { throw Error(`the songs on ${r.fm1} couldn't be read to keep them with ${cartName(r.cart)} (${e.message})`); });
    log(cartSave(c) ? `${r.fm1}'s songs are kept with ${cartName(c)}.` : `${r.fm1} has no songs to keep.`);
    return {send: c.id !== newId};
  }
  const {readInstalledSave} = await import('./app.js');
  let s;
  try { s = await readInstalledSave(); }
  catch (e) {
    if (r) throw Error(`the songs on ${r.fm1} couldn't be read to back them up (${e.message})`);
    log(`No songs read from the FM-1 (${e.message}): a first install has none.`);
    return {send: true};
  }
  const at = Date.now(), name = `${s.fm1} · before a cartridge swap · ${new Date(at).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'})}`;
  await addToLibrary('backup', name, s.bytes, {fm1: s.fm1, at, title: '', crc: s.crc});
  await prune(s.fm1);
  log(r?.cart ? `${s.fm1}'s songs were kept as a backup (${name}): the .sav you chose goes on instead.` : `${s.fm1}'s LSDj isn't kept here, so its songs were kept as a backup (${name}).`);
  return {send: true};
}
/* which cartridge the FM-1 in use has -> {fm1, cart, kits} (cart null: one not kept here). Throws if it can't tell */
export async function fm1Cartridge() {
  const {installedCartInfo} = await import('./app.js');
  const info = await installedCartInfo();
  const m = await matchCart(info.dataCrc);
  onFm1 = m ? {id: m.cart.id, fm1: info.fm1} : null;
  return {fm1: info.fm1, cart: m?.cart ?? null, kits: m?.kits ?? null};
}
/* before an install from Install (install-ui.js): an LSDj on the FM-1 that isn't kept here would be gone for good
   with any kits only it has, so a copy is kept first, without asking (0.9.98-dev.31: no confirm(), it stops the
   page; reading changes nothing on the FM-1). -> false: stop (nothing installed) */
let copyFailed = null;   /* {fm1, at}: the copy before an install failed; Install again soon goes on without one */
export async function keepBeforeInstall(log = () => {}) {
  let r;
  try { r = await fm1Cartridge(); }
  catch (e) { log(`Couldn't tell which LSDj the FM-1 has (${e.message}): no copy of it was kept first.`); return true; }
  if (r.cart) { log(`${r.fm1} has ${cartName(r.cart)}: it's kept in Cartridges.`); return true; }
  if (copyFailed?.fm1 === r.fm1 && Date.now() - copyFailed.at < 120000) {
    copyFailed = null;
    log(`${r.fm1}: installing without a copy of its LSDj (Install pressed again after the copy failed).`); return true;
  }
  log(`${r.fm1} has an LSDj that isn't kept in this browser: any kits only it has would be gone after this install, so a copy is kept first.`);
  try {
    log(`Reading the LSDj on ${r.fm1} to keep a copy…`);
    const c = await readAndKeep();
    log(`Kept ${cartName(c)} in Cartridges.`);
    return true;
  } catch (e) {
    copyFailed = {fm1: r.fm1, at: Date.now()};
    log(`The copy couldn't be read (${e.message}). Nothing was installed. Install again within 2 minutes to install without a copy.`);
    return false;
  }
}
async function drawFm1(check = false) {
  const box = root?.querySelector('#carts-fm1');
  if (!box) return;
  const line = (text, cls, ...more) => box.replaceChildren(el('span', {className: cls, textContent: text}), ...more);
  const checkBtn = btn('Check which LSDj the FM-1 has', () => drawFm1(true));
  if (!check) return line(connected ? '' : 'Connect an FM-1 (My FM-1) to see which of these it has.', 'hint', checkBtn);
  line('Asking the FM-1 which LSDj it has…', 'hint');
  try {
    const r = await fm1Cartridge();
    if (r.cart) line(`${r.fm1} has ${cartName(r.cart)} (${plural(r.kits.length, 'kit')}).`, 'ok', ' ', checkBtn);
    else line(`${r.fm1} has an LSDj that isn't kept here: kits only it has exist nowhere else in this browser. `, 'warn',
      btn('Keep a copy (read it)', async () => {
        line('Reading the LSDj on the FM-1 (nothing is written to it)…', 'hint');
        const c = await readAndKeep((n, t) => line(`Reading the LSDj on the FM-1: ${Math.round(100 * n / t)} %. Nothing is written to it.`, 'hint'));
        line(`Kept ${cartName(c)}. It's what ${r.fm1} has.`, 'ok', ' ', checkBtn);
      }, {className: 'primary'}), ' ', checkBtn);
  } catch (e) { line(`Couldn't tell: ${e.message}`, 'warn', ' ', checkBtn); }
  void draw();
}

/* ---- the tab ---- */
async function tested(c) {
  if (ids.has(c.id)) return ids.get(c.id);
  catalog ??= await fetch('lsdj/versions.json').then(r => r.json()).catch(() => []);
  const info = await identifyRom(c.bytes, catalog).catch(() => null);
  ids.set(c.id, info);
  return info;
}
function kitList(c) {
  const d = el('details', {className: 'cart-kits'}, el('summary', {textContent: 'Kits'}));
  d.ontoggle = () => {
    if (!d.open || d.childElementCount > 1) return;
    const kits = listKits(c.bytes), keep = c.kits ? new Set(c.kits) : null;
    if (!kits.length) { d.append(el('p', {className: 'hint', textContent: 'No sample kits.'})); return; }
    void import('./songs-ui.js').then(({playButton}) => {
      for (const k of kits) {
        const bank = c.bytes.subarray(k.bank * BANK, (k.bank + 1) * BANK), kit = parseKit(bank);
        const line = el('div', {}, el('b', {textContent: `${hex(k.bank)} ${k.name || '(unnamed)'}`}),
          keep && !keep.has(k.bank) ? el('span', {className: 'hint', textContent: ' · left out by Install'}) : null, ': ');
        kit.samples.forEach(s => { const n = s.name.replace(/-+$/, '') || `#${s.index + 1}`; line.append(el('span', {className: 'smp'}, playButton(bank, s.index, n), n), ' '); });
        d.append(line);
      }
    });
  };
  return d;
}
let labelOpen = null, arts = new Map();   /* the cartridge whose label editor is open; artwork by library id */
function card(c, byId) {
  const kits = listKits(c.bytes), crate = crateUses(c.id).length, mine = installCart() === c.id;
  const status = el('span', {className: 'hint', textContent: ' · checking…'});
  void tested(c).then(info => {
    status.textContent = !info ? ' · not a usable LSDj' : info.tested ? ' · a tested build' : info.sameProgram ? ' · a tested program, its own samples' : ' · an untested build';
    status.className = info?.tested || info?.sameProgram ? 'hint' : 'warn';
    if (info && !info.tested && !info.sameProgram) status.title = 'The FM-1 hasn\'t been tried with this LSDj: it may not start or sound right. Your songs stay on the FM-1 either way.';
  });
  const facts = [`LSDj ${lsdjLabel(c.bytes)}`, plural(kits.length, 'kit'),
    c.kits ? `Install puts ${c.kits.length} on the FM-1` : null, originText(c, byId),
    `added ${new Date(c.added).toLocaleDateString([], {dateStyle: 'medium'})}`].filter(Boolean).join(' · ');
  const forget = async () => { await forgetCartridge(c.id); say(`Forgot ${cartName(c)}.`, 'ok'); };
  /* the one cartridge (cart-face.js): its artwork or colour and initials, its name (edited on the strip); the artwork
     window opens the label editor */
  const shown = cartName(c).replace(/\.gbc?$/i, '');   /* (the label without .gb) */
  const name = el('input', {type: 'text', className: 'crate-name', value: shown, maxLength: 60,
    onchange: () => guard(() => renameCartridge(c.id, name.value.trim() && name.value.trim() !== shown ? name.value.trim() : cartName(c)))});
  name.setAttribute('aria-label', 'Name');
  const editing = labelOpen === c.id, color = cartColor(c), art = c.art && arts.get(c.art);
  const songs = cartSave(c), songCount = (() => { try { return songs ? songsOf(parseSav(songs.bytes)).length : 0; } catch { return 0; } })();
  const face = cartFace({name: shown, color, art: art ? imageUrl(c.art, art.bytes) : null, nameInput: name, editing,
    meta: [`LSDj ${lsdjLabel(c.bytes)}`, songs ? plural(songCount, 'song') : plural(kits.length, 'kit')].join(' · '),
    badges: [onFm1?.id === c.id ? {text: 'ON FM-1', title: `${onFm1.fm1} has it`} : null,
      mine ? {text: 'INSTALL', kind: 'kind', title: 'The one Install opens'} : null].filter(Boolean),
    onLabel: () => { labelOpen = editing ? null : c.id; void draw(); }});
  const editor = editing ? labelEditor({color, hasImage: !!art, name: cartName(c),
    onColor: col => guard(() => setCartColor(c.id, col)),
    onArt: ({img, src}) => guard(async () => { const e = await addToLibrary('img', `${cartName(c)}.jpg`, img, {src}); await setCartArt(c.id, e.id); say(`${cartName(c)}: artwork set.`, 'ok'); }),
    original: () => art?.src ?? null,
    onError: m => say(m, 'bad'),
    onNoImage: () => guard(() => setCartArt(c.id, null))}) : null;
  return el('li', {className: 'cart-card' + (mine ? ' on' : '')},
    el('div', {className: 'cart-card-face'}, face, editor),
    el('div', {className: 'cart-card-body'},
    el('div', {className: 'cart-head'},
      mine ? el('span', {className: 'badge', textContent: 'Install\'s'}) : null,
      onFm1?.id === c.id ? el('span', {className: 'badge on', textContent: `on ${onFm1.fm1.replace(/^The /, 'the ')}`}) : null,
      crate ? el('span', {className: 'badge', textContent: `in the crate ×${crate}`}) : null),
    el('div', {className: 'hint'}, facts, status),
    kitList(c),
    songsLine(c),
    el('div', {className: 'row'},
      btn('Install…', () => { document.dispatchEvent(new CustomEvent('install-this-cart', {detail: {id: c.id}})); location.hash = '#install'; },
        {className: 'primary', title: 'Open it in Install, with the kits chosen last time'}),
      btn('Use in Songs & kits', () => { document.dispatchEvent(new CustomEvent('songs-this-cart', {detail: {id: c.id}})); location.hash = '#songtools'; },
        {title: 'Kit and sample names for your songs from this LSDj'}),
      btn('Download .gb', () => download(c.bytes, fileName(c))),
      arm(btn('Forget', forget, {disabled: !!crate, title: crate ? 'A DJ crate card plays it: remove the card first' : 'Remove it from this browser'}),
        () => guard(forget), {sure: `Press again to forget ${cartName(c)}: it's removed from this browser only, your own files stay where they are.`,
          onArm: m => say(m, 'warn')}))));
}
/* the cartridge's songs (its .sav): what they are, add or replace, download, remove */
function songsLine(c) {
  const s = cartSave(c);
  let what = 'none kept with it: Install leaves the FM-1\'s songs as they are';
  if (s) {
    let names = [];
    try { names = songsOf(parseSav(s.bytes)).map(x => nameText(x.nameBytes).trim() || '(unnamed)'); } catch { /* shown by name only */ }
    what = `${s.name}${names.length ? ` · ${plural(names.length, 'song')}: ${names.slice(0, 6).join(', ')}${names.length > 6 ? ', …' : ''}` : ''}` +
      ` · kept ${new Date(s.at).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'})}`;
  }
  const pick = () => {
    const input = el('input', {type: 'file', accept: '.sav', hidden: true});
    input.onchange = () => guard(async () => {
      const f = input.files[0]; if (!f) return;
      await setCartSave(c.id, new Uint8Array(await f.arrayBuffer()), f.name);
      say(`${f.name} is kept with ${cartName(c)}: Install puts it on the FM-1 with this LSDj.`, 'ok');
    });
    input.click();
  };
  return el('div', {className: 'row cart-songs'},
    el('span', {className: 'hint'}, el('b', {textContent: 'Songs: '}), what), ' ',
    arm(btn(s ? 'Replace .sav…' : 'Add .sav…', pick, {title: 'The songs that go on the FM-1 with this LSDj, like a cartridge\'s save'}),
      () => guard(pick), {when: () => !!s, onArm: m => say(m, 'warn'),
        sure: () => `Press again to choose a .sav: it replaces the songs kept with ${cartName(c)} (${s.name}).`}),
    s ? btn('Download .sav', () => download(s.bytes, s.name.replace(/(\.sav)?$/i, '.sav'))) : null,
    s ? arm(btn('Remove', null, {title: 'Install then leaves the FM-1\'s songs as they are'}), () => guard(() => clearCartSave(c.id)),
      {onArm: m => say(m, 'warn'), sure: `Press again to remove the songs kept with ${cartName(c)} (${s.name}). Download them first to keep them.`}) : null);
}
async function draw() {
  const box = root?.querySelector('#carts-list');
  if (!box) return;
  const files = await libraryFiles(), list = await cartridges();
  arts = new Map(files.filter(f => f.kind === 'img').map(f => [f.id, f]));
  const kitFiles = files.filter(f => f.kind === 'kit' && isKitBank(f.bytes));
  const byId = new Map(list.map(c => [c.id, c])), inUse = new Set([installCart(), ...list.filter(c => crateUses(c.id).length).map(c => c.id)]);
  const copies = inBetweenCopies(list, {inUse});
  const now = root.querySelector('#carts-list');
  if (!now) return;
  now.replaceChildren(
    list.length ? el('ul', {className: 'cart-list'}, ...list.map(c => card(c, byId)))
      : el('p', {className: 'warn', textContent: 'No cartridges yet: add your LSDj .gb file, or read the one on your FM-1.'}),
    copies.length ? el('p', {className: 'row'}, el('span', {className: 'hint', textContent: `${plural(copies.length, 'copy')} left by kit edits (each edit keeps a copy). `}),
      btn(`Clean up ${plural(copies.length, 'copy')}`, async () => {
        await cleanUp(copies, list);
        say(`Cleaned up ${plural(copies.length, 'copy')}: ${copies.map(cartName).join(', ')}. The newest version of each and the cartridge it started from stay.`, 'ok');
      }, {title: `Forget ${copies.map(cartName).join(', ')}. The newest version of each and the cartridge it started from stay; copies you named, Install's and the crate's stay too.`})) : null,
    el('h3', {className: 'subhead', textContent: '.kit files'}),
    kitFiles.length ? el('ul', {className: 'sets-lib'}, ...kitFiles.map(k => el('li', {}, `${k.name}: kit ${parseKit(k.bytes).name} `,
      btn('Put in Install\'s LSDj', () => { document.dispatchEvent(new CustomEvent('install-this-kit', {detail: {bytes: k.bytes.subarray(0, BANK), name: k.name}})); },
        {title: 'Into the first empty kit slot of the LSDj chosen in Install (a new copy)'}), ' ',
      arm(btn('Forget', null), () => guard(() => removeFromLibrary(k.id)), {onArm: m => say(m, 'warn'), sure: `Press again to forget ${k.name}.`}))))
      : el('p', {className: 'hint', textContent: 'None. Add .kit files to put them in an LSDj, or for Sets to find kits your songs play.'}));
  void drawStorage();
}
/* to another browser, computer or the desktop app (page-data.js): everything kept here plus the page's settings */
function moveRow() {
  const input = el('input', {type: 'file', accept: '.json,application/json', hidden: true});
  input.onchange = () => {
    const f = input.files[0]; input.value = '';
    if (f) guard(async () => {
      say(`Loading ${f.name}…`);
      const {loadPageData} = await import('./page-data.js');
      const r = await loadPageData(await f.text());
      say(`Loaded ${f.name}: ${plural(r.files, 'file')} (${r.added} new here) and ${plural(r.settings, 'setting')}. The page starts again in a moment to use them.`, 'ok');
      setTimeout(() => location.reload(), 2500);
    });
  };
  return el('div', {className: 'row carts-move'},
    el('h3', {className: 'subhead', textContent: 'Move to another browser or the desktop app'}),
    el('p', {className: 'hint', textContent: 'One file with everything this page keeps here: these cartridges and their songs, .kit files, pictures, song backups, and the page\'s own settings (the DJ layout\'s mixer and learned pads, colours, views). Nothing on the FM-1: that is Settings › Back up settings….'}),
    btn('Save this page\'s data…', async () => {
      say('Gathering everything kept here…');
      const {savePageData} = await import('./page-data.js');
      const r = await savePageData();
      download(r.bytes, r.name);
      say(`Saved ${r.name}: ${plural(r.files, 'file')} and ${plural(r.settings, 'setting')}. Load it in the other browser or the desktop app (Cartridges › Load page data…).`, 'ok');
    }), ' ',
    btn('Load page data…', () => input.click(), {title: 'Adds the file\'s cartridges and files, sets its settings; what is here already stays'}), input);
}
async function drawStorage() {
  const p = root?.querySelector('#carts-storage');
  if (!p) return;
  const s = await storageState();
  const text = s.trouble || (!s.kept ? 'This browser keeps no files for this page: your cartridges last only until it closes.' : '');
  p.textContent = text; p.hidden = !text;
}
/* LSDj (.gb, .gbc) and .kit files added here: each checked, the rest still added if one fails */
async function addFiles(fs) {
  const ok = [], bad = [], {pairs, loose} = pairSaves(fs);
  for (const f of loose) bad.push(`${f.name}: choose it together with its LSDj .gb, or use Add .sav… on a cartridge.`);
  for (const f of fs) {
    if (/\.sav$/i.test(f.name)) continue;
    const bytes = new Uint8Array(await f.arrayBuffer());
    try {
      if (/\.kit$/i.test(f.name) || (bytes.length === BANK && isKitBank(bytes))) {
        if (!isKitBank(bytes)) throw Error(`${f.name} isn't an LSDj .kit file.`);
        await addToLibrary('kit', f.name, bytes.subarray(0, BANK));
      } else {
        checkRomFile(bytes, f.name);
        const s = pairs.get(f), c = await addCartridge(bytes, f.name, {from: 'file'});
        if (s) {
          try { await setCartSave(c.id, new Uint8Array(await s.arrayBuffer()), s.name); ok.push(`${f.name} with ${s.name}`); continue; }
          catch (e) { bad.push(e.message); }
        }
      }
      ok.push(f.name);
    } catch (e) { bad.push(e.message); }
  }
  say((ok.length ? `Added ${ok.join(', ')}. ` : '') + (bad.length ? `Not added: ${bad.join(' ')}` : ''), bad.length ? (ok.length ? 'warn' : 'bad') : 'ok');
}
export function mountCarts(box) {
  root = box;
  const input = el('input', {type: 'file', accept: '.gb,.gbc,.kit,.sav', multiple: true, hidden: true});
  input.onchange = () => { const x = [...input.files]; input.value = ''; if (x.length) guard(() => addFiles(x)); };
  const read = btn('Read the LSDj on my FM-1', async () => {
    say('Reading the LSDj and songs on the FM-1 (nothing is written to it)…');
    const c = await readAndKeep((n, t) => say(`Reading the LSDj and songs on the FM-1: ${Math.round(100 * n / t)} %. Nothing is written to it.`));
    say(`Kept ${cartName(c)}${cartSave(c) ? ' with its songs' : ''}. Kits left out when it was installed aren't in it: only your original file has them.`, 'ok');
    void draw();
  });
  box.replaceChildren(
    el('p', {className: 'hint', textContent: 'Your LSDj files, kept in this browser on this computer only (never uploaded). Install, Songs & kits, Sets and the DJ crate all choose from these. Each remembers which kits Install puts on the FM-1, and can keep its songs (a .sav) like a real cartridge: Install puts them on with it, and the FM-1\'s songs go back into the cartridge it had.'}),
    el('div', {className: 'row'}, btn('Add LSDj, .sav or .kit files…', () => input.click(), {className: 'primary', title: 'A .gb and its .sav chosen together are kept as one cartridge'}), input, read),
    el('p', {id: 'carts-fm1', className: 'row'}),
    el('p', {id: 'carts-status', className: 'hint', role: 'status'}),
    el('p', {id: 'carts-storage', className: 'warn', hidden: true}),
    el('div', {id: 'carts-list'}),
    moveRow());
  document.addEventListener('kit-library', () => void draw());
  document.addEventListener('kit-library-trouble', () => void drawStorage());
  window.addEventListener('storage', e => { if (e.key === 'dj-crate') void draw(); });
  window.addEventListener('hashchange', () => { if (location.hash === '#carts') { void draw(); if (connected) void drawFm1(true); } });   /* (crate cards may have changed) */
  document.addEventListener('device-state', e => { connected = !!e.detail?.connected; if (!connected) onFm1 = null; void drawFm1(connected && location.hash === '#carts'); });
  void draw(); void drawFm1();
}
