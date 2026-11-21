// Books on disk. Each book is a folder under data/books/<id>/:
//   book.json      chapters, scene details, story bible, notes, research, word history
//   scenes/<id>.html   the text of each scene
//   snapshots/<scene>/<time>.html   older versions of a scene (taken at most every 30 minutes)
//   files/<id>     uploaded pictures, PDFs and voice notes
'use strict';
const fs = require('fs');
const path = require('path');
const { id: newId, today, clean, blocks, countWords, plain } = require('./util');

const STATUSES = ['idea', 'drafting', 'revised', 'done'];
const KINDS = ['character', 'place', 'lore'];
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const isId = s => /^[A-Za-z0-9]{4,20}$/.test(String(s || ''));

module.exports = function store(DATA) {
  const ROOT = path.join(DATA, 'books');
  fs.mkdirSync(ROOT, { recursive: true });
  const cache = new Map();
  const dir = (b, ...p) => path.join(ROOT, b, ...p);
  const saveJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(v)); fs.renameSync(t, f); };

  function load(bid) {
    if (!isId(bid)) return null;
    if (cache.has(bid)) return cache.get(bid);
    try { const b = JSON.parse(fs.readFileSync(dir(bid, 'book.json'), 'utf8')); cache.set(bid, b); return b; } catch { return null; }
  }
  function save(b) { b.updated = Date.now(); saveJson(dir(b.id, 'book.json'), b); }

  function blank(title, author) {
    const b = {
      id: newId(), title: str(title, 120) || 'Untitled book', author: str(author, 80), created: Date.now(), updated: Date.now(),
      target: 80000, deadline: '', chapters: [], scenes: {}, bible: [], notes: [], research: [], history: {}, sprints: [],
    };
    const ch = { id: newId(), title: 'Chapter 1', scenes: [] };
    b.chapters.push(ch);
    const s = sceneRecord('Scene 1'); b.scenes[s.id] = s; ch.scenes.push(s.id);
    return b;
  }
  const sceneRecord = title => ({ id: newId(), title: str(title, 120) || 'New scene', synopsis: '', status: 'idea', pov: '', goal: 0, links: [], words: 0, at: Date.now() });

  const sceneFile = (b, sid) => dir(b.id, 'scenes', sid + '.html');
  const readScene = (b, sid) => { try { return fs.readFileSync(sceneFile(b, sid), 'utf8'); } catch { return ''; } };

  function snapshot(b, sid, html, force) {
    if (!html.trim()) return;
    const d = dir(b.id, 'snapshots', sid);
    fs.mkdirSync(d, { recursive: true });
    const list = fs.readdirSync(d).filter(f => f.endsWith('.html')).sort();
    const last = list.length ? +list[list.length - 1].slice(0, -5) : 0;
    if (!force && Date.now() - last < 30 * 60e3) return;
    fs.writeFileSync(path.join(d, Date.now() + '.html'), html);
    for (const f of list.slice(0, Math.max(0, list.length + 1 - 60))) fs.unlinkSync(path.join(d, f));
  }

  const words = b => Object.values(b.scenes).filter(s => !s.trashed).reduce((n, s) => n + (s.words || 0), 0);
  const summary = b => ({ id: b.id, title: b.title, author: b.author, words: words(b), target: b.target, updated: b.updated, scenes: Object.values(b.scenes).filter(s => !s.trashed).length });
  const findScene = (b, sid) => (b.scenes[sid] && !b.scenes[sid].trashed ? b.scenes[sid] : null);

  return {
    STATUSES, KINDS, isId, words, readScene,
    list() {
      return fs.readdirSync(ROOT).filter(isId).map(load).filter(Boolean).filter(b => !b.trashed).map(summary).sort((a, z) => z.updated - a.updated);
    },
    get: load,
    create(title, author) { const b = blank(title, author); cache.set(b.id, b); save(b); return b; },
    remove(b) { b.trashed = Date.now(); save(b); },

    setMeta(b, p) {
      if ('title' in p) b.title = str(p.title, 120) || b.title;
      if ('author' in p) b.author = str(p.author, 80);
      if ('target' in p) b.target = Math.max(0, Math.min(2e6, parseInt(p.target, 10) || 0));
      if ('deadline' in p) b.deadline = /^\d{4}-\d{2}-\d{2}$/.test(p.deadline) ? p.deadline : '';
      save(b); return b;
    },

    // the order of chapters and scenes, plus chapter titles. Scenes left out of every chapter go to the trash.
    setStructure(b, chapters) {
      if (!Array.isArray(chapters)) throw new Error('Expected chapters');
      const seen = new Set(), out = [];
      for (const c of chapters.slice(0, 500)) {
        const old = b.chapters.find(x => x.id === c.id);
        const ch = { id: old ? old.id : newId(), title: str(c.title, 120) || 'Untitled chapter', scenes: [] };
        for (const sid of (Array.isArray(c.scenes) ? c.scenes : [])) if (findScene(b, sid) && !seen.has(sid)) { seen.add(sid); ch.scenes.push(sid); }
        out.push(ch);
      }
      for (const s of Object.values(b.scenes)) if (!s.trashed && !seen.has(s.id)) s.trashed = Date.now();
      b.chapters = out; save(b); return b;
    },
    addChapter(b, title, after) {
      const ch = { id: newId(), title: str(title, 120) || `Chapter ${b.chapters.length + 1}`, scenes: [] };
      const i = b.chapters.findIndex(c => c.id === after);
      b.chapters.splice(i >= 0 ? i + 1 : b.chapters.length, 0, ch);
      save(b); return ch;
    },
    addScene(b, chapterId, title, after) {
      const ch = b.chapters.find(c => c.id === chapterId) || b.chapters[b.chapters.length - 1] || this.addChapter(b);
      const s = sceneRecord(title); b.scenes[s.id] = s;
      const i = ch.scenes.indexOf(after);
      ch.scenes.splice(i >= 0 ? i + 1 : ch.scenes.length, 0, s.id);
      save(b); return s;
    },
    patchScene(b, sid, p) {
      const s = findScene(b, sid); if (!s) return null;
      if ('title' in p) s.title = str(p.title, 120) || s.title;
      if ('synopsis' in p) s.synopsis = str(p.synopsis, 2000);
      if ('status' in p && STATUSES.includes(p.status)) s.status = p.status;
      if ('pov' in p) s.pov = str(p.pov, 60);
      if ('goal' in p) s.goal = Math.max(0, Math.min(1e5, parseInt(p.goal, 10) || 0));
      if (Array.isArray(p.links)) s.links = [...new Set(p.links.filter(x => b.bible.some(e => e.id === x)))].slice(0, 60);
      s.at = Date.now(); save(b); return s;
    },
    trashScene(b, sid) {
      const s = findScene(b, sid); if (!s) return false;
      s.trashed = Date.now();
      for (const c of b.chapters) c.scenes = c.scenes.filter(x => x !== sid);
      save(b); return true;
    },
    restoreScene(b, sid) {
      const s = b.scenes[sid]; if (!s || !s.trashed) return null;
      delete s.trashed;
      const ch = b.chapters[b.chapters.length - 1] || this.addChapter(b);
      ch.scenes.push(sid); save(b); return s;
    },
    trash: b => Object.values(b.scenes).filter(s => s.trashed).sort((a, z) => z.trashed - a.trashed),

    text(b, sid) { const s = findScene(b, sid); return s ? { html: readScene(b, sid), at: s.textAt || 0 } : null; },
    // base = the textAt the device started from. If another device saved since, keep both.
    saveText(b, sid, html, base) {
      const s = findScene(b, sid); if (!s) return null;
      const before = readScene(b, sid);
      const html2 = clean(String(html || '').slice(0, 3e6));
      const conflict = base != null && s.textAt && +base !== s.textAt;
      if (conflict) { snapshot(b, sid, html2, true); return { conflict: true, html: before, at: s.textAt }; }
      snapshot(b, sid, before, false);
      fs.mkdirSync(dir(b.id, 'scenes'), { recursive: true });
      fs.writeFileSync(sceneFile(b, sid), html2);
      const w = countWords(plain(blocks(html2)));
      const delta = w - (s.words || 0);
      s.words = w; s.textAt = Date.now();
      const d = today(); b.history[d] = (b.history[d] || 0) + delta;
      save(b);
      return { at: s.textAt, words: w, delta, today: b.history[d] };
    },
    snapshots(b, sid) {
      try { return fs.readdirSync(dir(b.id, 'snapshots', sid)).filter(f => /^\d+\.html$/.test(f)).map(f => +f.slice(0, -5)).sort((a, z) => z - a); } catch { return []; }
    },
    snapshot(b, sid, at) {
      if (!/^\d+$/.test(String(at))) return null;
      try { return fs.readFileSync(dir(b.id, 'snapshots', sid, at + '.html'), 'utf8'); } catch { return null; }
    },
    takeSnapshot(b, sid) { const h = readScene(b, sid); snapshot(b, sid, h, true); },

    // ---- story bible, notes and research ----
    addEntry(b, p) {
      const e = { id: newId(), kind: KINDS.includes(p.kind) ? p.kind : 'character', name: str(p.name, 80) || 'New entry', role: '', color: '', fields: [], body: '', image: '', at: Date.now() };
      b.bible.push(e); this.patchEntry(b, e.id, p); return e;
    },
    patchEntry(b, eid, p) {
      const e = b.bible.find(x => x.id === eid); if (!e) return null;
      if ('kind' in p && KINDS.includes(p.kind)) e.kind = p.kind;
      if ('name' in p) e.name = str(p.name, 80) || e.name;
      if ('role' in p) e.role = str(p.role, 80);
      if ('color' in p) e.color = /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : '';
      if ('body' in p) e.body = str(p.body, 50000);
      if ('image' in p) e.image = isId(p.image) ? p.image : '';
      if (Array.isArray(p.fields)) e.fields = p.fields.slice(0, 40).map(f => ({ k: str(f && f.k, 40), v: str(f && f.v, 500) })).filter(f => f.k || f.v);
      e.at = Date.now(); save(b); return e;
    },
    removeEntry(b, eid) {
      const n = b.bible.length; b.bible = b.bible.filter(x => x.id !== eid);
      for (const s of Object.values(b.scenes)) s.links = (s.links || []).filter(x => x !== eid);
      for (const x of [...b.notes, ...b.research]) x.tags = (x.tags || []).filter(t => t !== 'b:' + eid);
      save(b); return b.bible.length !== n;
    },
    tags(b, list) {
      const ok = t => { const [k, v] = String(t).split(':'); return (k === 'b' && b.bible.some(e => e.id === v)) || (k === 'c' && b.chapters.some(c => c.id === v)) || (k === 's' && findScene(b, v)); };
      return [...new Set((Array.isArray(list) ? list : []).filter(ok))].slice(0, 20);
    },
    addNote(b, p) { const n = { id: newId(), text: '', tags: [], pinned: false, file: '', fileType: '', fileName: '', at: Date.now() }; b.notes.unshift(n); return this.patchNote(b, n.id, p); },
    patchNote(b, nid, p) {
      const n = b.notes.find(x => x.id === nid); if (!n) return null;
      if ('text' in p) n.text = str(p.text, 20000);
      if ('tags' in p) n.tags = this.tags(b, p.tags);
      if ('pinned' in p) n.pinned = !!p.pinned;
      if ('file' in p) { n.file = isId(p.file) ? p.file : ''; n.fileType = str(p.fileType, 60); n.fileName = str(p.fileName, 120); }
      n.edited = Date.now(); save(b); return n;
    },
    removeNote(b, nid) { const n = b.notes.length; b.notes = b.notes.filter(x => x.id !== nid); save(b); return n !== b.notes.length; },
    addResearch(b, p) {
      const r = { id: newId(), name: str(p.name, 120) || 'Untitled', url: /^https?:\/\//i.test(p.url || '') ? str(p.url, 2000) : '', file: isId(p.file) ? p.file : '', fileType: str(p.fileType, 60), note: str(p.note, 5000), tags: this.tags(b, p.tags), at: Date.now() };
      b.research.unshift(r); save(b); return r;
    },
    patchResearch(b, rid, p) {
      const r = b.research.find(x => x.id === rid); if (!r) return null;
      if ('name' in p) r.name = str(p.name, 120) || r.name;
      if ('note' in p) r.note = str(p.note, 5000);
      if ('url' in p) r.url = /^https?:\/\//i.test(p.url || '') ? str(p.url, 2000) : '';
      if ('tags' in p) r.tags = this.tags(b, p.tags);
      save(b); return r;
    },
    removeResearch(b, rid) { const n = b.research.length; b.research = b.research.filter(x => x.id !== rid); save(b); return n !== b.research.length; },

    addSprint(b, minutes, w) { b.sprints.push({ at: Date.now(), minutes: Math.max(0, Math.min(600, +minutes || 0)), words: Math.max(-1e5, Math.min(1e5, parseInt(w, 10) || 0)) }); b.sprints = b.sprints.slice(-500); save(b); },

    fileDir: b => dir(b.id, 'files'),
    filePath: (b, fid) => (isId(fid) ? dir(b.id, 'files', fid) : null),
  };
};
