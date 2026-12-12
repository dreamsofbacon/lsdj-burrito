// SPDX-License-Identifier: GPL-3.0-only
// A game controller in a 3D FM-1 window (lsdj/deck-3d.js, Colin 2026-12-11): the Pad button opens this panel over the
// 3D FM-1. Choose which controller plays this window (any the browser sees: USB, or Bluetooth paired to this computer
// or phone), start from a layout (Game Boy buttons, the FM-1's panel, DJ controls), and set any input to any FM-1
// control on either deck (click it on the 3D FM-1), a Game Boy button, a MIDI message (to a deck's FM-1 or any MIDI
// output) or a DJ action. What each input does is lsdj/pad-bind.js; this runs it each frame and sends the result.
// A controller used here is taken from the page's Controller (lsdj/gamepad.js claimPad), so one press never goes out
// twice; the window remembers its controller (this browser) and takes it again when it's seen.
import {heldInputs, inputValue, inputHeld, padKey, padName, claimPad, releasePad, claimedBy, sharedCal, recentreShared, firstHat,
  inputName, isWholeAxis, GB_ORDER, RESEND_MS} from './gamepad.js';
import {loadLayout, saveLayout, setBind, presetBinds, step, letGo, newRun, targetName, takesValue, PRESET_NAMES, DJ_NAMES
} from './pad-bind.js';
import {arm} from './arm.js';

const PICK_KEY = n => `lsdj-burrito-pad-deck-${n}`;   /* the controller id a window plays with */
const SCAN_MS = 500;
const reopen = new Set();   /* decks whose window closed with its panel open (opened again in the next one) */
const CSS = `
.d3-pad{position:absolute;top:26px;right:6px;bottom:6px;width:min(380px,calc(100% - 12px));overflow:auto;z-index:2;padding:8px 10px;
  border-radius:10px;border:1px solid var(--line);background:color-mix(in srgb,var(--card2,#222) 94%,transparent);font-size:12px;
  box-shadow:0 6px 24px #0006}
.d3-pad h4{margin:0 0 6px;font-size:13px;display:flex;align-items:center;gap:6px}.d3-pad h4 span{flex:1}
.d3-pad p{margin:4px 0}.d3-pad .hint{opacity:.8}
.d3-pad button{padding:1px 8px;min-height:0;height:22px;font-size:12px}
.d3-pad select,.d3-pad input{font-size:12px;height:22px;padding:0 4px;max-width:100%}
.d3-pad input[type=number]{width:5ch}
.d3-pad-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:4px 0}
.d3-pad-list{list-style:none;margin:4px 0;padding:0}
.d3-pad-list li{display:flex;align-items:center;gap:6px;padding:2px 4px;border-radius:6px}
.d3-pad-list li span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.d3-pad-list li.on{background:#f2b84b;color:#1b1b1b}
.d3-pad-list li button{height:18px;padding:0 6px}
.d3-pad-learn{border:1px dashed #f2b84b;border-radius:8px;padding:6px;margin:6px 0}
.d3-bar button.on{background:#f2b84b;color:#1b1b1b}
.d3-view.learning canvas{outline:2px dashed #f2b84b;outline-offset:-2px}`;
let styled = null;
function style(doc) {
  if (styled === doc) return;
  styled = doc;
  if (doc.getElementById('d3-pad-css')) return;
  doc.head.append(Object.assign(doc.createElement('style'), {id: 'd3-pad-css', textContent: CSS}));
}

/* the DJ actions offered (lsdj/dj-ui.js act): the deck's own, then the master's */
const DJ_CHOICES = [
  ['start'], ['cue'], ['echo'], ['reverb'], ['filter', {dir: -1}, 'DJ filter (low pass side)'], ['filter', {dir: 1}, 'DJ filter (high pass side)'],
  ['filter', {whole: true}, 'DJ filter (a whole stick across it)'], ['fader'], ['nudge', {dir: -1}, 'Nudge slower (held)'],
  ['nudge', {dir: 1}, 'Nudge faster (held)'], ['step', {dir: -1}, 'Tempo − (deck)'], ['step', {dir: 1}, 'Tempo + (deck)'],
  ['tempo', {dir: 1}, 'Tempo (deck, a stick: faster the further)'], ['match'], ['fromdeck'],
  ['xfader', {master: true}], ['play', {master: true}], ['step', {dir: -1, master: true}, 'Master tempo −'],
  ['step', {dir: 1, master: true}, 'Master tempo +'], ['half', {master: true}], ['double', {master: true}],
  ...[0, 1, 2, 3].map(n => ['pad', {n, master: true}, `Tempo pad ${n + 1}`])];

export class PadHost {
  /* view: the 3D FM-1 (deck-3d.js View: padApply, learn, panel host); opts (from dj-ui.js): deckIndex, deckNames,
     deckApi(i) -> {view, link, out} for either deck, act(action), midiOuts() -> [MIDIOutput], link() (this deck's) */
  constructor(view, opts) {
    Object.assign(this, {view, opts});
    this.owner = `Deck ${opts.deckNames?.[opts.deckIndex] ?? opts.deckIndex + 1}`;
    this.cur = null;            /* {key, id, info, layout, run, gone} */
    this.box = null;            /* the panel, while open */
    this.learn = null;          /* {stage: 'input' | 'target', before: Set, code, whole} */
    this.gb = new Map();        /* deck -> {last, at, busy} (PAD_SET) */
    this.decksBefore = new Set();
    this.scanAt = 0; this.at = 0; this.listSig = ''; this.heldSig = '';
    this.nav = globalThis.navigator;
    /* the DJ layout built again (a window closed and made anew): its panel as it was */
    if (reopen.delete(opts.deckIndex)) queueMicrotask(() => { if (!this.box && !this.view.closed) this.open(); });
  }
  pads() { try { return [...(this.nav?.getGamepads?.() || [])].filter(p => p && p.connected !== false); } catch { return []; } }
  infoOf(p) { return {id: p.id, name: padName(p), standard: p.mapping === 'standard', index: p.index ?? 0, hat: firstHat(sharedCal(p))}; }
  get pick() { try { return localStorage.getItem(PICK_KEY(this.opts.deckIndex)) || ''; } catch { return ''; } }
  set pick(id) { try { if (id) localStorage.setItem(PICK_KEY(this.opts.deckIndex), id); else localStorage.removeItem(PICK_KEY(this.opts.deckIndex)); } catch { /* */ } }

  /* ---- which controller ---- */
  use(p) {
    this.drop(false);
    const key = padKey(p), info = this.infoOf(p);
    claimPad(key, this.owner);
    this.cur = {key, id: p.id, info, layout: loadLayout(info), run: newRun(), gone: false};
    this.pick = p.id;
    this.draw();
  }
  /* stop using it (forget: the window doesn't take it again) */
  drop(forget = true) {
    if (!this.cur) return;
    this.release();
    releasePad(this.cur.key, this.owner);
    this.cur = null; this.learn = null; this.view.learn = null;
    if (forget) this.pick = '';
    this.draw();
  }
  release() {
    if (!this.cur) return;
    this.apply(letGo(this.cur.layout, this.cur.run, performance.now()), performance.now(), true);
  }
  close() {
    if (this.box) reopen.add(this.opts.deckIndex);
    this.drop(false); this.box?.remove(); this.box = null;
  }

  /* ---- each frame (deck-3d.js frame; visible: the window shows) ---- */
  tick(t, visible) {
    const dt = Math.min(100, this.at ? t - this.at : 16);
    this.at = t;
    const all = t - this.scanAt >= SCAN_MS || this.box ? this.pads() : null;
    if (all && t - this.scanAt >= SCAN_MS) {
      this.scanAt = t;
      if (!this.cur && this.pick) {   /* its controller again, once it's seen and free */
        const p = all.find(x => x.id === this.pick && !claimedBy(padKey(x)));
        if (p) this.use(p);
      }
      const sig = JSON.stringify(all.map(p => [padKey(p), claimedBy(padKey(p))]));
      if (sig !== this.listSig) { this.listSig = sig; this.draw(); }
    }
    if (!this.cur) return;
    const gp = (all || this.pads()).find(p => padKey(p) === this.cur.key);
    if (!gp || !visible) {
      if (!this.cur.gone) { this.release(); this.cur.gone = true; if (!gp) this.draw(); }
      return;
    }
    if (this.cur.gone) { this.cur.gone = false; this.draw(); }
    const cal = sharedCal(gp, t);
    if (this.box) this.showHeld(heldInputs(gp, cal));
    if (this.learn?.stage === 'input') {   /* the next input newly pressed (what was held when Add was pressed isn't) */
      const now = new Set(heldInputs(gp, cal, true));
      for (const c of this.learn.before) if (!now.has(c)) this.learn.before.delete(c);
      const got = [...now].find(c => !this.learn.before.has(c));
      if (got) { this.learn = {stage: 'target', code: got, whole: false}; this.view.learn = to => this.finish(to); this.draw(); }
      return;
    }
    const read = code => ({v: inputValue(gp, code, cal), on: inputHeld(gp, code, cal)});
    this.apply(step(this.cur.layout, this.cur.run, read, t, dt), t, false);
  }
  /* what a frame gives, to the decks, MIDI outputs and the DJ layout */
  apply(o, t, final) {
    const me = this.opts.deckIndex, norm = d => (d === 'this' || d == null ? me : d);
    const decks = new Map();
    for (const [d, v] of o.decks) {
      const k = norm(d), a = decks.get(k);
      if (!a) { decks.set(k, {keys: new Set(v.keys), gb: v.gb, turns: v.turns.slice(), pot: v.pot}); continue; }
      v.keys.forEach(x => a.keys.add(x)); a.gb |= v.gb; v.turns.forEach((n, i) => { a.turns[i] += n; }); a.pot += v.pot;
    }
    for (const k of new Set([...decks.keys(), ...this.decksBefore, ...[...this.gb].filter(([, s]) => s.last).map(([k2]) => k2)])) {
      const api = k === me ? {view: this.view, link: this.opts.link()} : this.opts.deckApi?.(k) || {};
      const v = decks.get(k) || {keys: new Set(), gb: 0, turns: [0, 0, 0, 0, 0, 0, 0], pot: 0};
      api.view?.padApply?.(this.owner, v.keys, v.turns, v.pot);
      this.sendGb(k, api.link, v.gb, t, final);
    }
    this.decksBefore = new Set(decks.keys());
    for (const m of o.midi) {
      const out = m.out === 'deck' ? (norm(m.deck) === me ? this.opts.deckApi?.(me)?.out : this.opts.deckApi?.(norm(m.deck))?.out)
        : (this.opts.midiOuts?.() || []).find(p => p.id === m.out);
      try { out?.send(m.bytes); } catch { /* (a port gone) */ }
    }
    for (const a of o.dj) {
      const x = {...a};
      if (x.deck != null) x.deck = norm(x.deck);
      try { this.opts.act?.(x); } catch (e) { console.warn('pad: DJ action', e); }
    }
  }
  /* the Game Boy buttons on a deck (PAD_SET): at once on a change, again every RESEND_MS while held, 0 once */
  sendGb(k, link, mask, t, final) {
    const s = this.gb.get(k) || {last: 0, at: -Infinity, busy: false};
    this.gb.set(k, s);
    if (!link || (s.busy && !final)) return;
    if (mask === s.last && !(mask && t - s.at >= RESEND_MS)) return;
    s.busy = true; s.last = mask; s.at = t;
    Promise.resolve().then(() => link.padSet(mask)).catch(() => { s.last = -1; }).finally(() => { s.busy = false; });
  }

  /* ---- learning ---- */
  startLearn() {
    const gp = this.pads().find(p => padKey(p) === this.cur?.key);
    if (!gp) return;
    this.release();
    this.learn = {stage: 'input', before: new Set(heldInputs(gp, sharedCal(gp), true))};
    this.draw();
  }
  cancelLearn() { this.learn = null; this.view.learn = null; this.draw(); }
  /* the input learned now does to (deck: the panel's deck choice) */
  finish(to) {
    if (!this.cur || this.learn?.stage !== 'target') return;
    let code = this.learn.code;
    const deckSel = this.box?.querySelector('.d3-pad-deck');
    if (deckSel && to.deck === undefined) to = {...to, deck: deckSel.value === 'this' ? 'this' : +deckSel.value};
    const m = /^a(\d{1,2})[+-]$/.exec(code);
    if (m && takesValue(to) && (this.learn.whole || to.whole)) code = `x${m[1]}`;
    delete to.whole;
    this.cur.layout = setBind(this.cur.layout, code, to);
    saveLayout(this.cur.info, this.cur.layout);
    this.cur.run = newRun();
    this.learn = null; this.view.learn = null;
    this.draw();
  }

  /* ---- the panel ---- */
  toggle() { if (this.box) { this.box.remove(); this.box = null; if (this.learn) this.cancelLearn(); this.view.padButton?.classList.remove('on'); } else { this.open(); } }
  open() {
    const doc = this.view.host.ownerDocument;
    style(doc);
    this.box = doc.createElement('div');
    this.box.className = 'd3-pad';
    this.box.setAttribute('role', 'dialog');
    this.box.setAttribute('aria-label', 'Game controller for this FM-1');
    this.view.box.append(this.box);   /* (beside the 3D FM-1, not in it: its canvas is set up afresh) */
    this.view.padButton?.classList.add('on');
    this.draw();
  }
  showHeld(codes) {
    const sig = codes.join(',');
    if (sig === this.heldSig || !this.box) return;
    this.heldSig = sig;
    const p = this.box.querySelector('.d3-pad-held');
    if (p) p.textContent = codes.length ? `Pressed now: ${codes.map(c => inputName(c, this.cur?.info.standard !== false)).join(', ')}` : 'Pressed now: nothing';
    for (const li of this.box.querySelectorAll('.d3-pad-list li')) li.classList.toggle('on', codes.includes(li.dataset.code));
  }
  draw() {
    this.view.host.classList.toggle('learning', this.learn?.stage === 'target');
    if (this.view.padButton) this.view.padButton.textContent = this.cur ? (this.cur.gone ? 'Pad ✕' : 'Pad ●') : 'Pad';
    if (!this.box) return;
    const doc = this.box.ownerDocument;
    const el = (tag, props = {}, ...kids) => { const e = Object.assign(doc.createElement(tag), props); e.append(...kids.filter(k => k != null)); return e; };
    const btn = (text, onclick, title = '') => el('button', {type: 'button', textContent: text, onclick, title});
    const names = this.opts.deckNames || ['A', 'B'];
    const kids = [el('h4', {}, el('span', {textContent: `Game controller · ${this.owner}`}), btn('✕', () => this.toggle(), 'Close (the controller keeps playing)'))];
    /* the controllers */
    const pads = this.pads();
    if (!pads.length) {
      kids.push(el('p', {className: 'hint', textContent: 'No controller seen yet. Connect one by USB, or pair a Bluetooth controller with this computer '
        + '(Windows: Settings › Bluetooth & devices › Add device; Xbox, PlayStation, 8BitDo, Switch Pro and most others), then press a button on it: '
        + 'browsers show a controller only after a button press.'}));
    } else {
      const list = el('ul', {className: 'd3-pad-list'});
      for (const p of pads) {
        const key = padKey(p), by = claimedBy(key), mine = this.cur?.key === key;
        list.append(el('li', {}, el('span', {textContent: `${padName(p)}${p.mapping === 'standard' ? '' : ' (no standard layout)'}`, title: p.id}),
          mine ? btn('Stop using', () => this.drop(true), 'This window stops playing with it') : by
            ? el('i', {textContent: `used by ${by}`}) : btn('Use here', () => this.use(p), `Play this deck's FM-1 with ${padName(p)}`)));
      }
      kids.push(list);
      if (!this.cur) kids.push(el('p', {className: 'hint', textContent: 'Choose a controller for this deck. One used here no longer plays the FM-1 from the page\'s Controller setting. Another controller can play the other deck.'}));
    }
    if (this.cur) {
      const std = this.cur.info.standard !== false, layout = this.cur.layout;
      if (this.cur.gone) kids.push(el('p', {className: 'hint', textContent: `${this.cur.info.name} isn't connected (or the window is put away). It plays again when it's back.`}));
      /* start from a layout */
      const row = el('div', {className: 'd3-pad-row'}, el('span', {textContent: `Layout: ${PRESET_NAMES[layout.preset]}. Start from:`}));
      for (const id of ['gb', 'fm1', 'dj']) {
        const b = btn(PRESET_NAMES[id], null, {gb: 'The Game Boy buttons, as set in the page\'s Controller buttons', fm1: 'The FM-1\'s own keys, buttons and knobs',
          dj: 'This deck\'s Play, cue, throws and tempo, the crossfader on the left stick'}[id]);
        arm(b, () => { this.cur.layout = {preset: id, binds: presetBinds(id, this.cur.info)}; saveLayout(this.cur.info, this.cur.layout); this.cur.run = newRun(); this.draw(); },
          {sure: 'Your own settings for this controller go', when: () => layout.preset === 'own'});
        row.append(b);
      }
      kids.push(row);
      /* what each input does */
      const list = el('ul', {className: 'd3-pad-list'});
      const sorted = [...layout.binds].sort((a, b) => a.in.localeCompare(b.in, 'en', {numeric: true}));
      for (const b of sorted) {
        const li = el('li', {}, el('span', {textContent: `${inputName(b.in, std)} → ${targetName(b.to, names)}`}),
          btn('✕', () => { this.cur.layout = setBind(this.cur.layout, b.in, null); saveLayout(this.cur.info, this.cur.layout); this.draw(); }, 'It does nothing'));
        li.dataset.code = b.in;
        list.append(li);
      }
      if (!sorted.length) list.append(el('li', {}, el('span', {textContent: 'Nothing set: add an input below.'})));
      kids.push(list);
      kids.push(this.learnBox(el, btn, std, names));
      kids.push(el('div', {className: 'd3-pad-row'}, el('span', {className: 'd3-pad-held hint', textContent: 'Pressed now: nothing'}),
        btn('Re-centre', () => { const gp = this.pads().find(p => padKey(p) === this.cur.key); if (gp) recentreShared(gp); this.heldSig = ''; },
          'Take the sticks and triggers as resting where they are now')));
    }
    this.box.replaceChildren(...kids);
    this.heldSig = '';
  }
  learnBox(el, btn, std, names) {
    if (!this.learn) return el('div', {className: 'd3-pad-row'}, btn('+ Set an input…', () => this.startLearn(), 'Press a button or move a stick, then say what it does'));
    if (this.learn.stage === 'input')
      return el('div', {className: 'd3-pad-learn'}, el('p', {textContent: 'Press a button or move a stick or trigger on the controller…'}), btn('Cancel', () => this.cancelLearn()));
    const code = this.learn.code, axis = /^a\d/.test(code);
    const deckSel = el('select', {className: 'd3-pad-deck', title: 'Which deck it plays'},
      el('option', {value: 'this', textContent: 'This deck'}), ...names.map((n, i) => i === this.opts.deckIndex ? null : el('option', {value: String(i), textContent: `Deck ${n}`})));
    const box = el('div', {className: 'd3-pad-learn'},
      el('p', {}, el('b', {textContent: inputName(code, std)}), ': now click a key, button or knob on the 3D FM-1 (turn a knob the way it should go; '
        + 'the MASTER knob for the volume), or choose below.'),
      el('div', {className: 'd3-pad-row'}, el('span', {textContent: 'On'}), deckSel));
    if (axis) {
      const cb = el('input', {type: 'checkbox', checked: this.learn.whole, onchange: () => { this.learn.whole = cb.checked; }});
      box.append(el('label', {className: 'd3-pad-row', title: 'For a value (a knob, the crossfader, a CC): the stick from one end to the other, not only one way from the middle'},
        cb, el('span', {textContent: 'The whole stick, both ways (for a value)'})));
    }
    const deck = () => (deckSel.value === 'this' ? 'this' : +deckSel.value);
    /* a Game Boy button */
    const gb = el('select', {}, ...GB_ORDER.map(b => el('option', {value: b, textContent: b})));
    box.append(el('div', {className: 'd3-pad-row'}, el('span', {textContent: 'Game Boy'}), gb, btn('Set', () => this.finish({t: 'gb', b: gb.value, deck: deck()}))));
    /* MIDI */
    const outs = this.opts.midiOuts?.() || [];
    const kind = el('select', {}, el('option', {value: 'note', textContent: 'Note'}), el('option', {value: 'cc', textContent: 'CC'}), el('option', {value: 'pc', textContent: 'Program'}));
    const ch = el('input', {type: 'number', min: 1, max: 16, value: 1, title: 'Channel'}), num = el('input', {type: 'number', min: 0, max: 127, value: 60, title: 'Note / CC / program number'});
    const val = el('input', {type: 'number', min: 1, max: 127, value: 127, title: 'Velocity, or the CC value for a press'});
    const out = el('select', {title: 'Where it goes'}, el('option', {value: 'deck', textContent: 'the deck\'s FM-1 / MIDI'}), ...outs.map(p => el('option', {value: p.id, textContent: p.name})));
    box.append(el('div', {className: 'd3-pad-row'}, el('span', {textContent: 'MIDI'}), kind, el('span', {textContent: 'ch'}), ch, num, val, out,
      btn('Set', () => this.finish({t: 'midi', kind: kind.value, ch: +ch.value, num: +num.value, val: +val.value, out: out.value, deck: deck()}))));
    /* a DJ action */
    const dj = el('select', {}, ...DJ_CHOICES.map(([act, more = {}, label], i) => el('option', {value: String(i),
      textContent: label || DJ_NAMES[act]})));
    box.append(el('div', {className: 'd3-pad-row'}, el('span', {textContent: 'DJ'}), dj, btn('Set', () => {
      const [act, more = {}] = DJ_CHOICES[+dj.value];
      const to = {t: 'dj', act};
      if (more.dir != null) to.dir = more.dir;
      if (more.n != null) to.n = more.n;
      if (!more.master) to.deck = deck(); else to.deck = undefined;
      if (more.whole) to.whole = true;
      if (more.master) { delete to.deck; this.finishMaster(to); } else this.finish(to);
    })));
    box.append(el('div', {className: 'd3-pad-row'}, btn('Nothing', () => this.finish({t: 'none'}), 'This input does nothing'), btn('Cancel', () => this.cancelLearn())));
    return box;
  }
  /* a master action: no deck (finish would give it the panel's) */
  finishMaster(to) { to.deck = null; this.finish(to); }
}
