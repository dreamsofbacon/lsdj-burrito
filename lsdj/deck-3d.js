// SPDX-License-Identifier: GPL-3.0-only
// A deck's FM-1 in 3D, in a window of its own (0.9.98-dev.54): one for each deck, virtual or real. Its keys, buttons
// and knobs play the FM-1 as its own would (link op REMOTE: firmware/lsdj_link.h; the virtual FM-1's firmware is
// src/gamedude-fm1-smk/web/board_web.c), its lights are the FM-1's (LIGHTS, in REMOTE's reply), its screen is the
// deck's screen mirror (lsdj/dj-ui.js deckScreen), and its labels follow the FM-1: what KNOB 1-4 set on the effects
// page it is on and their values, the page and channel on SELECT, and a status line (tempo, playing, SYNC, LIVE /
// SONG, mutes, note mode, what is open). The 3D FM-1 is the Try it page's (emulator/panel.js, emulator/face.js).
import {createPanel} from '../emulator/panel.js';
import {LED_FULL, LSDJ_KNOBS} from '../emulator/face.js';
import {KEY_IDS} from '../emulator/core.js';
import {LinkError} from './link.js';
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

const views = new Map();   /* deck key -> its window's view */
export const deck3dOpen = key => views.has(key);
export function closeDeck3d(key) { views.get(key)?.close(); }

/* win: the window, opened by the page in the click (dj-ui.js deck3d: a browser blocks one opened later, and this
   module loads after the click). opts: key, title, link() -> the deck's Link or null, screen() -> the deck's 160x144 screen canvas
   or null, live() -> its last LIVE (link.js live) or null, fx() -> its effects (fx-model.js, reverb included) or
   null, fw() -> its firmware's number, onClose(). Open already: to the front. */
export function openDeck3d(win, opts) {
  const was = views.get(opts.key);
  if (was) { was.win.focus(); return; }
  views.set(opts.key, new View(win, opts));
}

const CSS = `
html,body{margin:0;height:100%;background:#17181b;color:#e8e8ea;font:14px system-ui,sans-serif}
body{display:flex;flex-direction:column}
.bar{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;padding:8px 12px;background:#212226;border-bottom:1px solid #2e3035}
.bar b{font-size:15px}.gap{flex:1}
.chip{font:12px ui-monospace,monospace;padding:2px 8px;border-radius:10px;background:#2e3035;color:#cfd0d4;white-space:nowrap}
.chip.on{background:#f2b84b;color:#1b1b1b}.chip.play{background:#59e36f;color:#10210f}.chip.mute{background:#7cc8ff;color:#0b1a26}
button{font:inherit;color:inherit;background:#2e3035;border:1px solid #44464c;border-radius:6px;padding:4px 10px;cursor:pointer}
button[aria-pressed=true]{background:#44464c}
.view{flex:1;min-height:0;position:relative}
.view.fill canvas{display:block}
.note{position:absolute;left:12px;right:12px;bottom:10px;margin:0;color:#ffb4a8;font-size:13px}
.hint{color:#9a9ca2;font-size:12px;padding:0 12px 8px}`;

class View {
  constructor(win, opts) {
    Object.assign(this, {win, opts});
    this.owners = new Map();   /* who holds what: a pointer or a computer key -> a control id */
    this.enc = new Array(7).fill(0);        /* detents not sent yet (the FM-1's encoder order) */
    this.angle = new Array(7).fill(0);      /* the 3D knobs' turn (the 3D FM-1's order) */
    this.pot = 1023; this.potSent = 127;
    this.leds = new Float32Array(41); this.state = 0; this.octave = 0;
    this.hot = -1; this.hotUntil = 0;
    this.sending = false; this.sentAt = 0; this.labelAt = 0; this.shown = 0; this.unsupported = false; this.closed = false;
    const doc = win.document;
    doc.open();
    doc.write('<!doctype html><html lang="en"><head><meta charset="utf-8"><title></title></head><body>' +
      '<div class="bar"><b></b><span class="chips" role="status" aria-live="polite"></span><span class="gap"></span>' +
      '<button type="button" data-flat aria-pressed="false">Face on</button><button type="button" data-close>Close</button></div>' +
      '<div class="view fill"></div><p class="hint">Click keys and buttons, drag or scroll the knobs. Arrow keys, Z, X, Shift and Enter play the keys too.</p></body></html>');
    doc.close();
    doc.title = `${opts.title} · 3D · LSDJ Burrito`;
    const style = doc.createElement('style'); style.textContent = CSS; doc.head.append(style);
    doc.querySelector('.bar b').textContent = opts.title;
    this.chips = doc.querySelector('.chips'); this.host = doc.querySelector('.view');
    const flatBtn = doc.querySelector('[data-flat]');
    flatBtn.onclick = () => { const on = flatBtn.getAttribute('aria-pressed') !== 'true'; flatBtn.setAttribute('aria-pressed', String(on)); this.panel?.front(on); };
    doc.querySelector('[data-close]').onclick = () => this.close();
    win.addEventListener('pagehide', () => this.close());
    this.timer = setInterval(() => { if (win.closed) this.close(); }, 1000);   /* (pagehide missed) */
    const controls = {key: (s, id, down) => this.key(s, id, down), turn: (i, c) => this.turn(i, c), pot: d => this.turnPot(d),
      keydown: e => this.keydown(e), keyup: e => this.keyup(e), releaseAll: () => this.releaseAll()};
    createPanel(this.host, null, controls, e => this.note(String(e?.message || e)), {win}).then(p => {
      if (this.closed) { p.dispose(); return; }
      this.panel = p; p.lsdj(true); this.draw(); this.frame();
    }, e => this.note(`The 3D FM-1 didn't start: ${e.message}`));
  }
  note(text) {
    let p = this.host.querySelector('.note');
    if (!text) { p?.remove(); return; }
    if (!p) { p = this.win.document.createElement('p'); p.className = 'note'; p.setAttribute('role', 'alert'); this.host.append(p); }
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
    if (this.panel) {
      const s = this.opts.screen();
      if (s && t - this.shown > 30) { this.shown = t; this.panel.screenFrom(s); }
      const {keys, buttons} = this.held();
      if (t - this.sentAt > ((keys || buttons) ? HOLD_MS : POLL_MS)) this.send();
      if (t - this.labelAt > LABEL_MS) { this.labelAt = t; this.labels(); }
    }
    this.win.requestAnimationFrame(() => this.frame());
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
    const doc = this.win.document;
    this.chips.replaceChildren(...chips.map(([t, cls]) => Object.assign(doc.createElement('span'), {className: `chip ${cls}`, textContent: t})));
  }
  close() {
    if (this.closed) return;
    this.closed = true; views.delete(this.opts.key); clearInterval(this.timer);
    /* let go of everything held (the FM-1 would in 500 ms anyway) */
    const l = this.opts.link();
    if (l && !this.unsupported && this.owners.size) l.req(REMOTE, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xFF], {timeout: 800, allow: [0, 1]}).catch(() => {});
    try { this.panel?.dispose(); } catch { /* the window went first */ }
    try { if (!this.win.closed) this.win.close(); } catch { /* gone */ }
    this.opts.onClose?.();
  }
}
