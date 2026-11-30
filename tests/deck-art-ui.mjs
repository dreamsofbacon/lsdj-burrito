// SPDX-License-Identifier: GPL-3.0-only
// Studio › Deck art in the browser (lsdj/deck-art-ui.js), with a made-up picture only: rt_check.html?m=deck-art-ui&s=runDeckArtUiTests.
// The artist guide (2× a deck, the notes under it); a template from a picture, as an artist would (name, artist, link,
// licence, dim) seen on a pretend deck; kept, edited, shared as a .burrito and opened back; Delete takes two presses.
// And the deck's measures the guide is drawn from still match the DJ layout (deck-art.js DECK).
import {mountDeckArt} from '../lsdj/deck-art-ui.js';
import {templates, guidePng, DECK, templateInfo} from '../lsdj/deck-art.js';
import {readBurrito} from '../lsdj/burrito-file.js';
import {clearLibrary} from '../lsdj/kit-library.js';

const assert = (v, m) => { if (!v) throw Error(m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(f, m, ms = 8000) { for (const end = Date.now() + ms; Date.now() < end;) { const v = await f(); if (v) return v; await sleep(50); } throw Error(typeof m === 'function' ? m() : m); }

export async function runDeckArtUiTests() {
  assert(['localhost', '127.0.0.1'].includes(location.hostname), 'Use a fresh local preview');
  await clearLibrary();
  /* the guide: 2× a deck, its notes in a strip under it */
  const g = await createImageBitmap(await guidePng());
  assert(g.width === DECK.w * 2 && g.height > DECK.h * 2, `the guide ${g.width} × ${g.height}`);
  /* the Studio section */
  const box = document.body.appendChild(document.createElement('div'));
  await mountDeckArt(box);
  assert(/No deck templates yet/.test(box.textContent), 'empty to start');
  /* a picture, as an artist's file (big: made no bigger than 2000 on its longest side) */
  const cv = Object.assign(document.createElement('canvas'), {width: 2600, height: 1300});
  const c2 = cv.getContext('2d'); c2.fillStyle = '#d04080'; c2.fillRect(0, 0, 2600, 1300); c2.fillStyle = '#20c0f0'; c2.fillRect(800, 200, 1000, 900);
  const dt = new DataTransfer(); dt.items.add(new File([await new Promise(r => cv.toBlob(r, 'image/png'))], 'neon.png', {type: 'image/png'}));
  const pick = box.querySelector('input[type=file][accept^="image"]'); pick.files = dt.files; pick.dispatchEvent(new Event('change'));
  const form = await until(() => box.querySelector('.deckart-edit'), 'the editor');
  assert(form.querySelector('.deckart-preview .deckart-part.screen') && /--deck-art/.test(form.querySelector('.deckart-preview').style.cssText), 'a pretend deck with the picture, the screen outlined');
  const inputs = [...form.querySelectorAll('.deckart-field input')];
  const set = (i, v) => { inputs[i].value = v; inputs[i].dispatchEvent(new Event('input')); };
  set(0, 'Neon Night'); set(1, 'Some Artist'); set(2, 'https://example.com/neon'); set(3, 'CC BY 4.0'); set(4, '30');
  [...form.querySelectorAll('button')].find(b => b.textContent === 'Keep it').click();
  await until(() => box.querySelector('.deckart-item'), 'kept: in the list');
  let [t] = await templates();
  const bmp = await createImageBitmap(new Blob([t.bytes]));
  assert(Math.max(bmp.width, bmp.height) === 2000, `made no bigger than 2000: ${bmp.width} × ${bmp.height}`);
  assert(t.title === 'Neon Night' && t.artist === 'Some Artist' && t.link === 'https://example.com/neon' && t.licence === 'CC BY 4.0' && t.dim === 0.3, `its words: ${JSON.stringify(templateInfo(t))}`);
  assert(/by Some Artist/.test(box.querySelector('.deckart-item').textContent), 'the list says who made it');
  /* Edit: a link that isn't http(s) is left out */
  [...box.querySelectorAll('.deckart-item button')].find(b => b.textContent === 'Edit').click();
  const f2 = await until(() => box.querySelector('.deckart-edit'), 'the editor again');
  const i2 = [...f2.querySelectorAll('.deckart-field input')]; i2[2].value = 'javascript:alert(1)';
  [...f2.querySelectorAll('button')].find(b => b.textContent === 'Save').click();
  await until(async () => (await templates())[0]?.link === '', 'a javascript: link left out');
  /* Share: a .burrito holding the template alone (caught as the page downloads it) */
  const made = [], real = URL.createObjectURL;
  URL.createObjectURL = b => { made.push(b); return real.call(URL, b); };
  const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (!this.download) click.call(this); };
  try {
    [...box.querySelectorAll('.deckart-item button')].find(b => /^Share/.test(b.textContent)).click();
    await until(() => made.length, 'shared');
  } finally { URL.createObjectURL = real; HTMLAnchorElement.prototype.click = click; }
  const shared = await readBurrito(new Uint8Array(await made.at(-1).arrayBuffer()));
  assert(shared.manifest.type === 'template' && shared.manifest.deck.artist === 'Some Artist', `the .burrito: ${JSON.stringify(shared.manifest)}`);
  /* Delete: two presses; then opened back from the .burrito */
  const del = () => [...box.querySelectorAll('.deckart-item button')].find(b => /Delete/.test(b.textContent));
  del().click(); await sleep(100);
  assert((await templates()).length === 1 && /Sure/.test(del().textContent), 'one press: asks');
  del().click();
  await until(async () => !(await templates()).length && /No deck templates yet/.test(box.textContent), 'deleted');
  const ot = new DataTransfer(); ot.items.add(new File([made.at(-1)], 'Neon Night.burrito'));
  const open = box.querySelector(`input[type=file][accept=".burrito"]`); open.files = ot.files; open.dispatchEvent(new Event('change'));
  await until(async () => (await templates())[0]?.title === 'Neon Night', 'opened back from the .burrito');
  box.remove();
  return 'PASS Deck art: the guide at 2× a deck; a template from a picture (made no bigger than 2000; name, artist, link, licence, dim) on a pretend deck; edited (a javascript: link left out); shared as a .burrito; Delete takes two presses; opened back';
}
