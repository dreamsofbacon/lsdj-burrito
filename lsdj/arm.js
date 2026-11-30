// SPDX-License-Identifier: GPL-3.0-only
// Instead of the browser's confirm() and prompt(): those stop the whole page while they're open, a playing deck's
// MIDI clock with it, and the desktop app (Electron) can't show prompt() at all (Colin, 0.9.98-dev.31: "get rid of
// them if we can"). Nothing here blocks: the page and the clock keep running.
//   arm(button, run, {sure, when})  two presses: the first turns the button into "Sure? …" for a few seconds,
//                                   the second runs it. when() false: one press is enough (nothing to lose).
//   pressAgain(key, ms)             for a check found only after the press (a file read, an FM-1 answer):
//                                   true if the same key was asked within ms, so this press means "do it anyway".
//   editInline(button, value, {maxLength, label, onSave})  a rename: the button becomes a text field in place;
//                                   Enter or leaving it saves, Esc cancels.
const ARM_MS = 4000;

let styled = false;
function style() {
  if (styled) return;
  styled = true;
  const s = document.createElement('style');
  s.textContent = 'button.armed{background:var(--bad,#c0392b);border-color:var(--bad,#c0392b);color:#fff;font-weight:600}' +
    'input.inline-edit{font:inherit;min-width:8ch;max-width:24ch}';
  document.head.append(s);
}

export function arm(button, run, {sure, when = () => true, ms = ARM_MS, onArm} = {}) {
  style();
  let timer = 0, label = null, title = null;
  const reset = () => {
    clearTimeout(timer); timer = 0;
    if (label != null) { button.textContent = label; button.title = title; label = title = null; }
    button.classList.remove('armed');
  };
  button.onclick = e => {
    if (timer) { reset(); return run(e); }
    if (!when()) return run(e);
    label = button.textContent; title = button.title;
    const s = typeof sure === 'function' ? sure() : sure;
    button.textContent = `Sure? ${label.replace(/…$/, '')}`;
    if (s) button.title = s;
    button.classList.add('armed');
    timer = setTimeout(reset, ms);
    if (s && onArm) onArm(s);   /* (what the second press does, in the page's status line) */
  };
  button.addEventListener('blur', () => { if (timer) setTimeout(() => { if (document.activeElement !== button) reset(); }, 150); });
  return button;
}

const asked = new Map();
export function pressAgain(key, ms = 15000) {
  const at = asked.get(key), now = Date.now();
  if (at && now - at < ms) { asked.delete(key); return true; }
  asked.set(key, now);
  return false;
}

export function editInline(button, value, {maxLength = 60, label = 'New name', onSave}) {
  style();
  const input = Object.assign(document.createElement('input'), {type: 'text', value, maxLength, className: 'inline-edit'});
  input.setAttribute('aria-label', label);
  input.title = `${label}: Enter saves, Esc cancels`;
  let done = false;
  const finish = save => {
    if (done) return;
    done = true;
    input.replaceWith(button);
    button.focus();
    if (save && input.value !== value) onSave(input.value);
  };
  input.onkeydown = e => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  };
  input.onblur = () => finish(true);
  button.replaceWith(input);
  input.focus(); input.select();
}
