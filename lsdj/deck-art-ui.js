// SPDX-License-Identifier: GPL-3.0-only
// Studio › Deck art: deck templates for artists (deck-art.js). Download the artist guide; make a template from a
// picture (its name, the artist, a link, a licence, how dim under the controls), seen on a pretend deck; open one
// shared as a .burrito; each kept one: Edit, Share (.burrito), Delete. A crate card brings one to the DJ deck that
// holds it (its label's Deck art).
import {templates, keepTemplate, fitPicture, artUrl, templateInfo, guidePng, mimeOf, DECK, DIM} from './deck-art.js';
import {packBurrito, readBurrito, EXT as BURRITO} from './burrito-file.js';
import {removeFromLibrary} from './kit-library.js';
import {arm} from './arm.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null)); return e; };
const btn = (text, onclick, props = {}) => el('button', {type: 'button', textContent: text, onclick, ...props});
const safeName = t => String(t || 'deck').trim().replace(/[^A-Za-z0-9 _().-]+/g, '_').slice(0, 60) || 'deck';
function download(blob, name) {
  const a = el('a', {href: URL.createObjectURL(blob), download: name});
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/* a pretend deck: the picture as the DJ layout shows it (dimmed: dim), the controls' places outlined over it */
export function deckPreview(url, dim = DIM, width = 300) {
  const k = width / DECK.w;
  const box = el('div', {className: 'deckart-preview', role: 'img', ariaLabel: 'How the deck looks with it'});
  box.style.cssText = `width:${width}px;height:${Math.round(DECK.h * k)}px;--deck-dim:${dim}` + (url ? `;--deck-art:url("${url}")` : '');
  for (const p of DECK.parts) {
    const s = el('span', {className: `deckart-part${p.screen ? ' screen' : ''}${p.round ? ' round' : ''}`, title: p.name});
    s.style.cssText = `left:${p.x * k}px;top:${p.y * k}px;width:${p.w * k}px;height:${p.h * k}px`;
    box.append(s);
  }
  return box;
}

let root = null, statusEl = null, listEl = null, editEl = null;
const say = (text, cls = 'hint') => { if (statusEl) { statusEl.textContent = text; statusEl.className = `${cls} deckart-status`; } };

/* the editor: a new picture (bytes) or a kept template (entry) */
function edit({bytes = null, entry = null}) {
  const t = templateInfo(entry || {}), pic = bytes ?? entry.bytes;
  const url = entry ? artUrl(entry) : URL.createObjectURL(new Blob([pic], {type: mimeOf(pic)}));
  const field = (label, value, props = {}) => { const i = el('input', {type: 'text', value, ...props}); return [i, el('label', {className: 'deckart-field'}, el('span', {textContent: label}), i)]; };
  const [title, titleF] = field('Name', entry ? t.title : '', {maxLength: 60, placeholder: 'Neon night'});
  const [artist, artistF] = field('Artist', t.artist, {maxLength: 60, placeholder: 'Who made it'});
  const [link, linkF] = field('Link', t.link, {type: 'url', placeholder: 'https://… (their page)'});
  const [licence, licenceF] = field('Licence', t.licence, {maxLength: 80, placeholder: 'CC BY 4.0, or how it may be shared'});
  const dim = el('input', {type: 'range', min: 0, max: 80, value: Math.round(t.dim * 100), className: 'deckart-dim'});
  dim.setAttribute('aria-label', 'Dim under the controls');
  const dimText = el('span', {textContent: `${dim.value} %`});
  let preview = deckPreview(url, t.dim);
  dim.oninput = () => { dimText.textContent = `${dim.value} %`; preview.style.setProperty('--deck-dim', String(dim.value / 100)); };
  const close = () => { editEl.replaceChildren(); editEl.hidden = true; if (!entry) URL.revokeObjectURL(url); };
  const saveIt = async () => {
    try {
      const e = await keepTemplate(pic, {title: title.value || 'Deck template', artist: artist.value, link: link.value, licence: licence.value, dim: dim.value / 100});
      close(); say(`"${e.title}" kept. Put it on a cartridge: its label in the crate or Studio › Build (Deck art).`, 'ok'); await drawList();
    } catch (err) { say(err.message, 'bad'); }
  };
  editEl.hidden = false;
  editEl.replaceChildren(el('div', {className: 'deckart-edit'}, preview,
    el('div', {className: 'deckart-form'}, el('h3', {textContent: entry ? `Edit "${t.title}"` : 'New deck template'}), titleF, artistF, linkF, licenceF,
      el('label', {className: 'deckart-field'}, el('span', {textContent: 'Dim under the controls'}), dim, dimText),
      el('p', {className: 'hint', textContent: 'The link shows on the deck as the artist\'s credit (http or https only).'}),
      el('div', {className: 'row'}, btn(entry ? 'Save' : 'Keep it', () => void saveIt(), {className: 'primary'}), btn('Cancel', close)))));
  title.focus();
}

async function drawList() {
  const list = await templates();
  listEl.replaceChildren(...(list.length ? list.map(e => {
    const t = templateInfo(e);
    const del = btn('Delete', null, {title: 'Take it out of this browser (cartridges that had it show no deck art)'});
    arm(del, async () => { await removeFromLibrary(e.id); say(`"${t.title}" deleted.`, 'ok'); await drawList(); }, {sure: 'Sure? Delete'});
    return el('div', {className: 'deckart-item'}, deckPreview(artUrl(e), t.dim, 150),
      el('div', {className: 'deckart-info'}, el('b', {textContent: t.title}),
        t.artist ? el('span', {textContent: `by ${t.artist}`}) : null,
        t.link ? el('a', {href: t.link, target: '_blank', rel: 'noopener', textContent: t.link}) : null,
        t.licence ? el('small', {className: 'hint', textContent: t.licence}) : null,
        el('div', {className: 'row'}, btn('Edit', () => edit({entry: e})),
          btn(`Share (${BURRITO})`, async () => {
            try { download(new Blob([await packBurrito({name: t.title, deck: {bytes: e.bytes, ...t}})]), `${safeName(t.title)}${BURRITO}`); say(`"${t.title}" as ${safeName(t.title)}${BURRITO}: anyone can open it in the crate or here.`, 'ok'); }
            catch (err) { say(err.message, 'bad'); }
          }, {title: 'One file to hand out: open it in the DJ crate (Open files…) or here'}), del)));
  }) : [el('p', {className: 'hint', textContent: 'No deck templates yet. Make one from a picture, or open a .burrito an artist shared.'})]));
}

export async function mountDeckArt(box) {
  root = box;
  const pick = el('input', {type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true, onchange: async () => {
    const f = pick.files?.[0]; pick.value = '';
    if (!f) return;
    try { edit({bytes: await fitPicture(f)}); } catch (e) { say(`${f.name}: ${e.message || 'not a picture this browser can read'}`, 'bad'); }
  }});
  const open = el('input', {type: 'file', accept: BURRITO, multiple: true, hidden: true, onchange: async () => {
    const list = [...open.files]; open.value = '';
    for (const f of list) {
      try {
        const {manifest: m, files} = await readBurrito(new Uint8Array(await f.arrayBuffer()));
        if (!m.deck) { say(`${f.name} has no deck template (a cartridge: open it in the DJ crate).`, 'warn'); continue; }
        const e = await keepTemplate(files.get(m.deck.file), m.deck);
        say(`"${e.title}"${e.artist ? ` by ${e.artist}` : ''} kept.`, 'ok');
      } catch (e) { say(`${f.name}: ${e.message}`, 'bad'); }
    }
    await drawList();
  }});
  statusEl = el('p', {className: 'hint deckart-status', role: 'status'});
  editEl = el('div', {hidden: true});
  listEl = el('div', {className: 'deckart-list'});
  root.replaceChildren(
    el('p', {className: 'hint', textContent: 'A picture that fills a DJ deck behind its screen and controls, made by an artist. Put one on a cartridge (its label\'s Deck art) and the deck that holds that cartridge shows it, with the artist\'s name. Share it alone or with the cartridge, as a .burrito file.'}),
    el('div', {className: 'row'}, btn('New template from a picture…', () => pick.click(), {className: 'primary'}), pick,
      btn(`Open a template (${BURRITO})…`, () => open.click()), open,
      btn('Download the artist guide (PNG)', async () => download(await guidePng(), 'lsdj-burrito-deck-guide.png'),
        {title: `Where the screen and the controls sit on a deck (${DECK.w * 2} × ${DECK.h * 2}, 2×), with what to know`})),
    statusEl, editEl, listEl);
  await drawList();
  document.addEventListener('kit-library', () => void drawList());
}
