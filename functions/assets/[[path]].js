// Pictures that are not in the deployment.
//
// The deployment is 20,226 files against a 19,600 stop line, and 7,637 of them are
// thumbnails. They leave for R2; the pages do not change, because the addresses do not
// change: a picture is still /assets/thumbs/<file>.webp. Pages serves a static file before
// it runs a Function, so this only ever sees the requests the deployment cannot answer -
// which, once the pictures are out of dist, is every picture.
//
// Why a path rewrite was rejected: the picture names are built in four places in
// functions/_proto.js and again in site/search.js, and a URL that has to be rewritten in
// five places is a URL that is wrong in the fifth. Here the address stays the same and one
// file answers it.
//
// The binding is named IMAGES (wrangler.toml). Without it - a preview deploy, a branch
// without the binding - this answers 404 for a picture that is not in dist, which is the
// same answer the deployment would have given before any of this existed.
const TYPES = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', avif: 'image/avif', svg: 'image/svg+xml' };
const PREFIX = 'oferta';

export async function onRequestGet(context) {
  const { params, env, request } = context;
  const parts = Array.isArray(params.path) ? params.path : [params.path].filter(Boolean);
  const path = parts.map((p) => String(p)).join('/');
  const ext = (path.split('.').pop() || '').toLowerCase();
  // Only pictures, only under /assets/. A Function that will fetch any key a URL names is
  // a way to read the bucket through the site.
  if (!path.startsWith('assets/') || !TYPES[ext] || path.includes('..')) {
    return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
  if (!env || !env.IMAGES) {
    return new Response('picture store not bound', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
  }
  const key = `${PREFIX}/${path}`;
  const object = await env.IMAGES.get(key);
  if (!object) {
    return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=60' } });
  }
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('content-type', TYPES[ext]);
  // A picture is content-addressed by the chain's own file name and never edited in place:
  // the build writes a new name, so a cached copy can never be stale.
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  headers.set('etag', object.httpEtag);
  headers.set('access-control-allow-origin', '*');
  const ifNoneMatch = request.headers.get('if-none-match');
  if (ifNoneMatch && ifNoneMatch === object.httpEtag) return new Response(null, { status: 304, headers });
  return new Response(object.body, { headers });
}

export async function onRequest(context) {
  if (context.request.method === 'GET' || context.request.method === 'HEAD') return onRequestGet(context);
  return new Response('method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
}
