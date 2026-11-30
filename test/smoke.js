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
    console.log('OK: seed, exports, sign-in check, assistant error');
  } catch (e) { fail(e.message); }
  srv.kill(); fs.rmSync(dir, { recursive: true, force: true });
}, 700);
