// The writing sprint timer: pick a length, write, and see how many words it was worth.
import { S, $, api, B, ic, num, menu, toast, store, bookWords, ask } from './core.js';
import { liveDelta } from './write.js';

let t = store.get('sprint', null);   // { book, minutes, end, left (when paused), base }
let tick = 0;
const words = () => bookWords() + liveDelta();
const save = () => (t ? store.set('sprint', t) : store.del('sprint'));
const leftMs = () => (!t ? 0 : t.left != null ? t.left : Math.max(0, t.end - Date.now()));
const mmss = ms => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export function timerHtml() {
  if (!t || t.book !== (S.book && S.book.id)) return `<button class="timer" id="timer" data-pop-owner aria-label="Start a writing sprint">${ic('clock')}<span class="t">Sprint</span></button>`;
  const gained = words() - t.base, done = leftMs() <= 0;
  return `<div class="timer${done ? ' done' : ' running'}" id="timer" role="group" aria-label="Writing sprint">${ic('clock')}<span class="t" id="tleft">${done ? 'Done' : mmss(leftMs())}</span><span class="w desk-only" id="tw">${gained >= 0 ? '+' : ''}${num(gained)} words</span>
${done ? `<button class="btn small ghost" data-t="finish">Finish</button>` : `<button class="btn small ghost icon" data-t="${t.left != null ? 'resume' : 'pause'}" aria-label="${t.left != null ? 'Resume' : 'Pause'}">${ic(t.left != null ? 'play' : 'pause')}</button><button class="btn small ghost icon" data-t="stop" aria-label="Stop sprint">${ic('stop')}</button>`}</div>`;
}

export function wireTimer(root) {
  const el = $('#timer', root); if (!el) return;
  el.addEventListener('click', async e => {
    const b = e.target.closest('[data-t]');
    if (!t || t.book !== S.book.id) {
      menu(el, [{ head: 'Writing sprint' }, ...[10, 15, 25, 45, 60].map(m => ({ label: `${m} minutes`, icon: 'clock', on: () => start(m) })), { label: 'Other length…', on: async () => { const v = parseInt(await ask('Sprint length', { label: 'Minutes', value: '30', ok: 'Start' }), 10); if (v > 0 && v <= 600) start(v); } }]);
      return;
    }
    if (!b) return;
    const k = b.dataset.t;
    if (k === 'pause') { t.left = leftMs(); save(); }
    if (k === 'resume') { t.end = Date.now() + t.left; delete t.left; save(); }
    if (k === 'stop' || k === 'finish') await finish(k === 'stop');
    paint(true);
  });
  loop();
}
function start(m) {
  t = { book: S.book.id, minutes: m, end: Date.now() + m * 60e3, base: words() }; save();
  paint(true); loop(); toast(`Sprint started: ${m} minutes. Go!`);
}
async function finish(early) {
  const gained = words() - t.base;
  const mins = early ? Math.max(1, Math.round((t.minutes * 60e3 - leftMs()) / 60e3)) : t.minutes;
  const book = t.book; t = null; save();
  try { await api(`/api/books/${book}/sprints`, { method: 'POST', body: { minutes: mins, words: gained } }); if (S.book && S.book.id === book) S.book.sprints.push({ at: Date.now(), minutes: mins, words: gained }); } catch {}
  toast(`Sprint ${early ? 'stopped' : 'done'}: ${num(gained)} words in ${mins} min.`, 5000);
}
function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, .25, .5].forEach((d, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = [660, 880, 990][i]; g.gain.setValueAtTime(.0001, ctx.currentTime + d); g.gain.exponentialRampToValueAtTime(.25, ctx.currentTime + d + .02); g.gain.exponentialRampToValueAtTime(.0001, ctx.currentTime + d + .5); o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + d); o.stop(ctx.currentTime + d + .55); });
  } catch {}
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
}
function paint(full) {
  const el = $('#timer'); if (!el) return;
  if (full) { el.outerHTML = timerHtml(); wireTimer(document); return; }
  const l = $('#tleft'), w = $('#tw');
  if (l && t && t.left == null) l.textContent = mmss(leftMs());
  if (w && t) { const g = words() - t.base; w.textContent = `${g >= 0 ? '+' : ''}${num(g)} words`; }
}
function loop() {
  clearInterval(tick);
  if (!t) return;
  tick = setInterval(() => {
    if (!t) { clearInterval(tick); return; }
    if (t.left == null && t.end <= Date.now() && !t.rang) { t.rang = true; save(); chime(); toast(`Time! +${num(words() - t.base)} words.`, 6000); paint(true); return; }
    paint(false);
  }, 1000);
}
export const refreshTimer = () => paint(false);
void B;
