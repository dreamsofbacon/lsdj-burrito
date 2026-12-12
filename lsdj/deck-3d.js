// SPDX-License-Identifier: GPL-3.0-only
// A deck's FM-1 in 3D (0.9.98-dev.54), in the tray under the decks (lsdj/dj-ui.js tray3d): one under each FM-1 deck,
// virtual or real. Its keys, buttons and knobs play the FM-1 as its own would (link op REMOTE: firmware/lsdj_link.h;
// the virtual FM-1's firmware is src/gamedude-fm1-smk/web/board_web.c), its lights are the FM-1's (LIGHTS, in
// REMOTE's reply), its screen is the deck's screen mirror (dj-ui.js deckScreen), and its labels follow the FM-1: what
// KNOB 1-4 set on the effects page it is on and their values, the page and channel on SELECT, and a status line
// (tempo, playing, SYNC, LIVE / SONG, mutes, note mode, what is open). The 3D FM-1 is the Try it page's
// (emulator/panel.js, emulator/face.js).
import {createPanel} from '../emulator/panel.js';
import {LED_FULL, LSDJ_KNOBS} from '../emulator/face.js';
import {KEY_IDS} from '../emulator/core.js';
import {LinkError} from './link.js';
import {PadHost} from './pad-ui.js';
import {CHANNELS, PARAM, pagesForFx, valueText, isMasterPage} from './fx-model.js';

const REMOTE = 0x07;              /* firmware/lsdj_link.h LSDJ_LINK_REMOTE (its reply: LIGHTS) */
const HOLD_MS = 150;              /* held keys sent again this often (the FM-1 lets go 500 ms after the last) */
const POLL_MS = 120;              /* nothing held: the lights asked this often */
const LABEL_MS = 200;
const KNOB_ENC = [0, 6, 1, 2, 3, 4, 5];   /* the 3D FM-1's knobs (SELECT, PRESETS, ALGORITHM, KNOB1-4) -> the FM-1's encoders */
const LEVEL = [0, LED_FULL / 30, 0.014, LED_FULL];   /* LIGHTS 0 off, 1 glow, 2 soft, 3 lit -> face.js's light levels */
const SHORT = {type: 'TYPE', cutoff: 'CUTOFF', reso: 'RESO', drive: 'DRIVE', crush: 'CRUSH', decim: 'DECIM', send: 'E.SEND',
  dist: 'DIST', warm: 'WARM', lfoRate: 'RATE', lfoDepth: 'DEPTH', lfoShape: 'SHAPE', lfoDest: 'LFO TO', time: 'TIME',
  feedback: 'FDBK', mix: 'MIX', sync: 'SYNC', mode: 'MODE', tone: 'TONE', wobble: 'WOBBLE', comp: 'COMP', rvMix: 'RV MIX',
  rvSize: 'SIZE', rvTone: 'RV TONE', rvSend: 'R.SEND', allFxOn: 'ALL FX', fxOn: 'CH FX', freeze: 'FREEZE'};
const SYNC_TEXT = {off: 'SYNC OFF', lsdj: 'SYNC LSDJ', midi: 'SYNC MIDI', keybd: 'SYNC KEYBD'};

/* the 3D FM-1 in host (its styles: index.html .d3-*). opts: title, link() -> the deck's Link or null, screen() -> the
   deck's 160x144 screen canvas or null, live() -> its last LIVE (link.js live) or null, fx() -> its effects
   (fx-model.js, reverb included) or null, fw() -> its firmware's number; pad: a game controller for it (lsdj/pad-ui.js
   PadHost's opts: deckIndex, deckNames, deckApi, act, midiOuts, link), or none. Returns it: close() ends it. While
   host is hidden (the tray put away) it draws nothing and asks the FM-1 nothing. */
export const mountDeck3d = (host, opts) => new View(host, opts);

class View {
  constructor(box, opts) {
    Object.assign(this, {box, opts});
    this.owners = new Map();   /* who holds what: a pointer or a computer key -> a control id */
    this.enc = new Array(7).fill(0);        /* detents not sent yet (the FM-1's encoder order) */
    this.angle = new Array(7).fill(0);      /* the 3D knobs' turn (the 3D FM-1's order) */
    this.pot = 1023; this.potSent = 127;
    this.leds = new Float32Array(41); this.state = 0; this.octave = 0;
    this.hot = -1; this.hotUntil = 0;
    this.sending = false; this.sentAt = 0; this.labelAt = 0; this.shown = 0; this.unsupported = false; this.closed = false;
    const doc = box.ownerDocument, make = (tag, props = {}, ...kids) => { const e = Object.assign(doc.createElement(tag), props); e.append(...kids); return e; };
    this.chips = make('span', {className: 'd3-chips'});
    this.chips.setAttribute('role', 'status');
    /* face on from the start (Colin); Tilt: the 3D look. Its name, the chips and Tilt over the top of the picture,
       so the FM-1 gets all of the room */
    const tiltBtn = make('button', {type: 'button', textContent: 'Tilt', title: 'Tilt it back for the 3D look (again: face on)'});
    tiltBtn.setAttribute('aria-pressed', 'false');
    tiltBtn.onclick = () => { const on = tiltBtn.getAttribute('aria-pressed') !== 'true'; tiltBtn.setAttribute('aria-pressed', String(on)); this.panel?.front(!on); };
    this.host = make('div', {className: 'd3-view fill'});   /* (fill: the 3D FM-1 as big as the box: emulator/panel.js) */
    /* (2026-12-11) a game controller for this deck: lsdj/pad-ui.js, its panel over the 3D FM-1 */
    this.learn = null; this.learnUntil = 0;   /* (the Pad panel learning: the next control clicked is what an input does) */
    if (opts.pad) {
      this.padButton = make('button', {type: 'button', textContent: 'Pad', title: 'Play this FM-1 with a game controller (USB or Bluetooth): choose one and set what its buttons do'});
      this.padButton.onclick = () => this.pads.toggle();
      this.pads = new PadHost(this, opts.pad);
    }
    box.replaceChildren(this.host, make('div', {className: 'd3-bar'}, make('b', {textContent: opts.title}), this.chips, make('span', {className: 'd3-gap'}),
      ...(this.padButton ? [this.padButton] : []), tiltBtn));
    /* while the Pad panel learns, a control clicked or turned on the 3D FM-1 is what the input does (and does nothing
       itself, nor for a moment after: a knob dragged sends several turns) */
    const learning = to => {
      if (this.learn) { const f = this.learn; this.learn = null; this.learnUntil = performance.now() + 400; f(to); return true; }
      return performance.now() < this.learnUntil;
    };
    const controls = {key: (s, id, down) => { if (down ? learning({t: 'key', id}) : false) return; this.key(s, id, down); },
      turn: (i, c) => { if (c && learning({t: 'knob', k: i, dir: Math.sign(c)})) return; this.turn(i, c); },
      pot: d => { if (d && learning({t: 'master', dir: Math.sign(d)})) return; this.turnPot(d); },
      keydown: e => this.keydown(e), keyup: e => this.keyup(e), releaseAll: () => this.releaseAll()};
    createPanel(this.host, null, controls, e => this.note(String(e?.message || e))).then(p => {
      if (this.closed) { p.dispose(); return; }
      this.panel = p; p.lsdj(true); p.front(true); this.draw(); this.frame();
    }, e => this.note(`The 3D FM-1 didn't start: ${e.message}`));
  }
  note(text) {
    let p = this.host.querySelector('.d3-note');
    if (!text) { p?.remove(); return; }
    if (!p) { p = this.box.ownerDocument.createElement('p'); p.className = 'd3-note'; p.setAttribute('role', 'alert'); this.host.append(p); }
    p.textContent = text;
  }
  /* ---- the controls: held keys and buttons (bit masks), knob detents, MASTER ---- */
  held() {
    let keys = 0, buttons = 0;
    for (const id of this.owners.values()) { if (id >= 14) keys |= 1 << (id - 14); else buttons |= 1 << id; }
    return {keys: keys >>> 0, buttons};
  }
  key(source, id, down) {
    if (down) { if (id < 0 || id > 40) return; this.owners.set(source, id); } else this.owners.delete(source);
    this.draw(); this.send(true);
  }
  releaseAll() { this.owners.clear(); this.draw(); this.send(true); }
  turn(index, clicks) {
    if (index < 0 || index > 6) return;
    this.enc[KNOB_ENC[index]] += clicks; this.angle[index] += clicks;
    if (index >= 3) { this.hot = index; this.hotUntil = performance.now() + 1200; }
    this.draw(); this.send(true);
  }
  turnPot(delta) { this.pot = Math.max(0, Math.min(1023, Math.round(this.pot + delta))); this.draw(); this.send(true); }
  /* a game controller's frame (lsdj/pad-ui.js; owner: whose, so two controllers on one FM-1 keep their own): the
     FM-1 ids it holds now, knob detents (the 3D FM-1's order), a MASTER change */
  padApply(owner, keys, turns, pot) {
    const pre = `pad:${owner}:`;
    let changed = false;
    for (const s of [...this.owners.keys()]) if (typeof s === 'string' && s.startsWith(pre) && !keys.has(this.owners.get(s))) { this.owners.delete(s); changed = true; }
    for (const id of keys) if (!this.owners.has(pre + id) && id >= 0 && id <= 40) { this.owners.set(pre + id, id); changed = true; }
    turns.forEach((n, i) => {
      if (!n) return;
      this.enc[KNOB_ENC[i]] += n; this.angle[i] += n; changed = true;
      if (i >= 3) { this.hot = i; this.hotUntil = performance.now() + 1200; }
    });
    if (pot) { this.pot = Math.max(0, Math.min(1023, Math.round(this.pot + pot))); changed = true; }
    if (changed) { this.draw(); this.send(true); }
  }
  keydown(e) {
    const id = KEY_IDS[e.code];
    if (id === undefined || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    e.preventDefault(); this.key(e.code, id, true);
  }
  keyup(e) { if (KEY_IDS[e.code] === undefined) return; e.preventDefault(); this.key(e.code, 0, false); }
  /* one REMOTE at a time; its reply is LIGHTS. now: something changed (sent as soon as the last one is answered) */
  send(now = false) {
    if (now) this.dirty = true;
    if (this.sending || this.closed || this.unsupported) return;
    const l = this.opts.link();
    if (!l) return;
    const {keys, buttons} = this.held(), master = Math.round(this.pot * 127 / 1023);
    const e = this.enc.map(v => Math.max(-127, Math.min(127, v)));
    this.enc = this.enc.map((v, i) => v - e[i]);
    const bytes = [keys & 255, keys >> 8 & 255, keys >> 16 & 255, keys >>> 24, buttons & 255, buttons >> 8, ...e.map(v => v & 255),
      master === this.potSent ? 0xFF : master];
    this.sending = true; this.dirty = false; this.sentAt = performance.now();
    l.req(REMOTE, bytes, {timeout: 800, allow: [0, 1]}).then(r => {
      if (r.status) { this.unsupported = true; this.note(`This FM-1 can't be played from here yet: it needs LSDJ Burrito 0.9.98-dev.54 or newer (its firmware: ${this.opts.fw() ? `FM-1_${this.opts.fw()}` : 'older'}). Its screen still shows.`); return; }
      if (bytes[13] !== 0xFF) this.potSent = master;
      const d = r.data;
      if (d.length >= 43) {
        this.state = d[0]; this.octave = d[1] << 24 >> 24;
        for (let i = 0; i < 41; i++) this.leds[i] = LEVEL[d[2 + i] & 3];
        this.draw();
      }
    }, e => { if (!(e instanceof LinkError)) this.note(e.message); }).finally(() => {
      this.sending = false;
      if (this.dirty || this.enc.some(Boolean)) this.send();
    });
  }
  /* ---- each frame: the screen from the deck's mirror; the lights asked; the labels from the deck's LIVE ---- */
  frame() {
    if (this.closed) return;
    const t = performance.now();
    if (this.panel && this.box.offsetParent) {   /* (the tray put away: nothing drawn, nothing asked) */
      const s = this.opts.screen();
      if (s && t - this.shown > 30) { this.shown = t; this.panel.screenFrom(s); }
      const {keys, buttons} = this.held();
      if (t - this.sentAt > ((keys || buttons) ? HOLD_MS : POLL_MS)) this.send();
      if (t - this.labelAt > LABEL_MS) { this.labelAt = t; this.labels(); }
    }
    /* its game controller (put away: what it holds let go) */
    if (this.pads) try { this.pads.tick(t, !!(this.panel && this.box.offsetParent)); } catch (e) { console.warn('pad', e); }
    requestAnimationFrame(() => this.frame());
  }
  draw() {
    if (!this.panel) return;
    this.panel.draw({leds: this.leds}, {keys: new Set(this.owners.values()), enc: this.angle, pot: this.pot});
  }
  labels() {
    const live = this.opts.live(), fx = this.opts.fx(), fw = this.opts.fw() || Infinity;
    const knobs = {};
    if (live && fx) {
      try {
        const pages = pagesForFx(fx, fw), page = pages[live.page];
        const c = live.cursor < 4 ? live.cursor : fx.target < 4 ? fx.target : 0, master = isMasterPage(fx, live.page, fw);
        if (page) {
          knobs[0] = {name: page.name, value: master ? 'ALL' : CHANNELS[c]};
          page.knobs.forEach((k, j) => {
            if (!k) { knobs[3 + j] = {name: '—', value: ''}; return; }
            const key = k[1], p = PARAM[key];
            let v = ''; try { v = valueText(fx, key, c, live.bpm); } catch { /* not on this firmware */ }
            knobs[3 + j] = {name: SHORT[key] || (p?.name || key).toUpperCase().slice(0, 7), value: String(v).toUpperCase().slice(0, 10),
              hot: this.hot === 3 + j && performance.now() < this.hotUntil};
          });
        }
      } catch { /* an effects setup this page can't read: LSDj's tags */ }
    }
    knobs[7] = {name: LSDJ_KNOBS[7], value: `${Math.round(this.pot * 100 / 1023)}%`};
    this.panel.labels({knobs});
    this.status(live);
  }
  status(live) {
    const chips = [];
    const chip = (text, cls = '') => chips.push([text, cls]);
    if (this.unsupported) chip('SCREEN ONLY');
    if (live) {
      chip(`${live.bpm || '—'} BPM`);
      chip(live.playing ? 'PLAYING' : 'STOPPED', live.playing ? 'play' : '');
      if (live.sync) chip(SYNC_TEXT[live.sync] || `SYNC ${String(live.sync).toUpperCase()}`);
      if (live.live != null) chip(live.live ? 'LIVE MODE' : 'SONG MODE', live.live ? 'on' : '');
      const m = live.mute & 15;
      chip(m ? `MUTED ${CHANNELS.filter((_, c) => (m >> c) & 1).join(' ')}` : 'NO MUTES', m ? 'mute' : '');
      if (live.freeze) chip('FREEZE', 'on');
    } else chip('NOT ANSWERING');
    if (!this.unsupported) {
      chip(this.state & 1 ? `NOTE MODE ${this.octave >= 0 ? '+' : ''}${this.octave}` : 'BUTTON MODE', this.state & 1 ? 'on' : '');
      if (this.state & 2) chip('SETTINGS', 'on');
      if (this.state & 4) chip('EDIT', 'on');
      if (this.state & 8) chip(this.state & 16 ? 'FX MASTER' : 'FX', 'on');
    }
    const text = chips.map(c => c.join()).join('|');
    if (text === this.chipText) return;
    this.chipText = text;
    const doc = this.box.ownerDocument;
    this.chips.replaceChildren(...chips.map(([t, cls]) => Object.assign(doc.createElement('span'), {className: `d3-chip ${cls}`, textContent: t})));
  }
  close() {
    if (this.closed) return;
    try { this.pads?.close(); } catch { /* (its controller given back, what it held let go) */ }
    this.closed = true;
    /* let go of everything held (the FM-1 would in 500 ms anyway) */
    const l = this.opts.link();
    if (l && !this.unsupported && this.owners.size) l.req(REMOTE, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xFF], {timeout: 800, allow: [0, 1]}).catch(() => {});
    try { this.panel?.dispose(); } catch { /* gone */ }
    this.box.replaceChildren();
  }
}
