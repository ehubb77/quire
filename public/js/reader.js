// Ebook preview: shows the book the way the .epub export will read, paged like an e-reader.
import { $, api, B, esc, ic, toast, menu, store } from './core.js';

const SIZES = { ereader: ['E-reader', 430, 600], phone: ['Phone', 360, 700], tablet: ['Tablet', 600, 800] };
const FONTS = { literata: ['Literata', 'Literata, Georgia, serif'], garamond: ['EB Garamond', '"EB Garamond", Garamond, serif'], georgia: ['Georgia', 'Georgia, serif'], sans: ['Inter', 'Inter, system-ui, sans-serif'] };
const THEMES = { white: 'White', sepia: 'Sepia', night: 'Night' };

let R = null; // the open reader

// the export's stylesheet, kept inside the reader so it cannot touch the rest of the app
const scope = css => css.replace(/(^|})\s*([^{}]+)\{/g, (m, end, sel) => `${end}\n${sel.split(',').map(s => '.rd-text ' + s.trim().replace(/^body\b/, '')).join(',')}{`);

export async function openReader(flush) {
  if (R) return;
  await flush?.();
  let data;
  try { data = await api(B('/export/preview')); } catch (e) { toast(e.message); return; }
  const look = { size: 'ereader', font: 'literata', text: 18, theme: 'sepia', ...store.get('reader', {}) };
  const el = document.createElement('div');
  el.className = 'reader'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Ebook preview');
  el.innerHTML = `<style>${scope(data.css)}</style>
<div class="rd-bar"><button class="btn ghost icon" data-k="close" aria-label="Close preview">${ic('x')}</button>
<div class="rd-name"><b>${esc(data.title)}</b><span>Ebook preview</span></div>
<button class="btn small" data-k="toc" data-pop-owner>${ic('list')} Contents</button><button class="btn small" data-k="look" data-pop-owner>Aa</button></div>
<div class="rd-stage"><div class="rd-dev"><div class="rd-page"><div class="rd-text">
<section class="rd-ch rd-title"><div class="title"><h1>${esc(data.title)}</h1>${data.author ? `<p class="first" style="text-align:center">${esc(data.author)}</p>` : ''}</div></section>
${data.chapters.map((c, i) => `<section class="rd-ch" data-ch="${i}">${c.html}</section>`).join('\n')}
${data.chapters.length ? '' : '<section class="rd-ch"><p class="first" style="text-align:center;margin-top:40%">Nothing written yet.</p></section>'}
</div></div>
<div class="rd-foot"><span class="rd-where"></span><span class="rd-num"></span></div>
<button class="rd-tap l" data-k="prev" aria-label="Previous page"></button><button class="rd-tap r" data-k="next" aria-label="Next page"></button></div></div>
<div class="rd-nav"><button class="btn" data-k="prev">${ic('left')} Back</button><input type="range" class="rd-seek" min="1" value="1" aria-label="Go to page"><button class="btn" data-k="next">Next ${ic('right')}</button></div>`;
  document.body.appendChild(el);
  R = { el, data, look, page: 0, pages: 1, prevFocus: document.activeElement };
  applyLook(); layout();
  el.addEventListener('click', onClick);
  $('.rd-seek', el).addEventListener('input', e => go(+e.target.value - 1));
  R.onKey = e => {
    if (document.querySelector('.pop, dialog[open]')) return;
    if (e.target.matches('input')) return;
    if (e.key === 'Escape') { e.preventDefault(); closeReader(); }
    else if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); go(R.page + 1); }
    else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); go(R.page - 1); }
    else if (e.key === 'Home') go(0); else if (e.key === 'End') go(R.pages - 1);
  };
  document.addEventListener('keydown', R.onKey);
  R.onResize = () => { const f = R.page / Math.max(1, R.pages); layout(); go(Math.round(f * R.pages)); };
  addEventListener('resize', R.onResize);
  // swipe to turn pages
  let sx = null, sy = 0;
  const stage = $('.rd-stage', el);
  stage.addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  stage.addEventListener('touchend', e => {
    if (sx == null) return; const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { e.preventDefault(); go(R.page + (dx < 0 ? 1 : -1)); }
  });
  $('[data-k=next]', el).focus();
  if (document.fonts) document.fonts.ready.then(() => R && R.onResize());
}

export function closeReader() {
  if (!R) return false;
  document.removeEventListener('keydown', R.onKey); removeEventListener('resize', R.onResize);
  document.querySelector('.pop')?.remove();
  R.el.remove(); const f = R.prevFocus; R = null; f?.focus?.();
  return true;
}
export const readerOpen = () => !!R;

function applyLook() {
  const { el, look } = R;
  el.dataset.theme = look.theme;
  const t = $('.rd-text', el);
  t.style.fontFamily = FONTS[look.font][1];
  t.style.fontSize = look.text + 'px';
  store.set('reader', look);
}

// size the page like the chosen device, then lay the text out in columns, one column per page
function layout() {
  const { el, look } = R;
  const dev = $('.rd-dev', el), page = $('.rd-page', el), text = $('.rd-text', el), stage = $('.rd-stage', el);
  const full = matchMedia('(max-width: 820px)').matches;
  el.classList.toggle('full', full);
  if (full) { dev.style.width = dev.style.height = ''; }
  else {
    const [, w, h] = SIZES[look.size];
    const k = Math.min(1, (stage.clientWidth - 32) / w, (stage.clientHeight - 32) / h);
    dev.style.width = Math.round(w * k) + 'px'; dev.style.height = Math.round(h * k) + 'px';
  }
  const W = page.clientWidth, H = page.clientHeight, gap = 48;
  Object.assign(text.style, { width: W + 'px', height: H + 'px', columnWidth: W + 'px', columnGap: gap + 'px' });
  R.step = W + gap;
  R.pages = Math.max(1, Math.round((text.scrollWidth + gap) / R.step));
  const seek = $('.rd-seek', el); seek.max = R.pages;
  go(Math.min(R.page, R.pages - 1));
}

function go(n) {
  const { el, data } = R;
  R.page = Math.max(0, Math.min(R.pages - 1, n));
  const text = $('.rd-text', el);
  text.style.transform = `translateX(${-R.page * R.step}px)`;
  // which chapter this page belongs to
  let ch = '';
  for (const s of el.querySelectorAll('.rd-ch[data-ch]')) { if (Math.round(s.offsetLeft / R.step) <= R.page) ch = data.chapters[+s.dataset.ch].title; else break; }
  $('.rd-where', el).textContent = ch;
  $('.rd-num', el).textContent = `${R.page + 1} of ${R.pages}`;
  $('.rd-seek', el).value = R.page + 1;
  el.querySelectorAll('[data-k=prev]').forEach(b => { b.disabled = R.page === 0; });
  el.querySelectorAll('[data-k=next]').forEach(b => { b.disabled = R.page >= R.pages - 1; });
}

function onClick(e) {
  const b = e.target.closest('[data-k]'); if (!b) return;
  const k = b.dataset.k, { look } = R;
  const set = patch => { Object.assign(look, patch); const f = R.page / Math.max(1, R.pages); applyLook(); layout(); go(Math.round(f * R.pages)); };
  if (k === 'close') closeReader();
  else if (k === 'next') go(R.page + 1);
  else if (k === 'prev') go(R.page - 1);
  else if (k === 'toc') {
    const secs = [...R.el.querySelectorAll('.rd-ch[data-ch]')];
    menu(b, [{ head: 'Contents' }, { label: 'Title page', icon: 'book', on: () => go(0) },
      ...secs.map(s => ({ label: R.data.chapters[+s.dataset.ch].title || 'Untitled chapter', on: () => go(Math.round(s.offsetLeft / R.step)) }))]);
  } else if (k === 'look') {
    const full = R.el.classList.contains('full');
    menu(b, [
      ...(full ? [] : [{ head: 'Device' }, ...Object.entries(SIZES).map(([v, [n]]) => ({ label: n, check: look.size === v, on: () => set({ size: v }) }))]),
      { head: 'Page' }, ...Object.entries(THEMES).map(([v, n]) => ({ label: n, check: look.theme === v, on: () => set({ theme: v }) })),
      { head: 'Typeface' }, ...Object.entries(FONTS).map(([v, [n]]) => ({ label: n, check: look.font === v, on: () => set({ font: v }) })),
      { head: `Text size · ${look.text}` },
      { label: 'Larger text', icon: 'plus', on: () => set({ text: Math.min(30, look.text + 1) }) },
      { label: 'Smaller text', icon: 'chev', on: () => set({ text: Math.max(12, look.text - 1) }) },
    ]);
  }
}
