// The picture fallback, proved without a bucket.
//
// functions/assets/[[path]].js answers the requests the deployment cannot: once the pictures
// are in R2 and out of dist, that is every picture on the site. A function that is wrong
// here does not fail a build - it shows a broken picture to every visitor - so the answers
// are checked against a fake binding: a picture that exists, one that does not, a path that
// tries to leave /assets/, and a request with no binding at all.
// Run: node scripts/tests/r2images.test.mjs
import assert from 'node:assert/strict';
import { onRequestGet } from '../../functions/assets/[[path]].js';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const body = new TextEncoder().encode('picture-bytes');
const object = {
  body,
  httpEtag: '"abc123"',
  writeHttpMetadata(headers) { headers.set('content-type', 'application/octet-stream'); },
};
const binding = { async get(key) { return key === 'oferta/assets/thumbs/thumb-1.webp' ? object : null; } };
const req = (headers = {}) => ({ method: 'GET', headers: { get: (k) => headers[k] || null } });
const ctx = (path, env = { IMAGES: binding }, headers = {}) => ({ params: { path }, env, request: req(headers) });

const ok = await onRequestGet(ctx(['assets', 'thumbs', 'thumb-1.webp']));
check('a picture in the bucket is served', ok.status, 200);
check('with the type the extension names', ok.headers.get('content-type'), 'image/webp');
check('and a cache that never expires', ok.headers.get('cache-control'), 'public, max-age=31536000, immutable');
check('the body is the object', new TextDecoder().decode(await ok.arrayBuffer()), 'picture-bytes');

const miss = await onRequestGet(ctx(['assets', 'thumbs', 'thumb-2.webp']));
check('a picture that is not there answers 404, not an error', miss.status, 404);

const escape = await onRequestGet(ctx(['assets', '..', 'secrets.txt']));
check('a path that leaves /assets/ is refused', escape.status, 404);
const other = await onRequestGet(ctx(['data', 'offers.json']));
check('a non-picture path is refused', other.status, 404);
const noExt = await onRequestGet(ctx(['assets', 'thumbs', 'thumb-1']));
check('a picture with no extension is refused', noExt.status, 404);

const unbound = await onRequestGet(ctx(['assets', 'thumbs', 'thumb-1.webp'], {}));
check('with no binding the answer is 404, never a crash', unbound.status, 404);

const cached = await onRequestGet(ctx(['assets', 'thumbs', 'thumb-1.webp'], { IMAGES: binding }, { 'if-none-match': '"abc123"' }));
check('a matching etag answers 304', cached.status, 304);

console.log(`r2images: ${pass} checks passed`);
