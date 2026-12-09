// SPDX-License-Identifier: GPL-3.0-only
/* Virtual FM-1s for the DJ decks (lsdj/dj-ui.js, through lsdj/app.js's hooks): up to two, each the emulator (fm1-emu)
   in a Worker of its own (vendor/engine-worker.js: a core each), their sound in one shared AudioContext ("fm1-ring"
   nodes), and a USB cable to the page as a pair of Web MIDI-shaped ports, so a deck's Link works on it as on an FM-1.
   No panel: the deck shows its screen (ScreenMirror over the link) and plays it from its own controls.
   It starts with the firmware prepared in Install when there is one. Else it waits, listed with no LSDj (firmware
   without LSDj answers only the swap's ops on its link), until the crate's Load gives it one (virtualDeckInstall). Firmware made from the page's template waits on CPU1 in a way the
   emulator can skip (0.9.98-dev.49, vendor/fm1-emu-core1.patch): the only firmware fast enough for two at once. */
import {firmwareForEmulator, loadRuntime} from './core.js';
import {writeSave, FTL_LO, FTL_N, SECTOR} from './save-flash.js';
import {getSelectedFirmware, getFirmwareSelection} from '../lsdj/install-ui.js';
import {Link} from '../lsdj/link.js';

export const VIRTUAL_DECKS = 2;
const RING = 8192, MHZ = 240, BOOT_MS = 30000, ANSWER_MS = 40000;
const PREFIX = 'virtual-dj-';
const FAST = (() => { try { return new URLSearchParams(location.search).get('fast') !== '0'; } catch { return true; } })();   /* (?fast=0: never) */
let audio = null, wasm = null, loaded = null;
const machines = new Map();   /* n (1, 2) -> machine */

export const isVirtualDeck = key => typeof key === 'string' && key.startsWith(PREFIX);
export const virtualDeckSupported = () => typeof Worker === 'function' && typeof AudioWorkletNode === 'function';
/* the virtual FM-1s for the deck lists: those that answer (with what INFO says), and those waiting for an LSDj */
export const virtualDecks = () => [...machines.values()].filter(m => m.info).map(m => ({key: m.key, n: m.n, info: m.info, input: m.input, output: m.output}));
/* the numbers not running (nor starting): the decks offer to start these */
export const virtualDeckFree = () => Array.from({length: VIRTUAL_DECKS}, (_, i) => i + 1).filter(n => !machines.has(n));
export const virtualDeckLink = key => { const m = machineOf(key); return m?.running ? m.link : null; };
export const virtualDeckOutput = key => machineOf(key)?.output || null;
/* its emulated time (ms) and the gaps in its sound so far (the frames it reports) */
export const virtualDeckTime = key => { const m = machineOf(key); return m ? {ms: m.ms ?? 0, gaps: m.gaps ?? 0} : null; };
const machineOf = key => isVirtualDeck(key) ? machines.get(Number(key.slice(PREFIX.length))) : null;

async function context() {
  if (!wasm) wasm = await loadRuntime();
  if (!audio || audio.state === 'closed') {
    audio = new AudioContext({sampleRate: 44100, latencyHint: 'playback'});
    loaded = (async () => {
      await audio.audioWorklet.addModule(new URL('vendor/machine.js', import.meta.url));
      await audio.audioWorklet.addModule(new URL('vendor/worklet.js', import.meta.url));
    })();
  }
  await loaded;
  await audio.resume();
  if (audio.sampleRate !== 44100) throw Error('The virtual FM-1 needs 44100 Hz browser audio.');
  return audio;
}
/* the firmware a virtual deck starts with: Install's prepared one (it has an LSDj), else none yet */
function firmware() {
  try {
    if (getFirmwareSelection()) { const f = getSelectedFirmware(); return {bytes: f.bytes, fast: !!f.generated}; }
  } catch { /* preparing */ }
  return null;
}
const WAITING = {title: '', firmware: '', saveCrc: null, presets: false, fx98: true};   /* (listed, no LSDj yet) */
function saveRegion(save) {
  const flash = new Uint8Array(FTL_LO + FTL_N * SECTOR).fill(0xFF);
  writeSave(flash, save.subarray(0, 131072));
  return {offset: FTL_LO, bytes: flash.slice(FTL_LO).buffer};
}

class Machine {
  constructor(n, onChange) {
    this.n = n; this.key = `${PREFIX}${n}`; this.onChange = onChange;
    this.seq = 0; this.running = false; this.info = null; this.worker = null; this.node = null;
    const name = `Virtual FM-1 ${n}`;
    this.input = {id: this.key, name, manufacturer: 'LSDJ Burrito', state: 'disconnected', onmidimessage: null};
    this.output = {id: this.key, name, manufacturer: 'LSDJ Burrito', state: 'disconnected',
      send: bytes => { if (this.running) this.worker?.postMessage({type: 'usb', bytes: Uint8Array.from(bytes)}); }};
    this.link = new Link(this.input, this.output);
  }
  fromUsb(out) {   /* what the FM-1 sent: SysEx to its F7, anything else by its status */
    for (let i = 0; i < out.length;) {
      let j = i + 1;
      if (out[i] === 0xF0) { while (j < out.length && out[j] !== 0xF7) j++; j++; }
      else if (out[i] < 0xF8) j = i + ([0xC0, 0xD0].includes(out[i] & 0xF0) ? 2 : 3);
      this.input.onmidimessage?.({data: out.subarray(i, j)}); i = j;
    }
  }
  close() {
    this.running = false; this.seq++;
    this.input.state = this.output.state = 'disconnected';
    if (this.worker) { this.worker.onmessage = this.worker.onerror = null; this.worker.terminate(); this.worker = null; }
    if (this.node) { this.node.disconnect(); this.node.port.close(); this.node = null; }
  }
  /* (re)start it with a firmware (.fwsc bytes) and, if given, a .sav in its flash; resolves once its firmware answers */
  async boot(bytes, {fast = false, save = null} = {}) {
    this.close();
    const seq = this.seq, ctx = await context();
    if (seq !== this.seq) throw Error('Stopped.');
    const checked = firmwareForEmulator(bytes);
    const node = new AudioWorkletNode(ctx, 'fm1-ring', {numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2]});
    const worker = new Worker(new URL('vendor/engine-worker.js', import.meta.url), {type: 'module'});
    const ring = new MessageChannel();
    worker.postMessage({type: 'ring', port: ring.port1, target: RING}, [ring.port1]);
    node.port.postMessage({type: 'ring', port: ring.port2}, [ring.port2]);
    node.connect(ctx.destination);
    this.node = node; this.worker = worker;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Its firmware did not start.')), BOOT_MS);
      const fail = message => { clearTimeout(timer); reject(Error(message)); };
      worker.onerror = e => fail(`Its emulator stopped (${e.message || 'the Worker failed'}).`);
      worker.onmessage = e => {
        const m = e.data;
        if (seq !== this.seq || m.seq !== seq) return;
        if (m.type === 'usb-out') this.fromUsb(m.bytes);
        else if (m.type === 'error') { if (this.running) this.lost(m.message); else fail(m.message); }
        else if (m.type === 'booted') {
          clearTimeout(timer);
          if (m.board !== 0) { fail('This is not FM-1 firmware.'); return; }
          this.running = true; this.input.state = this.output.state = 'connected';
          resolve();
        } else if (m.type === 'frame') {
          this.ms = m.ms; this.gaps = m.ringShort ?? 0;
          if (m.halted) this.lost(`its emulated CPU halted (code ${m.halted})`);
        }
      };
      worker.postMessage({type: 'boot', seq, wasm, package: checked.bytes.buffer, mhz: MHZ, jit: true, usb: true,
        flashPatch: save ? saveRegion(save) : undefined, core1Fast: fast && FAST});
    });
    /* its firmware answers INFO once it has started (some seconds in) */
    for (const end = Date.now() + ANSWER_MS; ;) {   /* (a fresh link each time, as app.js's virtual FM-1: a request lost
                                                        while its USB starts leaves nothing behind) */
      if (seq !== this.seq) throw Error('Stopped.');
      const probe = new Link(this.input, this.output);
      try { this.info = await probe.info(); probe.close(); break; }
      catch (e) { probe.close(); if (Date.now() > end) throw Error(`It started but doesn't answer (${e.message}).`); }
      await new Promise(r => setTimeout(r, 300));
    }
    this.link.close(); this.link = new Link(this.input, this.output);
    this.onChange?.();
  }
  lost(why) {
    this.close(); this.info = null; machines.delete(this.n);
    this.onChange?.(`Virtual FM-1 ${this.n} stopped: ${why}.`);
  }
  async refresh() { try { this.info = await this.link.info(); this.onChange?.(); } catch { /* busy: as it was */ } }
}

/* start virtual FM-1 n (1 or 2); resolves its key once it answers. onChange(message?): the list changed */
export async function startVirtualDeck(n, onChange) {
  if (!virtualDeckSupported()) throw Error('This browser can\'t run a virtual FM-1 (no Worker or AudioWorklet).');
  if (machines.has(n)) { const m = machines.get(n); if (m.info) return m.key; throw Error(`Virtual FM-1 ${n} is starting.`); }
  const m = new Machine(n, onChange);
  machines.set(n, m);
  try {
    const fw = firmware();
    if (fw) await m.boot(fw.bytes, {fast: fw.fast});
    else { m.info = WAITING; onChange?.(); }
    return m.key;
  } catch (e) {
    m.close(); if (machines.get(n) === m) machines.delete(n);
    onChange?.();
    throw Error(`Virtual FM-1 ${n} didn't start: ${e.message}`);
  }
}
export function stopVirtualDeck(key) {
  const m = machineOf(key);
  if (!m) return;
  m.close(); m.link.close(); machines.delete(m.n);
  m.onChange?.();
  if (!machines.size && audio) { const a = audio; audio = null; void a.close().catch(() => {}); }
}
/* the crate's Load with an LSDj: as an install on an FM-1, but the virtual one restarts with the new firmware (and the
   cartridge's songs straight in its flash) */
export async function virtualDeckInstall(key, bytes, save = null) {
  const m = machineOf(key);
  if (!m) throw Error('That virtual FM-1 is no longer running.');
  try { await m.boot(bytes, {fast: true, save}); }
  catch (e) { m.lost(e.message); throw Error(`The virtual FM-1 didn't start again: ${e.message}`); }
}
export const refreshVirtualDeck = key => machineOf(key)?.refresh();
