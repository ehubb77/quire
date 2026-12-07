// Shared bits: app state, talking to the server, little UI helpers (menus, dialogs, toasts).
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const num = n => (n || 0).toLocaleString('en-US');
export const phone = () => matchMedia('(max-width: 820px)').matches;

const P = {
  chev: 'M6 9l6 6 6-6', right: 'M9 6l6 6-6 6', left: 'M15 6l-6 6 6 6', plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6L6 18',
  more: 'M5 12h.01M12 12h.01M19 12h.01', spark: 'M12 3l1.8 4.7L18.5 9.5 13.8 11.3 12 16l-1.8-4.7L5.5 9.5l4.7-1.8z',
  clock: 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l2.5 2.5M9 2h6', pause: 'M9 5v14M15 5v14', play: 'M7 5l12 7-12 7z', stop: 'M6 6h12v12H6z',
  note: 'M5 4h10l4 4v12H5zM9 12h6M9 16h4', people: 'M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3.5 3.5 0 0 1 0 7M18 14c2 .8 3 3 3 6',
  pen: 'M4 20h4L19 9l-4-4L4 16z', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3', cam: 'M3 6h4l1.5-2h7L17 6h4v14H3zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  tag: 'M3 12V4h8l10 10-8 8zM7.5 7.5h.01', pin: 'M9 3h6l-1 6 4 4H6l4-4zM12 13v8', trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  book: 'M4 4h11a3 3 0 0 1 3 3v13H7a3 3 0 0 1-3-3zM18 17H7a3 3 0 0 0-3 3', download: 'M12 4v11M7 10l5 5 5-5M5 20h14', menu: 'M4 7h16M4 12h16M4 17h16',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5', moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
  side: 'M4 4h16v16H4zM9 4v16', link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4', search: 'M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM16 16l5 5', send: 'M4 12l16-8-6 16-2.5-6.5z',
  focus: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 11v6M12 7h.01', history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
  check: 'M5 12l5 5 9-10', headphones: 'M4 15v-3a8 8 0 0 1 16 0v3M4 15h3v6H5a1 1 0 0 1-1-1zM20 15h-3v6h2a1 1 0 0 0 1-1z', undo: 'M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
};
export const ic = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n] || ''}"/></svg>`;

export const S = {
  book: null, stats: null, settings: {}, view: 'write', scene: null, entry: null, kind: 'character',
  aiOk: null, unsaved: 0,
};
export const hooks = { render() {}, header() {}, login() {} };

export async function api(path, { method = 'GET', body, raw } = {}) {
  const opt = { method, headers: {} };
  if (body !== undefined && !raw) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  if (raw) { opt.body = raw.body; opt.headers['Content-Type'] = raw.type || 'application/octet-stream'; }
  const r = await fetch(path, opt);
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && !/\/api\/(login|setup)$/.test(path)) { hooks.login(); throw new Error('Please sign in.'); }
  if (!r.ok) throw Object.assign(new Error(j.error || `Error ${r.status}`), { status: r.status, data: j });
  return j;
}
export const B = (p = '') => `/api/books/${S.book.id}${p}`;

// ---- the book in memory ----
export const sceneOf = id => (S.book && S.book.scenes[id] && !S.book.scenes[id].trashed ? S.book.scenes[id] : null);
export const chapterOf = sid => S.book.chapters.find(c => c.scenes.includes(sid));
export const entryOf = id => S.book.bible.find(e => e.id === id);
export const allScenes = () => S.book.chapters.flatMap(c => c.scenes.map(sceneOf).filter(Boolean));
export const chapterWords = c => c.scenes.reduce((n, sid) => n + ((sceneOf(sid) || {}).words || 0), 0);
export const bookWords = () => allScenes().reduce((n, s) => n + (s.words || 0), 0);
export const STATUSES = [['idea', 'Idea'], ['drafting', 'Drafting'], ['revised', 'Revised'], ['done', 'Done']];
export const statusName = s => (STATUSES.find(x => x[0] === s) || STATUSES[0])[1];
export const KINDS = [['character', 'Characters', 'Character'], ['place', 'Places', 'Place'], ['lore', 'Lore', 'Lore']];
export const COLORS = ['#8A2E28', '#5B6B4E', '#C9902E', '#5E7391', '#7A4E7E', '#2F6F6A', '#C9BBA3', '#4A403A'];
export const initials = name => { const w = String(name || '?').replace(/^(the|a|an)\s+/i, '').trim().split(/\s+/); return (w[0] || '?')[0].toUpperCase(); };
export function avatar(e, size = 30) {
  if (!e) return '';
  if (e.image) return `<span class="avatar" style="width:${size}px;height:${size}px"><img src="${B('/files/' + e.image)}" alt=""></span>`;
  const bg = e.color || (e.kind === 'place' ? '#C9BBA3' : e.kind === 'lore' ? '#5E7391' : '#8A2E28');
  const light = ['#C9BBA3', '#C9902E'].includes(bg);
  return `<span class="avatar" style="width:${size}px;height:${size}px;background:${bg};color:${light ? '#2B2521' : '#FFF8F0'}">${esc(initials(e.name))}</span>`;
}
export function tagName(t) {
  const [k, id] = String(t).split(':');
  if (k === 'b') { const e = entryOf(id); return e ? e.name : null; }
  if (k === 'c') { const c = S.book.chapters.find(x => x.id === id); return c ? c.title : null; }
  if (k === 's') { const s = sceneOf(id); return s ? s.title : null; }
  return null;
}

// ---- toast ----
let toastT = 0;
export function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms);
}

// ---- popover menus ----
let openPop = null;
export function closePop() { if (openPop) { openPop.remove(); openPop = null; } }
addEventListener('pointerdown', e => { if (openPop && !openPop.contains(e.target) && !e.target.closest('[data-pop-owner]')) closePop(); }, true);
addEventListener('keydown', e => { if (e.key === 'Escape' && openPop) { closePop(); } });
addEventListener('resize', closePop);
// items: [{ label, icon, on, check, danger }] | 'sep' | { head }
export function menu(anchor, items, { html } = {}) {
  if (openPop && openPop._anchor === anchor) { closePop(); return null; }
  closePop();
  const p = document.createElement('div'); p.className = 'pop'; p.setAttribute('role', 'menu'); p._anchor = anchor;
  if (html) p.innerHTML = html;
  else items.forEach(it => {
    if (it === 'sep') { p.insertAdjacentHTML('beforeend', '<div class="sep"></div>'); return; }
    if (it.head) { p.insertAdjacentHTML('beforeend', `<div class="hd cap">${esc(it.head)}</div>`); return; }
    const b = document.createElement('button'); b.type = 'button'; b.className = 'it' + (it.danger ? ' btn danger' : ''); b.setAttribute('role', 'menuitem');
    b.innerHTML = `${it.icon ? ic(it.icon) : ''}<span>${esc(it.label)}</span>${it.check ? `<span class="chk">${ic('check')}</span>` : ''}`;
    b.onclick = () => { closePop(); it.on && it.on(); };
    p.appendChild(b);
  });
  document.body.appendChild(p);
  const r = anchor.getBoundingClientRect(), w = p.offsetWidth, h = p.offsetHeight;
  let x = Math.min(r.left, innerWidth - w - 12), y = r.bottom + 6;
  if (y + h > innerHeight - 12) y = Math.max(12, r.top - h - 6);
  p.style.left = Math.max(12, x) + 'px'; p.style.top = y + 'px';
  openPop = p;
  const first = p.querySelector('button, input'); if (first && !html) first.focus();
  return p;
}

// ---- dialogs ----
export function dialog(html, { wide, onOpen } = {}) {
  return new Promise(resolve => {
    const d = document.createElement('dialog'); if (wide) d.className = 'wide';
    d.innerHTML = html; document.body.appendChild(d);
    let value = null;
    d.addEventListener('close', () => { d.remove(); resolve(value); });
    d.addEventListener('click', e => { if (e.target === d) d.close(); });
    const f = d.querySelector('form');
    if (f) f.addEventListener('submit', e => {
      e.preventDefault();
      const btn = e.submitter; if (btn && btn.value === 'cancel') { d.close(); return; }
      value = Object.fromEntries(new FormData(f)); if (btn && btn.name) value[btn.name] = btn.value; d.close();
    });
    d.showModal();
    onOpen && onOpen(d, v => { value = v; d.close(); });
  });
}
export async function ask(title, { value = '', label = '', ok = 'Save', multiline, placeholder = '' } = {}) {
  const r = await dialog(`<form><h2>${esc(title)}</h2><label><span class="label">${esc(label)}</span>${multiline ? `<textarea class="field" name="v" rows="5" placeholder="${esc(placeholder)}">${esc(value)}</textarea>` : `<input class="field" name="v" value="${esc(value)}" placeholder="${esc(placeholder)}" autofocus>`}</label><div class="acts"><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary">${esc(ok)}</button></div></form>`);
  return r ? r.v.trim() : null;
}
export async function confirmIt(title, text, ok = 'Delete') {
  const r = await dialog(`<form><h2>${esc(title)}</h2><p style="margin:0;color:var(--ink2)">${esc(text)}</p><div class="acts"><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" name="go" value="1">${esc(ok)}</button></div></form>`);
  return !!(r && r.go);
}

export function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return `${m} min`;
  const h = Math.round(m / 60); if (h < 24) return `${h} h`;
  const d = new Date(ms), days = Math.round(h / 24);
  if (days < 7) return d.toLocaleDateString('en-US', { weekday: 'short' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
export const countWords = s => (String(s).match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;

export async function upload(file) {
  const r = await fetch(B(`/files?name=${encodeURIComponent(file.name || 'file')}`), { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Upload failed');
  return j;
}
export const pickFile = accept => new Promise(res => { const i = document.createElement('input'); i.type = 'file'; if (accept) i.accept = accept; i.onchange = () => res(i.files[0] || null); i.click(); });
export const store = {
  get(k, d) { try { const v = localStorage.getItem('quire.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('quire.' + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem('quire.' + k); } catch {} },
};
