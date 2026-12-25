// The writing assistant, running on the home server's Ollama. Nothing leaves the house.
'use strict';
const { blocks, plain } = require('./util');

const OLLAMA = (process.env.OLLAMA_URL || 'http://ollama:11434').replace(/\/+$/, '');
const MODEL = process.env.OLLAMA_MODEL || 'qwen3:8b';
const CTX = +process.env.OLLAMA_CTX || 8192;

const cut = (s, n) => (s.length > n ? s.slice(0, n) + ' […]' : s);
const tail = (s, n) => (s.length > n ? '[…] ' + s.slice(-n) : s);

function bibleText(book, ids) {
  const list = ids ? book.bible.filter(e => ids.includes(e.id)) : book.bible;
  return list.map(e => `- ${e.name} (${e.kind}${e.role ? ', ' + e.role : ''})${e.fields.length ? ': ' + e.fields.map(f => `${f.k}: ${f.v}`).join('; ') : ''}${e.body ? '. ' + cut(e.body.replace(/\s+/g, ' '), 400) : ''}`).join('\n');
}
function outlineText(book) {
  return book.chapters.map(c => `${c.title}\n` + c.scenes.map(sid => book.scenes[sid]).filter(Boolean).map(s => `  - ${s.title}${s.pov ? ` [POV ${s.pov}]` : ''}: ${s.synopsis || '(no synopsis)'}`).join('\n')).join('\n');
}

const ACTIONS = {
  ask: 'Answer the writer’s question about their book. Use the story bible, outline and current scene below. Be brief and specific. If the answer isn’t in the material, say so.',
  continuity: 'Check the CURRENT SCENE against the STORY BIBLE and the OUTLINE for continuity problems: names, ages, looks, places, timeline, who knows what. List each problem as a short bullet quoting the line, then what conflicts. If you find none, say "No continuity problems found." Do not comment on style.',
  summarize: 'Write a synopsis of the CURRENT SCENE in one or two plain sentences, present tense, like an index card. Reply with only the synopsis.',
  brainstorm: 'Suggest five different ideas for what could happen next after the CURRENT SCENE, consistent with the outline and story bible. One or two sentences each, numbered. Vary them: at least one quiet, one surprising.',
  reword: 'Give three alternative versions of the SELECTED TEXT that keep its meaning and the writer’s voice. Number them. Reply with only the three versions.',
  draft: 'Write a first draft of the scene described by its SYNOPSIS, in the writer’s own voice and tense, matching the style of their existing text. About 400 to 600 words of prose. Reply with only the prose, no title or notes.',
  continue: 'Continue the CURRENT SCENE from where the text stops, in the same voice and tense, for about 150 to 250 words. Reply with only the new prose.',
};

function prompt(book, scene, sceneText, p) {
  const parts = [`BOOK: ${book.title}${book.author ? ' by ' + book.author : ''}`];
  if (book.bible.length) parts.push('STORY BIBLE:\n' + cut(bibleText(book), 6000));
  parts.push('OUTLINE:\n' + cut(outlineText(book), 5000));
  if (scene) {
    parts.push(`CURRENT SCENE: ${scene.title}${scene.pov ? ` (POV ${scene.pov})` : ''}\nSYNOPSIS: ${scene.synopsis || '(none)'}`);
    if (sceneText) parts.push('SCENE TEXT:\n' + (p.action === 'continue' || p.action === 'draft' ? tail(sceneText, 9000) : cut(sceneText, 12000)));
  }
  if (p.selection) parts.push('SELECTED TEXT:\n' + cut(String(p.selection), 3000));
  if (p.question) parts.push('QUESTION:\n' + cut(String(p.question), 2000));
  return parts.join('\n\n');
}

// streams plain text back to the browser as it is written
async function run(store, book, p, res) {
  const action = ACTIONS[p.action] ? p.action : 'ask';
  const scene = p.scene && book.scenes[p.scene] && !book.scenes[p.scene].trashed ? book.scenes[p.scene] : null;
  const sceneText = scene ? plain(blocks(store.readScene(book, scene.id))) : '';
  const history = Array.isArray(p.history) ? p.history.slice(-6).filter(m => m && /^(user|assistant)$/.test(m.role)).map(m => ({ role: m.role, content: String(m.content || '').slice(0, 4000) })) : [];
  const messages = [
    { role: 'system', content: 'You are a writing assistant inside Quire, a novel-writing app. ' + ACTIONS[action] },
    ...history,
    { role: 'user', content: prompt(book, scene, sceneText, { ...p, action }) },
  ];
  let r;
  try {
    r = await fetch(OLLAMA + '/api/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, messages, stream: true, think: false, options: { num_ctx: CTX, temperature: action === 'brainstorm' || action === 'draft' ? 0.85 : 0.4 } }),
      signal: AbortSignal.timeout(10 * 60e3),
    });
  } catch (e) {
    res.writeHead(502, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: `Couldn't reach the assistant (Ollama at ${OLLAMA}). Is it running?` }));
  }
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    res.writeHead(502, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: /not found/i.test(t) ? `The assistant model "${MODEL}" isn't installed on Ollama.` : `The assistant answered ${r.status}.` }));
  }
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
  let buf = '', closed = false;
  res.on('close', () => { closed = true; });
  const dec = new TextDecoder();
  try {
    for await (const chunk of r.body) {
      if (closed) break;
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        try { const j = JSON.parse(line); if (j.message && j.message.content) res.write(j.message.content); } catch {}
      }
    }
  } catch {}
  res.end();
}

async function status() {
  try {
    const r = await fetch(OLLAMA + '/api/tags', { signal: AbortSignal.timeout(3000) });
    const j = await r.json();
    const have = (j.models || []).map(m => m.name);
    return { ok: have.some(n => n === MODEL || n === MODEL + ':latest'), model: MODEL, models: have };
  } catch { return { ok: false, model: MODEL, error: 'unreachable' }; }
}

module.exports = { run, status, MODEL, ACTIONS: Object.keys(ACTIONS) };
