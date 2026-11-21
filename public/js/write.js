// The Write view: binder on the left, the page in the middle, scene details and the assistant on the right.
import { S, $, $$, api, B, esc, ic, num, sceneOf, chapterOf, entryOf, chapterWords, statusName, STATUSES, hooks, toast, menu, phone, store, avatar, countWords, dialog } from './core.js';
import { addScene, addChapter, sceneMenu, chapterMenu, enableDrag, patchScene } from './ops.js';
import { assistPanel, wireAssist } from './assist.js';

// ---- the scene being edited ----
const ed = { sid: null, base: null, dirty: false, words: 0, saved: 0, timer: 0, saving: false, el: null, range: null };
export const liveDelta = () => (ed.sid && ed.dirty ? ed.words - ed.saved : 0);
const shut = new Set(store.get('shut', []));

export function currentScene() {
  if (S.scene && sceneOf(S.scene)) return S.scene;
  const last = store.get('scene.' + S.book.id);
  if (last && sceneOf(last)) return (S.scene = last);
  const first = S.book.chapters.flatMap(c => c.scenes)[0];
  return (S.scene = first || null);
}

function binderHtml() {
  const b = S.book;
  let h = `<div class="cap">Manuscript</div>`;
  for (const c of b.chapters) {
    const isShut = shut.has(c.id);
    h += `<div class="b-ch${isShut ? ' shut' : ''}" draggable="${phone() ? 'false' : 'true'}" data-drag-cid="${c.id}" data-drop-cid="${c.id}" data-drop-chapter="${c.id}">
<button class="tw" data-act="twist" data-cid="${c.id}" aria-label="${isShut ? 'Show' : 'Hide'} scenes in ${esc(c.title)}" aria-expanded="${!isShut}">${ic('chev')}</button>
<span>${esc(c.title)}</span><span class="n">${fmtK(chapterWords(c))}</span>
<button class="more" data-act="chmenu" data-cid="${c.id}" data-pop-owner aria-label="Chapter options">${ic('more')}</button></div>`;
    if (isShut) continue;
    for (const sid of c.scenes) {
      const s = sceneOf(sid); if (!s) continue;
      h += `<div class="b-sc${sid === S.scene ? ' on' : ''}" role="button" tabindex="0" data-act="open" data-sid="${sid}" draggable="${phone() ? 'false' : 'true'}" data-drag-sid="${sid}" data-drop-sid="${sid}">
<span class="dot ${s.status}" aria-hidden="true"></span><span class="t">${esc(s.title)}</span><span class="n">${s.words ? num(s.words) : '·'}</span>
<button class="more" data-act="scmenu" data-sid="${sid}" data-pop-owner aria-label="Scene options">${ic('more')}</button></div>`;
    }
    h += `<button class="b-add" data-act="addscene" data-cid="${c.id}">+ Scene</button>`;
  }
  h += `<button class="b-add" style="margin-left:6px" data-act="addchapter">+ Chapter</button>`;
  const ent = k => b.bible.filter(e => e.kind === k).length;
  h += `<div class="cap" style="margin-top:18px">Story bible</div>
<button class="b-sc" data-act="go" data-view="bible" data-kind="character"><span class="t">Characters</span><span class="n">${ent('character')}</span></button>
<button class="b-sc" data-act="go" data-view="bible" data-kind="place"><span class="t">Places</span><span class="n">${ent('place')}</span></button>
<button class="b-sc" data-act="go" data-view="bible" data-kind="lore"><span class="t">Lore</span><span class="n">${ent('lore')}</span></button>
<button class="b-sc" data-act="go" data-view="bible" data-kind="research"><span class="t">Research</span><span class="n">${b.research.length}</span></button>
<button class="b-sc" data-act="go" data-view="notes"><span class="t">Notes</span><span class="n">${b.notes.length}</span></button>`;
  return h;
}
const fmtK = n => (n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(n || ''));

function inspectorHtml(s) {
  if (!s) return '';
  const links = (s.links || []).map(entryOf).filter(Boolean);
  const w = ed.sid === s.id ? ed.words : s.words;
  const pct = s.goal ? Math.min(100, Math.round(w / s.goal * 100)) : 0;
  return `<section><label class="cap" for="syn">Synopsis</label>
<textarea id="syn" class="field syn" rows="4" data-field="synopsis" placeholder="What happens in this scene?">${esc(s.synopsis)}</textarea></section>
<section><div class="row">
<label><span class="label">Status</span><select class="field" data-field="status">${STATUSES.map(([k, n]) => `<option value="${k}"${s.status === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
<label><span class="label">Point of view</span><input class="field" data-field="pov" value="${esc(s.pov)}" list="povs" placeholder="Who?"></label></div>
<datalist id="povs">${S.book.bible.filter(e => e.kind === 'character').map(e => `<option value="${esc(e.name)}">`).join('')}</datalist>
<div class="row"><label><span class="label">Word goal for this scene</span><input class="field" data-field="goal" inputmode="numeric" value="${s.goal || ''}" placeholder="e.g. 1500"></label>
<div><span class="label">&nbsp;</span><div style="font-size:13px;color:var(--ink2)" id="sgoal">${num(w)}${s.goal ? ' / ' + num(s.goal) : ' words'}</div>${s.goal ? `<div class="meter${pct >= 100 ? ' good' : ''}" style="margin-top:6px"><i style="width:${pct}%"></i></div>` : ''}</div></div></section>
<section><div class="row" style="justify-content:space-between"><span class="cap" style="flex:none">In this scene</span><button class="btn small ghost" style="flex:none" data-act="link" data-pop-owner>${ic('plus')} Add</button></div>
<div class="who">${links.length ? links.map(e => `<div class="who-item"><button class="linkbtn" style="display:flex;gap:10px;align-items:center;color:var(--ink);flex:1" data-act="entry" data-eid="${e.id}">${avatar(e, 28)}${esc(e.name)}</button><button class="x" data-act="unlink" data-eid="${e.id}" aria-label="Remove ${esc(e.name)} from this scene">${ic('x')}</button></div>`).join('') : '<span style="color:var(--muted);font-size:13px">Link characters, places and lore that appear here.</span>'}</div></section>
<section><button class="btn small" data-act="snaps">${ic('history')} Snapshots</button></section>
${phone() ? '' : assistPanel()}`;
}

export function render(root) {
  const sid = currentScene(), s = sceneOf(sid);
  const ch = s && chapterOf(sid);
  const ci = ch ? S.book.chapters.indexOf(ch) + 1 : 0, si = ch ? ch.scenes.indexOf(sid) + 1 : 0;
  root.innerHTML = `<div class="write" id="write">
<aside class="binder" aria-label="Binder">${binderHtml()}</aside>
<div class="wcol">
${phone() ? `<div class="phonebar"><button class="btn small" data-act="binder">${ic('list')} Scenes</button><button class="btn small" data-act="insp">${ic('info')} Details</button><button class="btn small" data-act="ask" data-a="continuity">Check</button><button class="btn small" data-act="ask" data-a="reword">Reword</button><button class="btn small" data-act="ask" data-a="brainstorm">Next beat?</button></div>` : ''}
<main class="desk">${s ? `<article class="page">
<div class="crumb"><span>Chapter ${ci} · Scene ${si}</span><span class="save" id="savestate" aria-live="polite"></span></div>
<input class="scene-title" id="stitle" value="${esc(s.title)}" aria-label="Scene title">
<div class="fmt" role="toolbar" aria-label="Formatting">
<button data-act="fmt" data-c="bold" aria-label="Bold"><b>B</b></button><button data-act="fmt" data-c="italic" aria-label="Italic"><i>I</i></button><button data-act="fmt" data-c="underline" aria-label="Underline"><u>U</u></button>
<button data-act="fmt" data-c="hr" aria-label="Scene break">* * *</button><button data-act="focus" aria-label="Focus mode">${ic('focus')}</button></div>
<div class="editor" id="editor" contenteditable="true" spellcheck="true" role="textbox" aria-multiline="true" aria-label="Scene text"></div>
</article>` : `<div class="empty" style="margin-top:20vh">No scenes yet.<br><br><button class="btn primary" data-act="addscene" data-cid="${(S.book.chapters[0] || {}).id || ''}">+ New scene</button></div>`}</main></div>
<aside class="inspector" aria-label="Scene details">${inspectorHtml(s)}</aside>
</div>`;
  const w = $('#write', root);
  if (!phone()) enableDrag($('.binder', w));
  w.addEventListener('click', onClick);
  w.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.b-sc[role=button]')) { e.preventDefault(); e.target.click(); } });
  w.addEventListener('change', onField);
  wireAssist(w);
  if (s) loadScene(sid);
  else ed.sid = null;
}

async function onField(e) {
  const f = e.target.dataset.field; if (!f || !S.scene) return;
  try { await patchScene(S.scene, { [f]: e.target.value }); if (f === 'status' || f === 'goal') refreshSide(); }
  catch (err) { toast(err.message); }
}

function refreshSide() {
  const w = $('#write'); if (!w) return;
  $('.binder', w).innerHTML = binderHtml();
  const insp = $('.inspector', w), keep = insp.querySelector('.assist');
  const s = sceneOf(S.scene);
  const scroll = insp.scrollTop;
  insp.innerHTML = inspectorHtml(s);
  if (keep) { const fresh = insp.querySelector('.assist'); if (fresh) fresh.replaceWith(keep); }
  insp.scrollTop = scroll;
}
export const refresh = refreshSide;

async function onClick(e) {
  const t = e.target.closest('[data-act]'); if (!t) return;
  const a = t.dataset.act, w = $('#write');
  if (a === 'open') {
    if (e.target.closest('.more')) return;
    await openScene(t.dataset.sid); w.classList.remove('show-binder'); $('.scrim') && $('.scrim').remove();
  }
  else if (a === 'twist') { const c = t.dataset.cid; shut.has(c) ? shut.delete(c) : shut.add(c); store.set('shut', [...shut]); $('.binder', w).innerHTML = binderHtml(); }
  else if (a === 'chmenu') chapterMenu(t, t.dataset.cid);
  else if (a === 'scmenu') { e.stopPropagation(); sceneMenu(t, t.dataset.sid); }
  else if (a === 'addscene') { await flush(); addScene(t.dataset.cid); }
  else if (a === 'addchapter') addChapter();
  else if (a === 'go') { S.view = t.dataset.view; if (t.dataset.kind) { S.kind = t.dataset.kind; S.entry = null; } hooks.render(); }
  else if (a === 'entry') { S.view = 'bible'; S.entry = t.dataset.eid; S.kind = (entryOf(t.dataset.eid) || {}).kind || 'character'; hooks.render(); }
  else if (a === 'link') linkMenu(t);
  else if (a === 'unlink') { const s = sceneOf(S.scene); await patchScene(S.scene, { links: s.links.filter(x => x !== t.dataset.eid) }); refreshSide(); }
  else if (a === 'snaps') snapshots();
  else if (a === 'fmt') fmt(t.dataset.c);
  else if (a === 'focus') { document.body.classList.toggle('focus'); if (document.body.classList.contains('focus')) toast('Focus mode. Press Esc to leave.'); }
  else if (a === 'binder' || a === 'insp') {
    w.classList.add(a === 'binder' ? 'show-binder' : 'show-insp');
    const sc = document.createElement('div'); sc.className = 'scrim'; sc.onclick = () => { w.classList.remove('show-binder', 'show-insp'); sc.remove(); }; document.body.appendChild(sc);
  }
}
addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('focus')) document.body.classList.remove('focus'); });

function linkMenu(anchor) {
  const s = sceneOf(S.scene); const on = new Set(s.links || []);
  if (!S.book.bible.length) { toast('Add characters or places in the Story bible first.'); return; }
  const items = [];
  for (const [k, name] of [['character', 'Characters'], ['place', 'Places'], ['lore', 'Lore']]) {
    const list = S.book.bible.filter(e => e.kind === k); if (!list.length) continue;
    items.push({ head: name });
    for (const e of list) items.push({ label: e.name, check: on.has(e.id), on: async () => { on.has(e.id) ? on.delete(e.id) : on.add(e.id); await patchScene(S.scene, { links: [...on] }); refreshSide(); } });
  }
  menu(anchor, items);
}

// ---- the editor ----
async function loadScene(sid) {
  const el = $('#editor'); ed.el = el; ed.sid = sid; ed.dirty = false; ed.range = null;
  store.set('scene.' + S.book.id, sid);
  const local = store.get('unsaved.' + S.book.id + '.' + sid);
  el.innerHTML = '<p><br></p>'; el.contentEditable = 'false';
  try {
    const t = await api(B(`/scenes/${sid}/text`));
    if (ed.sid !== sid) return;
    ed.base = t.at; el.innerHTML = t.html || '<p><br></p>';
    if (local && local.base === t.at && local.html !== t.html) { el.innerHTML = local.html; ed.dirty = true; toast('Restored text that hadn’t been saved yet'); schedule(); }
  } catch (e) {
    if (local) { el.innerHTML = local.html; ed.base = local.base; ed.dirty = true; toast('Offline. Showing your last unsaved copy.'); }
    else { toast(e.message); }
  }
  el.contentEditable = 'true';
  ed.saved = sceneOf(sid).words || 0; ed.words = countWords(el.innerText);
  setState(ed.dirty ? 'Not saved yet' : 'Saved');
  wireEditor(el);
  if (!phone() && !el.textContent.trim()) el.focus();
}

function wireEditor(el) {
  el.oninput = () => {
    if (!el.firstElementChild) el.innerHTML = '<p><br></p>';
    ed.dirty = true; ed.words = countWords(el.innerText);
    setState('Not saved yet'); schedule(); hooks.header();
    const g = $('#sgoal'); const s = sceneOf(ed.sid); if (g && s) g.textContent = num(ed.words) + (s.goal ? ' / ' + num(s.goal) : ' words');
    store.set('unsaved.' + S.book.id + '.' + ed.sid, { html: el.innerHTML, base: ed.base });
  };
  el.onpaste = e => {
    e.preventDefault();
    const txt = (e.clipboardData || window.clipboardData).getData('text/plain');
    const paras = txt.replace(/\r/g, '').split(/\n\s*\n|\n/).map(x => x.trim()).filter(Boolean);
    if (paras.length <= 1) document.execCommand('insertText', false, paras[0] || '');
    else document.execCommand('insertHTML', false, paras.map(p => `<p>${esc(p)}</p>`).join(''));
  };
  el.onkeydown = e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); flush(); }
  };
  el.onblur = () => { saveRange(); flush(); };
  $('#stitle').onchange = async e => { const v = e.target.value.trim(); if (!v) return; await patchScene(ed.sid, { title: v }); refreshSide(); };
}
document.addEventListener('selectionchange', () => { if (ed.el && document.activeElement === ed.el) saveRange(); });
document.execCommand && (() => { try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch {} })();
function saveRange() { const sel = getSelection(); if (sel.rangeCount && ed.el && ed.el.contains(sel.anchorNode)) ed.range = sel.getRangeAt(0).cloneRange(); }
export function selectedText() { return ed.range && !ed.range.collapsed ? ed.range.toString() : ''; }

function fmt(c) {
  const el = ed.el; if (!el) return;
  el.focus();
  if (ed.range) { const sel = getSelection(); sel.removeAllRanges(); sel.addRange(ed.range); }
  if (c === 'hr') document.execCommand('insertHTML', false, '<hr><p><br></p>');
  else document.execCommand(c);
  el.oninput();
}

// put the assistant's text into the scene, at the cursor (or the end)
export function insertText(text, replaceSelection) {
  const el = ed.el; if (!el) { toast('Open a scene first.'); return; }
  const paras = String(text).replace(/\r/g, '').split(/\n\s*\n|\n/).map(x => x.trim()).filter(Boolean);
  el.focus();
  const sel = getSelection(); sel.removeAllRanges();
  if (ed.range && el.contains(ed.range.startContainer)) sel.addRange(ed.range);
  else { const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); sel.addRange(r); }
  if (replaceSelection && paras.length === 1) document.execCommand('insertText', false, paras[0]);
  else document.execCommand('insertHTML', false, paras.map(p => `<p>${esc(p)}</p>`).join(''));
  el.oninput();
}

function schedule() { clearTimeout(ed.timer); ed.timer = setTimeout(flush, 1200); }
function setState(t) { const x = $('#savestate'); if (x) x.textContent = t; }

export async function flush() {
  clearTimeout(ed.timer);
  if (!ed.sid || !ed.dirty || !ed.el) return;
  if (ed.saving) { schedule(); return; }
  ed.saving = true;
  const sid = ed.sid, html = ed.el.innerHTML, words = ed.words;
  setState('Saving…');
  try {
    const r = await api(B(`/scenes/${sid}/text`), { method: 'PUT', body: { html, base: ed.base } });
    if (ed.sid === sid) { ed.base = r.at; ed.saved = r.words; if (ed.el.innerHTML === html) { ed.dirty = false; setState('Saved'); } else schedule(); }
    const s = S.book.scenes[sid]; if (s) { s.words = r.words; s.textAt = r.at; }
    if (S.stats) S.stats.today = (S.stats.today || 0) + r.delta;
    S.book.history[todayKey()] = r.today;
    store.del('unsaved.' + S.book.id + '.' + sid);
    hooks.header();
    const b = $('.binder'); if (b && !b.matches(':hover')) b.innerHTML = binderHtml();
  } catch (e) {
    if (e.status === 409) {
      store.del('unsaved.' + S.book.id + '.' + sid);
      toast('This scene was changed on another device. Loaded the newer copy; yours is saved in Snapshots.', 6000);
      if (ed.sid === sid) { ed.el.innerHTML = e.data.html || '<p><br></p>'; ed.base = e.data.at; ed.dirty = false; ed.words = countWords(ed.el.innerText); setState('Saved'); }
    } else { setState('Offline, will retry'); setTimeout(() => { if (ed.dirty) flush(); }, 5000); }
  } finally { ed.saving = false; }
  void words;
}
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
addEventListener('beforeunload', e => { if (ed.dirty) { flush(); e.preventDefault(); } });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

export async function openScene(sid) {
  await flush();
  S.scene = sid; S.view = 'write';
  hooks.render();
}

async function snapshots() {
  await flush();
  const sid = ed.sid; if (!sid) return;
  const list = await api(B(`/scenes/${sid}/snapshots`));
  const fmtT = t => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  await dialog(`<div class="dl"><h2>Snapshots of “${esc(sceneOf(sid).title)}”</h2>
<p style="margin:0;color:var(--ink2)">Quire keeps an older copy of a scene about every 30 minutes while you write. Pick one to read it or put it back.</p>
<div class="row" style="align-items:flex-start;flex-wrap:nowrap;gap:14px">
<div style="flex:0 0 190px;display:flex;flex-direction:column;gap:4px;max-height:50vh;overflow:auto" id="snl">${list.length ? list.map(t => `<button class="btn small ghost" style="justify-content:flex-start" data-t="${t}">${fmtT(t)}</button>`).join('') : '<span style="color:var(--muted)">None yet.</span>'}</div>
<div style="flex:1;max-height:50vh;overflow:auto;font:15px/1.6 var(--serif);border-left:1px solid var(--rule2);padding-left:14px" id="snv"><span style="color:var(--muted)">Pick a snapshot.</span></div></div>
<div class="acts"><button class="btn" data-k="take">Take a snapshot now</button><button class="btn primary" data-k="restore" disabled>Put this version back</button><button class="btn" data-k="close">Close</button></div></div>`, {
    wide: true,
    onOpen(d, done) {
      let pick = null;
      d.addEventListener('click', async ev => {
        const b = ev.target.closest('button'); if (!b) return;
        if (b.dataset.t) { pick = b.dataset.t; $$('#snl button', d).forEach(x => x.classList.toggle('on', x === b)); const r = await api(B(`/scenes/${sid}/snapshots/${pick}`)); $('#snv', d).innerHTML = r.html; d.querySelector('[data-k=restore]').disabled = false; }
        if (b.dataset.k === 'close') done(null);
        if (b.dataset.k === 'take') { await api(B(`/scenes/${sid}/snapshots`), { method: 'POST' }); toast('Snapshot saved'); done(null); }
        if (b.dataset.k === 'restore' && pick) {
          await api(B(`/scenes/${sid}/snapshots`), { method: 'POST' });
          const r = await api(B(`/scenes/${sid}/snapshots/${pick}`));
          if (ed.sid === sid) { ed.el.innerHTML = r.html; ed.el.oninput(); await flush(); }
          toast('Older version put back. The version you replaced is in Snapshots.'); done(null);
        }
      });
    },
  });
}
