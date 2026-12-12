// SPDX-License-Identifier: GPL-3.0-only
// A game controller in a 3D FM-1 window (lsdj/deck-3d.js): what each of its inputs does. A layout is a list of
// bindings {in, to}: `in` an input code of lsdj/gamepad.js ('b<n>' a button, 'a<n>+|-' a stick direction, 'h<n><d>' a
// hat, 'x<n>' a whole axis), `to` one of:
//   {t: 'gb', b: 'A', deck}              a Game Boy button (link op PAD_SET: 0.9.97 and newer)
//   {t: 'key', id, deck}                 one of the FM-1's own buttons (0..13) or keys (14..40, F3..G5), held while
//                                        the input is (link op REMOTE: 0.9.98-dev.54 and newer)
//   {t: 'knob', k, dir, deck}            one of its knobs (the 3D FM-1's order: 0 SELECT, 1 PRESETS, 2 ALGORITHM, 3..6
//                                        KNOB1..4) turned: a press a detent (again while held), a stick or a trigger
//                                        faster the further it goes
//   {t: 'master', dir, deck}             its MASTER volume, up or down the same way
//   {t: 'midi', out, kind, ch, num, val} a MIDI message: kind 'note' (on at the press with velocity val, off at the
//                                        release), 'cc' (val at the press, 0 at the release; from a stick or a trigger
//                                        its value 0..127), 'pc' (at the press). out: 'deck' the deck's FM-1, or a MIDI
//                                        output's id
//   {t: 'dj', act, deck?, dir?, n?, mixCh?}  an action of the DJ layout (the mixer's MIDI learn: lsdj/mixers.js)
// deck: 'this' (the window's own deck) or a deck's index (0 A, 1 B).
// step() turns what the controller does into what to send, frame by frame (pure: node tests/pad-bind.mjs).
import {GB, GB_ORDER, isWholeAxis, mapFor, loadMaps, inputName} from './gamepad.js';
import {BUTTONS, KNOBS, LSDJ_KEYS} from '../emulator/face.js';

export const LAYOUTS_KEY = 'lsdj-burrito-pad-layouts';   /* {controller id: {preset, binds}} */
export const KNOB_RATE = 14;        /* detents a second with a stick pushed all the way */
export const POT_RATE = 700;        /* MASTER (0..1023) a second, all the way */
export const POT_STEP = 32;         /* MASTER for a press */
export const TEMPO_RATE = 6;        /* DJ tempo steps a second, all the way */
export const REPEAT_FIRST = 400;    /* a press held: again after this, */
export const REPEAT_MS = 110;       /* then this often */
export const MIDI_GAP_MS = 10;      /* a value sent at most this often (100 a second) */
export const DEAD = 0.15;           /* a stick or trigger this little: nothing */
const NOTE = ['F', 'F#', 'G', 'G#', 'A', 'A#', 'B', 'C', 'C#', 'D', 'D#', 'E'];
const KEY0 = 14;
/* the keys LSDj uses in button mode (emulator/face.js LSDJ_KEYS), as the FM-1's ids */
export const KEY_OF = {UP: KEY0 + 3, DOWN: KEY0 + 4, LEFT: KEY0, RIGHT: KEY0 + 7, A: KEY0 + 26, B: KEY0 + 24, START: KEY0 + 12, SELECT: KEY0 + 11};

/* the DJ layout's actions (lsdj/dj-ui.js act): which take a press, which are held, which take a value */
export const DJ_PRESS = ['start', 'cue', 'play', 'step', 'half', 'double', 'pad', 'match', 'fromdeck'];
export const DJ_HOLD = ['echo', 'reverb', 'nudge'];
export const DJ_VALUE = ['xfader', 'fader', 'filter', 'tempo'];
export const DJ_NAMES = {start: 'Play / Stop', cue: 'Cue row', play: 'Master Play / Stop', step: 'Tempo step', half: 'Half time',
  double: 'Double time', pad: 'Tempo pad', match: 'Back to the master\'s tempo', fromdeck: 'Master to its LSDj tempo',
  echo: 'Echo throw', reverb: 'Reverb throw', nudge: 'Nudge', xfader: 'Crossfader', fader: 'Fader', filter: 'DJ filter', tempo: 'Tempo'};
const DECK_ACTS = ['start', 'cue', 'filter', 'echo', 'reverb', 'nudge', 'match', 'fromdeck', 'fader'];
export const djNeedsDeck = act => DECK_ACTS.includes(act);

/* ---- names, for the window's list ---- */
export function keyName(id) {
  if (id < KEY0) return BUTTONS[id] || `Button ${id}`;
  const i = id - KEY0, n = `${NOTE[i % 12]}${3 + Math.floor((i + 5) / 12)}`, job = LSDJ_KEYS[i];
  return job ? `${n} (${job.length > 1 && job === job.toLowerCase() ? job.toUpperCase() : job})` : n;
}
const deckText = (deck, names = ['A', 'B']) => deck === 'this' || deck == null ? '' : ` on deck ${names[deck] ?? deck + 1}`;
export function targetName(to, names) {
  if (!to) return '—';
  const on = deckText(to.deck, names);
  switch (to.t) {
  case 'gb': return `Game Boy ${to.b}${on}`;
  case 'key': return `${keyName(to.id)}${on}`;
  case 'knob': return `${KNOBS[to.k] || 'Knob'} ${to.dir < 0 ? '◂ turn back' : 'turn ▸'}${on}`;
  case 'master': return `MASTER ${to.dir < 0 ? 'down' : 'up'}${on}`;
  case 'midi': {
    const where = to.out === 'deck' ? `to ${on ? on.slice(4) : 'this deck'}` : 'out';
    return to.kind === 'note' ? `MIDI note ${to.num} ch ${to.ch} ${where}` : to.kind === 'cc' ? `MIDI CC ${to.num} ch ${to.ch} ${where}`
      : `MIDI program ${to.num} ch ${to.ch} ${where}`;
  }
  case 'dj': {
    let n = DJ_NAMES[to.act] || to.act;
    if (to.act === 'step' || to.act === 'nudge' || to.act === 'tempo') n += to.dir < 0 ? ' −' : ' +';
    if (to.act === 'pad') n += ` ${(to.n ?? 0) + 1}`;
    return `DJ: ${n}${djNeedsDeck(to.act) || to.deck != null ? (to.deck === 'this' || to.deck == null ? ' (this deck)' : on) : ''}`;
  }
  }
  return '—';
}
export const bindName = (b, standard = true, names) => `${inputName(b.in, standard)} → ${targetName(b.to, names)}`;
/* does this target take a value (a stick all the way) rather than a press */
export const takesValue = to => !!to && (to.t === 'knob' || to.t === 'master' || (to.t === 'midi' && to.kind === 'cc')
  || (to.t === 'dj' && DJ_VALUE.includes(to.act)));

/* ---- layouts ---- */
const bind = (input, to) => ({in: input, to});
/* the Game Boy layout: the controller's Game Boy map (lsdj/gamepad.js, the page's Controller buttons) */
function gbBinds(info, maps, store) {
  const map = mapFor(maps, info, store);
  return GB_ORDER.flatMap(b => map[b].map(c => bind(c, {t: 'gb', b, deck: 'this'})));
}
/* the FM-1 panel layout: the Game Boy buttons on the FM-1's own keys (as its keys play LSDj in button mode), and on a
   standard controller the rest on its buttons and knobs */
function fm1Binds(info, maps, store) {
  const map = mapFor(maps, info, store);
  const out = GB_ORDER.flatMap(b => map[b].map(c => bind(c, {t: 'key', id: KEY_OF[b], deck: 'this'})));
  if (info?.standard === false) return out;
  const key = id => ({t: 'key', id, deck: 'this'}), knob = (k, dir) => ({t: 'knob', k, dir, deck: 'this'});
  /* a Game Boy button's second input (the standard map gives A and B two face buttons each) goes to the panel's
     own if it wants it; its first input is always kept */
  const firsts = new Set(GB_ORDER.map(b => map[b][0]).filter(Boolean));
  const wanted = new Set(['b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b10', 'b11', 'b16']);
  const gb = out.filter(b => firsts.has(b.in) || !wanted.has(b.in));
  const used = new Set(gb.map(b => b.in));
  const extra = [
    bind('b2', key(2)), bind('b3', key(3)),          /* X: FX, Y: SELECT (the FX channel) */
    bind('b4', key(0)), bind('b5', key(1)),          /* bumpers: OCT- / OCT+ */
    bind('b6', knob(3, -1)), bind('b7', knob(3, 1)), /* triggers: KNOB1 back / on, faster the harder */
    bind('a2-', knob(4, -1)), bind('a2+', knob(4, 1)),   /* right stick: KNOB2 (left-right), KNOB3 (up-down) */
    bind('a3+', knob(5, -1)), bind('a3-', knob(5, 1)),
    bind('b10', key(12)), bind('b11', knob(0, 1)),   /* stick presses: PLAY, the SELECT knob (the effects page on) */
    bind('b16', key(8))];                            /* Home: HOME (note mode) */
  return gb.concat(extra.filter(b => !used.has(b.in)));
}
/* the DJ layout: this deck's Play, cue and throws, the tempo, the crossfader on the left stick */
function djBinds(info) {
  const dj = (act, more = {}) => ({t: 'dj', act, ...more});
  if (info?.standard === false)
    return [bind('b0', dj('start', {deck: 'this'})), bind('b1', dj('cue', {deck: 'this'})), bind('b2', dj('echo', {deck: 'this'})),
      bind('b3', dj('reverb', {deck: 'this'})), bind('x0', dj('xfader'))];
  return [bind('b0', dj('start', {deck: 'this'})), bind('b1', dj('cue', {deck: 'this'})),
    bind('b2', dj('echo', {deck: 'this'})), bind('b3', dj('reverb', {deck: 'this'})),
    bind('b4', dj('step', {dir: -1, deck: 'this'})), bind('b5', dj('step', {dir: 1, deck: 'this'})),
    bind('b14', dj('nudge', {dir: -1, deck: 'this'})), bind('b15', dj('nudge', {dir: 1, deck: 'this'})),
    bind('b12', dj('match', {deck: 'this'})), bind('b9', dj('play')),
    bind('x0', dj('xfader')),   /* (it springs back to the middle: both decks) */
    bind('b6', dj('filter', {dir: -1, deck: 'this'})), bind('b7', dj('filter', {dir: 1, deck: 'this'}))];
}
export const PRESET_NAMES = {gb: 'Game Boy buttons', fm1: 'FM-1 panel', dj: 'DJ controls', own: 'My own'};
export function presetBinds(preset, info, maps = loadMaps(), store = globalThis.localStorage) {
  return preset === 'fm1' ? fm1Binds(info, maps, store) : preset === 'dj' ? djBinds(info) : gbBinds(info, maps, store);
}

const CODE_OK = /^(?:b\d{1,2}|a\d{1,2}[+-]|h\d{1,2}[udlr]|x\d{1,2})$/;
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const deckOk = d => d === 'this' || int(d, 0, 1);
/* a target checked (null: not one) */
export function cleanTarget(to) {
  if (!to || typeof to !== 'object') return null;
  const deck = deckOk(to.deck) ? to.deck : 'this', dir = to.dir < 0 ? -1 : 1;
  switch (to.t) {
  case 'gb': return GB[to.b] ? {t: 'gb', b: to.b, deck} : null;
  case 'key': return int(to.id, 0, 40) ? {t: 'key', id: to.id, deck} : null;
  case 'knob': return int(to.k, 0, 6) ? {t: 'knob', k: to.k, dir, deck} : null;
  case 'master': return {t: 'master', dir, deck};
  case 'midi': {
    if (!['note', 'cc', 'pc'].includes(to.kind) || !int(to.ch, 1, 16) || !int(to.num, 0, 127)) return null;
    const out = typeof to.out === 'string' && to.out ? to.out : 'deck';
    return {t: 'midi', out, kind: to.kind, ch: to.ch, num: to.num, val: int(to.val, 1, 127) ? to.val : 127, deck};
  }
  case 'dj': {
    if (![...DJ_PRESS, ...DJ_HOLD, ...DJ_VALUE].includes(to.act)) return null;
    const o = {t: 'dj', act: to.act};
    if (to.deck != null || djNeedsDeck(to.act)) o.deck = deck;
    if (['step', 'nudge', 'tempo', 'filter'].includes(to.act)) o.dir = dir;
    if (to.act === 'pad') o.n = int(to.n, 0, 15) ? to.n : 0;
    return o;
  }
  }
  return null;
}
/* a layout checked: valid bindings, one target per input (the last one kept) */
export function cleanLayout(l, info, maps, store) {
  const preset = PRESET_NAMES[l?.preset] ? l.preset : 'gb';
  if (!Array.isArray(l?.binds)) return {preset, binds: presetBinds(preset === 'own' ? 'gb' : preset, info, maps, store)};
  const seen = new Map();
  for (const b of l.binds) {
    const to = cleanTarget(b?.to);
    if (typeof b?.in === 'string' && CODE_OK.test(b.in) && to && !(to.t === 'gb' && isWholeAxis(b.in))) seen.set(b.in, {in: b.in, to});
  }
  return {preset, binds: [...seen.values()]};
}
/* input now does to (it did anything else before: that goes); to null: it does nothing */
export function setBind(layout, input, to) {
  const binds = layout.binds.filter(b => b.in !== input);
  const t = cleanTarget(to);
  if (t) binds.push({in: input, to: t});
  return {preset: 'own', binds};
}
function readJson(store, key) { try { const s = store?.getItem(key); return s ? JSON.parse(s) : null; } catch { return null; } }
/* a controller's layout (info: {id, standard, hat}): kept in this browser, else its Game Boy map's */
export function loadLayout(info, store = globalThis.localStorage, maps = loadMaps(store)) {
  const all = readJson(store, LAYOUTS_KEY);
  const own = all && typeof all === 'object' && info?.id ? all[info.id] : null;
  return cleanLayout(own || {preset: 'gb'}, info, maps, store);
}
export function saveLayout(info, layout, store = globalThis.localStorage) {
  if (!info?.id) return;
  const all = readJson(store, LAYOUTS_KEY);
  const out = all && typeof all === 'object' && !Array.isArray(all) ? all : {};
  if (layout.preset === 'gb' && !layout.binds.some(b => b.to.t !== 'gb')) delete out[info.id];   /* (the default: the Game Boy map says it) */
  else out[info.id] = {preset: layout.preset, binds: layout.binds};
  try { if (Object.keys(out).length) store?.setItem(LAYOUTS_KEY, JSON.stringify(out)); else store?.removeItem(LAYOUTS_KEY); } catch { /* (private window) */ }
}

/* ---- running a layout ---- */
export const newRun = () => ({on: new Map(), since: new Map(), next: new Map(), acc: new Map(), sent: new Map(), sentAt: new Map(),
  pending: new Map(), analog: new Set()});
const deckOut = (o, deck) => {
  let d = o.decks.get(deck);
  if (!d) { d = {keys: new Set(), gb: 0, turns: [0, 0, 0, 0, 0, 0, 0], pot: 0}; o.decks.set(deck, d); }
  return d;
};
const live = v => (v <= DEAD ? 0 : (v - DEAD) / (1 - DEAD));
/* One frame: read(code) -> {v: 0..1, on: held}; t now (ms), dt since the last frame. Returns
   {decks: Map(deck -> {keys: Set of the FM-1's ids held, gb: the Game Boy mask, turns: detents per knob, pot: MASTER
   change}), midi: [{out, deck, bytes}], dj: [action {act, deck?, dir?, n?, v}]}. A deck in decks has something held
   or turned; one not there holds nothing. */
export function step(layout, run, read, t, dt) {
  const o = {decks: new Map(), midi: [], dj: []};
  for (const {in: code, to} of layout.binds) {
    const {v = 0, on = false} = read(code) || {};
    const was = !!run.on.get(code), press = on && !was, release = !on && was;
    run.on.set(code, on);
    if (press) { run.since.set(code, t); run.next.set(code, t + REPEAT_FIRST); }
    /* a press now, or held long enough to go again */
    const repeat = () => { if (press) return true; if (!on || t < (run.next.get(code) ?? Infinity)) return false; run.next.set(code, t + REPEAT_MS); return true; };
    /* a stick, or a button once it has said it has pressure (a trigger part way) */
    if (v > 0.02 && v < 0.98 && code[0] === 'b') run.analog.add(code);
    const analog = isWholeAxis(code) || /^a\d/.test(code) || run.analog.has(code);
    const deck = to.deck ?? 'this';
    switch (to.t) {
    case 'gb': if (on) deckOut(o, deck).gb |= GB[to.b]; break;
    case 'key': if (on) deckOut(o, deck).keys.add(to.id); break;
    case 'knob': case 'master': {
      const d = deckOut(o, deck);
      let n = 0;
      if (analog && !isWholeAxis(code)) {   /* faster the further */
        const rate = to.t === 'knob' ? KNOB_RATE : POT_RATE, a = (run.acc.get(code) || 0) + live(v) * rate * dt / 1000;
        n = Math.trunc(a); run.acc.set(code, live(v) ? a - n : 0);
        if (!n && press) { n = 1; run.acc.set(code, 0); }
      } else if (isWholeAxis(code)) {   /* a whole axis: by how far from the middle, either way */
        const c = (v - 0.5) * 2, rate = to.t === 'knob' ? KNOB_RATE : POT_RATE;
        const a = (run.acc.get(code) || 0) + Math.sign(c) * live(Math.abs(c)) * rate * dt / 1000;
        n = Math.trunc(a); run.acc.set(code, Math.abs(c) > DEAD ? a - n : 0);
      } else if (repeat()) n = to.t === 'knob' ? 1 : POT_STEP;
      if (to.t === 'knob') d.turns[to.k] += n * to.dir; else d.pot += n * to.dir;
      break;
    }
    case 'midi': {
      const st = 0x80 | (to.ch - 1), key = `${code}|midi`;
      const send = bytes => o.midi.push({out: to.out, deck, bytes});
      if (to.kind === 'note') { if (press) send([0x90 | (to.ch - 1), to.num, to.val]); else if (release) send([st, to.num, 0]); }
      else if (to.kind === 'pc') { if (press) send([0xC0 | (to.ch - 1), to.num]); }
      else if (analog) {   /* a value: when it changes, at most every MIDI_GAP_MS (the last one always goes) */
        const val = Math.round((isWholeAxis(code) ? v : live(v)) * 127);
        if (!run.sent.has(key)) run.sent.set(key, isWholeAxis(code) ? 64 : 0);   /* (where it rests: not sent, so nothing jumps when a window opens) */
        if (val !== run.sent.get(key)) run.pending.set(key, val);
        const p = run.pending.get(key);
        if (p != null && t - (run.sentAt.get(key) ?? -Infinity) >= MIDI_GAP_MS) {
          send([0xB0 | (to.ch - 1), to.num, p]); run.sent.set(key, p); run.sentAt.set(key, t); run.pending.delete(key);
        }
      } else if (press) send([0xB0 | (to.ch - 1), to.num, to.val]);
      else if (release) send([0xB0 | (to.ch - 1), to.num, 0]);
      break;
    }
    case 'dj': {
      const a = {act: to.act};
      if (to.deck != null) a.deck = to.deck;
      if (to.dir != null) a.dir = to.dir;
      if (to.n != null) a.n = to.n;
      if (DJ_PRESS.includes(to.act)) { if (to.act === 'step' ? repeat() : press) o.dj.push({...a, v: 1}); }
      else if (DJ_HOLD.includes(to.act)) { if (press || release) o.dj.push({...a, v: on ? 1 : 0}); }
      else if (to.act === 'tempo') {   /* relative: steps, faster the further */
        let n = 0;
        if (analog) { const x = (run.acc.get(code) || 0) + live(isWholeAxis(code) ? Math.abs(v - 0.5) * 2 : v) * TEMPO_RATE * dt / 1000; n = Math.trunc(x); run.acc.set(code, x - n); }
        else if (repeat()) n = 1;
        const s = isWholeAxis(code) ? Math.sign(v - 0.5) : to.dir ?? 1;
        if (n && s) o.dj.push({...a, v: n * s});
      } else {   /* xfader, fader 0..1; filter -64..63 (a whole axis across it, a half from the middle out) */
        let val = analog ? (isWholeAxis(code) ? v : live(v)) : on ? 1 : 0;
        if (to.act === 'filter') val = isWholeAxis(code) ? Math.round(val * 127) - 64 : Math.round(val * 63) * (to.dir ?? 1);
        else val = Math.round(val * 127) / 127;
        const key = `${code}|dj`;
        if (!run.sent.has(key)) run.sent.set(key, to.act === 'filter' ? 0 : isWholeAxis(code) ? 64 / 127 : 0);   /* (where it rests: not sent) */
        if (val !== run.sent.get(key)) run.pending.set(key, val);
        const p = run.pending.get(key);
        if (p != null && t - (run.sentAt.get(key) ?? -Infinity) >= MIDI_GAP_MS) {
          o.dj.push({...a, v: p}); run.sent.set(key, p); run.sentAt.set(key, t); run.pending.delete(key);
        }
      }
      break;
    }
    }
  }
  return o;
}
/* everything let go (the window closed, the controller taken away): the note-offs and releases still owed. What
   takes a value (a fader, a CC on a stick) stays where it was. */
export function letGo(layout, run, t = 0) {
  const held = {preset: layout.preset, binds: layout.binds.filter(b => run.on.get(b.in) && !isWholeAxis(b.in) && !/^a\d/.test(b.in) && !run.analog.has(b.in))};
  const o = step(held, run, () => ({v: 0, on: false}), t, 0);
  run.on.clear(); run.acc.clear(); run.pending.clear();
  return o;
}
