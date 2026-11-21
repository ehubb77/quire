// The writing assistant: answers questions, checks continuity, summarizes, brainstorms, rewords and drafts.
// It runs on the home server's Ollama, so nothing about the book leaves the house.
import { S, $, api, B, esc, ic, toast, sceneOf, hooks, store } from './core.js';
import { selectedText, insertText, refresh } from './write.js';
import { patchScene } from './ops.js';

const ACTS = [['continuity', 'Check continuity'], ['summarize', 'Summarize scene'], ['brainstorm', 'Brainstorm next beat'], ['reword', 'Reword selection'], ['draft', 'Draft from synopsis'], ['continue', 'Continue from here']];
const LABEL = Object.fromEntries(ACTS);
let log = [], busy = false, logBook = null;
const keyOf = () => 'chat.' + S.book.id;
function ensureLog() { if (logBook !== S.book.id) { logBook = S.book.id; log = store.get(keyOf(), []); } }
const saveLog = () => store.set(keyOf(), log.slice(-30));

function msgHtml(m, i) {
  if (m.role === 'user') return `<div class="msg me">${esc(m.content)}</div>`;
  if (m.error) return `<div class="msg err">${esc(m.content)}</div>`;
  const acts = [];
  if (!m.pending) {
    if (m.action === 'summarize') acts.push(`<button class="btn small" data-ai="syn" data-i="${i}">Use as synopsis</button>`);
    if (m.action === 'draft' || m.action === 'continue') acts.push(`<button class="btn small" data-ai="insert" data-i="${i}">Insert into scene</button>`);
    acts.push(`<button class="btn small" data-ai="note" data-i="${i}">Save as note</button>`, `<button class="btn small" data-ai="copy" data-i="${i}">Copy</button>`);
  }
  return `<div class="msg ai">${m.action && m.action !== 'ask' ? `<span class="k">${esc(LABEL[m.action])}${m.scene ? ' · ' + esc((sceneOf(m.scene) || {}).title || '') : ''}</span>` : ''}${esc(m.content || (m.pending ? 'Thinking…' : ''))}${acts.length ? `<div class="acts">${acts.join('')}</div>` : ''}</div>`;
}
function statusLine() {
  if (S.aiOk == null) return 'checking…';
  return S.aiOk.ok ? 'on your server' : S.aiOk.error === 'unreachable' ? 'offline' : `model ${esc(S.aiOk.model)} missing`;
}
export function assistPanel(full) {
  ensureLog();
  return `<section class="assist${full ? ' full' : ''}" id="assist">
<div class="assist-head">${ic('spark')}<strong>Assistant</strong><span class="s" id="aistat">${statusLine()}</span>${log.length ? `<button class="btn small ghost" data-ai="clear" style="margin-left:6px">Clear</button>` : ''}</div>
<div class="assist-acts">${ACTS.map(([k, n]) => `<button class="btn small" data-ai="act" data-a="${k}">${n}</button>`).join('')}</div>
<div class="assist-log" id="alog" aria-live="polite">${log.length ? log.map(msgHtml).join('') : `<div style="color:var(--muted)">Ask anything about your book, like “What color are Tobin’s eyes?” or “Where did we leave Elias?”. It reads your story bible, outline and the open scene.</div>`}</div>
<form class="assist-in" id="aform"><label class="sr" for="aq">Ask about your book</label><textarea id="aq" class="field" rows="1" placeholder="Ask about your book…"></textarea><button class="btn primary icon" aria-label="Send">${ic('send')}</button></form>
</section>`;
}
export function renderAsk(root) {
  root.innerHTML = assistPanel(true);
  wireAssist(root);
  scrollLog();
}
function scrollLog() { const l = $('#alog'); if (l) l.scrollTop = l.scrollHeight; }
function paint() { const l = $('#alog'); if (!l) return; l.innerHTML = log.map(msgHtml).join(''); scrollLog(); }

export function wireAssist(root) {
  if (S.aiOk == null) api('/api/ai/status').then(r => { S.aiOk = r; const s = $('#aistat'); if (s) s.textContent = statusLine(); }).catch(() => {});
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-ai]'); if (!b) return;
    const k = b.dataset.ai, m = log[+b.dataset.i];
    if (k === 'act') run(b.dataset.a);
    if (k === 'clear') { log = []; saveLog(); hooks.render(); }
    if (k === 'copy' && m) navigator.clipboard.writeText(m.content).then(() => toast('Copied'), () => toast('Could not copy'));
    if (k === 'insert' && m) { if (S.view !== 'write') { S.view = 'write'; hooks.render(); setTimeout(() => insertText(m.content), 400); } else insertText(m.content); toast('Added to the scene'); }
    if (k === 'syn' && m && m.scene) patchScene(m.scene, { synopsis: m.content.trim() }).then(() => { refresh(); toast('Synopsis updated'); });
    if (k === 'note' && m) api(B('/notes'), { method: 'POST', body: { text: m.content.trim(), tags: m.scene ? ['s:' + m.scene] : [] } }).then(n => { S.book.notes.unshift(n); toast('Saved to Notes'); });
  });
  root.addEventListener('mousedown', e => { if (e.target.closest('[data-ai]')) e.preventDefault(); });   // keep the text selection in the editor
  const f = $('#aform', root);
  if (f) {
    const q = $('#aq', f);
    q.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); f.requestSubmit(); } });
    q.addEventListener('input', () => { q.style.height = 'auto'; q.style.height = Math.min(140, q.scrollHeight) + 'px'; });
    f.addEventListener('submit', e => { e.preventDefault(); const v = q.value.trim(); if (!v) return; q.value = ''; q.style.height = ''; run('ask', v); });
  }
}

export async function run(action, question) {
  ensureLog();
  if (busy) { toast('The assistant is still answering.'); return; }
  const scene = S.scene && sceneOf(S.scene) ? S.scene : null;
  let selection = '';
  if (action === 'reword') { selection = selectedText(); if (!selection) { toast('Select some text in the scene first.'); return; } }
  if ((action !== 'ask') && !scene) { toast('Open a scene first.'); return; }
  if (action === 'draft' && !sceneOf(scene).synopsis) { toast('Write a synopsis for this scene first.'); return; }
  const history = log.filter(m => !m.error && !m.pending && m.action === 'ask').slice(-6).map(m => ({ role: m.role, content: m.content }));
  if (question) log.push({ role: 'user', content: question, action: 'ask' });
  else if (action === 'reword') log.push({ role: 'user', content: `Reword: “${selection.slice(0, 300)}${selection.length > 300 ? '…' : ''}”` });
  const m = { role: 'assistant', action, scene, content: '', pending: true };
  log.push(m);
  if (!$('#alog')) { if (document.body.querySelector('.tabs') && getComputedStyle(document.querySelector('.tabs')).display !== 'none') { S.view = 'ask'; hooks.render(); } }
  paint(); busy = true;
  const box = $('#assist'); if (box && box.scrollIntoView) box.scrollIntoView({ block: 'end', behavior: 'smooth' });
  try {
    const r = await fetch(B('/ai'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, scene, selection, question, history }) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || `The assistant answered ${r.status}`); }
    const rd = r.body.getReader(), dec = new TextDecoder();
    for (;;) { const { done, value } = await rd.read(); if (done) break; m.content += dec.decode(value, { stream: true }); paint(); }
    if (!m.content.trim()) throw new Error('The assistant didn’t answer. Try again.');
  } catch (e) { m.error = true; m.content = e.message; }
  m.pending = false; busy = false; paint(); saveLog();
}
