// Corkboard (scenes as index cards you drag around) and Outline (a table with goals and status).
import { S, $, api, B, esc, ic, num, sceneOf, chapterWords, bookWords, allScenes, STATUSES, statusName, hooks, toast, phone, dialog, store } from './core.js';
import { addScene, addChapter, sceneMenu, chapterMenu, enableDrag, patchScene, editCard, saveStructure } from './ops.js';
import { openScene, liveDelta } from './write.js';

export function renderCork(root) {
  const b = S.book;
  root.innerHTML = `<div class="board" id="board">
<div class="row" style="flex:none;justify-content:space-between"><span style="flex:none;color:var(--ink2)">${phone() ? 'Tap a card to open it. Use ⋯ to move it.' : 'Drag cards to reorder scenes. Double-click a card to write.'}</span>
<button class="btn primary" style="flex:none" data-act="addchapter">${ic('plus')} Chapter</button></div>
${b.chapters.map(c => `<section class="board-ch">
<div class="head" draggable="${phone() ? 'false' : 'true'}" data-drag-cid="${c.id}" data-drop-chapter="${c.id}" data-drop-cid="${c.id}"><h2>${esc(c.title)}</h2><span class="meta">${c.scenes.length} scene${c.scenes.length === 1 ? '' : 's'} · ${num(chapterWords(c))} words</span>
<button class="btn small ghost icon" data-act="chmenu" data-cid="${c.id}" data-pop-owner aria-label="Chapter options">${ic('more')}</button></div>
<div class="cards" data-drop-cid="${c.id}">
${c.scenes.map(sceneOf).filter(Boolean).map(s => `<div class="card" role="button" tabindex="0" draggable="${phone() ? 'false' : 'true'}" data-drag-sid="${s.id}" data-drop-sid="${s.id}" data-act="card" data-sid="${s.id}">
<div class="bar ${s.status}"></div><div class="in">
<div class="tt"><span>${esc(s.title)}</span><button class="more" data-act="cmenu" data-sid="${s.id}" data-pop-owner aria-label="Card options">${ic('more')}</button></div>
<p>${s.synopsis ? esc(s.synopsis) : '<span style="color:var(--muted)">No synopsis yet.</span>'}</p>
<div class="ft"><span class="pill st-${s.status}">${statusName(s.status)}</span>${s.pov ? `<span>${esc(s.pov)}</span>` : ''}<span class="w">${s.words ? num(s.words) : '·'}${s.goal ? ' / ' + num(s.goal) : ''}</span></div></div></div>`).join('')}
<button class="card add" data-act="addscene" data-cid="${c.id}">${ic('plus')} Card</button></div></section>`).join('')}
${b.chapters.length ? '' : '<div class="empty">No chapters yet.</div>'}
</div>`;
  const el = $('#board', root);
  if (!phone()) enableDrag(el);
  el.addEventListener('click', e => {
    const t = e.target.closest('[data-act]'); if (!t) return;
    const a = t.dataset.act;
    if (a === 'cmenu') { e.stopPropagation(); sceneMenu(t, t.dataset.sid, { open: () => openScene(t.dataset.sid) }); }
    else if (a === 'card') { if (phone()) openScene(t.dataset.sid); }
    else if (a === 'chmenu') chapterMenu(t, t.dataset.cid);
    else if (a === 'addscene') addScene(t.dataset.cid, null, false).then(s => s && editCard(s.id));
    else if (a === 'addchapter') addChapter();
  });
  el.addEventListener('dblclick', e => { const c = e.target.closest('.card[data-sid]'); if (c) openScene(c.dataset.sid); });
  el.addEventListener('keydown', e => { const c = e.target.closest('.card[data-sid]'); if (c && e.key === 'Enter') openScene(c.dataset.sid); });
}

function daysLeft(deadline) {
  if (!deadline) return null;
  const d = new Date(deadline + 'T23:59:59'); return Math.ceil((d - Date.now()) / 864e5);
}
export function renderOutline(root) {
  const b = S.book, st = S.stats || { today: 0, dailyGoal: 0, streak: 0, last: [] };
  const words = bookWords() + liveDelta(), pct = b.target ? Math.min(100, Math.round(words / b.target * 100)) : 0;
  const today = st.today + liveDelta(), tp = st.dailyGoal ? Math.min(100, Math.round(today / st.dailyGoal * 100)) : 0;
  const left = daysLeft(b.deadline), need = left && left > 0 && b.target > words ? Math.ceil((b.target - words) / left) : 0;
  const counts = Object.fromEntries(STATUSES.map(([k]) => [k, allScenes().filter(s => s.status === k).length]));
  const max = Math.max(1, ...st.last.map(d => d.words));
  root.innerHTML = `<div class="sheet"><div class="sheet-in" id="outline">
<section class="stats">
<button class="stat" data-act="goals"><span class="k">Manuscript</span><span class="v">${num(words)}</span><span class="k">${b.target ? `of ${num(b.target)} words · ${pct}%` : 'Set a word target'}</span>${b.target ? `<div class="meter"><i style="width:${pct}%"></i></div>` : ''}</button>
<button class="stat" data-act="goals"><span class="k">Today</span><span class="v">${num(today)}</span><span class="k">${st.dailyGoal ? `goal ${num(st.dailyGoal)}` : 'no daily goal'}${st.streak ? ` · ${st.streak}-day streak` : ''}</span>
<div class="spark" aria-label="Words per day, last 30 days">${st.last.map(d => `<i class="${st.dailyGoal && d.words >= st.dailyGoal ? 'hit' : ''}" style="height:${Math.max(2, Math.round(Math.max(0, d.words) / max * 28))}px" title="${d.day}: ${d.words}"></i>`).join('')}</div></button>
<button class="stat" data-act="goals"><span class="k">Deadline</span><span class="v">${b.deadline ? new Date(b.deadline + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—'}</span><span class="k">${b.deadline ? (left < 0 ? 'passed' : need ? `needs ${num(need)} words a day` : left + ' days left') : 'Set a deadline'}</span></button>
<div class="stat"><span class="k">Scenes</span><span class="v">${counts.done} · ${counts.revised} · ${counts.drafting} · ${counts.idea}</span><span class="k">done · revised · drafting · idea</span></div>
</section>
${b.sprints && b.sprints.length ? `<div style="color:var(--ink2);font-size:13px">Last sprint: ${num(b.sprints[b.sprints.length - 1].words)} words in ${b.sprints[b.sprints.length - 1].minutes} min · ${b.sprints.length} sprints so far</div>` : ''}
<div class="tablebox"><table class="ol"><thead><tr><th style="width:26%">Title</th><th>Synopsis</th><th style="width:120px">POV</th><th style="width:130px">Status</th><th style="width:170px;text-align:right;padding-right:16px">Words / goal</th><th style="width:44px"><span class="sr">Open</span></th></tr></thead><tbody>
${b.chapters.map(c => `<tr class="ch"><td colspan="4"><input class="chname" data-ch="${c.id}" value="${esc(c.title)}" aria-label="Chapter title"></td><td class="w">${num(chapterWords(c))}</td><td><button class="open" data-act="chmenu" data-cid="${c.id}" data-pop-owner aria-label="Chapter options">${ic('more')}</button></td></tr>
${c.scenes.map(sceneOf).filter(Boolean).map(s => `<tr data-sid="${s.id}"><td style="padding-left:24px"><input data-f="title" value="${esc(s.title)}" aria-label="Scene title"></td>
<td class="syn"><input data-f="synopsis" value="${esc(s.synopsis)}" placeholder="Synopsis…" aria-label="Synopsis"></td>
<td><input data-f="pov" value="${esc(s.pov)}" list="povs2" aria-label="Point of view"></td>
<td><select data-f="status" aria-label="Status">${STATUSES.map(([k, n]) => `<option value="${k}"${s.status === k ? ' selected' : ''}>${n}</option>`).join('')}</select></td>
<td class="w">${num(s.words)} / <input data-f="goal" inputmode="numeric" value="${s.goal || ''}" placeholder="—" aria-label="Word goal"></td>
<td><button class="open" data-act="open" data-sid="${s.id}" aria-label="Open ${esc(s.title)}">${ic('pen')}</button></td></tr>`).join('')}
<tr><td colspan="6" style="padding-left:24px"><button class="btn small ghost" data-act="addscene" data-cid="${c.id}">+ Scene</button></td></tr>`).join('')}
</tbody></table></div>
<div><button class="btn" data-act="addchapter">${ic('plus')} Chapter</button></div>
<datalist id="povs2">${b.bible.filter(e => e.kind === 'character').map(e => `<option value="${esc(e.name)}">`).join('')}</datalist>
</div></div>`;
  const el = $('#outline', root);
  el.addEventListener('change', async e => {
    const t = e.target;
    try {
      if (t.dataset.ch) { const c = b.chapters.find(x => x.id === t.dataset.ch); c.title = t.value.trim() || c.title; await saveStructure(); return; }
      const tr = t.closest('tr[data-sid]'); if (!tr || !t.dataset.f) return;
      await patchScene(tr.dataset.sid, { [t.dataset.f]: t.value });
      if (t.dataset.f === 'status') hooks.render();
    } catch (err) { toast(err.message); }
  });
  el.addEventListener('click', e => {
    const t = e.target.closest('[data-act]'); if (!t) return;
    const a = t.dataset.act;
    if (a === 'open') openScene(t.dataset.sid);
    else if (a === 'chmenu') chapterMenu(t, t.dataset.cid);
    else if (a === 'addscene') addScene(t.dataset.cid, null, false);
    else if (a === 'addchapter') addChapter();
    else if (a === 'goals') goals();
  });
}

export async function goals() {
  const b = S.book, st = S.stats || {};
  const r = await dialog(`<form><h2>Goals</h2>
<label><span class="label">Words written per day (all books)</span><input class="field" name="daily" inputmode="numeric" value="${st.dailyGoal || ''}" placeholder="e.g. 1000"></label>
<label><span class="label">Word target for “${esc(b.title)}”</span><input class="field" name="target" inputmode="numeric" value="${b.target || ''}" placeholder="e.g. 80000"></label>
<label><span class="label">Deadline</span><input class="field" type="date" name="deadline" value="${esc(b.deadline)}"></label>
<div class="acts"><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary">Save</button></div></form>`);
  if (!r) return;
  try {
    const s = await api('/api/settings', { method: 'PUT', body: { dailyGoal: r.daily } });
    if (S.stats) S.stats.dailyGoal = s.dailyGoal;
    Object.assign(S.book, await api(B(), { method: 'PUT', body: { target: r.target, deadline: r.deadline } }));
    hooks.header(); hooks.render();
  } catch (e) { toast(e.message); }
}
void store;
