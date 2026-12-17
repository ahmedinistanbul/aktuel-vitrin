/* Service worker: the shell and the last offers payload, so a shopper on a weak
   connection still gets the site. Navigations go to the network first and fall
   back to the cached page; assets come from the cache; nothing under /api is ever
   cached, because a stale price is worse than no price. */
const CACHE = 'av-v3';
const SHELL = ['/', '/assets/app.css', '/assets/app.js', '/assets/lexicon.js', '/assets/sheets.js', '/assets/list.js', '/manifest.webmanifest', '/data/page.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res; }).catch(() => caches.match(req).then((hit) => hit || caches.match('/'))));
    return;
  }
  if (url.pathname.startsWith('/assets/') || url.pathname === '/data/page.json') {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res; })));
  }
});
