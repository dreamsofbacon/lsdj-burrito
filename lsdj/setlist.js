// SPDX-License-Identifier: GPL-3.0-only
// The DJ crate's set lists (crate-ui.js, its Set view): named lists of songs from the crate's cards, in the order they
// are to be played, each with a note and whether it has been played. Kept in this browser (localStorage, SETS_KEY);
// a set can go out as a file (exportSet) and come back in another browser (importSet), its songs matched by the
// card's and the song's names, as card ids are this browser's own. A set can also go out as plain text (setText).
// A placeholder holds a song's place for something played on another device (a laptop, another FM-1, …): it has
// that device's name instead of a card, and is ticked by hand. No page here: Node tests use it (tests/setlist.mjs).

export const SETS_KEY = 'dj-sets';
export const SET_TYPE = 'burrito-set';
export const SET_EXT = '.burrito-set.json';

const id = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const str = (v, max = 200) => typeof v === 'string' ? v.slice(0, max) : '';
const same = (a, b) => str(a).trim().toLowerCase() === str(b).trim().toLowerCase();

/* an entry: {id, card (a crate card's id, or null: not in this crate), cardName, slot (the song's place in the card's
   .sav, or null), song (its name), note, played, device (a placeholder: the other device's name; null: a crate song)} */
export const PLACE_SONG = 60, PLACE_DEVICE = 40;
function cleanEntry(e) {
  if (!e || typeof e !== 'object') return null;
  const device = str(e.device, PLACE_DEVICE).trim() || null;
  if (device) return {id: str(e.id, 40) || id(), card: null, cardName: '', slot: null, song: str(e.song, PLACE_SONG).trim() || 'Song',
    note: str(e.note), played: !!e.played, device};
  return {id: str(e.id, 40) || id(), card: typeof e.card === 'string' ? e.card : null, cardName: str(e.cardName, 60),
    slot: Number.isInteger(e.slot) && e.slot >= 0 && e.slot < 32 ? e.slot : null, song: str(e.song, 20), note: str(e.note), played: !!e.played, device: null};
}
function cleanSet(s) {
  if (!s || typeof s !== 'object') return null;
  return {id: str(s.id, 40) || id(), name: str(s.name, 60) || 'Set', entries: (Array.isArray(s.entries) ? s.entries : []).map(cleanEntry).filter(Boolean)};
}

/* the stored text -> {sets, current (a set's id or null)}; anything unreadable: no sets */
export function loadSets(text) {
  let raw; try { raw = JSON.parse(text || '{}'); } catch { raw = {}; }
  const sets = (Array.isArray(raw?.sets) ? raw.sets : []).map(cleanSet).filter(Boolean);
  const current = sets.some(s => s.id === raw?.current) ? raw.current : sets[0]?.id ?? null;
  return {sets, current};
}
export const saveSets = state => JSON.stringify({sets: state.sets, current: state.current});
export const currentSet = state => state.sets.find(s => s.id === state.current) || null;

/* each change: a new state (the old one is left as it was) */
const withSet = (state, f) => {
  const cur = currentSet(state);
  return cur ? {...state, sets: state.sets.map(s => s === cur ? f(s) : s)} : state;
};
const withEntry = (state, eid, f) => withSet(state, s => ({...s, entries: s.entries.map(e => e.id === eid ? f(e) : e)}));

/* a name no other set has: "Set", "Set 2", … */
export function freeName(state, base = 'Set') {
  base = str(base, 56).trim() || 'Set';
  if (!state.sets.some(s => same(s.name, base))) return base;
  for (let n = 2; ; n++) if (!state.sets.some(s => same(s.name, `${base} ${n}`))) return `${base} ${n}`;
}
export function newSet(state, name) {
  const s = {id: id(), name: freeName(state, name), entries: []};
  return {sets: [...state.sets, s], current: s.id};
}
export const chooseSet = (state, sid) => state.sets.some(s => s.id === sid) ? {...state, current: sid} : state;
export const renameSet = (state, name) => withSet(state, s => ({...s, name: str(name, 60).trim() || s.name}));
/* the current set taken away: the one after it (or before) becomes current */
export function removeSet(state) {
  const at = state.sets.findIndex(s => s.id === state.current);
  if (at < 0) return state;
  const sets = state.sets.filter((_, i) => i !== at);
  return {sets, current: sets[Math.min(at, sets.length - 1)]?.id ?? null};
}

/* a song added at the end of the current set (none yet: a set is made for it) */
export function addEntry(state, {card, cardName = '', slot = null, song = ''}) {
  if (!currentSet(state)) state = newSet(state);
  const e = cleanEntry({card, cardName, slot, song});
  return withSet(state, s => ({...s, entries: [...s.entries, e]}));
}
/* a placeholder for a song played on another device, at the end of the current set (none yet: a set is made) */
export function addPlaceholder(state, {device, song = '', note = ''}) {
  if (!str(device).trim()) return state;
  if (!currentSet(state)) state = newSet(state);
  const e = cleanEntry({device, song, note});
  return withSet(state, s => ({...s, entries: [...s.entries, e]}));
}
/* a placeholder's device or song name changed (a crate song is left as it is; an empty device name keeps the old) */
export const editPlaceholder = (state, eid, {device, song}) => withEntry(state, eid, e => !e.device ? e
  : cleanEntry({...e, device: str(device ?? e.device, PLACE_DEVICE).trim() || e.device, song: song ?? e.song}));
/* the devices named in this browser's placeholders, for suggestions (most used first) */
export function deviceNames(state) {
  const n = new Map();
  for (const s of state.sets) for (const e of s.entries) if (e.device) {
    const k = e.device.toLowerCase(), v = n.get(k); n.set(k, {name: v?.name ?? e.device, n: (v?.n ?? 0) + 1});
  }
  return [...n.values()].sort((a, b) => b.n - a.n).map(v => v.name);
}
export const removeEntry = (state, eid) => withSet(state, s => ({...s, entries: s.entries.filter(e => e.id !== eid)}));
/* an entry moved to place `to` (0 = first; past the end: last) */
export function moveEntry(state, eid, to) {
  return withSet(state, s => {
    const from = s.entries.findIndex(e => e.id === eid);
    if (from < 0) return s;
    const list = s.entries.slice(), [e] = list.splice(from, 1);
    list.splice(Math.max(0, Math.min(list.length, to)), 0, e);
    return {...s, entries: list};
  });
}
export const setNote = (state, eid, note) => withEntry(state, eid, e => ({...e, note: str(note)}));
export const setPlayed = (state, eid, played) => withEntry(state, eid, e => ({...e, played: !!played}));
export const resetPlayed = state => withSet(state, s => ({...s, entries: s.entries.map(e => e.played ? {...e, played: false} : e)}));

/* the next song to play: the first not played yet (null: the set is done, or empty) */
export const upNext = set => set?.entries.find(e => !e.played) || null;
/* the next crate song not played (placeholders passed over): what can be loaded while another device plays */
export const nextFromCrate = set => set?.entries.find(e => !e.played && !e.device) || null;

/* a song loaded onto a deck from the crate (a card and a song in it): ticked in the current set. The song up next if
   it is that one, otherwise the first not played that is. -> the new state (the same one: not in the set) */
export function markLoaded(state, card, slot) {
  const set = currentSet(state);
  if (!set || slot == null) return state;
  const next = upNext(set), hit = next && next.card === card && next.slot === slot ? next
    : set.entries.find(e => !e.played && e.card === card && e.slot === slot);
  return hit ? setPlayed(state, hit.id, true) : state;
}

/* an entry against the crate: items (crate.js), songsOf(item) -> [{slot, name}] (crate.js describe's songList) ->
   {item, slot, name} or {missing: 'card' | 'song'}. The song by its place when the name there still matches, else
   by name (the card's songs were changed in Build), else what is at its place. */
export function resolve(entry, items, songsOf) {
  if (entry.device) return {placeholder: true, device: entry.device, name: entry.song};
  const item = entry.card ? items.find(i => i.id === entry.card) : null;
  if (!item) return {missing: 'card'};
  const songs = songsOf(item) || [];
  const at = songs.find(s => s.slot === entry.slot);
  const s = at && (!entry.song || same(at.name, entry.song)) ? at : songs.find(x => same(x.name, entry.song)) || null;
  return s ? {item, slot: s.slot, name: s.name} : {missing: 'song'};
}

/* which FM-1 deck "Load next" goes to: decks [{i, kind, key}], playing(i) -> true while that deck plays, last: the
   deck the set last loaded (or null). A deck not playing, not the one just loaded if another is free; null: none free */
export function pickDeck(decks, playing, last = null) {
  const free = decks.filter(d => d.kind === 'fm1' && d.key != null && !playing(d.i));
  return free.find(d => d.i !== last) || free[0] || null;
}

/* the current set as a file (text): its name and, for each song, the card's and the song's names and the note */
export function exportSet(set, items) {
  const name = e => items.find(i => i.id === e.card)?.name || e.cardName || '';
  return JSON.stringify({type: SET_TYPE, version: 1, name: set.name,
    songs: set.entries.map(e => e.device ? {device: e.device, song: e.song, note: e.note} : {card: name(e), song: e.song, note: e.note})}, null, 2);
}
/* the current set as plain text, to read, print or paste: its name, then each song numbered with its card (or the
   device it plays on), [x] when played, and its note under it. -> text (CRLF line ends, for Notepad) */
export function setText(set, items) {
  const name = e => items.find(i => i.id === e.card)?.name || e.cardName || '';
  const w = String(set.entries.length).length, pad = ' '.repeat(w + 6);
  const lines = [set.name, '='.repeat(Math.max(3, set.name.length)), ''];
  set.entries.forEach((e, n) => {
    const where = e.device ? `on ${e.device}` : name(e);
    lines.push(`${String(n + 1).padStart(w)}. [${e.played ? 'x' : ' '}] ${e.song}${where ? `  (${where})` : ''}`);
    if (e.note) lines.push(pad + e.note);
  });
  const away = set.entries.filter(e => e.device).length;
  lines.push('', `${set.entries.length} song${set.entries.length === 1 ? '' : 's'}${away ? `, ${away} on other devices` : ''}`);
  return lines.join('\r\n') + '\r\n';
}
/* a set file (text) -> a new set, made current, its songs matched to this crate's cards by name (a card holding a
   song of that name first); songs not found are kept, shown as not in this crate. Throws on a file that isn't one. */
export function importSet(state, text, items, songsOf) {
  let raw; try { raw = JSON.parse(text); } catch { throw Error('That file is not a set list.'); }
  if (raw?.type !== SET_TYPE || !Array.isArray(raw.songs)) throw Error('That file is not a set list.');
  if (raw.version > 1) throw Error('That set list was made by a newer page.');
  const entries = raw.songs.slice(0, 500).map(x => {
    if (str(x?.device).trim()) return cleanEntry({device: x.device, song: x.song, note: x.note});
    const cardName = str(x?.card, 60), song = str(x?.song, 20), note = str(x?.note);
    const named = items.filter(i => same(i.name, cardName));
    let card = null, slot = null;
    for (const i of named) { const s = (songsOf(i) || []).find(y => same(y.name, song)); if (s) { card = i.id; slot = s.slot; break; } }
    return cleanEntry({card, cardName, slot, song, note});
  });
  const s = {id: id(), name: freeName(state, str(raw.name, 60) || 'Set'), entries};
  return {sets: [...state.sets, s], current: s.id};
}
/* a file name for the set: its name, safe for a file */
export const setFileName = (set, ext = SET_EXT) => `${(set.name || 'Set').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim() || 'Set'}${ext}`;
