// Story bible: characters, places and lore (with facts, a picture and the scenes they're in), plus research files and links.
import { S, $, $$, api, B, esc, ic, sceneOf, chapterOf, entryOf, allScenes, KINDS, COLORS, hooks, toast, phone, avatar, upload, pickFile, confirmIt, dialog, ago, tagName } from './core.js';
import { openScene } from './write.js';

let q = '';
const KIND_NAME = { character: 'Character', place: 'Place', lore: 'Lore' };
const TEMPLATES = {
  character: ['Age', 'Looks', 'Wants', 'Fears', 'Voice', 'Secret'],
  place: ['Where', 'Feels like', 'Smells / sounds', 'Who goes there'],
  lore: ['What it is', 'Rules', 'Who knows'],
};

function listHtml() {
  const b = S.book, k = S.kind;
  const tabs = [...KINDS.map(([id, name]) => [id, name]), ['research', 'Research']];
  let items;
  if (k === 'research') items = b.research.filter(r => !q || (r.name + ' ' + r.note).toLowerCase().includes(q));
  else items = b.bible.filter(e => e.kind === k && (!q || (e.name + ' ' + e.role + ' ' + e.body + ' ' + e.fields.map(f => f.v).join(' ')).toLowerCase().includes(q)));
  return `<label class="sr" for="bq">Search the story bible</label><input id="bq" class="field" placeholder="Search characters, places, notes…" value="${esc(q)}">
<div class="kinds">${tabs.map(([id, name]) => `<button class="chip${k === id ? ' on' : ''}" data-act="kind" data-k="${id}">${name}</button>`).join('')}</div>
${k === 'research' ? `<div class="row"><button class="btn small" data-act="addlink">${ic('link')} Add link</button><button class="btn small" data-act="addfile">${ic('file')} Upload file</button></div>`
    : `<button class="btn small" data-act="add">${ic('plus')} New ${KIND_NAME[k].toLowerCase()}</button>`}
<div id="bitems">${items.length ? items.map(x => k === 'research'
    ? `<button class="bitem${S.entry === x.id ? ' on' : ''}" data-act="pick" data-id="${x.id}"><span class="avatar" style="background:var(--rule2);color:var(--ink2)">${ic(x.url ? 'link' : 'file')}</span><span><span class="nm">${esc(x.name)}</span><span class="rl">${esc(x.url ? hostOf(x.url) : fileKind(x.fileType))}</span></span></button>`
    : `<button class="bitem${S.entry === x.id ? ' on' : ''}" data-act="pick" data-id="${x.id}">${avatar(x, 32)}<span><span class="nm">${esc(x.name)}</span><span class="rl">${esc(x.role || appearsIn(x.id).length + ' scenes')}</span></span></button>`).join('')
    : `<div class="empty" style="padding:16px 8px">${q ? 'Nothing matches.' : k === 'research' ? 'Photos, PDFs and web links you collect for the book live here.' : `No ${KINDS.find(x => x[0] === k)[1].toLowerCase()} yet.`}</div>`}</div>`;
}
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const fileKind = t => (/^image\//.test(t) ? 'Picture' : /pdf/.test(t) ? 'PDF' : /^audio\//.test(t) ? 'Recording' : 'File');
const appearsIn = eid => allScenes().filter(s => (s.links || []).includes(eid));

function entryHtml(e) {
  const scenes = appearsIn(e.id), notes = S.book.notes.filter(n => (n.tags || []).includes('b:' + e.id));
  const research = S.book.research.filter(r => (r.tags || []).includes('b:' + e.id));
  const fields = e.fields.length ? e.fields : (TEMPLATES[e.kind] || []).map(k => ({ k, v: '' }));
  return `<article class="entry">
${phone() ? `<button class="btn small ghost" data-act="back" style="margin:-8px 0 10px -8px">${ic('left')} All ${KINDS.find(k => k[0] === e.kind)[1].toLowerCase()}</button>` : ''}
<div class="hd"><button class="portrait" data-act="photo" aria-label="Change picture">${e.image ? `<img src="${B('/files/' + e.image)}" alt="">` : 'Add a<br>picture'}</button>
<div style="flex:1;min-width:0"><div class="kind"><select data-f="kind" aria-label="Kind">${KINDS.map(([k, , one]) => `<option value="${k}"${e.kind === k ? ' selected' : ''}>${one}</option>`).join('')}</select></div>
<input class="nm" data-f="name" value="${esc(e.name)}" aria-label="Name">
<input class="role" data-f="role" value="${esc(e.role)}" placeholder="Role, e.g. the keeper" aria-label="Role">
<div class="swatches" style="margin-top:8px" role="group" aria-label="Color">${COLORS.map(c => `<button data-act="color" data-c="${c}" class="${e.color === c ? 'on' : ''}" style="background:${c}" aria-label="Color ${c}"></button>`).join('')}</div></div></div>
<div class="facts" id="facts">${fields.map((f, i) => `<div class="fact"><input class="fk" data-fk="${i}" value="${esc(f.k)}" placeholder="Fact" aria-label="Fact name"><input class="fv" data-fv="${i}" value="${esc(f.v)}" placeholder="—" aria-label="${esc(f.k || 'Fact')}"><button class="x" data-act="delfact" data-i="${i}" aria-label="Remove fact">${ic('x')}</button></div>`).join('')}
<div><button class="btn small ghost" data-act="addfact">${ic('plus')} Fact</button></div></div>
<label class="sr" for="ebody">Notes about ${esc(e.name)}</label>
<textarea class="body" id="ebody" data-f="body" placeholder="Backstory, arc, anything you want to remember…">${esc(e.body)}</textarea>
<div class="row" style="margin-top:18px"><button class="btn small danger" style="flex:none" data-act="delete">${ic('trash')} Delete</button></div>
</article>
<aside class="side">
<section class="box"><div class="cap">Appears in</div>${scenes.length ? scenes.map(s => { const c = chapterOf(s.id); return `<button class="linkbtn" data-act="scene" data-sid="${s.id}">${esc(c ? c.title : '')} · ${esc(s.title)}</button>`; }).join('') : '<span style="color:var(--muted);font-size:13px">Not linked to any scene yet. Link it from a scene’s details in Write.</span>'}</section>
<section class="box"><div class="cap">Linked notes</div>${notes.length ? notes.slice(0, 8).map(n => `<div style="padding:10px;background:var(--warn-bg);border-radius:6px;font:14px/1.5 var(--serif);white-space:pre-wrap">${esc(n.text.slice(0, 300))}</div>`).join('') : '<span style="color:var(--muted);font-size:13px">Tag a note with this name to see it here.</span>'}</section>
<section class="box"><div class="cap">Research</div>${research.length ? `<div class="minis">${research.map(r => `<button class="mini" data-act="research" data-id="${r.id}" title="${esc(r.name)}">${/^image\//.test(r.fileType) ? `<img src="${B('/files/' + r.file)}" alt="${esc(r.name)}">` : esc(r.url ? hostOf(r.url) : fileKind(r.fileType))}</button>`).join('')}</div>` : '<span style="color:var(--muted);font-size:13px">Tag research with this name to see it here.</span>'}</section>
</aside>`;
}

function researchHtml(r) {
  const img = /^image\//.test(r.fileType), pdf = /pdf/.test(r.fileType), aud = /^audio\//.test(r.fileType);
  const src = r.file ? B('/files/' + r.file) : '';
  return `<article class="entry" style="flex-basis:100%">
${phone() ? `<button class="btn small ghost" data-act="back" style="margin:-8px 0 10px -8px">${ic('left')} All research</button>` : ''}
<input class="nm" data-r="name" value="${esc(r.name)}" aria-label="Name" style="font-size:26px;margin-bottom:12px">
${img ? `<img class="viewer" src="${src}" alt="${esc(r.name)}">` : pdf ? `<iframe class="viewer" src="${src}" title="${esc(r.name)}"></iframe>` : aud ? `<audio controls src="${src}" style="width:100%"></audio>` : r.file ? `<a class="btn" href="${src}" download>${ic('download')} Download</a>` : ''}
${r.url ? `<p><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.url)}</a></p>` : ''}
<label class="label" for="rnote" style="margin-top:14px">Notes</label>
<textarea class="field" id="rnote" data-r="note" rows="4" style="font-family:var(--serif)">${esc(r.note)}</textarea>
<div class="row" style="margin-top:12px;justify-content:flex-start"><span class="cap" style="flex:none">Tags</span>${(r.tags || []).map(t => `<span class="chip accent" style="flex:none">${esc(tagName(t) || '')}</span>`).join('')}<button class="btn small" style="flex:none" data-act="rtags" data-pop-owner>${ic('tag')} Tag</button></div>
<div class="row" style="margin-top:18px"><span style="color:var(--muted);flex:none">Added ${ago(r.at)}</span><button class="btn small danger" style="flex:none;margin-left:auto" data-act="rdelete">${ic('trash')} Delete</button></div>
</article>`;
}

function researchGrid() {
  const list = S.book.research.filter(r => !q || (r.name + ' ' + r.note).toLowerCase().includes(q));
  return list.length ? `<div class="rgrid">${list.map(r => `<button class="ritem" data-act="pick" data-id="${r.id}"><div class="pv">${/^image\//.test(r.fileType) ? `<img src="${B('/files/' + r.file)}" alt="">` : ic(r.url ? 'link' : 'file')}</div><div class="tx"><b>${esc(r.name)}</b><span>${esc(r.url ? hostOf(r.url) : fileKind(r.fileType))}</span></div></button>`).join('')}</div>`
    : '<div class="empty" style="width:100%">Add pictures, PDFs and links here. On a phone you can snap a photo straight in.</div>';
}

export function render(root) {
  const k = S.kind;
  const cur = k === 'research' ? S.book.research.find(r => r.id === S.entry) : entryOf(S.entry);
  if (!cur && !phone() && k !== 'research') { const first = S.book.bible.find(e => e.kind === k); if (first) S.entry = first.id; }
  const e = k === 'research' ? S.book.research.find(r => r.id === S.entry) : entryOf(S.entry);
  const showDetail = !!e && (k === 'research' || e.kind === k);
  root.innerHTML = `<div class="bible${showDetail ? ' has-detail' : ''}" id="bible">
<aside class="blist" aria-label="Story bible entries">${listHtml()}</aside>
<main class="bdetail">${showDetail ? (k === 'research' ? researchHtml(e) : entryHtml(e)) : k === 'research' ? researchGrid() : `<div class="empty" style="width:100%">Pick an entry or make a new one.</div>`}</main></div>`;
  const el = $('#bible', root);
  const ta = $('#ebody', el); if (ta) { const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.max(200, ta.scrollHeight) + 'px'; }; ta.addEventListener('input', grow); grow(); }
  $('#bq', el).addEventListener('input', ev => { q = ev.target.value.trim().toLowerCase(); $('#bitems', el).outerHTML; const box = $('.blist', el); const pos = ev.target.selectionStart; box.innerHTML = listHtml(); const i = $('#bq', box); i.focus(); i.setSelectionRange(pos, pos); if (k === 'research' && !showDetail) $('.bdetail', el).innerHTML = researchGrid(); });
  el.addEventListener('click', ev => onClick(ev, e));
  el.addEventListener('change', ev => onChange(ev, e));
}

async function save(e, patch) {
  try { Object.assign(e, await api(B('/bible/' + e.id), { method: 'PATCH', body: patch })); }
  catch (err) { toast(err.message); }
}
function readFacts() {
  return $$('#facts .fact').map(f => ({ k: f.querySelector('.fk').value.trim(), v: f.querySelector('.fv').value.trim() })).filter(f => f.k || f.v);
}

async function onChange(ev, e) {
  const t = ev.target;
  if (t.dataset.r && e) { try { Object.assign(e, await api(B('/research/' + e.id), { method: 'PATCH', body: { [t.dataset.r]: t.value } })); } catch (err) { toast(err.message); } if (t.dataset.r === 'name') $('.blist').innerHTML = listHtml(); return; }
  if (!e || S.kind === 'research') return;
  if (t.dataset.f) {
    await save(e, { [t.dataset.f]: t.value });
    if (t.dataset.f === 'kind') { S.kind = e.kind; hooks.render(); return; }
    if (t.dataset.f !== 'body') $('.blist').innerHTML = listHtml();
  } else if (t.dataset.fk != null || t.dataset.fv != null) await save(e, { fields: readFacts() });
}

async function onClick(ev, e) {
  const t = ev.target.closest('[data-act]'); if (!t) return;
  const a = t.dataset.act;
  if (a === 'kind') { S.kind = t.dataset.k; S.entry = null; hooks.render(); }
  else if (a === 'pick') { S.entry = t.dataset.id; hooks.render(); }
  else if (a === 'back') { S.entry = null; hooks.render(); }
  else if (a === 'add') {
    const n = await api(B('/bible'), { method: 'POST', body: { kind: S.kind, name: `New ${KIND_NAME[S.kind].toLowerCase()}`, fields: (TEMPLATES[S.kind] || []).map(k => ({ k, v: '' })) } });
    S.book.bible.push(n); S.entry = n.id; hooks.render();
    setTimeout(() => { const i = $('.entry .nm'); if (i) { i.focus(); i.select(); } }, 30);
  }
  else if (a === 'scene') openScene(t.dataset.sid);
  else if (a === 'research') { S.kind = 'research'; S.entry = t.dataset.id; hooks.render(); }
  else if (a === 'color') { await save(e, { color: e.color === t.dataset.c ? '' : t.dataset.c }); hooks.render(); }
  else if (a === 'addfact') { const f = readFacts(); f.push({ k: 'New fact', v: '' }); await save(e, { fields: f }); hooks.render(); setTimeout(() => { const all = $$('#facts .fk'); const l = all[all.length - 1]; if (l) { l.focus(); l.select(); } }, 30); }
  else if (a === 'delfact') { const f = readFacts().filter((_, i) => i !== +t.dataset.i); await save(e, { fields: f }); hooks.render(); }
  else if (a === 'photo') {
    const f = await pickFile('image/*'); if (!f) return;
    try { const r = await upload(f); await save(e, { image: r.id }); hooks.render(); } catch (err) { toast(err.message); }
  }
  else if (a === 'delete') {
    if (!(await confirmIt(`Delete ${e.name}?`, 'This removes the entry and its links to scenes and notes. It can’t be undone.'))) return;
    await api(B('/bible/' + e.id), { method: 'DELETE' });
    S.book.bible = S.book.bible.filter(x => x.id !== e.id);
    for (const s of Object.values(S.book.scenes)) s.links = (s.links || []).filter(x => x !== e.id);
    S.entry = null; hooks.render();
  }
  else if (a === 'addlink') {
    const r = await dialog(`<form><h2>Add a link</h2><label><span class="label">Address</span><input class="field" name="url" type="url" required placeholder="https://…" autofocus></label><label><span class="label">Name</span><input class="field" name="name" placeholder="What is it?"></label><div class="acts"><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary">Add</button></div></form>`);
    if (!r) return;
    const item = await api(B('/research'), { method: 'POST', body: { url: r.url, name: r.name || hostOf(r.url) } });
    S.book.research.unshift(item); S.entry = item.id; hooks.render();
  }
  else if (a === 'addfile') {
    const f = await pickFile('image/*,application/pdf,audio/*'); if (!f) return;
    try {
      toast('Uploading…', 10000);
      const up = await upload(f);
      const item = await api(B('/research'), { method: 'POST', body: { name: f.name.replace(/\.[^.]+$/, ''), file: up.id, fileType: up.type } });
      S.book.research.unshift(item); S.entry = item.id; hooks.render(); toast('Added');
    } catch (err) { toast(err.message); }
  }
  else if (a === 'rdelete') {
    if (!(await confirmIt('Delete this research?', `“${e.name}” will be removed.`))) return;
    await api(B('/research/' + e.id), { method: 'DELETE' });
    S.book.research = S.book.research.filter(x => x.id !== e.id); S.entry = null; hooks.render();
  }
  else if (a === 'rtags') {
    const { tagMenu } = await import('./notes.js');
    tagMenu(t, e.tags || [], async tags => { Object.assign(e, await api(B('/research/' + e.id), { method: 'PATCH', body: { tags } })); hooks.render(); });
  }
}
void sceneOf;
