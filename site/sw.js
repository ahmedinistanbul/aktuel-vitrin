/* Service worker: the shell and the last offers payload, so a shopper on a weak
   connection still gets the site.
   - Navigations: network first, with the HTTP cache bypassed so a deploy is seen
     on the next load instead of whenever the browser feels like revalidating.
   - Assets (/assets/...): cache first. Every asset URL carries ?v=<build hash>, so
     a cache hit is always the right bytes and a new build asks for a new URL.
   - /data/page.json: network first, cache as fallback.
   - Nothing under /api is ever cached: a stale price is worse than no price. */
const CACHE = 'av-__BUILD__';

// The one page the service worker may show for a URL it has never seen: a plain
// notice, in the site's three languages, with a retry. It is deliberately not the
// site shell, so it can never be mistaken for the page that was asked for.
const OFFLINE = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>غير متصل - Oferta</title>
<body style="font:16px/1.6 system-ui,sans-serif;margin:0;padding:2rem 1.25rem;background:#FAF6F0;color:#103d2c">
<h1 style="font-size:1.25rem;margin:0 0 .75rem">هذه الصفحة غير محفوظة على جهازك</h1>
<p style="margin:0 0 .5rem">الاتصال انقطع قبل أن نحمّلها. أعد المحاولة بعد لحظات.</p>
<p style="margin:0 0 1rem;direction:ltr;text-align:left">This page is not saved on your device. Check your connection and try again.</p>
<p style="margin:0 0 1rem;direction:ltr;text-align:left">Bu sayfa cihazınızda kayıtlı değil. Bağlantınızı kontrol edip tekrar deneyin.</p>
<p><a href="#" onclick="location.reload();return false" style="display:inline-block;padding:.7rem 1.1rem;border-radius:999px;background:#103d2c;color:#fff;text-decoration:none;font-weight:700">إعادة المحاولة / Retry / Tekrar dene</a></p>
</body></html>`;

// Precache the shell and the stylesheet/scripts a page needs to render. The offers
// payload is deliberately NOT here: it is a few megabytes, and installing the worker
// must not pull it down for a visitor who never scrolls.
const SHELL = ['/', '/assets/app.css', '/assets/app.js', '/assets/langpick.js', '/assets/lexicon.js', '/assets/sheets.js', '/assets/list.js', '/manifest.webmanifest'];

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
    // cache: 'no-store' - without it the browser answers this fetch from its own
    // HTTP cache, and a visitor kept a build from before the last deploy.
    // A deploy replaces the edge in a few seconds, and a navigation that lands inside
    // that window used to fail on the first try and fall straight to the offline page:
    // three visitors saw "this page is not saved on your device" in one minute while
    // the site was up. One retry covers the switch.
    // Three attempts with a real gap between them. Two attempts back to back both hit
    // the same edge while it was switching, so a visitor still got the offline page
    // (measured again at 15:58 on 6c95374f). The waits give the edge time to answer.
    const WAITS = [0, 350, 1100];
    const nav = async () => {
      for (let attempt = 0; attempt < WAITS.length; attempt++) {
        if (WAITS[attempt]) await new Promise((r) => setTimeout(r, WAITS[attempt]));
        try {
          const res = await fetch(req, { cache: 'no-store' });
          if (res && (res.ok || res.status < 500)) {
            if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
            return res;
          }
        } catch { /* try again, then fall back */ }
      }
      return null;
    };
    e.respondWith(nav().then((res) => res || (async () => {
      // A failed navigation used to fall back to caches.match('/') - the home page
      // served at whatever URL was asked for. That is how a returning visitor saw
      // the home page under /store/sok/ once, right after a deploy, while the edge
      // was switching and the request failed. Only this URL's own cached copy is a
      // correct answer; if there is none, say so instead of showing another page.
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      return new Response(OFFLINE, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    })()));
    return;
  }
  // Assets are cache-first: the URL carries the build hash, so a hit cannot be
  // stale, and a new build asks for a URL this cache has never seen.
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(req, { ignoreSearch: false }).then((hit) => hit || fetch(req).then((res) => {
      if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  // The offers payload is data, so a fresh copy wins - but it is also 527 KB, and
  // waiting for it before showing a list spent the visitor's bandwidth on the way to
  // a screen the HTML could already draw. Stale-while-revalidate: the cached copy
  // answers at once and the network copy replaces it for the next navigation. The
  // first visit still waits for the network, which is the only visit that has no copy.
  if (url.pathname === '/data/page.json') {
    e.respondWith(caches.match(req).then((cached) => {
      const fresh = fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res; }).catch(() => null);
      if (cached) { e.waitUntil(fresh); return cached; }
      return fresh.then((res) => res || new Response('', { status: 504 }));
    }));
  }
});

