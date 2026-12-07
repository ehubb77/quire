// Quire: a novel-writing app. Binder, corkboard, outline, story bible, notes, research,
// word goals, sprint timer, an assistant on the home server's Ollama, and Word/ebook/PDF export.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { id: newId, today } = require('./lib/util');
const makeAuth = require('./lib/auth');
const makeStore = require('./lib/store');
const exporter = require('./lib/export');
const ai = require('./lib/ai');
const makeNarration = require('./lib/narration');

const VERSION = require('./package.json').version;
const PORT = +process.env.PORT || 8112;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUB = path.join(__dirname, 'public');
fs.mkdirSync(DATA, { recursive: true });
const auth = makeAuth(DATA);
const store = makeStore(DATA);
const narration = makeNarration(DATA);

const F_SET = path.join(DATA, 'settings.json');
let settings = (() => { try { return JSON.parse(fs.readFileSync(F_SET, 'utf8')); } catch { return {}; } })();
settings = { dailyGoal: 1000, theme: 'paper', lastBook: '', ...settings };
const saveSettings = () => { fs.writeFileSync(F_SET + '.tmp', JSON.stringify(settings)); fs.renameSync(F_SET + '.tmp', F_SET); };

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.apk': 'application/vnd.android.package-archive' };
const CSP = "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com 'self'; script-src 'self'; connect-src 'self' http://localhost:3900 http://127.0.0.1:3900 http://127.0.0.1:3901; frame-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'";

function send(req, res, code, body, type = 'application/json; charset=utf-8', extra = {}) {
  let buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const headers = { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...extra };
  if (buf.length > 1024 && /gzip/.test(req.headers['accept-encoding'] || '') && /text|json|javascript|svg|manifest/.test(type)) { buf = zlib.gzipSync(buf); headers['Content-Encoding'] = 'gzip'; headers.Vary = 'Accept-Encoding'; }
  headers['Content-Length'] = buf.length;
  res.writeHead(code, headers); res.end(req.method === 'HEAD' ? undefined : buf);
}
const ok = (req, res, v) => send(req, res, 200, v, undefined, { 'Cache-Control': 'no-store' });
const bad = (req, res, code, error) => send(req, res, code, { error });

function serveFile(req, res, rel) {
  const f = path.join(PUB, rel);
  if (!f.startsWith(PUB + path.sep)) return bad(req, res, 404, 'Not found');
  fs.readFile(f, (err, buf) => {
    if (err) return bad(req, res, 404, 'Not found');
    const ext = path.extname(f);
    const extra = ext === '.html' ? { 'Content-Security-Policy': CSP } : ext === '.apk' ? { 'Content-Disposition': 'attachment; filename="Quire.apk"' } : {};
    send(req, res, 200, buf, TYPES[ext] || 'application/octet-stream', { 'Cache-Control': rel === 'sw.js' || ext === '.html' || ext === '.apk' ? 'no-cache' : 'public, max-age=300', ...extra });
  });
}

const cookies = req => Object.fromEntries(String(req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(c => c[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
const ipOf = req => String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean).pop() || String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
const sidCookie = (req, token, maxAge) => `quire_sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`;
function body(req, limit = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    if (!/application\/json/.test(req.headers['content-type'] || '')) return reject(new Error('Expected JSON'));
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('Too big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new Error('Bad JSON')); } });
    req.on('error', reject);
  });
}

// words written per day across every book, the streak, and today's total
function stats() {
  const days = {};
  for (const s of store.list()) { const b = store.get(s.id); for (const [d, n] of Object.entries(b.history || {})) days[d] = (days[d] || 0) + n; }
  const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const last = [];
  for (let i = 29; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); last.push({ day: key(d), words: days[key(d)] || 0 }); }
  let streak = 0; const d = new Date();
  if (!(days[key(d)] > 0)) d.setDate(d.getDate() - 1);
  while (days[key(d)] > 0) { streak++; d.setDate(d.getDate() - 1); }
  return { today: days[today()] || 0, dailyGoal: settings.dailyGoal, streak, last };
}

// sends a file from disk, with byte ranges so audio and video can seek
function streamFile(req, res, f, type, name, inline) {
  let st; try { st = fs.statSync(f); } catch { return bad(req, res, 404, 'No such file'); }
  const headers = { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox", 'Accept-Ranges': 'bytes', 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${String(name).replace(/[^\w.\- ]+/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}` };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range) {
    const start = range[1] ? +range[1] : st.size - +range[2], end = range[1] && range[2] ? Math.min(+range[2], st.size - 1) : st.size - 1;
    if (start >= 0 && start <= end) { res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 }); return req.method === 'HEAD' ? res.end() : fs.createReadStream(f, { start, end }).pipe(res); }
  }
  res.writeHead(200, headers);
  return req.method === 'HEAD' ? res.end() : fs.createReadStream(f).pipe(res);
}

const slug = s => String(s || 'book').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, ' ').slice(0, 60) || 'book';

async function api(req, res, url) {
  const p = url.pathname, M = req.method;
  if (p === '/api/config') return ok(req, res, { version: VERSION, firstRun: !auth.hasOwner(), name: auth.name() || '' });

  if (M === 'POST' && (p === '/api/setup' || p === '/api/login')) {
    let b; try { b = await body(req); } catch (e) { return bad(req, res, 400, e.message); }
    const r = p === '/api/setup' ? auth.create(ipOf(req), b.name, b.password) : auth.login(ipOf(req), b.password);
    if (r.error) return bad(req, res, p === '/api/login' ? 401 : 400, r.error);
    return send(req, res, 200, { ok: true }, undefined, { 'Set-Cookie': sidCookie(req, r.token, auth.SESSION_DAYS * 86400) });
  }
  const token = cookies(req).quire_sid;
  if (M === 'POST' && p === '/api/logout') { auth.logout(token); return send(req, res, 200, { ok: true }, undefined, { 'Set-Cookie': sidCookie(req, '', 0) }); }
  if (!auth.ok(token)) return bad(req, res, 401, 'Please sign in.');

  const json = async () => body(req);
  try {
    if (p === '/api/settings') {
      if (M === 'PUT') {
        const b = await json();
        if ('dailyGoal' in b) settings.dailyGoal = Math.max(0, Math.min(1e5, parseInt(b.dailyGoal, 10) || 0));
        if (b.theme === 'paper' || b.theme === 'night' || b.theme === 'auto') settings.theme = b.theme;
        if ('lastBook' in b && (b.lastBook === '' || store.isId(b.lastBook))) settings.lastBook = b.lastBook;
        if (typeof b.font === 'string' && /^(literata|garamond|sans)$/.test(b.font)) settings.font = b.font;
        if (b.size && +b.size >= 14 && +b.size <= 26) settings.size = +b.size;
        saveSettings();
      }
      return ok(req, res, { ...settings, name: auth.name() });
    }
    if (M === 'POST' && p === '/api/password') {
      const b = await json();
      const chk = auth.login(ipOf(req), b.current);
      if (chk.error) return bad(req, res, 400, 'Your current password isn’t right.');
      if (!auth.setPassword(b.password)) return bad(req, res, 400, 'Use a password of at least 6 characters.');
      const r = auth.login(ipOf(req), b.password);
      return send(req, res, 200, { ok: true }, undefined, { 'Set-Cookie': sidCookie(req, r.token, auth.SESSION_DAYS * 86400) });
    }
    if (p === '/api/stats') return ok(req, res, stats());
    if (p === '/api/ai/status') return ok(req, res, await ai.status());
    if (p === '/api/books') {
      if (M === 'POST') { const b = await json(); const book = store.create(b.title, b.author || auth.name()); return ok(req, res, store.list().find(x => x.id === book.id)); }
      return ok(req, res, store.list());
    }

    const m = p.match(/^\/api\/books\/([A-Za-z0-9]{4,20})(\/.*)?$/);
    if (!m) return bad(req, res, 404, 'Not found');
    const book = store.get(m[1]);
    if (!book || book.trashed) return bad(req, res, 404, 'That book is gone.');
    const rest = m[2] || '';
    let x;

    if (rest === '') {
      if (M === 'PUT') return ok(req, res, store.setMeta(book, await json()));
      if (M === 'DELETE') { store.remove(book); return ok(req, res, { ok: true }); }
      return ok(req, res, { book, stats: stats() });
    }
    if (rest === '/structure' && M === 'PUT') { const b = await json(); store.setStructure(book, b.chapters); return ok(req, res, { chapters: book.chapters }); }
    if (rest === '/chapters' && M === 'POST') { const b = await json(); return ok(req, res, store.addChapter(book, b.title, b.after)); }
    if (rest === '/scenes' && M === 'POST') { const b = await json(); return ok(req, res, store.addScene(book, b.chapter, b.title, b.after)); }
    if (rest === '/trash') return ok(req, res, store.trash(book));
    if (rest === '/sprints' && M === 'POST') { const b = await json(); store.addSprint(book, b.minutes, b.words); return ok(req, res, { ok: true }); }

    if ((x = rest.match(/^\/scenes\/([A-Za-z0-9]{4,20})(\/.*)?$/))) {
      const sid = x[1], sub = x[2] || '';
      if (sub === '' && M === 'PATCH') { const s = store.patchScene(book, sid, await json()); return s ? ok(req, res, s) : bad(req, res, 404, 'No such scene'); }
      if (sub === '' && M === 'DELETE') return store.trashScene(book, sid) ? ok(req, res, { ok: true }) : bad(req, res, 404, 'No such scene');
      if (sub === '/restore' && M === 'POST') { const s = store.restoreScene(book, sid); return s ? ok(req, res, { scene: s, chapters: book.chapters }) : bad(req, res, 404, 'No such scene'); }
      if (sub === '/text') {
        if (M === 'PUT') {
          const b = await json();
          const r = store.saveText(book, sid, b.html, b.base);
          if (!r) return bad(req, res, 404, 'No such scene');
          return r.conflict ? send(req, res, 409, { error: 'This scene was changed on another device.', ...r }) : ok(req, res, r);
        }
        const t = store.text(book, sid); return t ? ok(req, res, t) : bad(req, res, 404, 'No such scene');
      }
      if (sub === '/snapshots') {
        if (M === 'POST') { store.takeSnapshot(book, sid); }
        return ok(req, res, store.snapshots(book, sid));
      }
      if ((x = sub.match(/^\/snapshots\/(\d+)$/))) { const h = store.snapshot(book, sid, x[1]); return h == null ? bad(req, res, 404, 'No such snapshot') : ok(req, res, { html: h }); }
    }

    for (const [name, add, patch, remove] of [['bible', 'addEntry', 'patchEntry', 'removeEntry'], ['notes', 'addNote', 'patchNote', 'removeNote'], ['research', 'addResearch', 'patchResearch', 'removeResearch']]) {
      if (rest === '/' + name && M === 'POST') return ok(req, res, store[add](book, await json()));
      if ((x = rest.match(new RegExp(`^/${name}/([A-Za-z0-9]{4,20})$`)))) {
        if (M === 'PATCH') { const r = store[patch](book, x[1], await json()); return r ? ok(req, res, r) : bad(req, res, 404, 'Not found'); }
        if (M === 'DELETE') return store[remove](book, x[1]) ? ok(req, res, { ok: true }) : bad(req, res, 404, 'Not found');
      }
    }

    if (rest === '/files' && M === 'POST') {
      const fid = newId(), dir = store.fileDir(book);
      fs.mkdirSync(dir, { recursive: true });
      const type = String(req.headers['content-type'] || 'application/octet-stream').split(';')[0].slice(0, 80);
      const name = String(url.searchParams.get('name') || 'file').slice(0, 120);
      const max = 60 * 1024 * 1024; let size = 0;
      const out = fs.createWriteStream(path.join(dir, fid));
      await new Promise((resolve, reject) => {
        req.on('data', c => { size += c.length; if (size > max) { reject(new Error('That file is over 60 MB.')); req.destroy(); out.destroy(); } else out.write(c); });
        req.on('end', () => out.end(resolve)); req.on('error', reject);
      }).catch(e => { try { fs.unlinkSync(path.join(dir, fid)); } catch {} throw e; });
      fs.writeFileSync(path.join(dir, fid + '.json'), JSON.stringify({ type, name, size, at: Date.now() }));
      return ok(req, res, { id: fid, type, name, size });
    }
    if ((x = rest.match(/^\/files\/([A-Za-z0-9]{4,20})$/)) && (M === 'GET' || M === 'HEAD')) {
      const f = store.filePath(book, x[1]);
      let meta; try { meta = JSON.parse(fs.readFileSync(f + '.json', 'utf8')); } catch { return bad(req, res, 404, 'No such file'); }
      const inline = /^(image\/(png|jpeg|gif|webp)|audio\/[\w.+-]+|video\/(mp4|webm)|application\/pdf)$/.test(meta.type);
      return streamFile(req, res, f, inline ? meta.type : 'application/octet-stream', meta.name, inline);
    }

    // ---- narration (audio made by VoiceStudio on the laptop, kept here) ----
    if (rest === '/narration') return ok(req, res, { chapters: narration.list(store, book) });
    if (rest === '/narration/script') {
      if (url.searchParams.get('format') === 'md') return send(req, res, 200, narration.markdown(store, book), 'text/markdown; charset=utf-8', { 'Content-Disposition': `attachment; filename="${slug(book.title)} - narration script.md"`, 'Cache-Control': 'no-store' });
      return ok(req, res, narration.script(store, book));
    }
    if ((x = rest.match(/^\/narration\/([A-Za-z0-9]{4,20})$/))) {
      const ch = book.chapters.find(c => c.id === x[1]);
      if (!ch) return bad(req, res, 404, 'No such chapter');
      if (M === 'PUT') {
        const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        if (!narration.AUDIO_TYPES.test(type)) return bad(req, res, 400, 'That isn’t an audio file Quire can keep (MP3, M4A/M4B, WAV, OGG or FLAC).');
        const h = k => decodeURIComponent(String(req.headers['x-quire-' + k] || ''));
        try { return ok(req, res, await narration.save(req, book, ch.id, { type, voice: h('voice'), hash: h('hash'), seconds: h('seconds'), source: h('source') })); }
        catch (e) { return bad(req, res, 400, e.message); }
      }
      if (M === 'DELETE') return ok(req, res, { ok: narration.remove(book, ch.id) });
      if (M === 'GET' || M === 'HEAD') {
        const m = narration.meta(book, ch.id); if (!m) return bad(req, res, 404, 'This chapter isn’t narrated yet.');
        const n = book.chapters.indexOf(ch) + 1;
        const name = `${slug(book.title)} - ${String(n).padStart(2, '0')} ${slug(ch.title)}.${narration.ext(m.type)}`;
        return streamFile(req, res, narration.file(book, ch.id), m.type, name, url.searchParams.get('download') !== '1');
      }
    }

    if (rest === '/export/preview') return ok(req, res, exporter.preview(store, book));
    if ((x = rest.match(/^\/export\/(docx|epub|print)$/))) {
      const name = slug(book.title);
      if (x[1] === 'docx') return send(req, res, 200, exporter.docx(store, book), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', { 'Content-Disposition': `attachment; filename="${name}.docx"`, 'Cache-Control': 'no-store' });
      if (x[1] === 'epub') return send(req, res, 200, exporter.epub(store, book), 'application/epub+zip', { 'Content-Disposition': `attachment; filename="${name}.epub"`, 'Cache-Control': 'no-store' });
      return send(req, res, 200, exporter.printPage(store, book, url.searchParams.get('size')), 'text/html; charset=utf-8', { 'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'", 'Cache-Control': 'no-store' });
    }
    if (rest === '/ai' && M === 'POST') return await ai.run(store, book, await json(), res);

    return bad(req, res, 404, 'Not found');
  } catch (e) {
    if (/Expected JSON|Bad JSON|Too big|Expected chapters|over 60 MB/.test(e.message)) return bad(req, res, 400, e.message);
    throw e;
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return bad(req, res, 405, 'Method not allowed');
    if (url.pathname === '/healthz') return send(req, res, 200, 'ok', 'text/plain');
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    if (rel && !rel.includes('..') && fs.existsSync(path.join(PUB, rel)) && fs.statSync(path.join(PUB, rel)).isFile()) return serveFile(req, res, rel);
    return serveFile(req, res, 'index.html');
  } catch (e) {
    console.error(e);
    if (!res.headersSent) bad(req, res, 500, 'Something went wrong');
  }
});
server.requestTimeout = 0;
server.listen(PORT, () => console.log(`Quire ${VERSION} on :${PORT} (assistant: ${ai.MODEL})`));
