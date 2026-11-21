'use strict';
const net = require('net');
const crypto = require('crypto');

function privateIp(ip) {
  ip = String(ip || '').replace(/^::ffff:/, '');
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const v = ip.toLowerCase();
  return v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
}

const id = (n = 8) => crypto.randomBytes(n).toString('base64url').replace(/[-_]/g, '').slice(0, 10) || crypto.randomBytes(6).toString('hex');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const xml = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

// ---- scene text ----
// Scenes are stored as a small, safe slice of HTML: paragraphs with bold/italic/underline,
// scene breaks (<hr>) and the odd heading or block quote. Anything else is dropped.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENT[e.toLowerCase()] ?? m));
const enc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// HTML → [{ kind: 'p'|'h'|'quote'|'break', runs: [{ text, b, i, u }] }]
function blocks(html) {
  const out = []; let cur = null; const fmt = { b: 0, i: 0, u: 0 };
  const open = kind => { cur = { kind, runs: [] }; out.push(cur); };
  const text = t => {
    if (!t) return;
    if (!cur) open('p');
    const last = cur.runs[cur.runs.length - 1], f = { b: fmt.b > 0, i: fmt.i > 0, u: fmt.u > 0 };
    if (last && last.b === f.b && last.i === f.i && last.u === f.u) last.text += t; else cur.runs.push({ text: t, ...f });
  };
  const re = /<\/?([a-z0-9]+)[^>]*>|([^<]+)/gi; let m;
  const src = String(html || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, '');
  while ((m = re.exec(src))) {
    if (m[2] != null) { text(decode(m[2]).replace(/[\r\n\t]+/g, ' ')); continue; }
    const tag = m[1].toLowerCase(), close = m[0][1] === '/';
    if (/^(p|div|li)$/.test(tag)) { if (!close) open('p'); else cur = null; }
    else if (/^h[1-6]$/.test(tag)) { if (!close) open('h'); else cur = null; }
    else if (tag === 'blockquote') { if (!close) open('quote'); else cur = null; }
    else if (tag === 'hr') { out.push({ kind: 'break', runs: [] }); cur = null; }
    else if (tag === 'br') { if (cur) cur = null; }
    else if (tag === 'b' || tag === 'strong') fmt.b += close ? -1 : 1;
    else if (tag === 'i' || tag === 'em') fmt.i += close ? -1 : 1;
    else if (tag === 'u') fmt.u += close ? -1 : 1;
    for (const k of 'biu') if (fmt[k] < 0) fmt[k] = 0;
  }
  return out.filter(b => b.kind === 'break' || b.runs.some(r => r.text.trim()))
    .map(b => { if (b.runs.length) { b.runs[0].text = b.runs[0].text.replace(/^\s+/, ''); const l = b.runs[b.runs.length - 1]; l.text = l.text.replace(/\s+$/, ''); } return b; });
}

function toHtml(bl) {
  return bl.map(b => {
    if (b.kind === 'break') return '<hr>';
    const inner = b.runs.map(r => { let t = enc(r.text); if (r.u) t = `<u>${t}</u>`; if (r.i) t = `<em>${t}</em>`; if (r.b) t = `<strong>${t}</strong>`; return t; }).join('');
    return b.kind === 'h' ? `<h3>${inner}</h3>` : b.kind === 'quote' ? `<blockquote>${inner}</blockquote>` : `<p>${inner}</p>`;
  }).join('\n');
}
const clean = html => toHtml(blocks(html));
const plain = bl => bl.map(b => b.kind === 'break' ? '* * *' : b.runs.map(r => r.text).join('')).join('\n\n');
const countWords = s => (String(s).match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;

module.exports = { privateIp, id, today, xml, blocks, toHtml, clean, plain, countWords };
