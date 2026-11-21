// Changing the shape of a book: chapters, scenes, moving things around. Used by the binder, corkboard and outline.
import { S, api, B, esc, sceneOf, chapterOf, hooks, toast, ask, confirmIt, dialog, menu, STATUSES, ic } from './core.js';

export async function saveStructure() {
  const r = await api(B('/structure'), { method: 'PUT', body: { chapters: S.book.chapters } });
  S.book.chapters = r.chapters;
}
export async function moveScene(sid, toChapter, beforeSid) {
  if (sid === beforeSid) return;
  for (const c of S.book.chapters) c.scenes = c.scenes.filter(x => x !== sid);
  const ch = S.book.chapters.find(c => c.id === toChapter); if (!ch) return;
  const i = beforeSid ? ch.scenes.indexOf(beforeSid) : -1;
  ch.scenes.splice(i >= 0 ? i : ch.scenes.length, 0, sid);
  hooks.render();
  try { await saveStructure(); } catch (e) { toast(e.message); }
}
export async function moveChapter(cid, beforeCid) {
  if (cid === beforeCid) return;
  const ch = S.book.chapters.find(c => c.id === cid);
  S.book.chapters = S.book.chapters.filter(c => c.id !== cid);
  const i = beforeCid ? S.book.chapters.findIndex(c => c.id === beforeCid) : -1;
  S.book.chapters.splice(i >= 0 ? i : S.book.chapters.length, 0, ch);
  hooks.render();
  try { await saveStructure(); } catch (e) { toast(e.message); }
}
export async function shift(sid, dir) {
  const flat = S.book.chapters.flatMap(c => c.scenes.map(s => [c.id, s]));
  const i = flat.findIndex(x => x[1] === sid); const j = i + dir;
  if (i < 0) return;
  if (j < 0 || j >= flat.length) {
    // past the end of the book: move into the next/previous chapter if there's an empty one
    const ci = S.book.chapters.findIndex(c => c.id === flat[i][0]) + dir;
    if (S.book.chapters[ci]) return moveScene(sid, S.book.chapters[ci].id, dir > 0 ? S.book.chapters[ci].scenes[0] : null);
    return;
  }
  const [cj, other] = flat[j];
  if (cj !== flat[i][0]) return moveScene(sid, cj, dir > 0 ? S.book.chapters.find(c => c.id === cj).scenes[0] : null);
  const ch = S.book.chapters.find(c => c.id === cj);
  if (dir > 0) { const k = ch.scenes.indexOf(other); return moveScene(sid, cj, ch.scenes[k + 1] || null); }
  return moveScene(sid, cj, other);
}

export async function addScene(chapterId, after, open = true) {
  const title = await ask('New scene', { label: 'Scene title', placeholder: 'e.g. The night ferry', ok: 'Add scene' });
  if (title == null) return null;
  const s = await api(B('/scenes'), { method: 'POST', body: { chapter: chapterId, title: title || 'New scene', after } });
  S.book.scenes[s.id] = s;
  const ch = S.book.chapters.find(c => c.id === chapterId) || S.book.chapters[S.book.chapters.length - 1];
  if (ch && !ch.scenes.includes(s.id)) { const i = ch.scenes.indexOf(after); ch.scenes.splice(i >= 0 ? i + 1 : ch.scenes.length, 0, s.id); }
  if (open) S.scene = s.id;
  hooks.render(); return s;
}
export async function addChapter(after) {
  const title = await ask('New chapter', { label: 'Chapter title', value: `Chapter ${S.book.chapters.length + 1}`, ok: 'Add chapter' });
  if (title == null) return;
  const ch = await api(B('/chapters'), { method: 'POST', body: { title, after } });
  const i = S.book.chapters.findIndex(c => c.id === after);
  S.book.chapters.splice(i >= 0 ? i + 1 : S.book.chapters.length, 0, ch);
  hooks.render();
}
export async function renameChapter(cid) {
  const ch = S.book.chapters.find(c => c.id === cid);
  const t = await ask('Rename chapter', { value: ch.title, label: 'Chapter title' });
  if (!t) return; ch.title = t; hooks.render(); await saveStructure();
}
export async function deleteChapter(cid) {
  const ch = S.book.chapters.find(c => c.id === cid);
  if (ch.scenes.length && !(await confirmIt('Delete chapter?', `"${ch.title}" and its ${ch.scenes.length} scene${ch.scenes.length > 1 ? 's' : ''} go to the trash. You can bring scenes back from the menu → Trash.`))) return;
  for (const sid of ch.scenes) if (S.book.scenes[sid]) S.book.scenes[sid].trashed = Date.now();
  S.book.chapters = S.book.chapters.filter(c => c.id !== cid);
  if (S.scene && !sceneOf(S.scene)) S.scene = null;
  hooks.render(); await saveStructure(); toast('Chapter moved to the trash');
}
export async function trashScene(sid) {
  const s = sceneOf(sid);
  if (s.words > 30 && !(await confirmIt('Move scene to the trash?', `"${s.title}" (${s.words} words). You can bring it back from the menu → Trash.`, 'Move to trash'))) return;
  await api(B(`/scenes/${sid}`), { method: 'DELETE' });
  s.trashed = Date.now();
  for (const c of S.book.chapters) c.scenes = c.scenes.filter(x => x !== sid);
  if (S.scene === sid) S.scene = null;
  hooks.render(); toast('Scene moved to the trash');
}
export async function patchScene(sid, patch) {
  const s = await api(B(`/scenes/${sid}`), { method: 'PATCH', body: patch });
  Object.assign(S.book.scenes[sid], s); return s;
}

export async function editCard(sid) {
  const s = sceneOf(sid);
  const r = await dialog(`<form><h2>Scene card</h2>
<label><span class="label">Title</span><input class="field" name="title" value="${esc(s.title)}"></label>
<label><span class="label">Synopsis</span><textarea class="field" name="synopsis" rows="4" style="font-family:var(--serif)">${esc(s.synopsis)}</textarea></label>
<div class="row"><label><span class="label">Status</span><select class="field" name="status">${STATUSES.map(([k, n]) => `<option value="${k}"${s.status === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
<label><span class="label">Point of view</span><input class="field" name="pov" value="${esc(s.pov)}"></label>
<label><span class="label">Word goal</span><input class="field" name="goal" inputmode="numeric" value="${s.goal || ''}"></label></div>
<div class="acts"><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary">Save</button></div></form>`);
  if (!r) return;
  await patchScene(sid, r); hooks.render();
}

export function sceneMenu(anchor, sid, { open } = {}) {
  const ch = chapterOf(sid);
  menu(anchor, [
    ...(open ? [{ label: 'Open in Write', icon: 'pen', on: open }] : []),
    { label: 'Edit card', icon: 'note', on: () => editCard(sid) },
    { label: 'Rename', icon: 'pen', on: async () => { const t = await ask('Rename scene', { value: sceneOf(sid).title }); if (t) { await patchScene(sid, { title: t }); hooks.render(); } } },
    { label: 'New scene after this', icon: 'plus', on: () => addScene(ch.id, sid) },
    'sep',
    { label: 'Move up', icon: 'chev', on: () => shift(sid, -1) },
    { label: 'Move down', icon: 'chev', on: () => shift(sid, 1) },
    { label: 'Move to chapter…', icon: 'right', on: () => moveTo(anchor, sid) },
    'sep',
    { label: 'Move to trash', icon: 'trash', danger: true, on: () => trashScene(sid) },
  ]);
}
function moveTo(anchor, sid) {
  setTimeout(() => menu(anchor, [{ head: 'Move to' }, ...S.book.chapters.map(c => ({ label: c.title, check: c.scenes.includes(sid), on: () => moveScene(sid, c.id, null) }))]), 0);
}
export function chapterMenu(anchor, cid) {
  const i = S.book.chapters.findIndex(c => c.id === cid);
  menu(anchor, [
    { label: 'New scene', icon: 'plus', on: () => addScene(cid) },
    { label: 'Rename chapter', icon: 'pen', on: () => renameChapter(cid) },
    { label: 'New chapter after this', icon: 'plus', on: () => addChapter(cid) },
    'sep',
    ...(i > 0 ? [{ label: 'Move chapter up', icon: 'chev', on: () => moveChapter(cid, S.book.chapters[i - 1].id) }] : []),
    ...(i < S.book.chapters.length - 1 ? [{ label: 'Move chapter down', icon: 'chev', on: () => moveChapter(cid, S.book.chapters[i + 2] ? S.book.chapters[i + 2].id : null) }] : []),
    'sep',
    { label: 'Delete chapter', icon: 'trash', danger: true, on: () => deleteChapter(cid) },
  ]);
}

// drag and drop of scenes (and chapters) on desktop. Rows carry data-sid / data-cid.
export function enableDrag(root) {
  let drag = null;
  root.addEventListener('dragstart', e => {
    const el = e.target.closest('[draggable="true"]'); if (!el) return;
    drag = el.dataset.dragSid ? { sid: el.dataset.dragSid } : { cid: el.dataset.dragCid };
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', drag.sid || drag.cid);
    requestAnimationFrame(() => el.classList.add('dragging'));
  });
  const clear = () => root.querySelectorAll('.drop-before,.drop-into,.dragging').forEach(x => x.classList.remove('drop-before', 'drop-into', 'dragging'));
  root.addEventListener('dragend', () => { clear(); drag = null; });
  const target = e => {
    if (!drag) return null;
    if (drag.sid) { const s = e.target.closest('[data-drop-sid]'); if (s) return { el: s, cls: 'drop-before' }; const c = e.target.closest('[data-drop-cid]'); if (c) return { el: c, cls: 'drop-into' }; }
    if (drag.cid) { const c = e.target.closest('[data-drop-chapter]'); if (c) return { el: c, cls: 'drop-before' }; }
    return null;
  };
  root.addEventListener('dragover', e => { const t = target(e); if (!t) return; e.preventDefault(); clear(); t.el.classList.add(t.cls); });
  root.addEventListener('drop', e => {
    const t = target(e); if (!t) return; e.preventDefault(); clear();
    const d = drag; drag = null;
    if (d.sid) {
      if (t.el.dataset.dropSid) { const to = chapterOf(t.el.dataset.dropSid); moveScene(d.sid, to.id, t.el.dataset.dropSid); }
      else moveScene(d.sid, t.el.dataset.dropCid, null);
    } else moveChapter(d.cid, t.el.dataset.dropChapter);
  });
}
export { ic };
