// SPDX-License-Identifier: GPL-3.0-only
// lsdj/pad-bind.js: a controller's layout in a 3D FM-1 window, and what each frame sends (node tests/pad-bind.mjs).
import assert from 'node:assert/strict';
import {presetBinds, loadLayout, saveLayout, setBind, cleanLayout, cleanTarget, step, letGo, newRun, targetName, bindName, keyName,
  KEY_OF, LAYOUTS_KEY, REPEAT_FIRST, REPEAT_MS, KNOB_RATE, MIDI_GAP_MS, takesValue} from '../lsdj/pad-bind.js';
import {GB, inputValue, inputHeld, inputName, isWholeAxis, cleanMap, claimPad, releasePad, claimedBy, padKey, startGamepad} from '../lsdj/gamepad.js';

const mem = () => { const m = new Map(); return {getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m}; };
const STD = {id: 'Xbox', standard: true, hat: -1}, GEN = {id: 'Generic pad', standard: false, hat: 9};
const pad = (pressed = [], axes = [0, 0, 0, 0], values = {}) => ({id: 'Xbox', index: 0, connected: true, mapping: 'standard', axes,
  buttons: Array.from({length: 17}, (_, i) => ({pressed: pressed.includes(i) || values[i] > 0.5, value: values[i] ?? (pressed.includes(i) ? 1 : 0)}))});

/* ---- gamepad.js additions ---- */
assert.equal(inputValue(pad([0]), 'b0'), 1);
assert.equal(inputValue(pad([], [0, 0], {6: 0.4}), 'b6'), 0.4);                    /* a trigger part way */
assert.equal(inputValue(pad([], [0.5, 0]), 'a0+'), 0.5);
assert.equal(inputValue(pad([], [0.5, 0]), 'a0-'), 0);
assert.equal(inputValue(pad([], [-1, 0]), 'x0'), 0); assert.equal(inputValue(pad([], [1, 0]), 'x0'), 1);
assert.equal(inputValue(pad([], [0, 0]), 'x0'), 0.5);
assert.equal(inputValue(pad([], [-1, 0]), 'a0+', {rest: [-1], hats: new Set()}), 0);   /* a trigger resting at -1 */
assert.equal(inputValue(pad([], [1, 0]), 'a0+', {rest: [-1], hats: new Set()}), 1);
assert.equal(inputHeld(pad([], [1, 0]), 'x0'), false);
assert.ok(isWholeAxis('x2') && !isWholeAxis('a2+'));
assert.equal(inputName('x0'), 'Left stick left–right'); assert.equal(inputName('x5', false), 'Axis 6 (both ways)');
assert.deepEqual(cleanMap({A: ['x0', 'b0']}).A, ['b0'], 'a whole axis is never a Game Boy button');

/* claims: a controller a window takes is left alone by the page's Controller */
{
  let tick, sent = [];
  const nav = {getGamepads: () => [pad([0])]};
  const stop = startGamepad({send: async m => sent.push(m), nav, now: () => 0, every: f => { tick = f; return 1; }, cancel: () => {}});
  const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
  await settle();
  assert.deepEqual(sent, [GB.A]);
  claimPad(padKey(pad()), 'win'); sent = [];
  tick(); await settle();
  assert.deepEqual(sent, [0], 'claimed: the page lets go of it');
  assert.equal(claimedBy('0|Xbox'), 'win');
  releasePad('0|Xbox', 'other'); assert.equal(claimedBy('0|Xbox'), 'win', 'only its owner gives it back');
  releasePad('0|Xbox', 'win'); assert.equal(claimedBy('0|Xbox'), null);
  stop();
}

/* ---- layouts ---- */
{
  const s = mem();
  const gb = presetBinds('gb', STD, {}, s);
  assert.ok(gb.some(b => b.in === 'b0' && b.to.t === 'gb' && b.to.b === 'A'));
  assert.ok(gb.some(b => b.in === 'a1-' && b.to.b === 'UP'));
  const fm1 = presetBinds('fm1', STD, {}, s);
  assert.deepEqual(fm1.find(b => b.in === 'b0').to, {t: 'key', id: KEY_OF.A, deck: 'this'});
  assert.equal(keyName(KEY_OF.A), 'G5 (A)'); assert.equal(keyName(KEY_OF.LEFT), 'F3 (LEFT)'); assert.equal(keyName(12), 'PLAY');
  assert.equal(keyName(14 + 7), 'C4 (RIGHT)');
  assert.ok(fm1.some(b => b.in === 'b7' && b.to.t === 'knob' && b.to.k === 3 && b.to.dir === 1));
  assert.deepEqual(fm1.find(b => b.in === 'b2').to, {t: 'key', id: 2, deck: 'this'}, 'X: FX (not B a second time)');
  assert.deepEqual(fm1.find(b => b.in === 'b1').to, {t: 'key', id: KEY_OF.B, deck: 'this'}, 'B kept on its first input');
  assert.equal(new Set(fm1.map(b => b.in)).size, fm1.length, 'one target per input');
  assert.ok(!presetBinds('fm1', GEN, {}, s).some(b => b.to.t === 'knob'), 'a controller without the standard layout: its Game Boy buttons only');
  /* its Game Boy map (the page's Controller buttons) is where the layouts start */
  const maps = {Xbox: {A: ['b2'], B: ['b1'], UP: ['b12'], DOWN: ['b13'], LEFT: ['b14'], RIGHT: ['b15'], START: ['b9'], SELECT: ['b8']}};
  assert.equal(presetBinds('gb', STD, maps, s).find(b => b.to.b === 'A').in, 'b2');
  /* kept, and the default not kept */
  assert.equal(loadLayout(STD, s).preset, 'gb');
  let l = setBind(loadLayout(STD, s), 'b0', {t: 'midi', out: 'deck', kind: 'note', ch: 1, num: 60, val: 100});
  assert.equal(l.preset, 'own'); assert.equal(l.binds.filter(b => b.in === 'b0').length, 1);
  saveLayout(STD, l, s);
  assert.deepEqual(loadLayout(STD, s).binds.find(b => b.in === 'b0').to, {t: 'midi', out: 'deck', kind: 'note', ch: 1, num: 60, val: 100, deck: 'this'});
  saveLayout(STD, {preset: 'gb', binds: presetBinds('gb', STD, {}, s)}, s);
  assert.equal(s.getItem(LAYOUTS_KEY), null, 'the Game Boy layout: nothing kept');
  l = setBind(l, 'b0', null); assert.ok(!l.binds.some(b => b.in === 'b0'));
  /* bad entries dropped */
  const c = cleanLayout({preset: 'own', binds: [{in: 'b0', to: {t: 'key', id: 99}}, {in: 'zz', to: {t: 'key', id: 1}}, {in: 'x0', to: {t: 'gb', b: 'A'}},
    {in: 'b1', to: {t: 'dj', act: 'start'}}, {in: 'b1', to: {t: 'dj', act: 'cue', deck: 1}}]}, STD, {}, s);
  assert.deepEqual(c.binds, [{in: 'b1', to: {t: 'dj', act: 'cue', deck: 1}}]);
  assert.equal(cleanTarget({t: 'dj', act: 'start'}).deck, 'this');
  assert.equal(cleanTarget({t: 'midi', kind: 'cc', ch: 17, num: 1}), null);
  assert.ok(takesValue({t: 'knob'}) && takesValue({t: 'dj', act: 'xfader'}) && !takesValue({t: 'dj', act: 'start'}));
  assert.equal(targetName({t: 'key', id: 2, deck: 1}), 'FX on deck B');
  assert.equal(bindName({in: 'b0', to: {t: 'dj', act: 'start', deck: 'this'}}), 'A / Cross (bottom) → DJ: Play / Stop (this deck)');
}

/* ---- running ---- */
const frames = (layout, script, ms = 16) => {   /* script: [[frames, {code: v}]] -> every frame's output */
  const run = newRun(), outs = [];
  let t = 0;
  for (const [n, vals] of script) for (let i = 0; i < n; i++) {
    t += ms;
    outs.push(step(layout, run, code => { const v = vals[code] ?? 0; return {v, on: v > 0.5}; }, t, ms));
  }
  return {outs, run, t};
};
{
  /* held keys and Game Boy buttons: while held, on the deck named */
  const L = {binds: [{in: 'b0', to: {t: 'key', id: 40, deck: 'this'}}, {in: 'b1', to: {t: 'gb', b: 'B', deck: 1}}, {in: 'b2', to: {t: 'gb', b: 'A', deck: 1}}]};
  const {outs} = frames(L, [[1, {b0: 1, b1: 1, b2: 1}], [1, {}]]);
  assert.deepEqual([...outs[0].decks.get('this').keys], [40]);
  assert.equal(outs[0].decks.get(1).gb, GB.A | GB.B);
  assert.equal(outs[1].decks.size, 0, 'let go: nothing held');
}
{
  /* a knob on a button: a detent at the press, then again after REPEAT_FIRST every REPEAT_MS */
  const L = {binds: [{in: 'b5', to: {t: 'knob', k: 3, dir: -1, deck: 'this'}}]};
  const held = 1000, {outs} = frames(L, [[held / 10, {b5: 1}]], 10);
  const turns = outs.map(o => o.decks.get('this')?.turns[3] || 0);
  assert.equal(turns[0], -1);
  const total = turns.reduce((a, b) => a + b, 0);
  assert.equal(total, -(1 + Math.floor((held - 10 - REPEAT_FIRST) / REPEAT_MS) + 1));
}
{
  /* a knob on a stick: faster the further */
  const L = {binds: [{in: 'a2+', to: {t: 'knob', k: 4, dir: 1, deck: 'this'}}]};
  const sum = v => frames(L, [[100, {'a2+': v}]], 10).outs.reduce((a, o) => a + (o.decks.get('this')?.turns[4] || 0), 0);
  assert.ok(Math.abs(sum(1) - KNOB_RATE) <= 1, `1 s all the way: about ${KNOB_RATE} detents (${sum(1)})`);
  assert.ok(sum(0.55) < sum(1) / 2 + 1 && sum(0.55) > 0);
  assert.equal(sum(0.1), 0, 'resting: nothing');
}
{
  /* MIDI: a note on / off, a program change, a CC from a trigger at most every MIDI_GAP_MS, the last value always */
  const L = {binds: [{in: 'b0', to: {t: 'midi', out: 'deck', kind: 'note', ch: 2, num: 60, val: 100, deck: 'this'}},
    {in: 'b1', to: {t: 'midi', out: 'port', kind: 'pc', ch: 1, num: 5, deck: 'this'}},
    {in: 'b6', to: {t: 'midi', out: 'port', kind: 'cc', ch: 1, num: 7, val: 127, deck: 'this'}}]};
  const {outs} = frames(L, [[1, {b0: 1, b1: 1}], [1, {}], [1, {b6: 0.3}], [1, {b6: 0.6}], [1, {b6: 0.6}]], 6);
  const msgs = outs.map(o => o.midi.map(m => m.bytes));
  assert.deepEqual(msgs[0], [[0x91, 60, 100], [0xC0, 5]]);
  assert.deepEqual(msgs[1], [[0x81, 60, 0]]);
  assert.equal(msgs[2][0][2], Math.round((0.3 - 0.15) / 0.85 * 127));
  assert.deepEqual(msgs[3], [], 'too soon');
  assert.deepEqual(msgs[4], [[0xB0, 7, Math.round((0.6 - 0.15) / 0.85 * 127)]], 'then the latest');
}
{
  /* DJ: a press once, a throw held and let go, the crossfader across a whole axis, the filter from a trigger */
  const L = {binds: [{in: 'b0', to: {t: 'dj', act: 'start', deck: 'this'}}, {in: 'b2', to: {t: 'dj', act: 'echo', deck: 1}},
    {in: 'x0', to: {t: 'dj', act: 'xfader'}}, {in: 'b7', to: {t: 'dj', act: 'filter', dir: 1, deck: 'this'}}]};
  const {outs} = frames(L, [[3, {b0: 1, b2: 1, x0: 0.5}], [1, {b0: 1, b2: 1, x0: 1, b7: 1}], [1, {}]], 20);
  const acts = outs.map(o => o.dj);
  assert.deepEqual(acts[0], [{act: 'start', deck: 'this', v: 1}, {act: 'echo', deck: 1, v: 1}], 'the crossfader resting in the middle: not sent');
  assert.deepEqual(acts[1], [], 'held: no more');
  assert.deepEqual(acts[3], [{act: 'xfader', v: 1}, {act: 'filter', deck: 'this', dir: 1, v: 63}]);
  assert.deepEqual(acts[4], [{act: 'echo', deck: 1, v: 0}, {act: 'xfader', v: 0}, {act: 'filter', deck: 'this', dir: 1, v: 0}]);
}
{
  /* letting go: the note-offs and throws owed, never a fader moved */
  const L = {binds: [{in: 'b0', to: {t: 'midi', out: 'deck', kind: 'note', ch: 1, num: 60, val: 100, deck: 'this'}},
    {in: 'b2', to: {t: 'dj', act: 'reverb', deck: 'this'}}, {in: 'x0', to: {t: 'dj', act: 'xfader'}}]};
  const {run} = frames(L, [[1, {b0: 1, b2: 1, x0: 1}]]);
  const o = letGo(L, run, 100);
  assert.deepEqual(o.midi.map(m => m.bytes), [[0x80, 60, 0]]);
  assert.deepEqual(o.dj, [{act: 'reverb', deck: 'this', v: 0}]);
}
console.log('pad-bind: all passed');
