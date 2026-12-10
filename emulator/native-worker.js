// SPDX-License-Identifier: GPL-3.0-only
// A virtual DJ deck's FM-1 in a Worker of its own (emulator/virtual-decks.js): the FM-1's firmware built for the web
// (fm1_native.wasm: src/gamedude-fm1-smk/web/board_web.c, the same Game Boy core, effects, MIDI sync and link as the
// FM-1's) instead of the FM-1's chip emulated. LSDj runs some 30 to 60 times faster than real time this way, so
// several decks keep time side by side. Messages as vendor/engine-worker.js's: "ring" (the MessagePort to an
// "fm1-ring" processor, which says how many frames it has taken), "boot" (the compiled module, the LSDj slot, the
// songs, the presets kept in this browser), "usb" (MIDI bytes from the page); it answers "booted", "usb-out" (MIDI
// bytes to the page), "frame" (its emulated time and the quanta the audio thread had too few frames for), "presets"
// (its presets page, changed: the page keeps it) and "error".
const QUANTUM = 128, MOST = 32 * QUANTUM;
const LEAD = 1024;   /* Game Boy sound made ahead of what is handed out (samples): a MIDI clock tick is placed this
                        far at most behind the newest sound, well inside SYNC DELAY (50 ms = 2205 samples) */
let x = null, mem8 = null, seq = 0, ring = null, sent = 0, target = 4096, short = 0, made = 0, lastFrameMsg = 0;
let sysex = null;   /* a SysEx message coming in, in pieces */

const now = () => Math.round(performance.now()) >>> 0;
const fail = message => postMessage({type: 'error', seq, message});
const view = () => { if (mem8?.buffer !== x.memory.buffer) mem8 = new Uint8Array(x.memory.buffer); return mem8; };
function out() {   /* what it sent the page since the last time */
  const n = x.wb_out_len();
  if (!n) return;
  const bytes = view().slice(x.wb_out(), x.wb_out() + n);
  x.wb_out_clear();
  postMessage({type: 'usb-out', seq, bytes}, [bytes.buffer]);
}
function presets() {   /* its presets page, when it changed (a preset kept, put or loaded) */
  if (!x.wb_presets_dirty()) return;
  const page = view().slice(x.wb_presets(), x.wb_presets() + x.wb_presets_size());
  postMessage({type: 'presets', seq, page}, [page.buffer]);
}
function fill(taken) {
  if (!x || !ring) return;
  const want = Math.min(target - (sent - taken), MOST);
  if (want < QUANTUM) return;
  const frames = Math.floor(want / QUANTUM) * QUANTUM;
  const l = new Float32Array(frames), r = new Float32Array(frames);
  try {
    x.wb_set_ms(now());
    for (let at = 0; at < frames;) {
      if (x.wb_queued() < LEAD) x.wb_frames(LEAD, 4, 3);
      const k = Math.min(frames - at, 4096), got = x.wb_audio(k);   /* (paused, or nothing queued: silence) */
      const s = new Int16Array(x.memory.buffer, x.wb_audio_buf(), 2 * got);
      for (let i = 0; i < got; i++) { l[at + i] = s[2 * i] / 32768; r[at + i] = s[2 * i + 1] / 32768; }
      at += got;
    }
    x.wb_poll(); out();
    if (x.wb_error()) { fail(`LSDj stopped (emulator error ${x.wb_error()})`); x = null; return; }
  } catch (e) { fail(`it stopped (${e.message})`); x = null; return; }
  sent += frames; made += frames;
  ring.postMessage({l, r}, [l.buffer, r.buffer]);
  const t = performance.now();
  if (t - lastFrameMsg > 250) { lastFrameMsg = t; postMessage({type: 'frame', seq, ms: made / 44.1, ringShort: short}); }
}
/* MIDI bytes from the page: SysEx to wb_sysex whole, the rest by message to wb_midi */
function usb(bytes) {
  x.wb_set_ms(now());
  const at = now();
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (sysex) {
      sysex.push(b);
      if (b === 0xF7) {
        const n = sysex.length;
        if (n <= 4096) { view().set(sysex, x.wb_in()); x.wb_sysex(n); }
        sysex = null;
      }
      continue;
    }
    if (b === 0xF0) { sysex = [b]; continue; }
    if (b >= 0xF8) { x.wb_midi(b, 0, 0, at); continue; }
    if (b < 0x80) continue;
    const len = (b & 0xF0) === 0xC0 || (b & 0xF0) === 0xD0 || b === 0xF3 || b === 0xF1 ? 2 : b === 0xF6 ? 1 : 3;
    x.wb_midi(b, bytes[i + 1] ?? 0, len > 2 ? bytes[i + 2] ?? 0 : 0, at);
    i += len - 1;
  }
  x.wb_poll(); out(); presets();
}
async function boot(m) {
  seq = m.seq; x = null; sent = made = 0; sysex = null;
  const {exports} = await WebAssembly.instantiate(m.module, {});
  x = exports; mem8 = null;
  x.wb_set_ms(now());
  const slot = new Uint8Array(m.slot);
  if (slot.length > x.wb_slot_max()) throw Error('That LSDj is too big.');
  view().set(slot, x.wb_slot());
  if (m.save) view().set(new Uint8Array(m.save).subarray(0, 131072), x.wb_save());
  const kept = m.presets && m.presets.byteLength === x.wb_presets_size();
  if (kept) view().set(new Uint8Array(m.presets), x.wb_presets());
  const e = x.wb_start(slot.length, m.save ? 1 : 0, kept ? 1 : 0);
  if (e) { x = null; throw Error(e >= 200 ? `LSDj didn't load (error ${e - 200})` : `the LSDj slot doesn't check out (error ${e - 100})`); }
  postMessage({type: 'booted', seq, board: 0});
}

onmessageerror = () => fail('a message could not be read');
onmessage = e => {
  const m = e.data;
  if (m.type === 'ring') {
    ring = m.port; sent = 0;
    if (m.target >= QUANTUM) target = m.target;
    ring.onmessage = t => { short = t.data.short; fill(t.data.taken); };
  } else if (m.type === 'boot') boot(m).catch(err => fail(err.message));
  else if (m.type === 'usb' && x) { try { usb(m.bytes); } catch (err) { fail(`it stopped (${err.message})`); x = null; } }
};
