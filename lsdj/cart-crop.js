// SPDX-License-Identifier: GPL-3.0-only
// A cart's artwork: chosen, sized and cropped (Colin, 2026-11-29). A dialog over the page: the picture in a frame the
// shape of the label's window (4:3), dragged to place it, zoomed (the slider, the wheel, two fingers), turned 90°,
// fitted whole (the label colour round it) or filling the frame; beside it the cartridge as it will look. The crop is
// kept as a 480 × 360 JPEG (sharp on high-DPI screens), and the picture it came from as a smaller JPEG (at most
// 1200 px a side), so it can be cropped again later. Made on this computer, never uploaded.
import {cartFace} from './cart-face.js';

export const ART_W = 480, ART_H = 360, SRC_SIDE = 1200;
const PRESETS = {grey: '#8a8880', red: '#c0453a', orange: '#d9822b', yellow: '#d8b43a', green: '#4f9a55', teal: '#2f9a92', blue: '#3f6fbf', purple: '#7b55b5'};
export const colorHex = c => /^#[0-9a-f]{6}$/i.test(c || '') ? c : PRESETS[c] || PRESETS.grey;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null && k !== false)); return e; };
const jpeg = (canvas, q = 0.86) => new Promise((ok, bad) => canvas.toBlob(b => b ? b.arrayBuffer().then(a => ok(new Uint8Array(a)), bad) : bad(Error('The picture could not be saved.')), 'image/jpeg', q));

/* a picture made small (at most SRC_SIDE a side): what a later crop starts from */
async function original(bmp) {
  const k = Math.min(1, SRC_SIDE / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const c = Object.assign(document.createElement('canvas'), {width: w, height: h}), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(bmp, 0, 0, w, h);
  return jpeg(c, 0.88);
}

/* the crop of one picture: {zoom 0..100 (fill .. 4×), fit (whole picture), rot (0/90/180/270), x, y (frame pixels)} */
export function cropPainter(bmp, frameW, frameH) {
  const st = {zoom: 0, fit: false, rot: 0, x: 0, y: 0};
  const dims = () => st.rot % 180 ? [bmp.height, bmp.width] : [bmp.width, bmp.height];
  const scale = () => { const [w, h] = dims(); return st.fit ? Math.min(frameW / w, frameH / h) : Math.max(frameW / w, frameH / h) * Math.pow(4, st.zoom / 100); };
  const clamp = () => { const [w, h] = dims(), s = scale(), mx = Math.max(0, (w * s - frameW) / 2), my = Math.max(0, (h * s - frameH) / 2);
    st.x = Math.max(-mx, Math.min(mx, st.x)); st.y = Math.max(-my, Math.min(my, st.y)); };
  /* draws the frame (frameW × frameH) onto g at W × H, the label colour behind */
  const paint = (g, W, H, color) => {
    clamp();
    const k = W / frameW, s = scale() * k;
    g.fillStyle = color; g.fillRect(0, 0, W, H);
    g.save(); g.translate(W / 2 + st.x * k, H / 2 + st.y * k); g.rotate(st.rot * Math.PI / 180);
    g.imageSmoothingQuality = 'high'; g.drawImage(bmp, -bmp.width * s / 2, -bmp.height * s / 2, bmp.width * s, bmp.height * s); g.restore();
  };
  return {st, paint, clamp};
}

/* source: a File or Blob (a new picture, or a cart's kept original). -> {img: the crop's JPEG bytes, src: the original's
   JPEG bytes} or null (cancelled). Throws if the browser can't read it as a picture. */
export async function cropArtwork(source, {name = 'Cart', color = 'grey', meta = ''} = {}) {
  let bmp;
  try { bmp = await createImageBitmap(source); } catch { throw Error(`${source.name || 'That file'} isn't a picture this browser can read: try a JPEG or PNG.`); }
  const FW = 640, FH = 480, lab = colorHex(color), {st, paint} = cropPainter(bmp, FW, FH);
  const cv = el('canvas', {width: FW, height: FH, className: 'cc-canvas'}), g = cv.getContext('2d');
  const frame = el('div', {className: 'cc-frame', role: 'img', ariaLabel: 'The artwork in the label window: drag to move it'}, cv, el('span', {className: 'cc-thirds', ariaHidden: 'true'}));
  const zoom = el('input', {type: 'range', min: 0, max: 100, value: 0, id: 'cc-zoom', className: 'cc-zoom'});
  const preview = el('div', {className: 'cc-preview'});
  const out = el('canvas', {width: ART_W, height: ART_H});
  let previewUrl = null, queued = 0;
  const showPreview = () => { cancelAnimationFrame(queued); queued = requestAnimationFrame(() => {
    paint(out.getContext('2d'), ART_W, ART_H, lab);
    out.toBlob(b => { if (!b) return; if (previewUrl) URL.revokeObjectURL(previewUrl); previewUrl = URL.createObjectURL(b);
      preview.replaceChildren(cartFace({name, color, art: previewUrl, meta})); }, 'image/jpeg', 0.8);
  }); };
  const draw = () => { paint(g, FW, FH, lab); showPreview(); };
  const btn = (text, fn, cls = '') => el('button', {type: 'button', textContent: text, className: cls, onclick: fn});
  const use = btn('Use this artwork', null, 'primary'), cancel = btn('Cancel', null);
  const dlg = el('dialog', {className: 'cart-crop', ariaLabel: `Artwork for ${name}`},
    el('h3', {textContent: `Artwork for ${name}`}),
    el('p', {className: 'hint', textContent: 'Drag the picture to place it, Size to zoom (or the mouse wheel, or two fingers). The frame is the label\'s window: what you see is what the cart shows.'}),
    el('div', {className: 'cc-body'},
      el('div', {className: 'cc-left'}, frame,
        el('div', {className: 'cc-ctl'}, el('label', {htmlFor: 'cc-zoom'}, 'Size ', zoom),
          btn('Turn 90°', () => { st.rot = (st.rot + 90) % 360; st.x = st.y = 0; draw(); }),
          btn('Fit whole picture', () => { st.fit = true; st.zoom = 0; zoom.value = 0; st.x = st.y = 0; draw(); }),
          btn('Fill', () => { st.fit = false; st.zoom = 0; zoom.value = 0; st.x = st.y = 0; draw(); }))),
      el('div', {className: 'cc-right'}, el('span', {className: 'cc-cap', textContent: 'The cart'}), preview)),
    el('div', {className: 'cc-acts'}, cancel, use));
  /* dragging, the wheel, two fingers */
  const pts = new Map(); let drag = null, pinch = null;
  frame.onpointerdown = e => {
    frame.setPointerCapture(e.pointerId); pts.set(e.pointerId, e);
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = {d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: st.zoom}; drag = null; }
    else { drag = {x: e.clientX, y: e.clientY, sx: st.x, sy: st.y}; frame.classList.add('dragging'); }
  };
  frame.onpointermove = e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, e);
    if (pinch && pts.size === 2) {
      const [a, b] = [...pts.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      st.fit = false; st.zoom = Math.max(0, Math.min(100, pinch.z + Math.log(d / pinch.d) / Math.log(4) * 100)); zoom.value = st.zoom; draw();
    } else if (drag) { const k = FW / frame.clientWidth; st.x = drag.sx + (e.clientX - drag.x) * k; st.y = drag.sy + (e.clientY - drag.y) * k; draw(); }
  };
  const lift = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) { drag = null; frame.classList.remove('dragging'); } };
  frame.onpointerup = lift; frame.onpointercancel = lift;
  frame.addEventListener('wheel', e => { e.preventDefault(); st.fit = false; st.zoom = Math.max(0, Math.min(100, st.zoom - Math.sign(e.deltaY) * 5)); zoom.value = st.zoom; draw(); }, {passive: false});
  zoom.oninput = () => { st.fit = false; st.zoom = +zoom.value; draw(); };
  document.body.append(dlg);
  draw();
  dlg.showModal();
  use.focus();
  const result = await new Promise(resolve => {
    cancel.onclick = () => resolve(null);
    dlg.addEventListener('cancel', e => { e.preventDefault(); resolve(null); });
    use.onclick = async () => {
      use.disabled = true;
      try {
        paint(out.getContext('2d'), ART_W, ART_H, lab);
        resolve({img: await jpeg(out), src: await original(bmp)});
      } catch (e) { use.disabled = false; dlg.querySelector('.hint').textContent = e.message; }
    };
  });
  dlg.close(); dlg.remove(); bmp.close?.();
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  return result;
}
