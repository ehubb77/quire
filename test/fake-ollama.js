// A stand-in for Ollama, for testing the assistant without a real model.
const http = require('http');
http.createServer((req, res) => {
  if (req.url === '/api/tags') { res.end(JSON.stringify({ models: [{ name: process.env.OLLAMA_MODEL || 'qwen2.5:7b' }] })); return; }
  let b = ''; req.on('data', c => b += c); req.on('end', () => {
    const j = JSON.parse(b || '{}'); const sys = (j.messages || [])[0]?.content || '';
    const text = /synopsis of the CURRENT SCENE/.test(sys) ? 'Mara waits on the pier for the night ferry; Tobin arrives and the lighthouse begins to turn on its own.'
      : /continuity/.test(sys) ? '- “He crossed on the ferry the night of the storm”: Chapter 1 says Elias left by rowboat, not the ferry.'
      : 'Tobin’s eyes are pale grey, per the story bible.';
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    const words = text.split(' '); let i = 0;
    const t = setInterval(() => { if (i >= words.length) { res.end(JSON.stringify({ done: true }) + '\n'); clearInterval(t); return; } res.write(JSON.stringify({ message: { content: (i ? ' ' : '') + words[i++] } }) + '\n'); }, 15);
  });
}).listen(+process.env.PORT || 11499);
