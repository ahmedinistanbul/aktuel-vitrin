// /api/offers.json on the site's own domain.
//
// The published catalogue has always been served by the Worker at
// aktuel-vitrin-api...workers.dev/api/offers.json, and every client on the site calls that
// origin by its full address (site/app.js, site/list.js, the alerts page). Nothing on the
// site's own domain named this path, so https://oferta.com.tr/api/offers.json answered the
// 404 page: a reader or a monitor asking the site for its catalogue got an HTML page with
// status 404 and no way to tell a missing route from a broken catalogue.
//
// A proxy, not a redirect: the worker sends the file with CORS headers meant for another
// origin, and a redirect would leave every consumer following a hop to a host it may not
// be allowed to read. Proxied, the answer is same-origin JSON with the same query string
// (page, per_page, store, cat, q), so a paged request behaves exactly as it does on the
// worker.
//
// The file is 17.8 MB for 28,595 offers and changes once a build, so it is held at the edge
// for the same five minutes the worker's own Cache-Control names. A failed upstream is
// reported as JSON with a 502, never as an HTML error page: the one thing this route exists
// to stop is a caller mistaking a page for a catalogue.
const WORKER = 'https://aktuel-vitrin-api.ahmedinistanbul.workers.dev';

const jsonError = (status, message) => new Response(JSON.stringify({ ok: false, error: message }), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

export async function onRequestGet(context) {
  const { request, waitUntil } = context;
  const url = new URL(request.url);
  const cache = caches.default;
  const key = new Request(url.toString(), { method: 'GET' });

  const hit = await cache.match(key);
  if (hit) return hit;

  let upstream;
  try {
    upstream = await fetch(new URL('/api/offers.json' + url.search, WORKER).toString(), {
      headers: { accept: 'application/json' },
      cf: { cacheTtl: 300, cacheEverything: true },
    });
  } catch (e) {
    return jsonError(502, 'the catalogue service did not answer');
  }
  if (!upstream.ok) return jsonError(502, `the catalogue service answered ${upstream.status}`);

  // Buffered rather than streamed: the size is reported and the copy is what goes into the
  // edge cache, and a stream can be put in the cache only once.
  const body = await upstream.text();
  if (!body.trim().startsWith('{') && !body.trim().startsWith('[')) {
    return jsonError(502, 'the catalogue service answered something that is not JSON');
  }

  const res = new Response(body, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'Access-Control-Allow-Origin': '*',
      'X-Catalogue-Bytes': String(body.length),
    },
  });
  waitUntil(cache.put(key, res.clone()));
  return res;
}
