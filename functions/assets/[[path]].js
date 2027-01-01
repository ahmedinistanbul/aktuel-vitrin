// Pictures that are not in the deployment - with a way back.
//
// The deployment is 20,226 files against a 19,600 stop line and 7,637 of them are
// thumbnails. They move to R2; the addresses do not change, because a picture is still
// /assets/thumbs/<file>.webp and the picture names are built in four places in
// functions/_proto.js and again in site/search.js. A URL rewritten in five places is a URL
// that is wrong in the fifth.
//
// The order of the two answers is the safety. R2 first; if the object is not there, or the
// binding is not on this deployment, the request goes on to the static file in dist with
// context.next(). So a deployment that has the function and not the bucket still answers
// every picture it shipped, and the pictures can leave dist only after the bucket has been
// proved - not before.
//
// Proving it needs its own address. Pages serves a static file before it runs a Function, so
// a picture that is still in dist never reaches this file and its headers say nothing about
// the binding. /assets/__binding asks the bucket directly and answers with what it found, so
// a deploy can be checked before anything is taken out of it.
const TYPES = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', avif: 'image/avif' };
const PREFIX = 'oferta';
const PROBE = '__binding';

const text = (body, status = 200, extra = {}) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...extra } });

export async function onRequestGet(context) {
  const { params, env, request, next } = context;
  const parts = Array.isArray(params.path) ? params.path : [params.path].filter(Boolean);
  const path = parts.map((p) => String(p)).join('/');

  // The probe: is there a bucket behind this deployment, and can it answer for a key.
  if (path === PROBE) {
    if (!env || !env.IMAGES) return text('binding=missing\nkey=none\n', 200);
    const key = `${PREFIX}/assets/${new URL(request.url).searchParams.get('key') || 'thumbs/thumb-1.webp'}`;
    try {
      const head = await env.IMAGES.head(key);
      return text(`binding=ok\nkey=${key}\nsize=${head ? head.size : 'missing'}\n`, 200);
    } catch (e) {
      return text(`binding=error\nkey=${key}\nwhy=${String((e && e.message) || e).slice(0, 120)}\n`, 200);
    }
  }

  const ext = (path.split('.').pop() || '').toLowerCase();
  // Only pictures. A Function that fetches any key a URL names is a way to read the bucket
  // through the site. `path` is what follows /assets/ - the mount point is this file's
  // directory, not part of the path it is given, which is why the probe above matches
  // '__binding' and not 'assets/__binding'. Requiring 'assets/' here is what made every
  // picture 404: the function answered the probe, then refused every real URL it was
  // mounted for, and the deploy's own check (which asked the probe) passed.
  if (!TYPES[ext] || path.includes('..')) {
    return next ? next() : text('not found', 404);
  }
  if (!env || !env.IMAGES) return next ? next() : text('not found', 404);

  const key = `${PREFIX}/assets/${path}`;
  let object = null;
  try { object = await env.IMAGES.get(key); } catch { object = null; }
  if (!object) return next ? next() : text('not found', 404);

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('content-type', TYPES[ext]);
  // A picture's name comes from the chain's own file and is never edited in place: the
  // build writes a new name, so a cached copy can never be stale.
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  headers.set('etag', object.httpEtag);
  headers.set('access-control-allow-origin', '*');
  headers.set('x-img-source', 'r2');
  const ifNoneMatch = request.headers.get('if-none-match');
  if (ifNoneMatch && ifNoneMatch === object.httpEtag) return new Response(null, { status: 304, headers });
  return new Response(object.body, { headers });
}

export async function onRequest(context) {
  if (context.request.method === 'GET' || context.request.method === 'HEAD') return onRequestGet(context);
  return text('method not allowed', 405, { allow: 'GET, HEAD' });
}
