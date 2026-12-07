// Quire: starts the app, draws the top bar and phone tabs, and switches between views.
import { S, $, api, B, esc, ic, num, hooks, toast, menu, dialog, ask, confirmIt, phone, store, bookWords, sceneOf, chapterOf } from './core.js';
import * as write from './write.js';
import { renderCork, renderOutline, goals } from './plan.js';
import * as bible from './bible.js';
import * as notes from './notes.js';
import { renderAsk } from './assist.js';
import { timerHtml, wireTimer } from './timer.js';
import { openReader, closeReader } from './reader.js';
import * as listen from './listen.js';

const app = $('#app');
const VIEWS = [['write', 'Write', 'pen'], ['cork', 'Corkboard', 'grid'], ['outline', 'Outline', 'list'], ['bible', 'Story bible', 'people'], ['notes', 'Notes', 'note'], ['listen', 'Listen', 'headphones']];
const TABS = [['notes', 'Notes', 'note'], ['bible', 'Bible', 'people'], ['write', 'Write', 'pen'], ['cork', 'Plan', 'grid'], ['ask', 'Ask', 'spark']];
let config = {}, wasPhone = phone();

// ---- theme ----
function applyLook() {
  const s = S.settings, dark = s.theme === 'night' || (s.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'night' : 'paper';
  document.documentElement.dataset.font = s.font || 'literata';
  document.documentElement.style.setProperty('--page-size', (s.size || 18) + 'px');
  $('meta[name=theme-color]').content = dark ? '#25201C' : '#F6F0E4';
  if (window.QuireNative) try { QuireNative.setTheme(dark); } catch {}
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyLook);

// ---- sign in ----
function login() {
  document.body.classList.remove('focus');
  app.innerHTML = `<div class="login"><form id="lf"><div class="brand">Quire</div>
${config.firstRun ? `<p>Welcome. Make your account. This is your private writing desk, so only you will sign in.</p>
<label><span class="label">Your name (used as the author on exports)</span><input class="field" name="name" autocomplete="name" required></label>
<label><span class="label">Password</span><input class="field" type="password" name="password" autocomplete="new-password" minlength="6" required></label>`
    : `<p>${config.name ? 'Welcome back, ' + esc(config.name.split(' ')[0]) + '.' : 'Welcome back.'}</p>
<label><span class="label">Password</span><input class="field" type="password" name="password" autocomplete="current-password" required autofocus></label>`}
<div class="err" id="lerr" role="alert"></div><button class="btn primary">${config.firstRun ? 'Make my account' : 'Sign in'}</button></form></div>`;
  $('#lf').addEventListener('submit', async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try { await api(config.firstRun ? '/api/setup' : '/api/login', { method: 'POST', body: f }); config.firstRun = false; start(); }
    catch (err) { $('#lerr').textContent = err.message; }
  });
}
hooks.login = login;

// ---- loading a book ----
async function loadBook(id) {
  const r = await api(`/api/books/${id}`);
  S.book = r.book; S.stats = r.stats; S.scene = null; S.entry = null;
  store.set('book', id);
  api('/api/settings', { method: 'PUT', body: { lastBook: id } }).catch(() => {});
}
async function start() {
  try {
    S.settings = await api('/api/settings'); applyLook();
    let books = await api('/api/books');
    if (!books.length) { await api('/api/books', { method: 'POST', body: { title: 'My first book' } }); books = await api('/api/books'); }
    const want = store.get('book') || S.settings.lastBook;
    await loadBook((books.find(b => b.id === want) || books[0]).id);
    S.view = store.get('view', phone() ? 'notes' : 'write');
    if (!phone() && S.view === 'ask') S.view = 'write';
    shell(); render();
  } catch (e) { if (!/sign in/i.test(e.message)) { app.innerHTML = `<div class="login"><form><div class="brand">Quire</div><p>${esc(e.message)}</p><button class="btn" type="button" onclick="location.reload()">Try again</button></form></div>`; } }
}

// ---- the frame ----
function shell() {
  app.innerHTML = `<header class="top" id="top"></header><div id="view"></div><nav class="tabs" id="tabs" aria-label="Main"></nav>`;
  header(); tabs();
}
function header() {
  const top = $('#top'); if (!top || !S.book) return;
  const today = (S.stats ? S.stats.today : 0) + write.liveDelta(), goal = S.stats ? S.stats.dailyGoal : 0;
  const pct = goal ? Math.min(100, Math.round(today / goal * 100)) : 0;
  const timerEl = $('#timer', top);
  const key = [S.book.id, S.view, S.book.title, !!goal].join('|');
  if (timerEl && top.dataset.key === key) {
    // only update the numbers, so the timer and menus aren't disturbed while typing
    const g = $('#goaltxt', top); if (g) g.textContent = `${num(today)}${goal ? ' / ' + num(goal) : ''} today`;
    const m = $('#goalbar', top); if (m) { m.style.width = pct + '%'; m.parentElement.classList.toggle('good', pct >= 100); }
    return;
  }
  top.dataset.key = key;
  top.innerHTML = `<span class="brand">Quire</span>
<button class="bookbtn" id="bookbtn" data-pop-owner aria-label="Books"><span>${esc(S.book.title)}</span>${ic('chev')}</button>
<nav class="views" aria-label="Views">${VIEWS.map(([k, n]) => `<button data-view="${k}"${S.view === k ? ' aria-current="page"' : ''}>${n}</button>`).join('')}</nav>
<span class="grow"></span>
<button class="goal" id="goalbtn" aria-label="Goals"><span id="goaltxt">${num(today)}${goal ? ' / ' + num(goal) : ''} today</span>${goal ? `<span class="meter${pct >= 100 ? ' good' : ''}"><i id="goalbar" style="width:${pct}%"></i></span>` : ''}</button>
${timerHtml()}
<button class="btn icon desk-only" id="focusbtn" aria-label="Focus mode" title="Focus mode">${ic('focus')}</button>
<button class="btn primary desk-only" id="exportbtn" data-pop-owner>${ic('download')} Export</button>
<button class="btn icon ghost" id="menubtn" data-pop-owner aria-label="Menu">${ic('menu')}</button>`;
  top.querySelectorAll('.views button').forEach(b => b.onclick = () => go(b.dataset.view));
  $('#bookbtn').onclick = e => bookMenu(e.currentTarget);
  $('#goalbtn').onclick = goals;
  $('#focusbtn').onclick = () => { if (S.view !== 'write') go('write'); document.body.classList.toggle('focus'); };
  $('#exportbtn').onclick = e => exportMenu(e.currentTarget);
  $('#menubtn').onclick = e => appMenu(e.currentTarget);
  wireTimer(top);
}
hooks.header = header;
function tabs() {
  const t = $('#tabs'); if (!t) return;
  const cur = S.view === 'outline' ? 'cork' : S.view;
  t.innerHTML = TABS.map(([k, n, i]) => `<button data-view="${k}"${cur === k ? ' aria-current="page"' : ''}>${ic(i)}<span>${n}</span></button>`).join('');
  t.querySelectorAll('button').forEach(b => b.onclick = () => go(b.dataset.view));
}
async function go(view) {
  if (S.view === 'write') await write.flush();
  if (view === 'bible' && S.view !== 'bible' && phone()) S.entry = null;
  S.view = view; store.set('view', view);
  render();
}

function render() {
  const v = $('#view'); if (!v || !S.book) return;
  if (!phone() && S.view === 'ask') S.view = 'write';
  if (S.view !== 'write') document.body.classList.remove('focus');
  document.querySelectorAll('.scrim').forEach(x => x.remove());
  if (S.scene && !sceneOf(S.scene)) S.scene = null;
  header(); tabs();
  document.title = `${S.book.title} · Quire`;
  const views = { write: write.render, cork: renderCork, outline: renderOutline, bible: bible.render, notes: notes.render, ask: renderAsk, listen: listen.render };
  if (phone() && S.view === 'cork') {
    // Plan on a phone: corkboard with a switch to the outline
    v.innerHTML = '<div style="flex:1;display:flex;flex-direction:column;min-height:0"><div class="phonebar"><button class="btn small" data-p="cork" aria-pressed="true">Corkboard</button><button class="btn small" data-p="outline">Outline</button></div><div id="pv" style="flex:1;display:flex;min-height:0;overflow:auto"></div></div>';
    v.querySelectorAll('[data-p]').forEach(b => b.onclick = () => go(b.dataset.p));
    renderCork($('#pv')); return;
  }
  if (phone() && S.view === 'outline') {
    v.innerHTML = '<div style="flex:1;display:flex;flex-direction:column;min-height:0"><div class="phonebar"><button class="btn small" data-p="cork">Corkboard</button><button class="btn small" data-p="outline" aria-pressed="true">Outline</button></div><div id="pv" style="flex:1;display:flex;min-height:0;overflow:auto"></div></div>';
    v.querySelectorAll('[data-p]').forEach(b => b.onclick = () => go(b.dataset.p));
    renderOutline($('#pv')); return;
  }
  (views[S.view] || write.render)(v);
}
hooks.render = render;
addEventListener('resize', () => { const p = phone(); if (p !== wasPhone) { wasPhone = p; write.flush().then(render); } });

// ---- menus ----
async function bookMenu(anchor) {
  const books = await api('/api/books');
  menu(anchor, [
    { head: 'Your books' },
    ...books.map(b => ({ label: `${b.title} · ${num(b.words)} words`, icon: 'book', check: b.id === S.book.id, on: async () => { await write.flush(); await loadBook(b.id); render(); } })),
    'sep',
    { label: 'New book', icon: 'plus', on: newBook },
    { label: 'Book details', icon: 'pen', on: bookDetails },
  ]);
}
async function newBook() {
  const r = await dialog(`<form><h2>New book</h2><label><span class="label">Title</span><input class="field" name="title" required autofocus></label><label><span class="label">Author</span><input class="field" name="author" value="${esc(S.settings.name || '')}"></label><div class="acts"><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary">Make it</button></div></form>`);
  if (!r) return;
  await write.flush();
  const b = await api('/api/books', { method: 'POST', body: r });
  await loadBook(b.id); S.view = 'write'; render(); toast('New book ready');
}
async function bookDetails() {
  const b = S.book;
  const r = await dialog(`<form><h2>Book details</h2>
<label><span class="label">Title</span><input class="field" name="title" value="${esc(b.title)}" required></label>
<label><span class="label">Author (shown on exports)</span><input class="field" name="author" value="${esc(b.author)}"></label>
<div class="row"><label><span class="label">Word target</span><input class="field" name="target" inputmode="numeric" value="${b.target || ''}"></label><label><span class="label">Deadline</span><input class="field" type="date" name="deadline" value="${esc(b.deadline)}"></label></div>
<div class="acts"><button class="btn danger" name="del" value="1" formnovalidate style="margin-right:auto">${ic('trash')} Delete book</button><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary">Save</button></div></form>`);
  if (!r) return;
  if (r.del) {
    if (!(await confirmIt(`Delete “${b.title}”?`, 'The book disappears from Quire. Its files stay on the server, so it can be brought back by hand if you change your mind.', 'Delete book'))) return;
    await api(B(), { method: 'DELETE' }); store.del('book'); start(); return;
  }
  Object.assign(S.book, await api(B(), { method: 'PUT', body: r })); render();
}
function exportMenu(anchor) {
  const empty = !bookWords();
  menu(anchor, [
    { label: 'Preview the ebook', icon: 'book', on: () => openReader(write.flush) },
    'sep',
    { head: 'Export the manuscript' },
    { label: 'Word document (.docx)', icon: 'file', on: () => dl('docx') },
    { label: 'Ebook (.epub)', icon: 'book', on: () => dl('epub') },
    { label: 'PDF, book size (6 × 9 in)', icon: 'download', on: () => open(B('/export/print?size=book'), '_blank') },
    { label: 'PDF, letter paper', icon: 'download', on: () => open(B('/export/print?size=letter'), '_blank') },
  ]);
  if (empty) toast('Nothing written yet, so the export will be empty.');
}
async function dl(kind) {
  await write.flush();
  const a = document.createElement('a'); a.href = B('/export/' + kind); a.download = ''; document.body.appendChild(a); a.click(); a.remove();
}
function appMenu(anchor) {
  const s = S.settings;
  const set = async patch => { S.settings = await api('/api/settings', { method: 'PUT', body: patch }); applyLook(); };
  menu(anchor, [
    ...(phone() ? [{ label: 'Listen to the book', icon: 'headphones', on: () => go('listen') }, { label: 'Export', icon: 'download', on: () => setTimeout(() => exportMenu(anchor), 0) }, { label: 'Goals', icon: 'check', on: goals }] : []),
    { head: 'Look' },
    { label: 'Paper', icon: 'sun', check: s.theme === 'paper', on: () => set({ theme: 'paper' }) },
    { label: 'Night', icon: 'moon', check: s.theme === 'night', on: () => set({ theme: 'night' }) },
    { label: 'Match my device', icon: 'side', check: s.theme === 'auto', on: () => set({ theme: 'auto' }) },
    { label: 'Writing text…', icon: 'pen', on: textLook },
    'sep',
    { label: 'Trash', icon: 'trash', on: trash },
    { label: 'Change password', icon: 'info', on: password },
    { label: 'Sign out', icon: 'left', on: async () => { await write.flush(); await api('/api/logout', { method: 'POST' }); location.reload(); } },
    ...(!window.QuireNative && /Android/i.test(navigator.userAgent) ? [{ label: 'Get the Android app', icon: 'download', on: () => { location.href = '/quire.apk'; } }] : []),
    { head: `Quire ${config.version || ''}${window.QuireNative ? ' · app ' + QuireNative.version() : ''}` },
  ]);
}
async function textLook() {
  const s = S.settings;
  const r = await dialog(`<form><h2>Writing text</h2>
<label><span class="label">Typeface</span><select class="field" name="font"><option value="literata"${s.font !== 'garamond' && s.font !== 'sans' ? ' selected' : ''}>Literata (default)</option><option value="garamond"${s.font === 'garamond' ? ' selected' : ''}>EB Garamond</option><option value="sans"${s.font === 'sans' ? ' selected' : ''}>Inter (no serifs)</option></select></label>
<label><span class="label">Size</span><input type="range" name="size" min="14" max="26" value="${s.size || 18}" style="width:100%"></label>
<div class="acts"><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary">Save</button></div></form>`);
  if (!r) return;
  S.settings = await api('/api/settings', { method: 'PUT', body: { font: r.font, size: +r.size } }); applyLook();
}
async function trash() {
  const list = await api(B('/trash'));
  await dialog(`<div class="dl"><h2>Trash</h2>${list.length ? list.map(s => `<div class="row" style="flex-wrap:nowrap"><span style="flex:1">${esc(s.title)} <span style="color:var(--muted)">· ${num(s.words)} words</span></span><button class="btn small" style="flex:none" data-r="${s.id}">${ic('undo')} Put back</button></div>`).join('') : '<p style="margin:0;color:var(--muted)">Nothing in the trash.</p>'}<div class="acts"><button class="btn" data-k="close">Close</button></div></div>`, {
    onOpen(d, done) {
      d.addEventListener('click', async e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.k) return done(null);
        const r = await api(B(`/scenes/${b.dataset.r}/restore`), { method: 'POST' });
        S.book.scenes[r.scene.id] = r.scene; S.book.chapters = r.chapters;
        b.closest('.row').remove(); toast(`Put back at the end of “${(chapterOf(r.scene.id) || {}).title}”`); render();
      });
    },
  });
}
async function password() {
  const r = await dialog(`<form><h2>Change password</h2><label><span class="label">Current password</span><input class="field" type="password" name="current" required autocomplete="current-password"></label><label><span class="label">New password</span><input class="field" type="password" name="password" minlength="6" required autocomplete="new-password"></label><p style="margin:0;color:var(--ink2);font-size:13px">Other devices will need to sign in again.</p><div class="acts"><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary">Change</button></div></form>`);
  if (!r) return;
  try { await api('/api/password', { method: 'POST', body: r }); toast('Password changed'); } catch (e) { toast(e.message); }
}

// ---- hooks for the Android app ----
// back button: close whatever is open first, then step back to Notes; false lets the app go to the background
window.quireBack = () => {
  if (document.querySelector('.pop')) { document.querySelector('.pop').remove(); return true; }
  if (closeReader()) return true;
  const d = document.querySelector('dialog[open]'); if (d) { d.close(); return true; }
  const pop = document.querySelector('.pop'); if (pop) { pop.remove(); return true; }
  const sc = document.querySelector('.scrim'); if (sc) { sc.click(); return true; }
  if (document.body.classList.contains('focus')) { document.body.classList.remove('focus'); return true; }
  if (!S.book) return false;
  if (S.view === 'bible' && S.entry && phone()) { S.entry = null; render(); return true; }
  if (S.view === 'outline') { go('cork'); return true; }
  if (S.view !== 'notes') { go('notes'); return true; }
  return false;
};
// text shared from another app lands in the quick note box
window.quireShared = text => {
  if (!S.book || !$('#view')) return false;
  const d = store.get('notedraft', { text: '', tags: [] });
  d.text = (d.text ? d.text + '\n\n' : '') + String(text || '').trim();
  store.set('notedraft', d);
  notes.resetDraft && notes.resetDraft();
  go('notes'); toast('Added to a new note. Tap Save to keep it.');
  return true;
};
window.quireFlush = () => { write.flush(); };

// keyboard: Ctrl/Cmd+1..6 switch views on desktop
addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || !S.book) return;
  const i = +e.key; if (i >= 1 && i <= VIEWS.length) { e.preventDefault(); go(VIEWS[i - 1][0]); }
});

(async () => {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  try { config = await (await fetch('/api/config')).json(); } catch { config = {}; }
  const r = await fetch('/api/settings');
  if (r.status === 401 || config.firstRun) login(); else start();
})();
void ask;
