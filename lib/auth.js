// Sign-in for Quire. It's a one-writer app: the first account made is the only one,
// and it can only be made from the home network.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { privateIp } = require('./util');

module.exports = function auth(DATA) {
  const F_USER = path.join(DATA, 'owner.json');
  const F_SESS = path.join(DATA, 'sessions.json');
  const load = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const save = (f, v) => { const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(v, null, 1)); fs.renameSync(t, f); };
  let owner = load(F_USER, null);
  let sessions = load(F_SESS, {});
  const SESSION_DAYS = 365;
  const hash = (pw, salt) => crypto.scryptSync(String(pw), salt, 64).toString('hex');

  const tries = new Map();
  const limited = ip => { const now = Date.now(), t = (tries.get(ip) || []).filter(x => now - x < 15 * 60e3); tries.set(ip, t); return t.length >= 10; };
  const failed = ip => { const t = tries.get(ip) || []; t.push(Date.now()); tries.set(ip, t); };

  function startSession() {
    const token = crypto.randomBytes(32).toString('base64url');
    sessions[token] = { at: Date.now() };
    for (const [k, v] of Object.entries(sessions)) if (Date.now() - v.at > SESSION_DAYS * 864e5) delete sessions[k];
    save(F_SESS, sessions);
    return token;
  }

  return {
    SESSION_DAYS,
    hasOwner: () => !!owner,
    name: () => owner && owner.name,
    create(ip, name, password) {
      if (owner) return { error: 'This Quire already has its writer. Sign in instead.' };
      if (limited(ip)) return { error: 'Too many tries. Wait 15 minutes.' };
      if (!privateIp(ip)) return { error: 'Make your account from home (on your own Wi‑Fi) the first time.' };
      name = String(name || '').trim().slice(0, 40);
      if (!name) return { error: 'Type your name.' };
      if (String(password || '').length < 6) return { error: 'Use a password of at least 6 characters.' };
      const salt = crypto.randomBytes(16).toString('hex');
      owner = { name, salt, hash: hash(password, salt), created: Date.now() };
      save(F_USER, owner);
      return { token: startSession() };
    },
    login(ip, password) {
      if (limited(ip)) return { error: 'Too many tries. Wait 15 minutes.' };
      const ok = owner && crypto.timingSafeEqual(Buffer.from(hash(password, owner.salt), 'hex'), Buffer.from(owner.hash, 'hex'));
      if (!ok) { failed(ip); return { error: "That password isn't right." }; }
      return { token: startSession() };
    },
    logout(token) { if (sessions[token]) { delete sessions[token]; save(F_SESS, sessions); } },
    ok: token => !!(owner && token && sessions[token]),
    setPassword(password) {
      if (!owner || String(password || '').length < 6) return false;
      const salt = crypto.randomBytes(16).toString('hex');
      owner = { ...owner, salt, hash: hash(password, salt) };
      save(F_USER, owner);
      sessions = {}; save(F_SESS, sessions);
      return true;
    },
  };
};
