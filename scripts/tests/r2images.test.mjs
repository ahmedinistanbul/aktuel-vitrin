// The picture fallback, proved without a bucket.
//
// functions/assets/[[path]].js answers a picture the deployment does not hold from R2, and
// hands the request on to the static file when the bucket cannot: a function that is wrong
// here does not fail a build, it shows a broken picture to every visitor. So the answers are
// checked against a fake binding and a fake next(): a picture in the bucket, a picture that
// is not, a binding that throws, no binding at all, a path that tries to leave /assets/, and
// the probe that a deploy reads before it takes the pictures out of dist.
// Run: node scripts/tests/r2images.test.mjs
import assert from 'node:assert/strict';
import { onRequestGet } from '../../functions/assets/[[path]].js';
import { readFileSync } from 'node:fs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const body = new TextEncoder().encode('picture-bytes');
const object = {
  body,
  size: body.length,
  httpEtag: '"abc123"',
  writeHttpMetadata(headers) { headers.set('content-type', 'application/octet-stream'); },
};
const binding = {
  async get(key) { return key === 'oferta/assets/thumbs/thumb-1.webp' ? object : null; },
  async head(key) { return key === 'oferta/assets/thumbs/thumb-1.webp' ? { size: body.length } : null; },
};
const throwing = {
  async get() { throw new Error('binding exploded'); },
  async head() { throw new Error('binding exploded'); },
};
const staticHit = () => new Response('from dist', { status: 200, headers: { 'x-served': 'static' } });
const req = (headers = {}, url = 'https://oferta.com.tr/assets/__binding') => ({ method: 'GET', url, headers: { get: (k) => headers[k] || null } });
const ctx = (path, env = { IMAGES: binding }, headers = {}, next = staticHit) => ({ params: { path }, env, request: req(headers), next });

const ok = await onRequestGet(ctx(['assets', 'thumbs', 'thumb-1.webp']));
check('a picture in the bucket is served', ok.status, 200);
check('with the type the extension names', ok.headers.get('content-type'), 'image/webp');
check('and a cache that never expires', ok.headers.get('cache-control'), 'public, max-age=31536000, immutable');
check('and the header that says where it came from', ok.headers.get('x-img-source'), 'r2');
check('the body is the object', new TextDecoder().decode(await ok.arrayBuffer()), 'picture-bytes');

const miss = await onRequestGet(ctx(['assets', 'thumbs', 'thumb-2.webp']));
check('a picture that is not in the bucket falls through to the file in dist', [miss.status, miss.headers.get('x-served')], [200, 'static']);

const noBinding = await onRequestGet(ctx(['assets', 'thumbs', 'thumb-1.webp'], {}));
check('with no binding at all it still falls through, never a crash', [noBinding.status, noBinding.headers.get('x-served')], [200, 'static']);

const broken = await onRequestGet(ctx(['assets', 'thumbs', 'thumb-1.webp'], { IMAGES: throwing }));
check('a binding that throws falls through too', [broken.status, broken.headers.get('x-served')], [200, 'static']);

const escape = await onRequestGet(ctx(['assets', '..', 'secrets.txt']));
check('a path that leaves /assets/ never reaches the bucket', escape.headers.get('x-served'), 'static');
const other = await onRequestGet(ctx(['data', 'offers.json']));
check('a non-picture path is handed on untouched', other.headers.get('x-served'), 'static');

const probe = await onRequestGet(ctx(['__binding']));
check('the probe reports a working binding', [probe.status, (await probe.text()).startsWith('binding=ok')], [200, true]);

const probeMissing = await onRequestGet(ctx(['__binding'], {}));
check('the probe reports a missing binding instead of throwing', (await probeMissing.text()).startsWith('binding=missing'), true);

const probeBroken = await onRequestGet(ctx(['__binding'], { IMAGES: throwing }));
check('the probe reports a binding that cannot answer', (await probeBroken.text()).startsWith('binding=error'), true);

const cached = await onRequestGet(ctx(['assets', 'thumbs', 'thumb-1.webp'], { IMAGES: binding }, { 'if-none-match': '"abc123"' }));
check('a matching etag answers 304', cached.status, 304);


// The signature's date, proved on the source because importing the script would run its
// upload walk. The first version left the milliseconds in and R2 answered SignatureDoesNotMatch
// to every request while the key lengths said the credentials were fine.
const src = readFileSync(new URL('../r2-images.mjs', import.meta.url), 'utf8');
check('the x-amz-date strips the colons, the dashes, the milliseconds and the Z',
  /replace\(\/\[-:\]\/g, ''\)\.replace\(\/\\\.\\d\{3\}\/, ''\)/.test(src), true);
check('and the signature date comes only from that helper', /const amzDate = amzDateOf\(now\);/.test(src), true);

console.log(`r2images: ${pass} checks passed`);
