// A stand-in for VoiceStudio's local API (port 3900), for testing Quire's Listen page without the real app.
// Answers /profiles, /v1/audio/speech, /audiobook (with SSE progress), /longform/jobs and /audio/<file>.
const http = require('http');
const { execFileSync } = require('child_process');
const tone = secs => { try { return execFileSync('ffmpeg', ['-v', 'quiet', '-f', 'lavfi', '-i', `sine=frequency=220:duration=${secs}`, '-b:a', '64k', '-f', 'mp3', '-']); } catch { return Buffer.alloc(4096, 0xff); } };
const files = {}; const jobs = [];
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
http.createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  let b = ''; req.on('data', c => b += c); req.on('end', () => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/profiles') { res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); return res.end(JSON.stringify([{ id: 'p_eric', name: 'Eric (my voice)', kind: 'clone' }, { id: 'p_narr', name: 'Warm narrator', kind: 'design' }])); }
    if (u.pathname === '/v1/audio/speech') { res.writeHead(200, { ...cors, 'Content-Type': 'audio/mpeg' }); return res.end(tone(2)); }
    if (u.pathname === '/audiobook' && req.method === 'POST') {
      const j = JSON.parse(b); const name = `book_${Date.now()}.mp3`; files[name] = tone(Math.min(30, Math.max(4, j.text.split(/\s+/).length / 40)));
      res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream' });
      let i = 0; const n = 8;
      const t = setInterval(() => {
        i++; res.write(`event: progress\ndata: ${JSON.stringify({ done: i, total: n })}\n\n`);
        if (i >= n) { clearInterval(t); jobs.unshift({ output: name, created_at: new Date().toISOString() }); res.end(`event: done\ndata: ${JSON.stringify({ type: 'done', output: name })}\n\n`); }
      }, +process.env.STEP_MS || 250);
      return;
    }
    if (u.pathname === '/longform/jobs') { res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); return res.end(JSON.stringify(jobs)); }
    const m = u.pathname.match(/^\/audio\/(.+)$/);
    if (m && files[decodeURIComponent(m[1])]) { res.writeHead(200, { ...cors, 'Content-Type': 'audio/mpeg' }); return res.end(files[decodeURIComponent(m[1])]); }
    res.writeHead(404, cors); res.end('{}');
  });
}).listen(+process.env.PORT || 3900, '127.0.0.1');
