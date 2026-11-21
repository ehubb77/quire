// Notes: quick capture (typed, voice or photo), tagged to characters, places, chapters or scenes.
import { S, $, api, B, esc, ic, hooks, toast, menu, upload, pickFile, ago, tagName, entryOf, sceneOf, confirmIt, dialog, store } from './core.js';

let filter = 'all', q = '', draft = store.get('notedraft', { text: '', tags: [] }), att = null, rec = null;
const saveDraft = () => store.set('notedraft', draft);
export const resetDraft = () => { draft = store.get('notedraft', { text: '', tags: [] }); };

// a pick-list of everything a note can be tagged with
export function tagMenu(anchor, current, done) {
  const on = new Set(current);
  const items = [];
  const add = (head, list) => { if (!list.length) return; items.push({ head }); list.forEach(([t, label]) => items.push({ label, check: on.has(t), on: () => { on.has(t) ? on.delete(t) : on.add(t); done([...on]); } })); };
  add('Characters', S.book.bible.filter(e => e.kind === 'character').map(e => ['b:' + e.id, e.name]));
  add('Places', S.book.bible.filter(e => e.kind === 'place').map(e => ['b:' + e.id, e.name]));
  add('Lore', S.book.bible.filter(e => e.kind === 'lore').map(e => ['b:' + e.id, e.name]));
  add('Chapters', S.book.chapters.map(c => ['c:' + c.id, c.title]));
  if (S.scene && sceneOf(S.scene)) add('Scene', [['s:' + S.scene, sceneOf(S.scene).title]]);
  if (!items.length) { toast('Add characters, places or chapters first.'); return; }
  menu(anchor, items);
}

const chips = tags => tags.map(t => tagName(t)).filter(Boolean);
function noteHtml(n) {
  const src = n.file ? B('/files/' + n.file) : '';
  return `<div class="note${n.pinned ? ' pin' : ''}" role="button" tabindex="0" data-act="edit" data-id="${n.id}">
${n.text ? `<p>${esc(n.text)}</p>` : ''}
${n.file && /^image\//.test(n.fileType) ? `<img src="${src}" alt="" loading="lazy">` : ''}
${n.file && /^audio\//.test(n.fileType) ? `<audio controls preload="none" src="${src}"></audio>` : ''}
<span class="ft">${n.pinned ? `<span class="chip">${ic('pin')} Pinned</span>` : ''}${chips(n.tags).map(c => `<span class="chip accent">${esc(c)}</span>`).join('')}${!n.tags.length ? '<span class="chip">Unsorted</span>' : ''}<span class="when">${ago(n.at)}</span></span></div>`;
}

function visible() {
  return S.book.notes.filter(n => {
    if (filter === 'unsorted' && n.tags.length) return false;
    if (filter === 'pinned' && !n.pinned) return false;
    if (filter.includes(':') && !n.tags.includes(filter)) return false;
    if (q && !(n.text + ' ' + chips(n.tags).join(' ')).toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, z) => (z.pinned - a.pinned) || (z.at - a.at));
}

function listHtml() {
  const v = visible();
  return v.length ? `<div class="ngrid">${v.map(noteHtml).join('')}</div>` : `<div class="empty">${S.book.notes.length ? 'No notes match.' : 'Jot down ideas, lines of dialogue, details you notice. Tag them to a character or chapter and they show up there too.'}</div>`;
}

export function render(root) {
  const used = new Map();
  for (const n of S.book.notes) for (const t of n.tags) used.set(t, (used.get(t) || 0) + 1);
  const top = [...used.entries()].sort((a, z) => z[1] - a[1]).slice(0, 8).map(([t]) => t).filter(t => tagName(t));
  root.innerHTML = `<div class="notes"><div class="notes-in" id="notes">
<form class="capture" id="cap"><label class="label" for="ntext">Quick note</label>
<textarea id="ntext" placeholder="An idea, a line of dialogue, a detail…">${esc(draft.text)}</textarea>
<div class="att" id="att">${attHtml()}</div>
<div class="row">
<button type="button" class="round${rec ? ' rec' : ''}" data-act="rec" aria-label="${rec ? 'Stop recording' : 'Record a voice note'}">${ic(rec ? 'stop' : 'mic')}</button>
<button type="button" class="round" data-act="photo" aria-label="Add a photo">${ic('cam')}</button>
<button type="button" class="chip" data-act="tag" data-pop-owner style="border:1px dashed var(--rule);background:none">${ic('tag')} ${draft.tags.length ? esc(chips(draft.tags).join(', ')) : 'Link to…'}</button>
<button class="btn primary" style="margin-left:auto">Save</button></div></form>
<div class="filters" role="group" aria-label="Filter notes">
<button class="chip${filter === 'all' ? ' on' : ''}" data-act="filter" data-f="all">All · ${S.book.notes.length}</button>
<button class="chip${filter === 'unsorted' ? ' on' : ''}" data-act="filter" data-f="unsorted">Unsorted · ${S.book.notes.filter(n => !n.tags.length).length}</button>
<button class="chip${filter === 'pinned' ? ' on' : ''}" data-act="filter" data-f="pinned">Pinned</button>
${top.map(t => `<button class="chip${filter === t ? ' on' : ''}" data-act="filter" data-f="${t}">${esc(tagName(t))}</button>`).join('')}
<label class="sr" for="nq">Search notes</label><input id="nq" class="field" placeholder="Search notes" value="${esc(q)}"></div>
<div id="nlist">${listHtml()}</div>
</div></div>`;
  const el = $('#notes', root);
  const ta = $('#ntext', el);
  ta.addEventListener('input', () => { draft.text = ta.value; saveDraft(); ta.style.height = 'auto'; ta.style.height = Math.max(72, ta.scrollHeight) + 'px'; });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('#cap').requestSubmit(); } });
  $('#nq', el).addEventListener('input', e => { q = e.target.value.trim().toLowerCase(); $('#nlist').innerHTML = listHtml(); });
  $('#cap', el).addEventListener('submit', async e => { e.preventDefault(); await saveNew(); });
  el.addEventListener('click', onClick);
  el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.note')) editNote(e.target.dataset.id); });
}
function attHtml() {
  if (!att) return '';
  return `<span class="chip accent">${ic(/^audio/.test(att.type) ? 'mic' : 'cam')} ${esc(att.label)} <button type="button" class="x" data-act="unatt" aria-label="Remove attachment" style="border:0;background:none;padding:0;display:grid">${ic('x')}</button></span>`;
}

async function saveNew() {
  if (rec) { await stopRec(); }
  if (!draft.text.trim() && !att) { toast('Type something first.'); return; }
  try {
    let file = {};
    if (att) { toast('Uploading…', 10000); const up = await upload(att.file); file = { file: up.id, fileType: up.type, fileName: up.name }; }
    const n = await api(B('/notes'), { method: 'POST', body: { text: draft.text.trim(), tags: draft.tags, ...file } });
    S.book.notes.unshift(n);
    draft = { text: '', tags: [] }; saveDraft(); att = null;
    toast('Note saved'); hooks.render();
    if (!matchMedia('(max-width: 820px)').matches) setTimeout(() => $('#ntext') && $('#ntext').focus(), 30);
  } catch (e) { toast(e.message); }
}

async function startRec() {
  if (!navigator.mediaDevices || !window.MediaRecorder) { toast('This browser can’t record. Try Chrome.'); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t)) || '';
    const mr = new MediaRecorder(stream, type ? { mimeType: type } : {});
    const chunks = []; mr.ondataavailable = e => e.data.size && chunks.push(e.data);
    rec = { mr, stream, chunks, start: Date.now() };
    mr.start(); hooks.render(); toast('Recording… tap the button again to stop.');
  } catch { toast('Microphone permission was blocked.'); }
}
function stopRec() {
  return new Promise(res => {
    const r = rec; if (!r) return res();
    r.mr.onstop = () => {
      r.stream.getTracks().forEach(t => t.stop());
      const type = (r.mr.mimeType || 'audio/webm').split(';')[0];
      const secs = Math.round((Date.now() - r.start) / 1000);
      const ext = type.includes('mp4') ? 'm4a' : 'webm';
      att = { file: new File(r.chunks, `voice-note.${ext}`, { type }), type, label: `Voice note · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` };
      rec = null; hooks.render(); res();
    };
    r.mr.stop();
  });
}

async function onClick(e) {
  const t = e.target.closest('[data-act]'); if (!t) return;
  if (t.tagName === 'AUDIO' || e.target.closest('audio')) return;
  const a = t.dataset.act;
  if (a === 'filter') { filter = t.dataset.f; hooks.render(); }
  else if (a === 'rec') rec ? stopRec() : startRec();
  else if (a === 'photo') { const f = await pickFile('image/*'); if (f) { att = { file: f, type: f.type, label: f.name.length > 24 ? 'Photo' : f.name }; $('#att').innerHTML = attHtml(); } }
  else if (a === 'unatt') { att = null; $('#att').innerHTML = attHtml(); }
  else if (a === 'tag') tagMenu(t, draft.tags, tags => { draft.tags = tags; saveDraft(); const ta = $('#ntext'); draft.text = ta.value; hooks.render(); });
  else if (a === 'edit') editNote(t.dataset.id);
}

async function editNote(id) {
  const n = S.book.notes.find(x => x.id === id); if (!n) return;
  let tags = [...n.tags];
  const tagsHtml = () => tags.map(t => tagName(t)).filter(Boolean).map(x => `<span class="chip accent">${esc(x)}</span>`).join('') || '<span style="color:var(--muted)">Not linked</span>';
  const r = await dialog(`<form><h2>Note</h2>
<textarea class="field" name="text" rows="7" style="font:16px/1.5 var(--serif)">${esc(n.text)}</textarea>
${n.file && /^image\//.test(n.fileType) ? `<img src="${B('/files/' + n.file)}" alt="" style="max-width:100%;border-radius:8px">` : ''}${n.file && /^audio\//.test(n.fileType) ? `<audio controls src="${B('/files/' + n.file)}" style="width:100%"></audio>` : ''}
<div class="row" style="justify-content:flex-start"><span id="dtags" style="display:flex;gap:6px;flex-wrap:wrap;flex:1">${tagsHtml()}</span><button type="button" class="btn small" style="flex:none" id="dtag" data-pop-owner>${ic('tag')} Link to…</button></div>
<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="pinned" ${n.pinned ? 'checked' : ''}> Pin to the top</label>
<div class="acts"><button class="btn danger" name="del" value="1" formnovalidate style="margin-right:auto">${ic('trash')} Delete</button><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" name="save" value="1">Save</button></div></form>`, {
    onOpen(d) { d.querySelector('#dtag').onclick = ev => tagMenu(ev.currentTarget, tags, v => { tags = v; d.querySelector('#dtags').innerHTML = tagsHtml(); }); },
  });
  if (!r) return;
  try {
    if (r.del) {
      if (!(await confirmIt('Delete this note?', 'It can’t be undone.'))) return;
      await api(B('/notes/' + id), { method: 'DELETE' });
      S.book.notes = S.book.notes.filter(x => x.id !== id);
    } else Object.assign(n, await api(B('/notes/' + id), { method: 'PATCH', body: { text: r.text, pinned: !!r.pinned, tags } }));
    hooks.render();
  } catch (err) { toast(err.message); }
}
void entryOf;
