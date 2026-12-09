// The audio thread's side of the virtual FM-1. machine.js is added to the worklet first (it sets
// globalThis.Fm1Machine). LSDJ Burrito (local change): upstream's processor's body is in machine.js now.
//   "fm1": the emulator in the audio thread itself, each 128-frame quantum run here (upstream's way: the lowest
//          latency, but one audio thread holds every machine of its AudioContext);
//   "fm1-ring": only the sound of an emulator running in a Worker of its own (engine-worker.js), on a
//          MessagePort straight from it: chunks of frames queued, played a quantum at a time; it tells the
//          Worker how many it has taken, and the Worker keeps the queue at its target. Short of frames, it plays
//          silence for the rest (counted).
class Fm1 extends AudioWorkletProcessor {
  constructor() {
    super();
    this.m = new globalThis.Fm1Machine((message, transfer) => this.port.postMessage(message, transfer), sampleRate);
    this.port.onmessageerror = () => this.port.postMessage({ type: "error", message: "a message could not be read" });
    this.port.onmessage = (e) => this.m.message(e.data);
  }
  process(_inputs, outputs) {
    const out = outputs[0];
    this.m.quantum(out[0], out[1]);
    return true;
  }
}
registerProcessor("fm1", Fm1);

const TELL_EVERY = 4;   // quanta between "taken" messages to the Worker (11.6 ms at 44.1 kHz)
class Fm1Ring extends AudioWorkletProcessor {
  constructor() {
    super();
    this.queue = [];
    this.at = 0;          // frames of queue[0] already played
    this.taken = 0;       // frames taken from the queue, all told
    this.short = 0;       // quanta that ran out of frames
    this.calls = 0;
    this.link = null;
    this.port.onmessage = (e) => {
      if (e.data.type !== "ring") return;
      this.link = e.data.port;
      this.link.onmessage = (c) => this.queue.push(c.data);
      this.link.postMessage({ taken: 0, short: 0 });   // (the Worker fills the queue from here)
    };
  }
  process(_inputs, outputs) {
    const L = outputs[0][0], R = outputs[0][1], n = L.length;
    let i = 0;
    while (i < n && this.queue.length) {
      const c = this.queue[0], k = Math.min(n - i, c.l.length - this.at);
      L.set(c.l.subarray(this.at, this.at + k), i);
      if (R) R.set(c.r.subarray(this.at, this.at + k), i);
      i += k; this.at += k;
      if (this.at >= c.l.length) { this.queue.shift(); this.at = 0; }
    }
    this.taken += i;
    if (i < n && this.link) this.short++;
    if (this.link && ++this.calls % TELL_EVERY === 0) this.link.postMessage({ taken: this.taken, short: this.short });
    return true;
  }
}
registerProcessor("fm1-ring", Fm1Ring);
