// Narration: your book read aloud in your own voice. The audio is made by VoiceStudio on the
// laptop (the browser there talks to it), then kept here, one file per chapter, private to Quire.
//   data/books/<id>/narration/<chapter>.audio   the audio
//   data/books/<id>/narration/<chapter>.json    { type, size, at, voice, hash, seconds }
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { blocks } = require('./util');

const MAX = 600 * 1024 * 1024; // a long chapter as WAV can be big
const AUDIO_TYPES = /^audio\/(mpeg|mp3|mp4|x-m4a|m4b|x-m4b|aac|wav|x-wav|wave|ogg|opus|webm|flac)$/;
const EXT = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4b': 'm4b', 'audio/x-m4b': 'm4b', 'audio/aac': 'aac', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/ogg': 'ogg', 'audio/opus': 'opus', 'audio/webm': 'webm', 'audio/flac': 'flac' };

module.exports = function narration(DATA) {
  const dir = book => path.join(DATA, 'books', book.id, 'narration');
  const meta = (book, cid) => { try { return JSON.parse(fs.readFileSync(path.join(dir(book), cid + '.json'), 'utf8')); } catch { return null; } };

  // The words of one chapter as they should be read: paragraphs only (scene titles and break marks are left out).
  function chapterText(store, book, ch) {
    const paras = [];
    for (const sid of ch.scenes) {
      const s = book.scenes[sid]; if (!s || s.trashed) continue;
      for (const b of blocks(store.readScene(book, sid))) {
        if (b.kind === 'break') continue;
        const t = b.runs.map(r => r.text).join('').replace(/\s+/g, ' ').trim();
        if (t) paras.push(t);
      }
    }
    return paras.join('\n\n');
  }
  const hash = (title, text) => crypto.createHash('sha1').update(title + '\n' + text).digest('hex').slice(0, 16);
  const countWords = s => (String(s).match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;

  return {
    MAX, AUDIO_TYPES,
    // every chapter, with its text fingerprint and the audio we have for it (if any)
    list(store, book) {
      return book.chapters.map((c, i) => {
        const text = chapterText(store, book, c);
        const m = meta(book, c.id);
        return { id: c.id, n: i + 1, title: c.title, words: countWords(text), hash: hash(c.title, text), audio: m };
      });
    },
    script(store, book) {
      return { title: book.title, author: book.author, chapters: book.chapters.map(c => { const text = chapterText(store, book, c); return { id: c.id, title: c.title, text, hash: hash(c.title, text) }; }).filter(c => c.text) };
    },
    // the whole book as Markdown (each chapter a # heading), for VoiceStudio's own Narrate screen
    markdown(store, book) {
      const s = this.script(store, book);
      return s.chapters.map(c => `# ${c.title}\n\n${c.text}\n`).join('\n');
    },
    has: (book, cid) => !!meta(book, cid),
    meta,
    file: (book, cid) => path.join(dir(book), cid + '.audio'),
    ext: type => EXT[type] || 'mp3',
    async save(req, book, cid, info) {
      const d = dir(book); fs.mkdirSync(d, { recursive: true });
      const tmp = path.join(d, cid + '.audio.tmp'); let size = 0;
      const out = fs.createWriteStream(tmp);
      await new Promise((resolve, reject) => {
        req.on('data', c => { size += c.length; if (size > MAX) { reject(new Error('That audio is over 600 MB.')); req.destroy(); out.destroy(); } else out.write(c); });
        req.on('end', () => out.end(resolve)); req.on('error', reject);
      }).catch(e => { try { fs.unlinkSync(tmp); } catch {} throw e; });
      if (size < 100) { fs.unlinkSync(tmp); throw new Error('That audio file is empty.'); }
      fs.renameSync(tmp, path.join(d, cid + '.audio'));
      const m = { type: info.type, size, at: Date.now(), voice: String(info.voice || '').slice(0, 80), hash: String(info.hash || '').slice(0, 32), seconds: Math.max(0, Math.min(86400, +info.seconds || 0)) || null, source: info.source === 'file' ? 'file' : 'voicestudio' };
      fs.writeFileSync(path.join(d, cid + '.json'), JSON.stringify(m));
      return m;
    },
    remove(book, cid) {
      let gone = false;
      for (const f of [cid + '.audio', cid + '.json']) { try { fs.unlinkSync(path.join(dir(book), f)); gone = true; } catch {} }
      return gone;
    },
  };
};
