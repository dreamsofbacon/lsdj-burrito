// SPDX-License-Identifier: GPL-3.0-only
// The DJ crate's set lists (lsdj/setlist.js): named sets, songs added, moved, noted, ticked off, up next, the deck
// "Load next" picks, songs matched again after the card changed, a set out as a file and back in another browser.
import assert from 'node:assert/strict';
import {loadSets, saveSets, currentSet, newSet, chooseSet, renameSet, removeSet, addEntry, removeEntry, moveEntry,
  setNote, setPlayed, resetPlayed, upNext, markLoaded, resolve, pickDeck, exportSet, importSet, setFileName, freeName,
  addPlaceholder, editPlaceholder, deviceNames, nextFromCrate, setText} from '../lsdj/setlist.js';

const items = [{id: 'c1', name: 'Friday'}, {id: 'c2', name: 'Chip Jams'}];
const songs = {c1: [{slot: 0, name: 'INTRO'}, {slot: 1, name: 'BANGER'}], c2: [{slot: 0, name: 'OUTRO'}, {slot: 3, name: 'BANGER'}]};
const songsOf = i => songs[i.id];

/* nothing stored, or junk: no sets */
assert.deepEqual(loadSets(''), {sets: [], current: null});
assert.deepEqual(loadSets('not json'), {sets: [], current: null});
assert.deepEqual(loadSets('{"sets": 5}'), {sets: [], current: null});

/* a song added with no set: a set is made for it */
let s = addEntry(loadSets(''), {card: 'c1', cardName: 'Friday', slot: 0, song: 'INTRO'});
assert.equal(s.sets.length, 1); assert.equal(currentSet(s).name, 'Set'); assert.equal(currentSet(s).entries[0].song, 'INTRO');
s = addEntry(s, {card: 'c1', cardName: 'Friday', slot: 1, song: 'BANGER'});
s = addEntry(s, {card: 'c2', cardName: 'Chip Jams', slot: 0, song: 'OUTRO'});
const [a, b, c] = currentSet(s).entries;

/* order: moved, past the ends clamped */
s = moveEntry(s, c.id, 0); assert.deepEqual(currentSet(s).entries.map(e => e.song), ['OUTRO', 'INTRO', 'BANGER']);
s = moveEntry(s, c.id, 99); assert.deepEqual(currentSet(s).entries.map(e => e.song), ['INTRO', 'BANGER', 'OUTRO']);
s = moveEntry(s, 'nope', 0); assert.deepEqual(currentSet(s).entries.map(e => e.song), ['INTRO', 'BANGER', 'OUTRO']);

/* a note; kept and read back */
s = setNote(s, b.id, 'echo throw into the next');
const back = loadSets(saveSets(s));
assert.deepEqual(back, s);

/* up next: the first not played; ticked by hand or by a load from the crate */
assert.equal(upNext(currentSet(s)).id, a.id);
s = setPlayed(s, a.id, true); assert.equal(upNext(currentSet(s)).id, b.id);
s = markLoaded(s, 'c2', 0); assert.ok(currentSet(s).entries.find(e => e.id === c.id).played, 'a later song loaded is ticked');
assert.equal(upNext(currentSet(s)).id, b.id);
assert.equal(markLoaded(s, 'c1', null), s, 'a whole card loaded: nothing ticked');
assert.equal(markLoaded(s, 'c9', 0), s, 'not in the set: nothing ticked');
s = markLoaded(s, 'c1', 1); assert.equal(upNext(currentSet(s)), null, 'all played');
s = resetPlayed(s); assert.equal(upNext(currentSet(s)).id, a.id);
/* the same song twice: the one up next is ticked first */
let t = addEntry(s, {card: 'c1', cardName: 'Friday', slot: 0, song: 'INTRO'});
t = setPlayed(t, a.id, true); t = setPlayed(t, b.id, true); t = setPlayed(t, c.id, true);
const dup = currentSet(t).entries[3]; t = markLoaded(t, 'c1', 0);
assert.ok(currentSet(t).entries.find(e => e.id === dup.id).played);

/* named sets: a second one, names kept apart, chosen, renamed, removed */
s = newSet(s, 'Set'); assert.equal(currentSet(s).name, 'Set 2'); assert.equal(currentSet(s).entries.length, 0);
assert.equal(freeName(s, 'set'), 'set 3');
s = renameSet(s, '  Friday stream  '); assert.equal(currentSet(s).name, 'Friday stream');
s = renameSet(s, '   '); assert.equal(currentSet(s).name, 'Friday stream', 'an empty name keeps the old one');
const first = s.sets[0].id;
s = chooseSet(s, first); assert.equal(currentSet(s).entries.length, 3);
assert.equal(chooseSet(s, 'nope'), s);
s = chooseSet(s, s.sets[1].id); s = removeSet(s); assert.equal(s.current, first); assert.equal(s.sets.length, 1);
let gone = removeSet(s); assert.deepEqual(gone, {sets: [], current: null});
s = removeEntry(s, a.id); assert.deepEqual(currentSet(s).entries.map(e => e.song), ['BANGER', 'OUTRO']);

/* the crate changed: the song found by its place, else by its name; the card gone */
const e1 = {card: 'c1', slot: 1, song: 'BANGER'};
assert.deepEqual(resolve(e1, items, songsOf), {item: items[0], slot: 1, name: 'BANGER'});
assert.deepEqual(resolve({card: 'c2', slot: 0, song: 'BANGER'}, items, songsOf), {item: items[1], slot: 3, name: 'BANGER'}, 'moved in the .sav: by name');
assert.deepEqual(resolve({card: 'c1', slot: 1, song: 'GONE'}, items, songsOf), {missing: 'song'});
assert.deepEqual(resolve({card: 'c9', slot: 1, song: 'X'}, items, songsOf), {missing: 'card'});
assert.deepEqual(resolve({card: null, slot: null, song: 'X'}, items, songsOf), {missing: 'card'});

/* Load next: a deck not playing, not the one just loaded if the other is free too; none free: null */
const decks = [{i: 0, kind: 'fm1', key: 'k0'}, {i: 1, kind: 'fm1', key: 'k1'}, {i: 2, kind: 'midi', key: 'k2'}];
assert.equal(pickDeck(decks, i => i === 0).i, 1);
assert.equal(pickDeck(decks, () => false, 0).i, 1);
assert.equal(pickDeck(decks, () => false, null).i, 0);
assert.equal(pickDeck(decks, i => i === 1, 0).i, 0, 'the only free one, even if it loaded last');
assert.equal(pickDeck(decks, () => true), null);
assert.equal(pickDeck([{i: 0, kind: 'fm1', key: null}], () => false), null, 'no FM-1 chosen for it');

/* out as a file and into another browser: matched by names; a song not there kept, not in this crate */
s = setNote(s, currentSet(s).entries[1].id, 'last one');
const file = exportSet(currentSet(s), items);
const read = JSON.parse(file);
assert.equal(read.type, 'burrito-set'); assert.deepEqual(read.songs, [{card: 'Friday', song: 'BANGER', note: 'echo throw into the next'}, {card: 'Chip Jams', song: 'OUTRO', note: 'last one'}]);
const other = [{id: 'x1', name: 'chip jams'}, {id: 'x2', name: 'Friday'}];
const otherSongs = {x1: [{slot: 5, name: 'OUTRO'}], x2: [{slot: 0, name: 'INTRO'}]};
let o = importSet(loadSets(''), file, other, i => otherSongs[i.id]);
const oe = currentSet(o).entries;
assert.equal(currentSet(o).name, 'Set');
assert.deepEqual([oe[0].card, oe[0].cardName, oe[0].song], [null, 'Friday', 'BANGER'], 'not in this crate: kept by name');
assert.deepEqual([oe[1].card, oe[1].slot, oe[1].note], ['x1', 5, 'last one']);
o = importSet(o, file, other, i => otherSongs[i.id]); assert.equal(currentSet(o).name, 'Set 2', 'imported twice: its own name');
assert.throws(() => importSet(o, '{"type":"other"}', other, i => otherSongs[i.id]), /not a set list/);
assert.throws(() => importSet(o, 'zzz', other, i => otherSongs[i.id]), /not a set list/);
assert.throws(() => importSet(o, '{"type":"burrito-set","version":2,"songs":[]}', other, i => otherSongs[i.id]), /newer/);
assert.equal(setFileName({name: 'Fri/day: set?'}), 'Fri_day_ set_.burrito-set.json');

assert.equal(setFileName({name: 'Fri'}, '.txt'), 'Fri.txt');

/* placeholders: a song on another device holds its place; ticked by hand; Load next passes over it */
let p = addPlaceholder(loadSets(''), {device: '  Laptop ', song: 'Ableton jam'});
assert.equal(currentSet(p).name, 'Set', 'no set yet: one made');
assert.equal(addPlaceholder(p, {device: ' ', song: 'x'}), p, 'no device: nothing added');
p = addEntry(p, {card: 'c1', cardName: 'Friday', slot: 1, song: 'BANGER'});
p = addPlaceholder(p, {device: 'Other FM-1', song: ''});
p = addPlaceholder(p, {device: 'laptop', song: 'Outro pad', note: 'fade'});
let pe = currentSet(p).entries;
assert.deepEqual(pe.map(e => [e.device, e.song, e.card]), [['Laptop', 'Ableton jam', null], [null, 'BANGER', 'c1'], ['Other FM-1', 'Song', null], ['laptop', 'Outro pad', null]]);
assert.deepEqual(resolve(pe[0], items, songsOf), {placeholder: true, device: 'Laptop', name: 'Ableton jam'});
assert.equal(upNext(currentSet(p)).id, pe[0].id, 'a placeholder can be up next');
assert.equal(nextFromCrate(currentSet(p)).id, pe[1].id, 'Load next: the first crate song after it');
assert.equal(markLoaded(p, 'c1', 1) !== p, true, 'loading the crate song ticks it even with a placeholder up next');
assert.equal(upNext(currentSet(markLoaded(p, 'c1', 1))).id, pe[0].id, 'the placeholder stays up next until ticked');
assert.equal(upNext(currentSet(setPlayed(p, pe[0].id, true))).id, pe[1].id);
assert.deepEqual(deviceNames(p), ['Laptop', 'Other FM-1'], 'devices named, most used first, case folded');
p = editPlaceholder(p, pe[2].id, {device: 'TR-8', song: 'Beat break'});
p = editPlaceholder(p, pe[2].id, {device: '  '});
assert.deepEqual([currentSet(p).entries[2].device, currentSet(p).entries[2].song], ['TR-8', 'Beat break'], 'edited; an empty device keeps the old');
assert.equal(editPlaceholder(p, pe[1].id, {device: 'x'}).sets[0].entries[1].device, null, 'a crate song is not made a placeholder');
assert.deepEqual(loadSets(saveSets(p)), p, 'kept and read back');

/* out as a file with placeholders, and back */
const pf = JSON.parse(exportSet(currentSet(p), items));
assert.deepEqual(pf.songs[0], {device: 'Laptop', song: 'Ableton jam', note: ''});
assert.deepEqual(pf.songs[1], {card: 'Friday', song: 'BANGER', note: ''});
const pi = currentSet(importSet(loadSets(''), JSON.stringify(pf), items, songsOf)).entries;
assert.deepEqual(pi.map(e => [e.device, e.song, e.card, e.slot, e.note]),
  [['Laptop', 'Ableton jam', null, null, ''], [null, 'BANGER', 'c1', 1, ''], ['TR-8', 'Beat break', null, null, ''], ['laptop', 'Outro pad', null, null, 'fade']]);

/* as text: numbered, ticked when played, the card or the device, notes under */
p = renameSet(setPlayed(p, pe[0].id, true), 'Friday night');
const txt = setText(currentSet(p), items);
assert.equal(txt, [
  'Friday night', '============', '',
  '1. [x] Ableton jam  (on Laptop)',
  '2. [ ] BANGER  (Friday)',
  '3. [ ] Beat break  (on TR-8)',
  '4. [ ] Outro pad  (on laptop)',
  '       fade',
  '', '4 songs, 3 on other devices', ''].join('\r\n'));
assert.equal(setText({name: 'S', entries: []}, items), 'S\r\n===\r\n\r\n\r\n0 songs\r\n');

console.log('PASS set lists: named sets, songs added / moved / noted / ticked, up next, Load next deck, matched again, out as a file and back, as text, placeholders for songs on other devices');
