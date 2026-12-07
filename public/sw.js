// Keeps the app itself on the device so it opens instantly; your writing always goes to the server.
const CACHE = 'quire-0.2.2';
const SHELL = ['/', '/styles.css', '/js/main.js', '/js/core.js', '/js/ops.js', '/js/write.js', '/js/plan.js', '/js/bible.js', '/js/notes.js', '/js/assist.js', '/js/timer.js', '/js/reader.js', '/js/listen.js', '/icon.svg', '/icon-192.png', '/manifest.webmanifest'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok && (SHELL.includes(u.pathname) || e.request.mode === 'navigate')) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request.mode === 'navigate' ? '/' : e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request.mode === 'navigate' ? '/' : e.request)));
});
