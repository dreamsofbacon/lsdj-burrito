// SPDX-License-Identifier: GPL-3.0-only
import {getSelectedFirmware, getFirmwareSelection, installing} from '../lsdj/install-ui.js';
import {firmwareForEmulator, loadRuntime, KEY_IDS} from './core.js';
import {createPanel} from './panel.js';
import {productVersion} from './face.js';
import {readSave, writeSave, FTL_LO, FTL_N, SECTOR} from './save-flash.js';
import {confirmSaveImport} from '../lsdj/save-file.js';

const $ = id => document.getElementById(id);
const say = (text, cls = 'hint') => { $('emu-status').textContent = text; $('emu-status').className = cls; };
let wasm, ui, panel, panelPromise, audio, node, gain, bootTimer;
/* Where the machine runs: 'worker' (default), a Worker of its own with only its sound in the audio thread (an
   "fm1-ring" node: vendor/engine-worker.js), so several virtual FM-1s each get a core; 'worklet' (?engine=worklet),
   upstream's way, the machine in the audio thread itself. ?ring=N: the frames held between a Worker and its
   sound (8192 = 186 ms: on this PC 4096 still had a few gaps a minute, 2048 a few a second). machine: the port the page talks to it on (the Worker, or the "fm1" node's port). */
const params = new URLSearchParams(location.search);
const RING = Number(params.get('ring')) || 8192;
let ENGINE = params.get('engine') === 'worklet' ? 'worklet' : 'worker';
const FAST = params.get('fast') !== '0';   /* (a Worker that cannot start: the audio thread from then on) */
let worker = null, machine = null;
let fileGeneration = 0;
let generation = 0, phase = 'idle', file = null, current = null, front = true;   // flat (front) view by default
let timing = null;
let songs = null, songsName = '', lastFirmware = null;   // a .sav to start with; what the last start ran
let snapshotRequest = 0; const snapshotWaiters = new Map();
let state = {keys: new Set(), enc: new Int32Array(7), pot: 900};
/* The virtual FM-1 for My FM-1 (lsdj/app.js): a USB cable plugged in at boot (the wasm built with
   vendor/fm1-emu-usb.patch), and a MIDI input / output pair on it, shaped like Web MIDI ports, for the
   page's Link. usb: this run has the cable; booted: resolves when the firmware runs. */
let usb = false, bootedWait = null, autoPaused = false;   /* autoPaused: paused because the page was hidden */
const virtualIn = {id: 'virtual-fm1', name: 'Virtual FM-1', state: 'disconnected', onmidimessage: null};
const virtualOut = {id: 'virtual-fm1', name: 'Virtual FM-1', state: 'disconnected',
  send(bytes) { if (usb && phase === 'running') send({type: 'usb', bytes: Uint8Array.from(bytes)}); }};
function fromUsb(out) {   /* what the FM-1 sent: SysEx to its F7, anything else by its status */
  for (let i = 0; i < out.length;) {
    let j = i + 1;
    if (out[i] === 0xF0) { while (j < out.length && out[j] !== 0xF7) j++; j++; }
    else if (out[i] < 0xF8) j = i + ([0xC0, 0xD0].includes(out[i] & 0xF0) ? 2 : 3);
    virtualIn.onmidimessage?.({data: out.subarray(i, j)}); i = j;
  }
}
function virtualState(on) {
  const was = virtualIn.state;
  virtualIn.state = virtualOut.state = on ? 'connected' : 'disconnected';
  if (was !== virtualIn.state) document.dispatchEvent(new CustomEvent('virtual-fm1', {detail: {connected: on}}));
}
const owners = new Map();
const send = message => machine?.postMessage(message);
const lcdContext = $('emu-lcd').getContext('2d');
const lcdImage = lcdContext.createImageData(240, 240);
function draw(frame) {
  panel?.draw(frame, state);
  if (frame?.lcd) {
    for (let i = 0; i < frame.lcd.length; i++) {
      const p = frame.lcd[i], at = i * 4;
      lcdImage.data[at] = (p >>> 11) * 255 / 31;
      lcdImage.data[at + 1] = (p >>> 5 & 63) * 255 / 63;
      lcdImage.data[at + 2] = (p & 31) * 255 / 31;
      lcdImage.data[at + 3] = 255;
    }
    lcdContext.putImageData(lcdImage, 0, 0);
  }
}
function buttons() {
  const loading = phase === 'loading', running = phase === 'running', paused = phase === 'paused';
  const selected = getFirmwareSelection();
  $('emu-file').disabled = loading;
  $('emu-start').disabled = loading || !file || installing();
  $('emu-selected').disabled = loading || installing() || !selected;
  $('emu-selection').textContent = selected ?
    `Prepared firmware: ${selected.name} (${selected.product}).` :
    'No prepared firmware yet: prepare one in Install, or choose a .fwsc file.';
  $('emu-pause').disabled = !running && !paused;
  $('emu-pause').textContent = paused ? 'Resume' : 'Pause';
  $('emu-stop').disabled = phase === 'idle';
  $('emu-clock').disabled = phase !== 'idle';
  $('emu-sav-export').disabled = phase !== 'running' && phase !== 'paused';
  $('emu-sav-file').disabled = loading;
  document.dispatchEvent(new CustomEvent('virtual-fm1-firmware'));   /* My FM-1's Use the virtual FM-1 */
}
function setKey(source, id, down) {
  if (phase !== 'running' && down) return;
  const previous = new Set(owners.values());
  if (down) owners.set(source, id); else owners.delete(source);
  state.keys = new Set(owners.values());
  for (const key of previous) if (!state.keys.has(key)) send({type: 'key', id: key, down: false});
  for (const key of state.keys) if (!previous.has(key)) send({type: 'key', id: key, down: true});
  draw();
}
function releaseAll() {
  for (const id of state.keys) send({type: 'key', id, down: false});
  owners.clear(); state.keys.clear(); draw();
}
function turn(index, clicks) {
  if (phase !== 'running') return;
  state.enc[index] += clicks;
  send({type: 'enc', enc: ui.panel_enc_id(index), clicks}); draw();
}
function pot(delta) {
  if (phase !== 'running') return;
  state.pot = Math.max(0, Math.min(1023, Math.round(state.pot + delta)));
  send({type: 'pot', value: state.pot}); draw();
}
const keydown = e => {
  const id = KEY_IDS[e.code];
  if (id === undefined || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault(); setKey(e.code, id, true);
};
const keyup = e => {
  if (KEY_IDS[e.code] === undefined) return;
  e.preventDefault(); setKey(e.code, 0, false);
};
async function closeMachine() {
  clearTimeout(bootTimer); releaseAll();
  virtualState(false); usb = false;
  send({type: 'cancel-boot'});
  if (machine) machine.onmessage = null;
  machine = null;
  if (worker) { worker.terminate(); worker = null; }
  if (node) { node.port.onmessage = null; node.disconnect(); node.port.close(); node = null; }
  gain?.disconnect(); gain = null;
  const old = audio; audio = null;
  if (old && old.state !== 'closed') await old.close();
}
async function stop(message = 'Stopped. Virtual songs/settings were discarded; no physical device was changed.', cls = 'hint') {
  const seq = ++generation; ++fileGeneration; phase = 'idle'; buttons();
  bootedWait?.reject(Error(message)); bootedWait = null;
  try { await closeMachine(); }
  catch (error) { if (seq === generation) say(`Emulator shutdown failed: ${error.message}`, 'bad'); return; }
  if (seq === generation) say(message, cls);
}
function fail(error) { void stop(`Emulator stopped: ${error.message || error}`, 'bad'); }
async function ensurePanel() {
  if (!panelPromise) panelPromise = (async () => {
    if (!wasm) wasm = await loadRuntime();
    if (!ui) ui = (await WebAssembly.instantiate(wasm, {env: {fm1_jit_compile: () => 0}})).instance.exports;
    panel = await createPanel($('emu-view'), ui, {key: setKey, turn, pot, keydown, keyup, releaseAll}, fail);
    panel.angle(Number($('emu-tilt').value), Number($('emu-yaw').value)); panel.front(front); panel.lsdj($('emu-lsdj').checked);
  })().catch(error => { panelPromise = null; throw error; });
  await panelPromise;
  draw();
}
async function start(bytes, name, {withUsb = false, fast = false} = {}) {
  if (installing()) throw Error('Wait for the physical firmware installation to finish.');
  if (phase === 'loading') throw Error('The virtual FM-1 is already starting.');
  const checked = firmwareForEmulator(bytes);
  /* (no confirm(): it stops the page; the button says it restarts, and the virtual FM-1's songs are its own) */
  const seq = ++generation;
  phase = 'loading'; buttons(); say('Loading the local FM-1 emulator...');
  try {
    await closeMachine();
    if (seq !== generation) return;
    audio = new AudioContext({sampleRate: 44100, latencyHint: 'playback'});
    await audio.resume();
    if (audio.sampleRate !== 44100) throw Error('This emulator requires 44100 Hz browser audio.');
    const context = audio;
    usb = withUsb;
    await ensurePanel();
    if (seq !== generation) return;
    await context.audioWorklet.addModule(new URL('vendor/machine.js', import.meta.url));
    await context.audioWorklet.addModule(new URL('vendor/worklet.js', import.meta.url));
    if (seq !== generation) return;
    node = new AudioWorkletNode(context, ENGINE === 'worker' ? 'fm1-ring' : 'fm1', {numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2]});
    if (ENGINE === 'worker') {
      worker = new Worker(new URL('vendor/engine-worker.js', import.meta.url), {type: 'module'});
      worker.onerror = e => {
        if (seq !== generation) return;
        if (phase === 'loading') { ENGINE = 'worklet'; phase = 'idle'; void start(bytes, name, {withUsb, fast}).catch(fail); return; }   /* again, in the audio thread */
        fail(`The emulator's worker failed: ${e.message || 'it stopped'}`);
      };
      const ring = new MessageChannel();
      worker.postMessage({type: 'ring', port: ring.port1, target: RING}, [ring.port1]);
      node.port.postMessage({type: 'ring', port: ring.port2}, [ring.port2]);
      machine = worker;
    } else machine = node.port;
    gain = context.createGain(); gain.gain.value = Number($('emu-volume').value) / 100;
    node.connect(gain); gain.connect(context.destination);
    node.onprocessorerror = () => { if (seq === generation) fail('Audio/emulator processor failed. Stop and retry.'); };
    current = {product: checked.product, name};
    panel.version(productVersion(checked.product));
    state = {keys: new Set(), enc: new Int32Array(7), pot: 900}; owners.clear(); draw();
    $('emu-stats').textContent = ''; delete $('emu-view').dataset.emulatedMs;
    timing = null;
    machine.onmessage = e => {
      const m = e.data;
      if (seq !== generation || m.seq !== seq) return;
      if (m.type === 'error') { fail(m.message); return; }
      if (m.type === 'snapshot') { snapshotWaiters.get(m.request)?.(m); snapshotWaiters.delete(m.request); return; }
      if (m.type === 'usb-out') { fromUsb(m.bytes); return; }
      if (m.type === 'booted') {
        clearTimeout(bootTimer);
        if (m.board !== 0) { fail('This view supports FM-1 firmware only.'); return; }
        phase = 'running'; buttons(); send({type: 'pot', value: state.pot});
        if (usb) virtualState(true);
        bootedWait?.resolve(); bootedWait = null;
        say(`Emulating ${current.product} from ${current.name}${songs ? `, with the songs from ${songsName}` : ''}. This is virtual hardware, not a hardware validation.`, 'ok');
        if (document.hidden) { autoPaused = usb; $('emu-pause').click(); }
        else panel.canvas.focus({preventScroll: true});
      } else if (m.type === 'frame') {
        draw(m);
        $('emu-view').dataset.emulatedMs = String(m.ms);
        if (m.halted) { fail(`The emulated CPU halted (code ${m.halted}).`); return; }
        const now = performance.now();
        if (!timing) timing = {wall: now, emulated: m.ms};
        if (now - timing.wall >= 1000) {
          const speed = Math.round((m.ms - timing.emulated) / (now - timing.wall) * 100);
          $('emu-stats').textContent = `${(m.ms / 1000).toFixed(1)} s emulated | ${speed}% real-time | ` +
            `${m.short} short audio buffers${m.ringShort != null ? ` | ${m.ringShort} gaps in its sound` : ''} | ${m.jit?.failed || 0} JIT fallbacks. ` +
            (speed < 90 ? 'Below real-time: audio/timing may be inaccurate on this computer.' : '');
          timing = {wall: now, emulated: m.ms};
        }
      }
    };
    bootTimer = setTimeout(() => { if (seq === generation) fail('Firmware initialization timed out.'); }, 30000);
    lastFirmware = {bytes: checked.bytes.slice(), name, fast};
    send({type: 'boot', seq, wasm, package: checked.bytes.buffer, mhz: Number($('emu-clock').value), jit: true,
      flashPatch: songs ? saveRegion(songs) : undefined, usb,
      /* firmware this page made from its own template (0.9.98-dev.49 on): CPU1 waits in a loop that only reads, so the
         emulator may skip the wait (vendor/fm1-emu-core1.patch; ?fast=0 never) */
      core1Fast: fast && FAST});
  } catch (error) { if (seq === generation) await stop(error.message, 'bad'); }
}
$('emu-file').onchange = e => {
  ++fileGeneration;
  file = e.target.files[0] || null;
  buttons();
  if (file) say(`${file.name} selected. Start runs it only in the virtual FM-1.`);
};
$('emu-start').onclick = async () => {
  if (!file || phase === 'loading') return;
  try {
    if (file.size > 2 * 1024 * 1024) throw Error('Choose an FM-1 package no larger than 2 MiB.');
    const chosen = file, seq = ++fileGeneration;
    const bytes = new Uint8Array(await chosen.arrayBuffer());
    if (seq !== fileGeneration) return;
    await start(bytes, chosen.name);
  } catch (error) { say(error.message, 'bad'); }
};
$('emu-selected').onclick = async () => {
  try { const selected = getSelectedFirmware(); await start(selected.bytes, selected.name, {fast: selected.generated}); }
  catch (error) { say(error.message, 'bad'); }
};
$('emu-stop').onclick = () => void stop();
$('emu-pause').onclick = async () => {
  if (!audio || !['running', 'paused'].includes(phase)) return;
  const seq = generation, context = audio, pausing = phase === 'running';
  $('emu-pause').disabled = true;
  try {
    releaseAll();
    if (pausing) await context.suspend(); else await context.resume();
    if (seq !== generation || audio !== context) return;
    /* (the virtual FM-1 stays connected while paused: My FM-1 waits for it rather than losing it) */
    if (pausing) { phase = 'paused'; say('Paused. Virtual memory is retained until Stop or reload.'); }
    else { timing = null; phase = 'running'; autoPaused = false; say(`Emulating ${current.product}.`, 'ok'); }
    buttons();
  } catch (error) { if (seq === generation) fail(error); }
};
$('emu-volume').oninput = () => { if (gain) gain.gain.value = Number($('emu-volume').value) / 100; };
$('emu-zoom').onclick = () => {
  $('emu-lcd').hidden = !$('emu-lcd').hidden;
  $('emu-zoom').setAttribute('aria-expanded', String(!$('emu-lcd').hidden));
};
$('emu-tilt').oninput = $('emu-yaw').oninput = () => panel?.angle(Number($('emu-tilt').value), Number($('emu-yaw').value));
$('emu-front').onclick = () => {
  front = !front; panel?.front(front);
  $('emu-front').setAttribute('aria-pressed', String(front)); $('emu-front').textContent = front ? 'Angled view' : 'Front view';
};
document.addEventListener('visibilitychange', () => {
  releaseAll();
  if (document.hidden && phase === 'running') { autoPaused = usb; $('emu-pause').click(); }
  /* the virtual FM-1 (My FM-1) carries on when the page is back; Try it waits for Resume, as before */
  else if (!document.hidden && autoPaused && phase === 'paused') $('emu-pause').click();
});
window.addEventListener('blur', releaseAll);
document.addEventListener('firmware-selection-state', buttons);
document.addEventListener('firmware-install-state', () => {
  if (installing() && phase !== 'idle') void stop('Emulator stopped to free resources for the physical firmware installation.');
  buttons();
});
buttons();

// ---- LSDj's buttons drawn on the keys
$('emu-lsdj').onchange = () => panel?.lsdj($('emu-lsdj').checked);

// ---- LSDj songs (.sav): start the virtual FM-1 with them, or save what it holds
function saveRegion(save) {
  const flash = new Uint8Array(FTL_LO + FTL_N * SECTOR).fill(0xFF);
  writeSave(flash, save);
  return {offset: FTL_LO, bytes: flash.slice(FTL_LO).buffer};
}
$('emu-sav-file').onchange = async e => {
  const chosen = e.target.files[0];
  e.target.value = '';
  if (!chosen) return;
  try {
    if (chosen.size > 131072 + 16) throw Error(`${chosen.name} is not an LSDj save (128 KiB).`);
    /* the virtual FM-1's own songs: replaced without asking (no confirm(), it stops the page) */
    const bytes = new Uint8Array(await chosen.arrayBuffer());
    const save = confirmSaveImport(bytes, chosen.name, () => true);
    if (bytes.length !== save.length) say(`${chosen.name}: its last 16 bytes were left out (only the 128 KiB save is used).`);
    songs = save; songsName = chosen.name;
    if (phase === 'running' || phase === 'paused') {
      if (!lastFirmware) return;
      await start(lastFirmware.bytes, lastFirmware.name, {fast: lastFirmware.fast});
    } else say(`${chosen.name} will be loaded when the virtual FM-1 starts.`);
  } catch (error) { say(error.message, 'bad'); }
};
function snapshot() {
  return new Promise((resolve, reject) => {
    const request = ++snapshotRequest;
    const timer = setTimeout(() => { snapshotWaiters.delete(request); reject(Error('The virtual FM-1 did not answer.')); }, 5000);
    snapshotWaiters.set(request, m => { clearTimeout(timer); resolve(m); });
    send({type: 'snapshot', seq: generation, request});
  });
}
$('emu-sav-export').onclick = async () => {
  try {
    const m = await snapshot();
    if (m.unavailable || !m.flash) throw Error(m.error || 'The virtual FM-1 is busy writing; try again in a moment.');
    const save = readSave(new Uint8Array(m.flash));
    if (!save) throw Error('Nothing saved yet: press SAVE on the virtual FM-1 first (LSDj saves its songs there).');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([save], {type: 'application/octet-stream'}));
    a.download = `lsdj-burrito-virtual-${new Date().toISOString().slice(0, 10)}.sav`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    say('Saved the songs from the virtual FM-1 (as of its last SAVE).', 'ok');
  } catch (error) { say(error.message, 'bad'); }
};

// ---- a MIDI keyboard plays the virtual FM-1 (its MIDI input, as the TRS socket)
const midiInputs = new Set();
function listenMidi(access) {
  for (const input of access.inputs.values()) {
    if (midiInputs.has(input)) continue;
    midiInputs.add(input);
    input.onmidimessage = e => {
      if (phase !== 'running' || e.data[0] === 0xFE) return;   // (active sensing: not needed)
      send({type: 'midi', bytes: Array.from(e.data)});
    };
  }
  const names = [...access.inputs.values()].map(i => i.name);
  $('emu-midi-status').textContent = names.length ? `MIDI in: ${names.join(', ')}` : 'No MIDI keyboard found. Plug one in; it is picked up when it connects.';
}
if (navigator.requestMIDIAccess) {
  $('emu-midi').hidden = false;
  $('emu-midi').onclick = async () => {
    try {
      const access = await navigator.requestMIDIAccess();
      $('emu-midi').disabled = true;
      listenMidi(access);
      access.onstatechange = () => listenMidi(access);
    } catch (error) { $('emu-midi-status').textContent = `MIDI not available: ${error.message}`; }
  };
}

// ---- the virtual FM-1 in My FM-1 (lsdj/app.js): Perform, Songs, Colours and Settings over emulated USB
/* Start the virtual FM-1 with a USB cable (restarting one without it), with the prepared firmware, else the
   .fwsc chosen here, else the last one run; resolves {input, output} once its firmware runs. */
export async function startVirtual() {
  if (usb && phase === 'running') return {input: virtualIn, output: virtualOut};
  if (usb && phase === 'paused') { $('emu-pause').click(); return {input: virtualIn, output: virtualOut}; }
  let fw = getFirmwareSelection() ? getSelectedFirmware() : null;
  if (!fw && file) fw = {bytes: new Uint8Array(await file.arrayBuffer()), name: file.name};
  if (!fw && lastFirmware) fw = lastFirmware;
  if (!fw) throw Error('No firmware for the virtual FM-1 yet: prepare one in Install (or choose a .fwsc file in Try it).');
  const booted = new Promise((resolve, reject) => { bootedWait = {resolve, reject}; });
  booted.catch(() => {});
  await start(fw.bytes, fw.name, {withUsb: true, fast: !!fw.generated || !!fw.fast});
  if (!usb) { bootedWait = null; throw Error('The virtual FM-1 was not restarted.'); }   /* the restart was cancelled */
  await booted;
  return {input: virtualIn, output: virtualOut};
}
export const virtualRunning = () => usb && phase === 'running';
export const virtualPaused = () => usb && phase === 'paused';
export const virtualFirmware = () => !!(getFirmwareSelection() || file || lastFirmware);
/* The instrument (and the enlarged screen) shown somewhere else: Perform's Screen panel; null puts them back */
const home = {view: null, lcd: null};
export function mountVirtual(box) {
  const view = $('emu-view'), lcd = $('emu-lcd');
  if (!home.view) { home.view = view.previousElementSibling; home.lcd = lcd.previousElementSibling; }
  view.classList.toggle('fill', !!box);
  if (box) { box.append(view, lcd); return; }
  home.view.after(view); home.lcd.after(lcd);
  lcd.hidden = true; $('emu-zoom').setAttribute('aria-expanded', 'false');
}
export const stopVirtual = () => stop();
/* My FM-1 switched to another FM-1: the virtual one rests (no CPU) until it is chosen again (startVirtual resumes it) */
export function pauseVirtual() { if (usb && phase === 'running') { autoPaused = false; $('emu-pause').click(); } }
/* an encoder of the virtual FM-1 turned (enc as fm1-emu numbers them: 0 SELECT, 2-5 KNOB1-4) */
export function turnVirtual(enc, clicks) { if (phase === 'running') send({type: 'enc', enc, clicks}); }
