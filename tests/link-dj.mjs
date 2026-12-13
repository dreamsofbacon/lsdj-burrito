// SPDX-License-Identifier: GPL-3.0-only
// lsdj/link.js and firmware 0.9.98's DJ link (node tests/link-dj.mjs): LIVE read at every length the
// firmware has sent (11 effect words, 17, + battery, + the 0.9.98 bytes), VOLUME_SET, SEQ_SET and SONG_ROWS,
// and what older firmware (status 1) gives. A pretend FM-1; no device.
import assert from 'node:assert/strict';
import {Link, OP, resetCause, clockRate, GB_FPS, UA_NOMINAL} from '../lsdj/link.js';

function fake(answer) {
  const sent = [];
  const input = {onmidimessage: null};
  const output = {send(m) {
    const op = m[4], body = [];
    for (let i = 5; i + 1 < m.length - 1; i += 2) body.push(m[i] | (m[i + 1] & 1) << 7);
    sent.push({op, body});
    const [status, data] = answer(op, body);
    queueMicrotask(() => input.onmidimessage({data: [0xf0, 0x7d, 0x47, 0x53, op, status, ...data.flatMap(b => [b & 127, b >> 7]), 0xf7]}));
  }};
  return {link: new Link(input, output), sent};
}
const head = [2, 3, 170, 0, 5, 1, 0xF];   /* page, cursor, bpm 170, mute, freeze, playing */
const fx = n => Array.from({length: 4 * n}, (_, i) => i & 255);

/* LIVE: each length */
for (const [name, d, words, batt] of [
  ['before alpha 66', [...head, ...fx(11)], 11, null],
  ['alpha 66', [...head, ...fx(17)], 17, null],
  ['FM-1_979: battery', [...head, ...fx(17), 0x82], 17, {bars: 2, usb: true}],
]) {
  const {link} = fake(() => [0, d]);
  const l = await link.live();
  assert.equal(l.bpm, 170, name); assert.equal(l.fx.length, words, name); assert.deepEqual(l.battery, batt, name);
  assert.equal(l.rows, null, `${name}: no rows`); assert.equal(l.sync, null); assert.equal(l.level, null);
}
{ const {link} = fake(() => [0, [...head, ...fx(17), 0x03, 3, 7, 11, 15, 0x10, 0x11, 0xFF, 0x13, 3, 1, 100]]);
  const l = await link.live();
  assert.equal(l.fx.length, 17, '0.9.98: still 17 effect words'); assert.equal(l.fx[16], (64 | 65 << 8 | 66 << 16 | 67 << 24) >>> 0);
  assert.deepEqual(l.battery, {bars: 3, usb: false});
  assert.deepEqual(l.rows, [3, 7, 11, 15]); assert.deepEqual(l.songRows, [0x10, 0x11, null, 0x13]);
  assert.equal(l.sync, 'midi'); assert.equal(l.live, true); assert.equal(l.level, 100); }
{ const {link} = fake(() => [0, [...head, ...fx(17), 0xFF, ...Array(11).fill(0xFF)]]);
  const l = await link.live();
  assert.deepEqual(l.rows, [null, null, null, null], 'unknown addresses: null'); assert.equal(l.sync, null); assert.equal(l.live, null); assert.equal(l.level, null); }

/* VOLUME_SET, SEQ_SET, SONG_ROWS */
{ const song = Array.from({length: 1024}, (_, i) => i % 5 ? i & 0x7F : 0xFF);
  const {link, sent} = fake((op, b) => op === OP.SONG_ROWS ? [0, [b[0], ...Array.from({length: 64}, (_, i) => b[0] * 4 + i < 1024 ? song[b[0] * 4 + i] : 0xFF)]] : [0, []]);
  assert.equal(await link.volumeSet(64), true); assert.deepEqual(sent.at(-1), {op: OP.VOLUME_SET, body: [64]});
  await link.volumeSet(300); assert.deepEqual(sent.at(-1).body, [127], 'clamped');
  await link.volumeSet(-3); assert.deepEqual(sent.at(-1).body, [0]);
  assert.equal(await link.seqSet(true), true); assert.deepEqual(sent.at(-1), {op: OP.SEQ_SET, body: [1]});
  const rows = await link.songRows(0x20);
  assert.equal(rows.length, 16); assert.deepEqual(rows[0], [128, 129, 130, 131].map(i => i % 5 ? i & 0x7F : null));
  assert.deepEqual(rows[15], [188, 189, 190, 191].map(i => i % 5 ? i & 0x7F : null));
  assert.deepEqual(sent.at(-1), {op: OP.SONG_ROWS, body: [0x20]}); }
{ const {link} = fake(() => [1, []]);   /* 0.9.97 and older */
  assert.equal(await link.volumeSet(10), false); assert.equal(await link.seqSet(false), false); assert.equal(await link.songRows(0), null); }
/* SYNC_SET (0.9.98-dev.2): KEYBD 5, MIDI 3; 'playing' (status 2), 'no' (status 1: older firmware, unknown LSDj) */
{ let status = 0;
  const {link, sent} = fake(() => [status, []]);
  assert.equal(await link.syncSet('keybd'), 'ok'); assert.deepEqual(sent.at(-1), {op: OP.SYNC_SET, body: [5]});
  assert.equal(await link.syncSet('midi'), 'ok'); assert.deepEqual(sent.at(-1), {op: OP.SYNC_SET, body: [3]});
  status = 2; assert.equal(await link.syncSet('keybd'), 'playing');
  status = 1; assert.equal(await link.syncSet('keybd'), 'no');
  await assert.rejects(link.syncSet('lsdj'), /KEYBD or MIDI only/); }

/* IDENTIFY (0.9.98-dev.19): the FM-1's number big on its screen for seconds; older firmware: status 1 -> false */
{ const {link, sent} = fake(() => [0, []]);
  assert.equal(OP.IDENTIFY, 0x3C);
  assert.equal(await link.identify(2, 12), true);
  assert.equal(await link.identify(99, 0), true);
  assert.deepEqual(sent.map(s => [s.op & 0x3f, s.body.slice(-2)]), [[0x3C, [2, 12]], [0x3C, [99, 0]]]);
  for (const [n, s] of [[0, 5], [100, 5], [1, 61], [1, -1], [1.5, 5]]) await assert.rejects(link.identify(n, s), /IDENTIFY/);
  assert.equal(sent.length, 2, 'nothing sent for a number or time out of range'); }
{ const {link} = fake(() => [1, []]);
  assert.equal(await link.identify(1, 12), false); }

/* RESTART (0.9.98-dev.19): why the last run ended, the crash record, the reset cause; older firmware: null */
{ const w = [2, 3, 0x0200ABCD, 0x02001234, 5, 6, 0x01C10000, 812345, 0, 0x44, 0x20];
  const le = v => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24];
  const {link, sent} = fake(() => [0, [1, ...w.flatMap(le)]]);
  assert.equal(OP.RESTART, 0x3D);
  assert.deepEqual(await link.restartInfo(), {why: 'crash', crash: {count: 2, vec: 3, pc: 0x0200ABCD, rets: 0x02001234, emu: 5, dbg: 6, sp: 0x01C10000, uptimeMs: 812345, early: 0, load: null, rescue: null}, p3: 0x44, rst: 0x20, cpu1: null, cpu1Fault: null});
  assert.deepEqual(sent.map(s => [s.op & 0x3f, s.body.length <= 1]), [[0x3D, true]], 'no arguments (a tag at most)'); }
{ const {link} = fake(() => [0, [2, ...Array(44).fill(0)]]);
  assert.deepEqual(await link.restartInfo(), {why: 'watchdog', crash: null, p3: 0, rst: 0, cpu1: null, cpu1Fault: null}); }
{ const {link} = fake(() => [0, [0, ...Array(44).fill(0), 0x01, 0x01, 0x01, 0x00]]);   /* dev.21: CPU1 runs, R1 left from before?, try 1 */
  assert.deepEqual((await link.restartInfo()).cpu1, {running: true, reason: 1, tries: 1, guard: false, p33: 0}); }
{ const {link} = fake(() => [0, [0, ...Array(44).fill(0), 0x00, 0x00, 0x00, 0x01]]);
  assert.deepEqual((await link.restartInfo()).cpu1, {running: false, reason: 0, tries: 0, guard: true, p33: 0}, 'R0: the crash guard');
{ const {link} = fake(() => [0, [0, ...Array(44).fill(0), 0x01, 0x00, 0x01, 0x07 << 1]]);
  assert.equal((await link.restartInfo()).cpu1.p33, 7, 'P33 timeouts since boot'); } }
{ const {link} = fake(() => [0, [0, ...Array(44).fill(0)]]);
  assert.equal((await link.restartInfo()).why, null); }
{ const {link} = fake(() => [1, []]);
  assert.equal(await link.restartInfo(), null); }
{ const {link} = fake(() => [0, [1, 2, 3]]);
  await assert.rejects(link.restartInfo(), /Invalid restart/); }
/* (0.9.98-dev.33) CPU1's last fault: words 30-31 PC and return address, word 27 the cause bits packed; none: null */
{ const le = v => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24];
  const packed = (8 | 1) | 1 << 4 | 2 << 5 | ((0x200 | 0x10) >>> 4) << 10 | 3 << 28;   /* stack overflow + misaligned, ETM, FPU infinity; DBG bits 4, 9; 3 faults */
  const w = [...Array(26).fill(0), packed >>> 0, 0, 0, 0x0200ABCE, 0x02001230];
  const {link} = fake(() => [0, [0, ...w.flatMap(le)]]);
  const f = (await link.restartInfo()).cpu1Fault;
  assert.deepEqual(f, {pc: 0x0200ABCE, rets: 0x02001230, emu: 9 | 1 << 8 | 1 << 17, dbg: 0x210, count: 3,
    causes: ['misaligned access', 'stack overflow (stack limit)', 'ETM watchpoint', 'FPU infinity']}); }
{ const {link} = fake(() => [0, [0, ...Array(31 * 4).fill(0)]]);
  assert.equal((await link.restartInfo()).cpu1Fault, null, 'no fault: null'); }
/* (0.9.98-dev.35) HANG_DIAG: 28 words -> the hang's interrupts; status 1 (not a hang, older firmware) -> null */
{ const le = v => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24];
  const w = Array.from({length: 28}, (_, i) => 1000 + i);
  const {link} = fake(() => [0, w.flatMap(le)]);
  const x = await link.hangDiag();
  assert.deepEqual(x, {count: 1000, build: 1001, second: {sound: 1002, filled: 1003, scan: 1004}, since: {sound: 1005, filled: 1006, scan: 1007, ms: 1008},
    alnkCon2: 1009, t5Con: 1010, ipnd: [1011, 1012, 1013, 1014, 1015, 1016, 1017, 1018], ipmask: 1019, soundPcs: [1020, 1021, 1022, 1023], scanPcs: [1024, 1025, 1026, 1027]});
  const {link: l2} = fake(() => [1, []]);
  assert.equal(await l2.hangDiag(), null, 'not a hang / older firmware: null'); }
/* (0.9.98-dev.36) HANG_TRAIL: 26 words -> counters, feed times, the marks made (oldest first, ms before the record) */
{ const le = v => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24];
  const now = 240000000, tick = ms => (now - ms * 24000) >>> 0;
  const ring = Array(16).fill(0); ring[13] = (1 << 24 | (tick(20) >>> 8 & 0xFFFFFF)) >>> 0; ring[14] = (2 << 24 | (tick(10) >>> 8 & 0xFFFFFF)) >>> 0; ring[15] = (14 << 24 | (tick(1) >>> 8 & 0xFFFFFF)) >>> 0;
  const w = [3, 77, 500, 400, 90, 80, tick(6100), now, tick(6050), 3, ...ring];
  const {link} = fake(() => [0, w.flatMap(le)]);
  const x = await link.hangTrail();
  assert.equal(x.passes, 500); assert.equal(x.feedsSeen, 80); assert.equal(x.lastFeedMs, 6100); assert.equal(x.seenFeedMs, 6050);
  assert.deepEqual(x.marks.map(m => [m.at, Math.round(m.msAgo)]), [[1, 20], [2, 10], [14, 1]], 'only the 3 marks made, oldest first');
  const {link: l2} = fake(() => [1, []]); assert.equal(await l2.hangTrail(), null); }
/* (0.9.98-dev.38) after a watchdog reset: count 0xFFFFFFFF -> the PCs and the 16 marks, times before the newest */
{ const le = v => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24];
  const ring = Array.from({length: 16}, (_, i) => ((i === 15 ? 20 : 14) << 24 | (1000 + i * 2400 / 256 * 10 / 10)) >>> 0);
  const w = [0xFFFFFFFF, 77, 1, 2, 3, 4, 5, 6, 7, 8, ...ring];
  const {link} = fake(() => [0, w.flatMap(le)]);
  const x = await link.hangTrail();
  assert.ok(x.watchdog); assert.deepEqual(x.scanPcs, [1, 2, 3, 4]); assert.deepEqual(x.soundPcs, [5, 6, 7, 8]);
  assert.equal(x.marks.length, 16); assert.equal(x.marks[15].at, 20); assert.equal(x.marks[15].msAgo, 0); assert.equal(x.cpu1, null, '26 words: no CPU1 part');
  /* (0.9.98-dev.41) 30 words: the interrupts' last times against the last mark, CPU1's counts and flags */
  const last = ring[15] & 0xFFFFFF, at = ms => (last + Math.round(ms * 2400 / 256 / 10 * 10 / 10)) & 0xFFFFFF;
  const w2 = [...w, at(0.2), (last - 50) & 0xFFFFFF, 5000000, (0x80000000 | 1 << 17 | 3) >>> 0];
  const {link: l3} = fake(() => [0, w2.flatMap(le)]);
  const y = await l3.hangTrail();
  assert.equal(y.marks.length, 16);
  assert.deepEqual([y.cpu1.loops, y.cpu1.frames, y.cpu1.hold, y.cpu1.held, y.cpu1.pauseAsked, y.cpu1.paused], [5000000, 3, false, true, false, false]);
  assert.ok(y.cpu1.scanMs >= 0 && y.cpu1.scanMs < 1, `scan after the mark ${y.cpu1.scanMs}`);
  assert.ok(y.cpu1.soundMs < 0 && y.cpu1.soundMs > -1, `sound before the mark ${y.cpu1.soundMs}`);
  const {link: l4} = fake(() => [0, [...w, 0, 0, 0, 0].flatMap(le)]); assert.equal((await l4.hangTrail()).cpu1, null, 'bit 31 clear: none'); }
/* (0.9.98-dev.44) CLOCKS: 25 words -> speeds, CPU1, TIMER4, blocks, registers; clockRate from two readings */
{ const le = v => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24];
  const regs = [0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1A];
  const w = (frames, busy, t4, blocks, under) => [99, 812, 790, 50, 48, 900, 870, frames, busy, 300000, t4, 1000, blocks, under, ...regs];
  const {link} = fake(() => [0, w(1000, 2400000, 0xFFFFFF00, 500, 3).flatMap(le)]);
  const a = await link.clocks();
  assert.deepEqual([a.build, a.spin.last, a.spin.min, a.sram.min, a.flash.last, a.c1Frames, a.c1MaxTicks, a.t4, a.blocks, a.underruns], [99, 812, 790, 48, 900, 1000, 300000, 0xFFFFFF00, 500, 3]);
  assert.equal(a.regs.sysDiv, 0x11); assert.equal(a.regs.pll0, 0x16); assert.equal(a.regs.sfc, 0x1A);
  /* 60 s later, a crystal 100 ppm fast, LSDj at 99% of a Game Boy, CPU1 busy half the time, the sound at 44,118 Hz
     (dev.45: rates over the FM-1's own crystal, which its sound runs on) */
  const fs = 60 * (1 + 100e-6), dt4 = Math.round(fs * 24e6), df = Math.round(fs * GB_FPS * 0.99), b = {...a, c1Frames: 1000 + df, c1Busy: 2400000 + dt4 / 2,
    t4: (0xFFFFFF00 + dt4) >>> 0, blocks: 500 + Math.round(fs * 44117.647 / 256), underruns: 10};
  const r = clockRate(a, b, 60000);
  assert.ok(Math.abs(r.ppm - 100) < 1, `ppm ${r.ppm}`); assert.ok(Math.abs(r.gbPct - 99) < 0.05, `gb ${r.gbPct}`);
  assert.ok(Math.abs(r.busyPct - 50) < 0.01); assert.ok(Math.abs(r.rateHz - 44117.6) < 5); assert.equal(r.underruns, 7);
  /* (dev.45) a reading the link held up: the rates still right, ppm not compared */
  const late = clockRate(a, b, 60900); assert.ok(Math.abs(late.gbPct - 99) < 0.05 && Math.abs(late.rateHz - 44117.6) < 5);
  const slow = clockRate({...a, rtt: 400}, b, 60900); assert.equal(slow.ppm, null, 'a slow answer: no ppm'); assert.ok(Math.abs(slow.gbPct - 99) < 0.05);
  assert.equal(a.cpu, null, '25 words: no dev.45 fields');
  assert.equal(clockRate(a, b, 200000), null, 'TIMER4 wraps in 179 s'); assert.equal(clockRate(a, {...b, blocks: 1}, 60000), null, 'restarted');
  const {link: l2} = fake(() => [1, []]); assert.equal(await l2.clocks(), null, 'older firmware');
  /* (dev.45) 32 words: the teal's 320 MHz (main PLL tap, CLK_CON2 2; RAM loop 922), catching up, the screen fitted */
  const w33 = [...w(1000, 2400000, 5, 500, 3)]; w33[2] = 922; w33[18] = 2;
  w33.push(320000, 160000, 2000, 1470, 30720, 8 | 6 << 8 | 2 << 16, 24000);
  const {link: l3} = fake(() => [0, w33.flatMap(le)]); const c = await l3.clocks();
  assert.deepEqual([c.cpu.sysKhz, c.cpu.hsbKhz, c.cpu.src, Math.round(c.cpu.loopMhz)], [320000, 160000, 2, 320]);
  assert.deepEqual(c.catchUp, {dry: 2000, repaid: 1470, forgiven: 30720});
  assert.deepEqual([c.pic.every, c.pic.user, c.pic.adapt, c.pic.drawnTicks], [8, 6, 2, 24000]); }
/* (0.9.98-dev.42) CPU1_FAULT: 31 words -> registers, sp, the words at sp from both reads, misread when they differ */
{ const le = v => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24];
  const r = Array.from({length: 16}, (_, i) => 0x01C00000 + i);
  const w = [77, 1, 1, 0x01C035DA, 0x01C034C0, 1, ...r, 0x01C73000, 0x01C73100, 0x01C73200, 0x01C130A2, 2, 3, 0x01C130A0, 2, 3];
  const {link} = fake(() => [0, w.flatMap(le)]);
  const x = await link.cpu1FaultFull();
  assert.deepEqual([x.build, x.count, x.core, x.pc, x.rets, x.emu], [77, 1, 1, 0x01C035DA, 0x01C034C0, 1]);
  assert.deepEqual(x.r, r); assert.deepEqual([x.usp, x.ssp, x.sp], [0x01C73000, 0x01C73100, 0x01C73200]);
  assert.deepEqual(x.atSp, [0x01C130A2, 2, 3]); assert.deepEqual(x.atSpCpu0, [0x01C130A0, 2, 3]); assert.equal(x.misread, true);
  const {link: l2} = fake(() => [0, [...w.slice(0, 28), 0x01C130A2, 2, 3].flatMap(le)]); assert.equal((await l2.cpu1FaultFull()).misread, false);
  const {link: l3} = fake(() => [1, []]); assert.equal(await l3.cpu1FaultFull(), null, 'none / older firmware'); }
/* (0.9.98-dev.39) AUDIO_GAPS: 16 words -> counts, the longest and latest gaps (ms, PC, mark, the one before, s ago) */
{ const le = v => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24];
  const w = [10000, 2, 5, 1, 72000, 24 * 23500, 0x0200ABCD, (20 << 24 | 5) >>> 0, 24 * 3000, 4000, 24 * 12000, 0x02001234, 0, 24 * 2000, 9000, 10000];
  const {link} = fake(() => [0, w.flatMap(le)]);
  const x = await link.audioGaps();
  assert.deepEqual([x.blocks, x.gaps, x.lost, x.underruns, x.isrMaxUs], [10000, 2, 5, 1, 3000]);
  assert.deepEqual(x.longest, {ms: 23.5, pc: 0x0200ABCD, mark: 20, beforeUs: 3000, agoS: 6});
  assert.deepEqual(x.latest, {ms: 12, pc: 0x02001234, mark: 0, beforeUs: 2000, agoS: 1});
  const {link: l2} = fake(() => [0, Array(16).fill(0).flatMap(le)]); const y = await l2.audioGaps(); assert.equal(y.longest, null); assert.equal(y.latest, null);
  const {link: l3} = fake(() => [1, []]); assert.equal(await l3.audioGaps(), null, 'older firmware'); }
/* (0.9.98-dev.46) USB_AUDIO: 24 words -> the USB sound's state, counts, the ring's fill and the rate converter */
{ const le = v => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24];
  const w = [0xABCD1234, 1 | 2 | 4 | 8 | 16, 3, 60000, 2646000, 2, 1, 7, 4, 30, 12, 71, 190, 128, 500000, 499870,
    Math.round(UA_NOMINAL * (1 + 150e-6)), -12345 >>> 0, -3 * 256 >>> 0, 20000, 120000, 0x12345678, 0, 0];
  const {link, sent} = fake(() => [0, w.flatMap(le)]);
  const x = await link.usbAudio();
  assert.equal(OP.USB_AUDIO, 0x0C); assert.deepEqual(sent[0], {op: 0x0C, body: []});
  assert.deepEqual([x.build, x.open, x.primed, x.flowing, x.feeding, x.configured, x.pattern], [0xABCD1234, true, true, true, true, true, false]);
  assert.deepEqual([x.starts, x.packets, x.frames, x.empty, x.full, x.missed, x.stalls, x.longer, x.shorter], [3, 60000, 2646000, 2, 1, 7, 4, 30, 12]);
  assert.deepEqual([x.fillLo, x.fillHi, x.fill, x.written, x.read], [71, 190, 128, 500000, 499870]);
  assert.ok(Math.abs(x.ppm - 150) < 0.01, `${x.ppm} ppm`); assert.equal(x.integ, -12345); assert.equal(x.err, -3);
  assert.deepEqual([x.blocks, x.fm1Ms, x.t4, x.patFrames, x.patLeft], [20000, 120000, 0x12345678, 0, 0]);
  const w2 = w.slice(); w2[1] = 16 | 32; w2[11] = 0xFFFFFFFF; w2[12] = 0; w2[22] = 44100; w2[23] = 1500;
  const {link: l2} = fake(() => [0, w2.flatMap(le)]); const y = await l2.usbAudio();
  assert.deepEqual([y.open, y.flowing, y.configured, y.pattern, y.fillLo, y.fillHi, y.patFrames, y.patLeft], [false, false, true, true, null, 0, 44100, 1500]);
  const {link: l3} = fake(() => [1, []]); assert.equal(await l3.usbAudio(), null, 'older firmware, or no USB audio');
  const {link: l4} = fake(() => [0, w.slice(0, 23).flatMap(le)]); await assert.rejects(l4.usbAudio(), /Invalid USB sound/); }
/* (0.9.98-dev.33) a hang's rescue gate: CPU1 running but parked by a save, CPU0 on one PC; the last stall's PC in 25 bits */
{ const le = v => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24];
  const w = Array(31).fill(0); w[1] = 254; w[0] = 1;
  w[25] = 1 << 7; w[27] = (0x0053FC | (1 | 2 | 2 << 4) << 25) >>> 0; w[28] = 2 | 4095 << 20;
  const {link} = fake(() => [0, [3, ...w.flatMap(le)]]);
  const x = (await link.restartInfo()).crash.rescue;
  assert.deepEqual(x.gate, {stuck: true, cpu1: true, parked: true, held: false, waiting: false, parkedBy: 'a flash write (a save)'});
  assert.equal(x.lastPc, 0x020053FC, 'the last stall at its full address');
  w[27] = 0; const {link: l2} = fake(() => [0, [3, ...w.flatMap(le)]]);
  assert.equal((await l2.restartInfo()).crash.rescue.lastPc, 0, 'no stall: 0'); }

/* resetCause: the reset cause in words (stability, 2026-11-21: FM-1s restarted on their own, back with CPU1 off) */
/* LAST_RESTART (0.9.98-dev.22): the kept record; none kept or older firmware: null */
{ const le = v => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24];
  const w = [0x52030507, 0x0200ABCD, 0x103, 637000, 0xFE | 0x04 << 8 | 116 << 16, 3323746907];
  const {link, sent} = fake(() => [0, w.flatMap(le)]);
  assert.equal(OP.LAST_RESTART, 0x3F);
  assert.deepEqual(await link.lastRestart(), {kind: 'hang', count: 7, p33: 5, pc: 0x0200ABCD, rets: 0x103, uptimeMs: 637000, vec: 254, p3: 4, passes: 116, build: 3323746907, load: null});
  assert.deepEqual(sent.map(s => s.op & 0x3f), [0x3F]); }
/* (0.9.98-dev.23, a hang: 0x53, its load in words 2 and 3, the uptime in seconds) */
{ const le = v => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24];
  const w = [0x53030001, 0x0200EFFA, (0x100 | 0x34) | 998 << 12 | 40 << 22 | 1 << 29, 848 | 0 << 18 | 9 << 24, 0xFE | 0x40 << 8, 932226441];
  const {link} = fake(() => [0, w.flatMap(le)]);
  assert.deepEqual(await link.lastRestart(), {kind: 'hang', count: 1, p33: 0, pc: 0x0200EFFA, rets: 0x134, uptimeMs: 848000, vec: 254, p3: 0x40, passes: 0, build: 932226441,
    load: {share: 99.8, ring: 40, rxPend: true, overflow: false, moves: 0, scanUs: 180, audUs: null, irqs: null, sx: null}}); }
/* (0.9.98-dev.57, a watchdog reset: 0x57, the scan's and the sound's last PCs, the last mark and the two before it) */
{ const le = v => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24];
  const w = [0x57020000, 0x0201A0B0, 0x01C00F10, 0x14123456, 0x04 << 8 | 0x07 << 16 | 0x13 << 24, 3323746907];
  const {link} = fake(() => [0, w.flatMap(le)]);
  assert.deepEqual(await link.lastRestart(), {kind: 'watchdog', count: 0, p33: 0, pc: 0, rets: 0, uptimeMs: null, vec: 0, p3: 4, passes: 0, build: 3323746907, load: null,
    where: {scanPc: 0x0201A0B0, soundPc: 0x01C00F10, mark: 0x14, markAt: 0x123456, before: [0x13, 0x07]}}); }
{ const {link} = fake(() => [1, []]); assert.equal(await link.lastRestart(), null, 'none kept / older firmware'); }
{ const {link} = fake(() => [0, [1, 2, 3]]); await assert.rejects(link.lastRestart(), /Invalid kept restart/); }
assert.equal(resetCause(null), null);
assert.equal(resetCause({why: null, p3: 0x01, rst: 0}).kind, 'on');
assert.equal(resetCause({why: null, p3: 0x02, rst: 0}).kind, 'power', 'VDDIO low');
assert.equal(resetCause({why: null, p3: 0x21, rst: 0}).kind, 'power', '1.2 V low with power-on');
assert.equal(resetCause({why: null, p3: 0x40, rst: 0}).kind, 'restart');
assert.equal(resetCause({why: null, p3: 0x00, rst: 0x20}).kind, 'planned');
assert.equal(resetCause({why: null, p3: 0x10, rst: 0}).kind, 'button');
assert.equal(resetCause({why: 'crash', p3: 0x40, rst: 0}).kind, 'crash');
assert.equal(resetCause({why: 'watchdog', p3: 0x04, rst: 0}).kind, 'watchdog');
assert.equal(resetCause({why: 'watchdog', p3: 0x04, rst: 0x20}).kind, 'planned', 'an install after a watchdog restart: the core reset is the latest');
assert.equal(resetCause({why: null, p3: 0, rst: 0}).kind, 'unknown');
assert.equal(resetCause({why: 'hang', p3: 0x40, rst: 0}).kind, 'hang', '0.9.98-dev.20: the hang recorder');
{ const {link} = fake(() => [0, [3, ...Array(44).fill(0)]]);
  assert.equal((await link.restartInfo()).why, 'hang'); }
/* (0.9.98-dev.23: 17 words; a hang's (vector 254) load figures from psr and the ETM words; a crash's: none) */
{ const le = v => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24];
  const w = [1, 254, 0x0200EFFA, 0, 0, 0, 0x469D8402, 848000, 0, 0x40, 0, 0, 995, 2400 | 4800 << 16, 60 | 1 << 8 | 1 << 10 | 3 << 16, 0, 10500];
  const {link} = fake(() => [0, [3, ...w.flatMap(le)]]);
  assert.deepEqual((await link.restartInfo()).crash.load, {share: 99.5, scanUs: 100, audUs: 200, ring: 60, rxPend: true, overflow: false, usb: true, sx: 3, moves: 0, irqs: 10500, history: null});
  /* (0.9.98-dev.24: 25 words, the hang's last 8 seconds of speed test; seconds not yet timed (bit 31 clear) left out) */
  const sp = (50 | 46 << 7 | 31 << 13 | 21 << 19 | 41 << 25 | 1 << 31) >>> 0;
  const want = {share: 50, audUs: 2560, spinUs: 8, sramUs: 1.3, flashUs: 42.7};
  const f3 = fake(() => [0, [3, ...[...w, 0, 0, 0, sp, sp, sp, sp, sp].flatMap(le)]]);
  assert.deepEqual((await f3.link.restartInfo()).crash.load.history, Array(5).fill(want));
  { const f4 = fake(() => [0, [...head, ...fx(17), 0x03, ...Array(19).fill(0xFF), ...le(sp)]]);
    assert.deepEqual((await f4.link.live()).speed, want, 'LIVE (dev.24): the newest second of the speed test');
    const f5 = fake(() => [0, [...head, ...fx(17), 0x03, ...Array(19).fill(0xFF), 0, 0, 0, 0]]);
    assert.equal((await f5.link.live()).speed, null, 'none yet');
    const f6 = fake(() => [0, [...head, ...fx(17), 0x03, ...Array(19).fill(0xFF)]]);
    assert.equal((await f6.link.live()).speed, null, 'older firmware');
    assert.equal((await f4.link.live()).rescue, null, 'dev.24/25: no stall rescue');
    /* (0.9.98-dev.26: the stall rescue's counts, the last one's PC and ms after the speed test) */
    const f7 = fake(() => [0, [...head, ...fx(17), 0x03, ...Array(19).fill(0xFF), ...le(sp), ...le((7 | 3 << 10 | 2 << 20 | 1 << 26) >>> 0), ...le(0x0200B7A4), 31, 0]]);
    assert.deepEqual((await f7.link.live()).rescue, {hold: 7, touch: 3, self: 2, fail: 1, total: 13, pc: 0x0200B7A4, ms: 31}, 'LIVE (dev.26): the stall rescue');
    assert.deepEqual((await f7.link.live()).speed, want, 'LIVE (dev.26): the speed test still read');
    assert.equal((await f7.link.live()).stop, null, 'dev.26/27: no stop reason');
    /* (0.9.98-dev.28: why LSDj last stopped, ms since, the clock at the stop and its longest gap) */
    const tail = [...le(sp), ...le((7 | 3 << 10 | 2 << 20 | 1 << 26) >>> 0), ...le(0x0200B7A4), 31, 0];
    const f8 = fake(() => [0, [...head, ...fx(17), 0x03, ...Array(19).fill(0xFF), ...tail, 1, ...le(850), 0xB8, 0x0B, 0xD2, 0x04]]);
    assert.deepEqual((await f8.link.live()).stop, {why: 'quiet', agoMs: 850, gapMs: 3000, gapMaxMs: 1234}, 'LIVE (dev.28): a quiet clock');
    const f9 = fake(() => [0, [...head, ...fx(17), 0x03, ...Array(19).fill(0xFF), ...tail, 4, ...le(20), 0xFF, 0xFF, 0xFF, 0xFF]]);
    assert.deepEqual((await f9.link.live()).stop, {why: 'lsdj', agoMs: 20, gapMs: null, gapMaxMs: null}, 'LSDj itself, no clock');
    const f10 = fake(() => [0, [...head, ...fx(17), 0x03, ...Array(19).fill(0xFF), ...tail, 0, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]]);
    assert.equal((await f10.link.live()).stop, null, 'not stopped since power on');
    assert.equal((await f8.link.live()).rescue.total, 13, 'the rescue still read');
    /* (0.9.98-dev.29: CPU1 kept running: started again 2, restarted 1, the last a stall, CPU1's last branch, 18 s ago) */
    assert.equal((await f8.link.live()).cpu1, null, 'dev.28: no CPU1 record');
    const stop8 = [1, ...le(850), 0xB8, 0x0B, 0xD2, 0x04];
    const f11 = fake(() => [0, [...head, ...fx(17), 0x03, ...Array(19).fill(0xFF), ...tail, ...stop8, ...le((2 | 1 << 8 | 1 << 16) >>> 0), ...le(0x0200C0DE), 18, 0]]);
    assert.deepEqual((await f11.link.live()).cpu1, {relaunched: 2, reboots: 1, why: 'stalled', silent: false, before: false, pc: 0x0200C0DE, agoS: 18, cacheFreed: 0, retry: false}, 'LIVE (dev.29): CPU1 started again');
    assert.deepEqual((await f11.link.live()).stop, {why: 'quiet', agoMs: 850, gapMs: 3000, gapMaxMs: 1234}, 'the stop reason still read');
    const f12 = fake(() => [0, [...head, ...fx(17), 0x03, ...Array(19).fill(0xFF), ...tail, ...stop8, ...le((3 << 16 | 1 << 19 | 1 << 20 | 1 << 8) >>> 0), ...le(0), 0xFF, 0xFF]]);
    assert.deepEqual((await f12.link.live()).cpu1, {relaunched: 0, reboots: 1, why: 'no-start', silent: true, before: true, pc: 0, agoS: null, cacheFreed: 0, retry: false}, 'silent: CPU1 never started again');
    const f12r = fake(() => [0, [...head, ...fx(17), 0x03, ...Array(19).fill(0xFF), ...tail, ...stop8, ...le((6 << 16 | 1 << 19 | 1 << 8 | 1 << 30) >>> 0), ...le(0), 0xFF, 0xFF]]);
    assert.equal((await f12r.link.live()).cpu1.retry, true, 'silent, CPU1 tried again a minute in (dev.33)');
    const f13 = fake(() => [0, [...head, ...fx(17), 0x03, ...Array(19).fill(0xFF), ...tail, ...stop8, 0, 0, 0, 0, 0, 0, 0, 0, 0xFF, 0xFF]]);
    assert.deepEqual((await f13.link.live()).cpu1, {relaunched: 0, reboots: 0, why: null, silent: false, before: false, pc: 0, agoS: null, cacheFreed: 0, retry: false}, 'none since power-on'); }
  w[1] = 3; const f2 = fake(() => [0, [1, ...w.flatMap(le)]]);
  assert.equal((await f2.link.restartInfo()).crash.load, null, 'a crash: psr and the ETM trace are its own'); }
assert.match(resetCause({why: null, p3: 0x02, rst: 0x1}).text, /brown-out.*VDDIO low \(P3_RST_SRC 0x02, RST_SRC 0x1\)/);
assert.match(resetCause({why: null, p3: 0x02, rst: 0x20}).text, /planned restart.*VDDIO low, core reset/, 'a dip long ago, then an install');

console.log('PASS link DJ: LIVE at every length (11 / 17 words, battery, 0.9.98 rows, song rows, SYNC, SEQ, volume), VOLUME_SET, SEQ_SET, SONG_ROWS, SYNC_SET (ok, playing, no), IDENTIFY, RESTART and its reset cause, older firmware');
