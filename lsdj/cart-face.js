// SPDX-License-Identifier: GPL-3.0-only
// The one cartridge (Colin, 2026-11-29: "still look like a cartridge, a more uniform design"): the same piece of
// plastic everywhere a cart is shown (the DJ crate, Studio › Build, the Cartridges tab), 196 × 228: the grip, the
// label recess with a 4:3 artwork window over a name strip in the label colour, the foot. Only the artwork and the
// name change; a cart with no picture shows its colour and initials in one fixed style. Badges never change its size:
// decks top right, a warning top left. What a cart holds (songs, meters, buttons) goes under it, never inside.
// index.html .cf styles it.
import {paintLabel} from './cart-label.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null && k !== false)); return e; };

/* up to two initials: "Friday 2" -> "F2", "Warehouse" -> "WA" */
export function initials(name) {
  const w = String(name || '').toUpperCase().split(/[\s_.-]+/).map(x => x.replace(/[^A-Z0-9]/g, '')).filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || '?').slice(0, 2)) || '?';
}

/* name: its name; color: a preset or #rrggbb; art: the picture's URL or null; decks: ['A', …] holding it; warn: a short
   warning or null (title: the long one); meta: the line under the name; nameInput: an <input> to edit the name in
   the strip (else the name as text); onLabel: the artwork window is a button (the label editor), with editing: open;
   badges: more {text, title, kind} -> the cartridge element (.cf) */
export function cartFace({name, color = 'grey', art = null, decks = [], warn = null, warnTitle = '', meta = '', nameInput = null, onLabel = null,
  editing = false, badges = []}) {
  const face = el('div', {className: 'cf' + (decks.length ? ' on' : '')});
  paintLabel(face, color);
  const pic = art ? el('img', {className: 'crate-art cf-pic', src: art, alt: '', draggable: false})
    : el('span', {className: 'cf-mono', ariaHidden: 'true'}, el('span', {textContent: initials(name)}));
  const window_ = onLabel
    ? el('button', {type: 'button', className: 'cf-art crate-colour' + (editing ? ' on' : ''), title: 'Label: colour and artwork', onclick: onLabel}, pic, el('span', {className: 'cf-edit', textContent: editing ? 'Close' : 'Label…'}))
    : el('div', {className: 'cf-art'}, pic);
  if (onLabel) { window_.setAttribute('aria-label', `${name}: label colour and artwork`); window_.setAttribute('aria-expanded', String(editing)); }
  const tags = el('span', {className: 'cf-badges'},
    ...decks.map(d => el('span', {className: 'cf-badge deck crate-on', textContent: `ON ${d}`, title: `Deck ${d}'s FM-1 has these songs now`})),
    ...badges.map(b => el('span', {className: `cf-badge ${b.kind || 'deck'}`, textContent: b.text, title: b.title || ''})));
  const warnTag = warn ? el('span', {className: 'cf-badge warn', textContent: `! ${warn}`, title: warnTitle || warn}) : null;
  if (nameInput) nameInput.classList.add('cf-name');
  face.append(el('span', {className: 'cf-shell', ariaHidden: 'true'}), el('span', {className: 'cf-grip', ariaHidden: 'true'}),
    el('div', {className: 'cf-recess'}, el('div', {className: 'cf-label'},
      el('div', {className: 'cf-window'}, window_, tags.childElementCount ? tags : null, warnTag),
      el('div', {className: 'cf-strip'}, nameInput ?? el('span', {className: 'cf-name', textContent: name}),
        meta ? el('span', {className: 'cf-meta crate-meta', textContent: meta, title: meta}) : null))),
    el('span', {className: 'cf-foot', ariaHidden: 'true'}, el('span', {textContent: 'LSDJ BURRITO'}), el('i')));
  return face;
}
