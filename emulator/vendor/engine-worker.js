// A virtual FM-1 in a Worker of its own (LSDJ Burrito): the machine (machine.js) runs here, each its own core,
// so several can run side by side (two DJ decks). The page talks to it as it would to the "fm1" processor's
// port (the same messages both ways); its sound goes on a MessagePort straight to an "fm1-ring" processor
// (worklet.js), which plays it and says how many frames it has taken. The Worker renders whole quanta, as the
// audio thread would, until the frames not yet played reach the target: the audio device paces the emulation,
// as before, with `target` frames of sound held between them (a short stall here is not heard).
import "./machine.js";

const QUANTUM = 128, MOST = 32 * QUANTUM;   // (at most this much rendered between two messages)
let ring = null, sent = 0, target = 8192, short = 0;
/* (each frame message also says how many quanta the audio thread had too few frames for: ringShort) */
const machine = new globalThis.Fm1Machine((message, transfer) => {
  if (message.type === "frame") message.ringShort = short;
  postMessage(message, transfer);
}, 44100);

function fill(taken) {
  let want = Math.min(target - (sent - taken), MOST);
  if (want < QUANTUM) return;
  const quanta = Math.floor(want / QUANTUM), frames = quanta * QUANTUM;
  const l = new Float32Array(frames), r = new Float32Array(frames);
  for (let q = 0; q < quanta; q++) {
    const at = q * QUANTUM;
    machine.quantum(l.subarray(at, at + QUANTUM), r.subarray(at, at + QUANTUM));
  }
  sent += frames;
  ring.postMessage({ l, r }, [l.buffer, r.buffer]);
}

onmessageerror = () => postMessage({ type: "error", message: "a message could not be read" });
onmessage = (e) => {
  const m = e.data;
  if (m.type === "ring") {
    ring = m.port; sent = 0;
    if (m.target >= QUANTUM) target = m.target;
    ring.onmessage = (t) => { short = t.data.short; fill(t.data.taken); };
    return;
  }
  machine.message(m);
};
