// Listen: the book read aloud in your own voice. VoiceStudio (on the laptop) does the reading;
// this page sends it one chapter at a time, keeps the audio in Quire, and plays it back anywhere.
import { S, $, api, B, esc, ic, num, toast, menu, confirmIt, phone, store, pickFile, hooks } from './core.js';
import { flush } from './write.js';

const WPM = 155; // a comfortable narration pace, for time estimates

// ---------------------------------------------------------------------------
// VoiceStudio on this computer
// ---------------------------------------------------------------------------
// 3901 is the bridge in front of VoiceStudio that lets Quire in (VoiceStudio itself refuses other pages); 3900 is VoiceStudio direct.
const HOSTS = ['http://127.0.0.1:3901', 'http://127.0.0.1:3900', 'http://localhost:3900'];
export const vs = {
  base: null, state: 'checking', // checking | ready | blocked | off
  async check() {
    for (const h of HOSTS) {
      try { const r = await fetch(h + '/profiles', { signal: AbortSignal.timeout(3000) }); if (r.ok || r.status < 500) { this.base = h; this.state = 'ready'; return this.state; } }
      catch {}
    }
    // is something there that just won't answer this page? (no-cors still reaches it)
    for (const h of HOSTS) {
      try { await fetch(h + '/', { mode: 'no-cors', signal: AbortSignal.timeout(3000) }); this.base = h; this.state = 'blocked'; return this.state; } catch {}
    }
    this.base = null; this.state = 'off'; return this.state;
  },
  async voices() {
    const r = await fetch(this.base + '/profiles'); const j = await r.json();
    const list = Array.isArray(j) ? j : j.profiles || j.items || j.data || [];
    return list.map(p => ({ id: String(p.id ?? p.profile_id ?? p.name), name: p.name || p.title || String(p.id), kind: p.kind || p.type || '' })).filter(v => v.id);
  },
  async sample(voice, text) {
    const r = await fetch(this.base + '/v1/audio/speech', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'tts-1', input: text, voice: voice.id, response_format: 'mp3' }) });
    if (!r.ok) throw new Error(await errText(r));
    return r.blob();
  },
  // Reads one chapter. Uses VoiceStudio's audiobook renderer (loudness, retries, resume) and returns the audio.
  async chapter(ch, voice, onProgress, signal) {
    const started = Date.now();
    const r = await fetch(this.base + '/audiobook', {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream, application/json, audio/*' },
      body: JSON.stringify({ text: `# ${ch.title}\n\n${ch.text}`, default_voice: voice.id, format: 'mp3', bitrate: '128k', language: 'English', metadata: { title: ch.title, album: S.book.title, artist: S.book.author || '' } }),
    });
    if (!r.ok) throw new Error(await errText(r));
    const type = r.headers.get('content-type') || '';
    if (/^audio\//.test(type)) return r.blob();
    let output = null, err = null;
    const look = ev => {
      if (!ev || typeof ev !== 'object') return;
      const p = progressOf(ev); if (p != null) onProgress(p, ev);
      const o = outputOf(ev); if (o) output = o;
      if (Array.isArray(ev.failed_chapters) && ev.failed_chapters.length) err = 'VoiceStudio couldn’t read this chapter.';
      if (ev.type === 'error' || ev.event === 'error' || ev.status === 'error' || ev.status === 'failed') err = ev.message || ev.error || ev.detail || 'VoiceStudio stopped with an error.';
    };
    if (/event-stream/.test(type)) {
      const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '', evName = '';
      for (;;) {
        const { value, done } = await rd.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1);
          if (line.startsWith('event:')) evName = line.slice(6).trim();
          else if (line.startsWith('data:')) { const d = line.slice(5).trim(); let ev; try { ev = JSON.parse(d); } catch { ev = { message: d }; } if (evName && typeof ev === 'object' && !ev.event) ev.event = evName; look(ev); }
          else if (!line) evName = '';
        }
      }
    } else { look(await r.json().catch(() => null)); }
    if (err) throw new Error(String(err));
    if (!output) {
      // fall back to the newest finished render, if it was made after we started
      const j = await (await fetch(this.base + '/longform/jobs?limit=5')).json().catch(() => null);
      const list = Array.isArray(j) ? j : (j && (j.jobs || j.items || j.data)) || [];
      const job = list.find(x => { const t = Date.parse(x.finished_at || x.created_at || x.updated_at || '') || (x.mtime || x.created || 0) * (x.created > 1e12 ? 1 : 1000); return !t || t >= started - 5000; });
      output = job && outputOf(job);
    }
    if (!output) throw new Error('VoiceStudio finished, but didn’t say where it saved the audio.');
    const url = /^https?:/.test(output) ? output : output.startsWith('/audio/') ? this.base + output : this.base + '/audio/' + String(output).replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/');
    const a = await fetch(url, { signal });
    if (!a.ok) throw new Error('Couldn’t fetch the finished audio from VoiceStudio.');
    return a.blob();
  },
};
async function errText(r) { const t = await r.text().catch(() => ''); try { const j = JSON.parse(t); const d = j.detail || j.error || j.message; if (d && d.code === 'model_licence_required') return 'VoiceStudio needs you to accept its voice model’s licence first. Open http://localhost:3900, go to Model Catalogue, and accept it.'; return typeof d === 'string' ? d : d && d.message ? d.message : JSON.stringify(d).slice(0, 200); } catch { return t.slice(0, 200) || `VoiceStudio said ${r.status}`; } }
function progressOf(e) {
  for (const k of ['progress', 'percent', 'pct', 'fraction']) if (typeof e[k] === 'number') return e[k] > 1 ? e[k] / 100 : e[k];
  for (const [a, b] of [['done', 'total'], ['completed', 'total'], ['current', 'total'], ['segment', 'segments'], ['span', 'spans'], ['index', 'count']]) if (typeof e[a] === 'number' && e[b] > 0) return Math.min(1, e[a] / e[b]);
  return null;
}
function outputOf(e) {
  for (const k of ['output', 'output_path', 'output_file', 'audio_url', 'url', 'file', 'filename', 'path']) { const v = e[k]; if (typeof v === 'string' && /\.(mp3|m4b|m4a|wav|ogg|opus|flac)(\?|$)/i.test(v)) return v; }
  for (const k of ['result', 'data', 'job']) if (e[k] && typeof e[k] === 'object') { const o = outputOf(e[k]); if (o) return o; }
  return null;
}

// ---------------------------------------------------------------------------
// the page
// ---------------------------------------------------------------------------
let L = null; // { chapters, voices, voice, queue, busy:{cid,p,abort}, playing:{cid} }
const audio = new Audio(); audio.preload = 'metadata';
let wake = null;

const fmtTime = s => { s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
const fmtLen = s => { const m = Math.round((s || 0) / 60); if (m < 60) return `${Math.max(1, m)} min`; return `${Math.floor(m / 60)} h ${m % 60 ? (m % 60) + ' min' : ''}`.trim(); };
const est = w => (w || 0) / WPM * 60;
const stateOf = c => !c.words ? 'empty' : L.busy && L.busy.cid === c.id ? 'busy' : L.queue.includes(c.id) ? 'queued' : !c.audio ? 'none' : c.audio.hash && c.audio.hash !== c.hash ? 'stale' : 'ok';
const audioUrl = c => B(`/narration/${c.id}?v=${c.audio.at}`);

export async function render(root) {
  await flush();
  if (!L || L.bookId !== S.book.id) L = { bookId: S.book.id, chapters: [], voices: [], voice: null, queue: [], busy: null };
  root.innerHTML = '<div class="listen" id="listen"><div class="empty">Loading…</div></div>';
  await refresh(false);
  draw();
  if (!phone()) checkVs();
}
async function refresh(redraw = true) {
  try { L.chapters = (await api(B('/narration'))).chapters; } catch (e) { toast(e.message); }
  if (redraw) draw();
}
async function checkVs() {
  vs.state = 'checking'; drawVs();
  await vs.check();
  if (vs.state === 'ready') {
    try { L.voices = await vs.voices(); } catch { L.voices = []; }
    const want = store.get('voice');
    L.voice = L.voices.find(v => v.id === (want && want.id)) || L.voices.find(v => /clone/i.test(v.kind)) || L.voices[0] || null;
  }
  drawVs(); drawHead(); drawList();
}

function draw() {
  const el = $('#listen'); if (!el) return;
  el.innerHTML = `<div class="ls-wrap">
<header class="ls-head" id="lshead"></header>
${phone() ? '' : '<section class="vs-card" id="vscard" aria-live="polite"></section>'}
<ol class="ls-list" id="lslist"></ol>
<p class="ls-foot">Narration stays private in Quire. ${phone() ? 'Chapters are read aloud on your laptop with VoiceStudio; listen to them here.' : `Prefer VoiceStudio’s own audiobook screen? <a href="${B('/narration/script?format=md')}" download>Download the narration script</a>, then add the finished audio to each chapter with ⋯.`}</p>
</div>
<div class="ls-player" id="lsplayer" hidden></div>`;
  drawHead(); drawVs(); drawList(); drawPlayer();
  $('#lslist', el).addEventListener('click', onList);
  $('#lshead', el).addEventListener('click', onHead);
}

function drawHead() {
  const h = $('#lshead'); if (!h) return;
  const cs = L.chapters.filter(c => c.words);
  const done = cs.filter(c => c.audio), stale = cs.filter(c => stateOf(c) === 'stale'), todo = cs.filter(c => ['none', 'stale'].includes(stateOf(c)));
  const secs = done.reduce((n, c) => n + (c.audio.seconds || est(c.words)), 0);
  const canRun = vs.state === 'ready' && L.voice && !phone();
  const running = L.busy || L.queue.length;
  h.innerHTML = `<div class="ls-title"><span class="cap">Listen</span><h1>${esc(S.book.title)}</h1>
<p>${cs.length ? `${done.length} of ${cs.length} chapter${cs.length === 1 ? '' : 's'} narrated${done.length ? ` · ${fmtLen(secs)}` : ''}${stale.length ? ` · <b>${stale.length} changed since</b>` : ''}` : 'Write a chapter and it will show up here, ready to be read aloud.'}</p></div>
<div class="ls-acts">${done.length ? `<button class="btn" data-k="playall">${ic('play')} Play from the start</button>` : ''}
${phone() ? '' : running ? `<button class="btn" data-k="stopall">${ic('stop')} Stop after this chapter</button>`
    : todo.length ? `<button class="btn primary" data-k="runall" ${canRun ? '' : 'disabled'}>${ic('mic')} Narrate ${todo.length === cs.length ? 'the book' : `${todo.length} chapter${todo.length === 1 ? '' : 's'}`}</button>` : ''}</div>`;
}

function drawVs() {
  const c = $('#vscard'); if (!c) return;
  const st = vs.state;
  if (st === 'checking') { c.className = 'vs-card'; c.innerHTML = `<span class="vs-dot"></span><div class="vs-txt"><b>Looking for VoiceStudio on this computer…</b></div>`; return; }
  if (st === 'ready') {
    c.className = 'vs-card ok';
    c.innerHTML = `<span class="vs-dot"></span><div class="vs-txt"><b>VoiceStudio is ready</b><span>${L.voices.length ? 'Pick the voice that reads your book.' : 'No voices yet. In VoiceStudio, open <b>Clone</b> and make one from a recording of you.'}</span></div>
<div class="vs-pick">${L.voices.length ? `<label class="sr" for="vsvoice">Voice</label><select class="field" id="vsvoice">${L.voices.map(v => `<option value="${esc(v.id)}"${L.voice && L.voice.id === v.id ? ' selected' : ''}>${esc(v.name)}</option>`).join('')}</select>
<button class="btn" id="vssample" ${L.voice ? '' : 'disabled'}>${ic('play')} Hear it</button>` : `<button class="btn" id="vsagain">Check again</button>`}</div>`;
    const sel = $('#vsvoice', c); if (sel) sel.onchange = () => { L.voice = L.voices.find(v => v.id === sel.value) || null; store.set('voice', L.voice); drawHead(); drawList(); };
    const smp = $('#vssample', c); if (smp) smp.onclick = () => sample(smp);
    const ag = $('#vsagain', c); if (ag) ag.onclick = checkVs;
    return;
  }
  c.className = 'vs-card warn';
  c.innerHTML = st === 'blocked'
    ? `<span class="vs-dot"></span><div class="vs-txt"><b>VoiceStudio is running, but it won’t let Quire in</b><span>If your browser asked to let this page reach apps on this device, choose <b>Allow</b>. Otherwise use the narration script below and add each finished chapter with ⋯.</span></div><div class="vs-pick"><button class="btn" id="vsagain">Check again</button></div>`
    : `<span class="vs-dot"></span><div class="vs-txt"><b>VoiceStudio isn’t open on this computer</b><span>Narrating happens on the laptop. Open VoiceStudio there, then open Quire in a browser on the same laptop.</span></div><div class="vs-pick"><button class="btn" id="vsagain">Check again</button></div>`;
  $('#vsagain', c).onclick = checkVs;
}

function drawList() {
  const ol = $('#lslist'); if (!ol) return;
  if (!L.chapters.length) { ol.innerHTML = '<li class="empty">No chapters yet.</li>'; return; }
  const canRun = vs.state === 'ready' && L.voice && !phone();
  ol.innerHTML = L.chapters.map(c => {
    const st = stateOf(c), playing = L.playing === c.id;
    const len = c.audio && c.audio.seconds ? fmtLen(c.audio.seconds) : c.words ? `about ${fmtLen(est(c.words))}` : '';
    const pill = { empty: '<span class="pill ls-p empty">Nothing written</span>', none: '<span class="pill ls-p none">Not narrated</span>', ok: '<span class="pill ls-p ok">Narrated</span>', stale: '<span class="pill ls-p stale">Text changed since</span>', queued: '<span class="pill ls-p queued">Waiting its turn</span>', busy: '' }[st];
    const busy = st === 'busy' ? `<div class="ls-prog"><span class="meter"><i style="width:${Math.round((L.busy.p || 0) * 100)}%"></i></span><span>${L.busy.p ? `Reading… ${Math.round(L.busy.p * 100)}%` : 'Starting…'}</span><button class="btn small ghost" data-k="stop" data-cid="${c.id}">Stop</button></div>` : '';
    return `<li class="ls-row ${st}${playing ? ' playing' : ''}" data-cid="${c.id}">
<button class="ls-play" data-k="play" data-cid="${c.id}" ${c.audio ? '' : 'disabled'} aria-label="${playing && !audio.paused ? 'Pause' : 'Play'} ${esc(c.title)}">${ic(playing && !audio.paused ? 'pause' : 'play')}</button>
<div class="ls-main"><div class="ls-name">${new RegExp('^\\s*(chapter\\s+)?' + c.n + '\\b', 'i').test(c.title) ? '' : `<span class="ls-n">${c.n}</span>`}<b>${esc(c.title)}</b></div>
<div class="ls-meta">${pill}<span>${num(c.words)} words${len ? ' · ' + len : ''}${c.audio && c.audio.voice ? ' · ' + esc(c.audio.voice) : ''}</span></div>${busy}</div>
<div class="ls-acts">${!phone() && (st === 'none' || st === 'stale' || st === 'ok') ? `<button class="btn small${st === 'ok' ? ' ghost' : ''}" data-k="one" data-cid="${c.id}" ${canRun ? '' : 'disabled'}>${st === 'ok' ? 'Read again' : st === 'stale' ? 'Read again' : 'Narrate'}</button>` : ''}
<button class="btn small ghost icon" data-k="more" data-cid="${c.id}" data-pop-owner aria-label="More for ${esc(c.title)}">${ic('more')}</button></div></li>`;
  }).join('');
}

function drawPlayer() {
  const p = $('#lsplayer'); if (!p) return;
  const c = L.chapters.find(x => x.id === L.playing);
  if (!c || !c.audio) { p.hidden = true; return; }
  p.hidden = false;
  const rate = store.get('rate', 1);
  p.innerHTML = `<div class="pl-name"><span class="cap">Chapter ${c.n}</span><b>${esc(c.title)}</b></div>
<div class="pl-ctl"><button class="btn ghost icon" data-k="back" aria-label="Back 15 seconds">${ic('undo')}</button>
<button class="ls-play big" data-k="toggle" aria-label="${audio.paused ? 'Play' : 'Pause'}">${ic(audio.paused ? 'play' : 'pause')}</button>
<button class="btn ghost icon" data-k="next" aria-label="Next chapter" ${nextWithAudio(c) ? '' : 'disabled'}>${ic('right')}</button></div>
<div class="pl-seek"><span id="plcur">${fmtTime(audio.currentTime)}</span><input type="range" id="plseek" min="0" max="${Math.max(1, Math.round(audio.duration || c.audio.seconds || 1))}" value="${Math.round(audio.currentTime)}" aria-label="Position"><span id="pldur">${fmtTime(audio.duration || c.audio.seconds)}</span></div>
<button class="btn small" data-k="rate" data-pop-owner aria-label="Speed">${rate}×</button>`;
  p.onclick = e => {
    const k = e.target.closest('[data-k]'); if (!k) return;
    if (k.dataset.k === 'toggle') audio.paused ? audio.play() : audio.pause();
    else if (k.dataset.k === 'back') audio.currentTime = Math.max(0, audio.currentTime - 15);
    else if (k.dataset.k === 'next') { const n = nextWithAudio(c); if (n) play(n.id, true); }
    else if (k.dataset.k === 'rate') menu(k, [0.8, 1, 1.15, 1.25, 1.5, 1.75, 2].map(r => ({ label: r + '×', check: r === rate, on: () => { store.set('rate', r); audio.playbackRate = r; drawPlayer(); } })));
  };
  $('#plseek', p).oninput = e => { audio.currentTime = +e.target.value; };
}
const nextWithAudio = c => L.chapters.slice(L.chapters.indexOf(c) + 1).find(x => x.audio);

audio.addEventListener('timeupdate', () => { const s = $('#plseek'); if (s && document.activeElement !== s) { s.value = Math.round(audio.currentTime); } const t = $('#plcur'); if (t) t.textContent = fmtTime(audio.currentTime); });
audio.addEventListener('loadedmetadata', () => { const s = $('#plseek'); if (s) s.max = Math.round(audio.duration); const d = $('#pldur'); if (d) d.textContent = fmtTime(audio.duration); });
for (const ev of ['play', 'pause']) audio.addEventListener(ev, () => { if ($('#listen')) { drawList(); drawPlayer(); } });
audio.addEventListener('ended', () => { const c = L && L.chapters.find(x => x.id === L.playing); const n = c && nextWithAudio(c); if (n) play(n.id, true); });

function play(cid, fromStart) {
  const c = L.chapters.find(x => x.id === cid); if (!c || !c.audio) return;
  if (L.playing === cid && !fromStart) { audio.paused ? audio.play() : audio.pause(); return; }
  L.playing = cid; audio.src = audioUrl(c); audio.playbackRate = store.get('rate', 1);
  audio.play().catch(() => {});
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: c.title, album: S.book.title, artist: S.book.author || '' });
  drawList(); drawPlayer();
}

async function sample(btn) {
  if (!L.voice) return;
  btn.disabled = true; const was = btn.innerHTML; btn.textContent = 'Reading…';
  try {
    const c = L.chapters.find(x => x.words);
    const words = c ? (await api(B('/narration/script'))).chapters.find(x => x.id === c.id)?.text.split(/\n\n/)[0] : '';
    const text = (words || `This is ${S.book.title}, read in my own voice.`).split(/(?<=[.!?])\s+/).slice(0, 2).join(' ').slice(0, 280);
    const blob = await vs.sample(L.voice, text);
    const a = new Audio(URL.createObjectURL(blob)); a.play();
  } catch (e) { toast('VoiceStudio couldn’t read a sample: ' + e.message, 5000); }
  btn.disabled = false; btn.innerHTML = was;
}

// ---- narrating ----
async function runQueue() {
  if (L.busy || !L.queue.length) return;
  try { wake = await navigator.wakeLock?.request('screen'); } catch {}
  addEventListener('beforeunload', warnLeave);
  let script = null;
  while (L.queue.length) {
    const cid = L.queue.shift();
    L.busy = { cid, p: 0, abort: new AbortController() }; drawList(); drawHead();
    try {
      script = (await api(B('/narration/script'))) || script; // fresh text, in case you kept writing
      const ch = script.chapters.find(x => x.id === cid);
      if (!ch) continue;
      const blob = await vs.chapter(ch, L.voice, p => { L.busy.p = p; const row = $(`.ls-row[data-cid="${cid}"] .ls-prog`); if (row) { row.querySelector('i').style.width = Math.round(p * 100) + '%'; row.querySelector('span:nth-child(2)').textContent = `Reading… ${Math.round(p * 100)}%`; } }, L.busy.abort.signal);
      const seconds = await durationOf(blob);
      const type = /^audio\//.test(blob.type) ? blob.type.split(';')[0] : 'audio/mpeg';
      const r = await fetch(B(`/narration/${cid}`), { method: 'PUT', headers: { 'Content-Type': type, 'X-Quire-Voice': encodeURIComponent(L.voice.name), 'X-Quire-Hash': ch.hash, 'X-Quire-Seconds': String(Math.round(seconds || 0)), 'X-Quire-Source': 'voicestudio' }, body: blob });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Quire couldn’t save the audio.');
      toast(`“${ch.title}” is narrated`);
    } catch (e) {
      if (e.name === 'AbortError') { toast('Stopped'); L.queue = []; }
      else { toast(`Couldn’t narrate this chapter: ${e.message}`, 7000); L.queue = []; }
    }
    L.busy = null;
    await refresh(!!$('#listen'));
  }
  removeEventListener('beforeunload', warnLeave);
  try { await wake?.release(); } catch {} wake = null;
  if ($('#listen')) { drawHead(); drawList(); }
}
function warnLeave(e) { e.preventDefault(); e.returnValue = ''; }
function durationOf(blob) {
  return new Promise(res => { const a = new Audio(); const u = URL.createObjectURL(blob); a.preload = 'metadata'; a.onloadedmetadata = () => { res(isFinite(a.duration) ? a.duration : 0); URL.revokeObjectURL(u); }; a.onerror = () => res(0); a.src = u; setTimeout(() => res(0), 8000); });
}

function onHead(e) {
  const k = e.target.closest('[data-k]'); if (!k) return;
  if (k.dataset.k === 'playall') { const c = L.chapters.find(x => x.audio); if (c) play(c.id, true); }
  else if (k.dataset.k === 'runall') { L.queue = L.chapters.filter(c => ['none', 'stale'].includes(stateOf(c))).map(c => c.id); drawList(); drawHead(); runQueue(); }
  else if (k.dataset.k === 'stopall') { L.queue = []; drawHead(); drawList(); toast('Will stop when this chapter is done'); }
}
async function onList(e) {
  const k = e.target.closest('[data-k]'); if (!k) return;
  const c = L.chapters.find(x => x.id === k.dataset.cid); if (!c) return;
  const a = k.dataset.k;
  if (a === 'play') play(c.id);
  else if (a === 'one') { L.queue.push(c.id); drawList(); drawHead(); runQueue(); }
  else if (a === 'stop') { if (L.busy) L.busy.abort.abort(); }
  else if (a === 'more') {
    menu(k, [
      ...(c.audio ? [{ label: 'Download the audio', icon: 'download', on: () => { const l = document.createElement('a'); l.href = B(`/narration/${c.id}?download=1`); l.download = ''; document.body.appendChild(l); l.click(); l.remove(); } }] : []),
      { label: c.audio ? 'Replace with an audio file…' : 'Add an audio file…', icon: 'file', on: () => addFile(c) },
      ...(c.audio ? ['sep', { label: 'Remove the audio', icon: 'trash', danger: true, on: async () => {
        if (!(await confirmIt(`Remove the audio for “${c.title}”?`, 'The recording is deleted from Quire. Your writing isn’t touched.', 'Remove'))) return;
        if (L.playing === c.id) { audio.pause(); audio.removeAttribute('src'); L.playing = null; }
        await api(B(`/narration/${c.id}`), { method: 'DELETE' }); refresh();
      } }] : []),
    ]);
  }
}
async function addFile(c) {
  const f = await pickFile('audio/*,.mp3,.m4a,.m4b,.wav,.ogg,.flac'); if (!f) return;
  const ext = (f.name.split('.').pop() || '').toLowerCase();
  const type = f.type || { mp3: 'audio/mpeg', m4a: 'audio/mp4', m4b: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac' }[ext] || '';
  toast('Adding the audio…', 60000);
  try {
    const seconds = await durationOf(f);
    const r = await fetch(B(`/narration/${c.id}`), { method: 'PUT', headers: { 'Content-Type': type, 'X-Quire-Hash': c.hash, 'X-Quire-Seconds': String(Math.round(seconds)), 'X-Quire-Source': 'file', 'X-Quire-Voice': '' }, body: f });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Upload failed');
    toast('Audio added'); refresh();
  } catch (e) { toast(e.message, 5000); }
}

// keep the list honest while a chapter is being read and you switch views and back
hooks.listenBusy = () => !!(L && (L.busy || L.queue.length));
