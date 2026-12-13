// SPDX-License-Identifier: GPL-3.0-only
// The page's Install section (lsdj/install.js does the work). Safeguards:
// the file is checked whole before anything is sent; the install only starts
// with this tab in front, keeps the screen awake, warns if the tab is hidden
// or closed meanwhile. Recovery after an interrupted write is not guaranteed.
import {checkPackage, install, installOn, InstallError, REPLUG} from './install.js';
import {chooseFm1} from './choose-fm1.js';
import {arm, pressAgain} from './arm.js';

const $ = (id) => document.getElementById(id);
const say = (text, cls = 'hint') => { const el = $('fw-status'); el.textContent = text; el.className = cls; };
const log = (text) => { const el = $('fw-log'); el.textContent += `${new Date().toLocaleTimeString()}  ${text}\n`; };
let pkg = null, fileName = '', busy = false, wake = null;
let selection = 0, generated = false, preparing = false;
let firmwareBytes = null;
let swapSlot = null, swapBuild = null;
/* the cartridge (cartridges.js) the prepared firmware's LSDj is: {id, dataCrc, fresh: its .sav just chosen} (lsdj-app.js). Its songs, if it keeps
   any, go on after the install, the FM-1's going back into the cartridge it had first (a cartridge swap) */
let cartRef = null;   /* a prepared firmware's LSDj slot and build ID: the fast swap when the FM-1 runs this very build */
export const getFirmwareSelection = () => pkg && !preparing ? {name: fileName, product: pkg.product} : null;
export function usbMidiUnavailable() {
  if (!globalThis.isSecureContext) return 'USB MIDI requires HTTPS or localhost.';
  if (typeof navigator.requestMIDIAccess !== 'function')
    return 'This browser can\'t reach the FM-1: it has no Web MIDI (on iPhone and iPad, no browser does). Use Chrome on Android, or Chrome or Edge on a computer. Songs & kits, preparing a firmware file and the virtual FM-1 work here.';
  return '';
}
function updateControls() {
  const unavailable = usbMidiUnavailable();
  $('fw-file').disabled = busy || preparing;
  $('fw-install').disabled = busy || target !== null || preparing || !pkg || !!unavailable;
  $('fw-support').textContent = unavailable ? `${unavailable} You can still prepare and download firmware for M-UPGRADE.` :
    'Installing asks for MIDI access and needs the FM-1 plugged in by USB.';
  $('fw-support').className = unavailable ? 'warn' : 'hint';
  document.dispatchEvent(new Event('firmware-selection-state'));
}
export function getSelectedFirmware() {
  if (!firmwareBytes || preparing) throw new InstallError('Prepare firmware or select a .fwsc file in the installer first.');
  return {bytes: firmwareBytes.slice(), name: fileName, generated, slot: swapSlot?.slice() ?? null};   /* (generated: made here from this page's template; slot: its LSDj slot, for a virtual DJ deck) */
}
/* the DJ crate's install on one FM-1 (crate-ui.js; its key, as app.js portKey): Install waits for it too */
let target = null;
export const installTarget = () => target;
export function setInstallTarget(key) {
  target = key ?? null;
  if (document.getElementById('fw-install')) updateControls();
  document.dispatchEvent(new Event('firmware-install-state'));
}
export const installing = () => busy || target !== null;
const ARM_MS = 30000;
/* (dev.56) songs kept from another FM-1 than the one installed on: which go on, chosen in the install step (no pop-up).
   Its own songs by default (Colin, 2026-12-12). */
function songsChoice(show, from = '', to = '') {
  let box = $('fw-songs-from');
  if (!show) { if (box) box.hidden = true; return null; }
  if (!box) {
    box = document.createElement('fieldset'); box.id = 'fw-songs-from';
    $('fw-install').closest('.row').before(box);
  }
  const key = `${from}>${to}`;
  if (box.dataset.key !== key) {
    box.dataset.key = key; box.replaceChildren();
    const legend = document.createElement('legend'); legend.textContent = `These songs came from ${from}.`;
    const opt = (value, text, on) => {
      const l = document.createElement('label'), r = document.createElement('input');
      r.type = 'radio'; r.name = 'fw-songs-from'; r.value = value; r.checked = on;
      l.append(r, ' ', text); return l;
    };
    box.append(legend, opt('own', `Keep ${to}'s own songs`, true), ' ', opt('put', `Put ${from}'s songs on it`, false));
  }
  box.hidden = false;
  return box.querySelector('input:checked')?.value || 'own';
}
export let beforeInstall = async () => {};   // the page closes its own link to the FM-1 first (app.js sets it)
export function setBeforeInstall(f) { beforeInstall = f; }
/* the FM-1s plugged in (app.js): list() -> [{key, no, title, firmware, inUse}]; identify(key, no, s); use(key): the page
   connects to that one (Install's LSDj copy reads the FM-1 in use); ports(key) / otherPorts(key) as the DJ crate's */
let fm1Hooks = null;
export function setInstallFm1s(h) { fm1Hooks = h; }

function clearFirmware() {
  ++selection; pkg = null; generated = false; firmwareBytes = null; fileName = ''; swapSlot = null; swapBuild = null; cartRef = null;
  $('fw-install').disabled = true; $('fw-info').textContent = '';
  $('fw-progress').hidden = true;
  updateControls();
}
export function clearPreparedFirmware() {
  if (!busy && generated) {
    clearFirmware();
    say('ROM options changed. Prepare the firmware again before installing.');
  }
}
export function setPreparingFirmware(value) {
  preparing = value;
  updateControls();
}
export function selectFirmware(bytes, name, fromRom = false, slot = null, build = null, cart = null) {
  if (busy) throw new InstallError('An installation is already running.');
  const checked = checkPackage(bytes);
  clearFirmware();
  pkg = checked; fileName = name; generated = fromRom; firmwareBytes = bytes.slice(); swapSlot = slot?.slice() ?? null; swapBuild = build; cartRef = cart;
  $('fw-file').value = '';
  $('fw-info').textContent = `Firmware: ${name} (${pkg.product}), checks passed.`;
  $('fw-info').className = 'hint';
  updateControls();
  say('Ready to install. Nothing has been sent to the FM-1 yet.');
}
$('fw-file').onchange = async (e) => {
  if (busy || preparing) return;
  clearFirmware();
  const seq = selection, f = e.target.files[0];
  if (!f) return say('Choose a .fwsc file, or prepare firmware from your ROM above.');
  say(`Checking ${f.name}... Nothing has been sent to the FM-1.`);
  try {
    if (f.size > 2 * 1024 * 1024) throw new InstallError('Firmware file is too large.');
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (seq !== selection) return;
    selectFirmware(bytes, f.name);
  } catch (err) {
    if (seq === selection) {
      $('fw-file').value = '';
      say(err.message, 'bad');
    }
  }
};

const onHidden = () => {
  if (!busy) return;
  if (document.hidden) { document.title = 'Installing - keep this tab open'; log('The tab went to the background (the install keeps going; bring it back to watch).'); }
  else document.title = "Dreamy_bacon's LSDJ Burrito";
};
document.addEventListener('visibilitychange', onHidden);
window.addEventListener('beforeunload', (e) => { if (busy) { e.preventDefault(); e.returnValue = ''; } });

/* Install takes two presses (arm.js), the warning shown between them: not confirm(), which stops the whole page
   (a playing deck's MIDI clock with it) and that the desktop app can't rely on. The checks that can refuse at once
   (no USB MIDI, a hidden tab) answer the first press without arming. */
const readyToInstall = () => !!pkg && !busy && target === null && !preparing && !usbMidiUnavailable() && !document.hidden;
const installWarning = () => (pkg && !pkg.burrito ? `${fileName} is ${pkg.product}, not an LSDJ Burrito build. ` : '') +
  `Press again to install ${pkg?.product ?? 'it'}. Back up songs first. Keep stable power, the USB cable in and this window open ` +
  'until it says done: an interrupted write can leave the FM-1 unable to boot, and recovery is not guaranteed.';
arm($('fw-install'), () => installPressed(), {when: readyToInstall, sure: installWarning, onArm: m => say(m, 'warn'), ms: 8000});
async function installPressed() {
  if (!pkg || busy || target !== null || preparing) return;
  const unavailable = usbMidiUnavailable();
  if (unavailable) return say(unavailable + ' Nothing was installed.', 'warn');
  if (document.hidden) return say('Bring this tab to the front first.', 'warn');
  /* more than one FM-1 plugged in: which one, each showing its number on its screen (Colin: Install took whichever
     answered first). The page then uses that one, so the LSDj copy below is read from it; nothing goes to the others. */
  /* Counted by their USB ports first (Colin, 0.9.98-dev.31): the page's list alone could come back short (not
     connected yet, busy, or one FM-1 too busy to answer at once), so Install took the one-FM-1 way and the updater
     then refused ("More than one FM-1 answered"). Two or more plugged in: always the question, each asked again
     a few times; one that never answers is left out of it (and alone). */
  let chosen = null, which = 'the FM-1';
  let fm1s = fm1Hooks ? await fm1Hooks.list().catch(() => []) : [];
  const plugged = fm1Hooks?.plugged ? await fm1Hooks.plugged().catch(() => 0) : 0;
  for (let i = 0; plugged > 1 && fm1s.length < plugged && i < 4; i++) {
    say(`${plugged} FM-1s are plugged in: asking each one which it is…`);
    await new Promise(r => setTimeout(r, 700));
    fm1s = await fm1Hooks.list({fresh: true}).catch(() => fm1s);
  }
  if (plugged > 1 && !fm1s.length)
    return say(`${plugged} FM-1s are plugged in, but none answered (busy, starting, or in update mode). Nothing was installed. Try again in a moment.`, 'bad');
  if (fm1s.length > 1 || plugged > 1) {
    const silent = Math.max(0, plugged - fm1s.length);
    if (silent) log(`${silent} more FM-1${silent > 1 ? 's' : ''} plugged in didn't answer: left out of the choice, and nothing goes to ${silent > 1 ? 'them' : 'it'}.`);
    chosen = await chooseFm1({fm1s, identify: fm1Hooks.identify, product: pkg.product, silent});
    if (!chosen) return say('Nothing was installed.');
    const f = fm1s.find(x => x.key === chosen);
    which = `FM-1 ${f.no}`;
    log(`Installing on ${which} (${f.title || 'no LSDj'}, ${f.firmware}): chosen of ${fm1s.length}.`);
  } else if (fm1s.length === 1) {   /* (dev.56) the one there is, by its ports too: nothing goes to any other port */
    chosen = fm1s[0].key; which = `FM-1 ${fm1s[0].no}`;
  }
  /* (dev.56) a DJ deck playing on it: said here, and the next press goes ahead (no pop-up) */
  const playing = chosen ? fm1Hooks.playingOn?.(chosen) || [] : [];
  if (playing.length && !pressAgain(`install-deck:${chosen}`, ARM_MS))
    return say(`Deck ${playing.join(' and ')} is playing on ${which}: installing stops it. Press Install again within ${ARM_MS / 1000} s to go ahead.`, 'warn');
  if (chosen && !fm1s.find(x => x.key === chosen)?.inUse) {   /* the copies below are read from the one chosen */
    say(`Connecting to ${which}…`);
    try { await fm1Hooks.use(chosen); } catch (e) { return say(`${which}: ${e.message} Nothing was installed.`, 'bad'); }
  }
  /* the LSDj the FM-1 has now: kept in Cartridges first if it isn't (its kits may exist nowhere else) */
  if (!(await (await import('./carts-ui.js')).keepBeforeInstall(log))) return say('Nothing was installed: the copy of the FM-1\'s LSDj could not be read (its kits may exist nowhere else). Install again within 2 minutes to install without a copy.', 'bad');
  /* the cartridge's songs, if it keeps any (Cartridges): a cartridge swap */
  const carts = await import('./cartridges.js');
  const ref = cartRef, cart = ref && (await carts.cartridges()).find(x => x.id === ref.id), songs = carts.cartSave(cart);
  if (songs) log(`Songs: ${carts.cartName(cart)}'s songs (${songs.name}) go on after the install, as when you swap cartridges. The songs on ${which} now are kept first, with the cartridge it has (or as a backup).`);
  let sendSongs = false, afterInstall = null, ownSongs = false;
  /* (dev.56) songs read from another FM-1: asked here first (the choice shows; the next press goes ahead) */
  const tf = chosen && fm1s.find(x => x.key === chosen), elsewhere = songs && tf ? carts.songsFromElsewhere(songs, {uid: tf.uid, name: tf.name}) : null;
  if (elsewhere) {
    const seen = $('fw-songs-from')?.dataset.key === `${elsewhere}>${which}` && !$('fw-songs-from').hidden;
    const pick = songsChoice(true, elsewhere, which);
    if (!seen) return say(`${carts.cartName(cart)}'s songs came from ${elsewhere}. Choose which songs ${which} gets (above Install), then press Install again.`, 'warn');
    ownSongs = pick !== 'put';
    log(ownSongs ? `${which} keeps its own songs (${carts.cartName(cart)}'s came from ${elsewhere}).` : `${elsewhere}'s songs go on ${which}, as chosen.`);
  } else songsChoice(false);
  if (songs) {
    say(`Keeping the songs on ${which} first…`);
    try { sendSongs = (await (await import('./carts-ui.js')).keepSongsBeforeSwap(cart.id, log, {fresh: !!ref.fresh})).send; }
    catch (e) { log(`Stopped: ${e.message}.`); return say(`Nothing was installed: ${e.message}.`, 'bad'); }
    if (!sendSongs) log(`${which} has ${carts.cartName(cart)} already: it keeps the songs it has (now kept with it too).`);
    if (ownSongs) sendSongs = false;
  }
  songsChoice(false);
  busy = true; updateControls();
  document.dispatchEvent(new Event('firmware-install-state'));
  const bar = $('fw-progress'); bar.hidden = false; bar.value = 0; bar.max = 1;
  try { wake = await navigator.wakeLock?.request('screen'); } catch (_) { wake = null; }
  try {
    await beforeInstall(chosen);
    let access;
    try { access = await navigator.requestMIDIAccess({sysex: true}); }
    catch (_) { throw new InstallError('MIDI access was blocked. Allow it (with SysEx) for this page, then press Install again. Nothing was installed.'); }
    const names = {found: 'Found the FM-1', stage: 'Preparing the update (nothing is changed yet)', loader: 'The FM-1 is restarting into update mode',
                   write: 'Writing the firmware: keep the cable in', restart: 'Written. The FM-1 is restarting', done: 'Done',
                   replug: REPLUG.update, 'replug-back': REPLUG.back,
                   swap: 'The FM-1 already runs this firmware: changing only its LSDj (songs saved first). Keep the cable in'};
    let swapped = false;
    const options = {
      log, slot: swapSlot, build: swapBuild,
      onStep: (s, d) => {
        if (s === 'swap') swapped = true;
        log(names[s] + (d ? `: ${d}` : ''));
        if (s !== 'done') say(names[s] + (s.startsWith('replug') ? '' : '…'), s === 'write' || s === 'swap' || s.startsWith('replug') ? 'warn' : 'hint');
      },
      onProgress: (b, t) => { bar.max = t; bar.value = b; }
    };
    /* the one chosen: the DJ crate's install (install.js installOn), every other FM-1's ports kept out */
    const target = chosen && fm1Hooks.ports(chosen);
    if (chosen && !target) throw new InstallError(`${which} went away. Nothing was installed.`);
    const id = chosen ? (await installOn(access, pkg, {...options, target, avoid: fm1Hooks.otherPorts(chosen)})).id
      : await install(access, pkg, options);
    bar.value = bar.max;
    const done = swapped ? `Done: LSDj changed, ${which} runs ${id}.` : `Installed: ${which} now runs ${id}.`;
    say(done, 'ok');
    document.dispatchEvent(new CustomEvent('firmware-installed', {detail: {id}}));   /* songs-ui.js: a set's songs follow */
    if (sendSongs) afterInstall = async () => {
      const title = carts.cartName(cart);
      say(`${done} Waiting for it to start, then putting ${title}'s songs on…`, 'hint');
      log(`Waiting for ${which} to start, then sending ${title}'s songs (${songs.name}).`);
      try {
        const {sendSongsAfterInstall} = await import('./app.js');
        await sendSongsAfterInstall({bytes: songs.bytes, name: songs.name, title},
          {key: chosen, dataCrc: await ref?.dataCrc, progress: (b, t) => { bar.max = t; bar.value = b; }});
        log(`Sent ${title}'s songs (${songs.name}).`);
        say(`${done} ${title}'s songs (${songs.name}) are on it.`, 'ok');
      } catch (e) {
        log(`${title}'s songs weren't sent: ${e.message}.`);
        say(`${done} But ${title}'s songs weren't sent: ${e.message}. Send them from Cartridges (Download .sav) or Songs & kits.`, 'warn');
      }
    };
  } catch (err) {
    log('Stopped: ' + err.message);
    say(err.message, err.resumable ? 'warn' : 'bad');
  } finally {
    busy = false; updateControls();
    document.dispatchEvent(new Event('firmware-install-state'));
    document.title = "Dreamy_bacon's LSDJ Burrito";
    try { await wake?.release(); } catch (_) {}
    wake = null;
  }
  if (afterInstall) await afterInstall();   /* (the install over: the page may use the FM-1 again) */
}
updateControls();
