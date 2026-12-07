// Quick end-to-end check: starts Quire on a spare port with an empty data folder, fills it, exports it.
'use strict';
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quire-'));
const PORT = 18112, base = `http://127.0.0.1:${PORT}`;
const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, DATA_DIR: dir, OLLAMA_URL: 'http://127.0.0.1:1' }, stdio: 'inherit' });
const fail = m => { console.error('FAIL:', m); srv.kill(); process.exit(1); };
setTimeout(async () => {
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'seed.js'), base], { stdio: 'inherit' });
    const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"password":"secret1"}' });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const get = p => fetch(base + p, { headers: { Cookie: cookie } });
    const books = await (await get('/api/books')).json();
    if (books.length !== 1 || books[0].words < 2000) fail('book not seeded: ' + JSON.stringify(books));
    for (const k of ['docx', 'epub', 'print']) { const r = await get(`/api/books/${books[0].id}/export/${k}`); const b = Buffer.from(await r.arrayBuffer()); if (!r.ok || b.length < 500) fail(k + ' export'); }
    const pv = await (await get(`/api/books/${books[0].id}/export/preview`)).json();
    if (!pv.css || !pv.chapters.length || !pv.chapters[0].html.includes('<p')) fail('ebook preview');
    if ((await fetch(base + '/api/books')).status !== 401) fail('books visible without signing in');
    const ai = await fetch(`${base}/api/books/${books[0].id}/ai`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: '{"action":"ask","question":"hi"}' });
    if (ai.status !== 502) fail('assistant should report Ollama unreachable');
    // narration: list, script, save audio, play it back with ranges, remove it
    const NB = `${base}/api/books/${books[0].id}/narration`;
    const nl = await (await get('/api/books/' + books[0].id + '/narration')).json();
    if (nl.chapters.length !== 3 || !nl.chapters[0].hash || nl.chapters[0].audio) fail('narration list');
    const sc = await (await get('/api/books/' + books[0].id + '/narration/script')).json();
    if (!sc.chapters[0].text || /\* \* \*/.test(sc.chapters[0].text)) fail('narration script');
    const md = await (await get('/api/books/' + books[0].id + '/narration/script?format=md')).text();
    if (!md.startsWith('# ')) fail('narration markdown');
    const cid = nl.chapters[0].id, put = (type, bodyBuf) => fetch(`${NB}/${cid}`, { method: 'PUT', headers: { Cookie: cookie, 'Content-Type': type, 'X-Quire-Hash': nl.chapters[0].hash, 'X-Quire-Voice': encodeURIComponent('Eric’s voice'), 'X-Quire-Seconds': '61' }, body: bodyBuf });
    if ((await put('text/html', Buffer.alloc(500))).status !== 400) fail('non-audio accepted');
    if (!(await put('audio/mpeg', Buffer.alloc(5000, 7))).ok) fail('save audio');
    const nl2 = await (await get('/api/books/' + books[0].id + '/narration')).json();
    if (!nl2.chapters[0].audio || nl2.chapters[0].audio.voice !== 'Eric’s voice' || nl2.chapters[0].audio.hash !== nl2.chapters[0].hash) fail('audio meta');
    const rg = await fetch(`${NB}/${cid}`, { headers: { Cookie: cookie, Range: 'bytes=0-99' } });
    if (rg.status !== 206 || (await rg.arrayBuffer()).byteLength !== 100) fail('audio range');
    if ((await fetch(`${NB}/${cid}`)).status !== 401) fail('audio visible without signing in');
    if (!(await (await fetch(`${NB}/${cid}`, { method: 'DELETE', headers: { Cookie: cookie } })).json()).ok) fail('remove audio');
    console.log('OK: seed, exports, sign-in check, assistant error, narration');
  } catch (e) { fail(e.message); }
  srv.kill(); fs.rmSync(dir, { recursive: true, force: true });
}, 700);
