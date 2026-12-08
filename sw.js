// League Lab offline support: pages and data come from the network first, and from the last copy when there is none.
// Fonts are kept once fetched. Nothing else is stored.
const C = 'league-lab-v1';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'favicon-48.png', 'vendor/html-to-image.js'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(SHELL)).catch(() => {})); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url), own = u.origin === location.origin;
  if (u.host === 'fonts.gstatic.com') { e.respondWith(caches.match(r).then(m => m || fetch(r).then(res => { const cp = res.clone(); caches.open(C).then(c => c.put(r, cp)); return res; }))); return; }
  if (!(own || u.host === 'api.sleeper.app' || u.host === 'fonts.googleapis.com')) return;
  e.respondWith(fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(C).then(c => c.put(r, cp)); } return res; })
    .catch(() => caches.match(r, { ignoreSearch: own && r.mode === 'navigate' }).then(m => m || (r.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
