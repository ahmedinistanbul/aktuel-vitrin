// Pictures out of the deployment and into R2.
//
// The deployment is 20,226 files against a 19,600 stop line, and 7,637 of them are
// thumbnails: a file per picture, copied into dist on every build, counted by Cloudflare
// Pages against a 20,000-file wall. The pictures are the only block that can leave without
// removing a page, a language or an indexed URL, so they leave.
//
// The upload speaks S3 to R2 (the S3 endpoint is <account>.r2.cloudflarestorage.com) with
// an Access Key ID and a Secret Access Key, because that is the credential R2 hands out for
// object writes. SigV4 is implemented here rather than pulled in: the pipeline has no S3
// client and adding a dependency to a build that runs five times a day is a bigger risk
// than forty lines of documented signing.
//
// Nothing here runs unless R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY are set, and --dry-run
// lists what would be uploaded without touching the network, so the walk and the manifest
// can be proved before a single byte moves.
//
//   node scripts/r2-images.mjs --dry-run
//   node scripts/r2-images.mjs --bucket oferta-images --prefix oferta
import { readdirSync, statSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash, createHmac } from 'node:crypto';
import { join, relative } from 'node:path';

const args = process.argv.slice(2);
const flag = (name, dflt = null) => {
  const i = args.indexOf('--' + name);
  return i === -1 ? dflt : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true);
};
const DRY = args.includes('--dry-run');
const BUCKET = flag('bucket', process.env.R2_BUCKET || '');
const PREFIX = String(flag('prefix', process.env.R2_PREFIX || 'oferta')).replace(/^\/+|\/+$/g, '');
const ROOT = flag('root', 'dist/assets');
const ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID || '';
// Trimmed: a secret pasted into a repository secret keeps whatever whitespace came with it,
// and one trailing newline is the difference between a signature R2 accepts and
// SignatureDoesNotMatch on every request. The 31 Dec run got exactly that answer from the
// bucket, so the whitespace is removed before it is signed with, not after.
const KEY_ID = String(process.env.R2_ACCESS_KEY_ID || '').trim();
const SECRET = String(process.env.R2_SECRET_ACCESS_KEY || '').trim();
const MANIFEST = flag('manifest', 'data/r2-manifest.json');

const PICTURE_DIRS = ['thumbs', 'vatan', 'kim', 'hakmarexpress', 'onurmarket', 'metro'];
const isPicture = (f) => /\.(webp|jpe?g|png|avif)$/i.test(f);

function walk(dir, out = []) {
  let entries = [];
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (isPicture(e.name)) out.push(p);
  }
  return out;
}

const files = [];
for (const d of PICTURE_DIRS) {
  const dir = join(ROOT, d);
  if (!existsSync(dir)) continue;
  for (const f of walk(dir)) files.push({ path: f, dir: d, name: relative(ROOT, f).split('\\').join('/') });
}
files.sort((a, b) => a.name.localeCompare(b.name));

const bytes = files.reduce((n, f) => n + statSync(f.path).size, 0);
const byDir = files.reduce((m, f) => { m[f.dir] = (m[f.dir] || 0) + 1; return m; }, {});

console.log(`r2-images: ${files.length} picture(s), ${(bytes / 1048576).toFixed(1)} MB, in ${Object.keys(byDir).length} folder(s)`);
for (const [d, n] of Object.entries(byDir).sort((a, b) => b[1] - a[1])) console.log(`  ${d}: ${n}`);

const keyOf = (name) => (PREFIX ? `${PREFIX}/assets/${name}` : `assets/${name}`);
const publicUrl = (name) => `/assets/${name}`;

if (DRY) {
  console.log(`r2-images: dry run - would upload ${files.length} file(s) to bucket "${BUCKET || '(no bucket named)'}" under "${PREFIX}/assets/", and the site's addresses do not change: /assets/<name> is answered by the IMAGES binding`);
  for (const f of files.slice(0, 3)) console.log(`  ${f.path} -> ${keyOf(f.name)}`);
  process.exit(0);
}

// ---- SigV4, the only part of S3 that has to be exactly right -------------------------
const HOST = `${ACCOUNT}.r2.cloudflarestorage.com`;
// The x-amz-date shape, in one place and proved by a test. The first version of this line
// stripped the colons and dashes but left the milliseconds and the Z, so every request
// carried "20270101T000500.000Z" as its date and R2 answered SignatureDoesNotMatch to all
// of them - twice, before the key lengths showed the credentials were fine.
export const amzDateOf = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const hmac = (k, s) => createHmac('sha256', k).update(s).digest();
const CONTENT_TYPES = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', avif: 'image/avif' };

function signedRequest(method, key, { body = null, type = 'application/octet-stream' } = {}) {
  const payload = body === null ? Buffer.alloc(0) : body;
  const digest = sha256(payload);
  const now = new Date();
  const amzDate = amzDateOf(now);
  const day = amzDate.slice(0, 8);
  const canonicalUri = '/' + [BUCKET, ...key.split('/').map(encodeURIComponent)].join('/');
  const canonicalHeaders = `content-type:${type}\nhost:${HOST}\nx-amz-content-sha256:${digest}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = [method, canonicalUri, '', canonicalHeaders, signedHeaders, digest].join('\n');
  const scope = `${day}/auto/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonicalRequest)].join('\n');
  let k = hmac('AWS4' + SECRET, day);
  k = hmac(k, 'auto'); k = hmac(k, 's3'); k = hmac(k, 'aws4_request');
  const signature = createHmac('sha256', k).update(toSign).digest('hex');
  const auth = `AWS4-HMAC-SHA256 Credential=${KEY_ID}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return fetch(`https://${HOST}${canonicalUri}`, {
    method,
    headers: { 'content-type': type, 'x-amz-content-sha256': digest, 'x-amz-date': amzDate, authorization: auth },
    ...(body === null ? {} : { body: payload }),
    signal: AbortSignal.timeout(30000),
  });
}

// The bucket, proved before a single picture leaves the deployment: write a probe object,
// read it back, delete it. HTTP cannot do this job - before the deploy the function is not
// live, so a probe of /assets/__binding would answer 404 and fail a run for no reason.
async function checkBucket() {
  const key = `${PREFIX}/_probe.txt`;
  const body = Buffer.from('oferta r2 probe ' + new Date().toISOString());
  const put = await signedRequest('PUT', key, { body, type: 'text/plain' });
  if (!put.ok) return { ok: false, step: 'put', status: put.status, why: (await put.text()).slice(0, 200) };
  const head = await signedRequest('HEAD', key);
  if (!head.ok) return { ok: false, step: 'head', status: head.status };
  const size = Number(head.headers.get('content-length') || 0);
  if (size !== body.length) return { ok: false, step: 'head', status: head.status, why: `size ${size} != ${body.length}` };
  const del = await signedRequest('DELETE', key);
  if (!del.ok && del.status !== 204) return { ok: false, step: 'delete', status: del.status };
  return { ok: true, key, bytes: body.length };
}

// One picture, tried twice. A request that throws - a 30s abort, a socket that dies mid
// upload - used to reject out of the loop and end the whole step: the 1 Jan run died 17.6
// minutes into 7,623 uploads with no line in the log to say why, because the child's output
// only reaches the log when it exits 0. A failure that is remembered and named costs one
// retry; a failure that throws costs the run.
async function putOne(f) {
  const key = keyOf(f.name);
  const body = readFileSync(f.path);
  const type = CONTENT_TYPES[f.name.split('.').pop().toLowerCase()] || 'application/octet-stream';
  let last = { ok: false, status: 0, key, why: 'no attempt' };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await signedRequest('PUT', key, { body, type });
      if (res.ok) return { ok: true, status: res.status, key };
      last = { ok: false, status: res.status, key, why: `http ${res.status}` };
      // A 4xx that is not a rate limit is the bucket's answer, not a blip: retrying it only
      // spends the run's time.
      if (res.status < 500 && res.status !== 429) return last;
    } catch (e) {
      last = { ok: false, status: 0, key, why: String((e && e.message) || e).slice(0, 120) };
    }
    if (attempt === 0) await new Promise((r) => setTimeout(r, 750));
  }
  return last;
}

if (args.includes('--check')) {
  if (!BUCKET || !ACCOUNT || !KEY_ID || !SECRET) {
    console.log('r2-check: bucket, account and credentials are all required');
    process.exit(2);
  }
  const r = await checkBucket();
  // The lengths, never the values: a key id is 32 characters and a secret is 64, so a
  // truncated paste or a stray newline is visible here without the credential ever being
  // printed. SignatureDoesNotMatch on every request is what a wrong secret looks like.
  const shape = `key_id=${KEY_ID.length} chars, secret=${SECRET.length} chars`;
  console.log(r.ok ? `r2-check: bucket=${BUCKET} put/head/delete ok (${r.bytes} bytes at ${r.key}; ${shape})` : `r2-check: bucket=${BUCKET} failed at ${r.step} (status ${r.status}; ${shape}) ${r.why || ''}`);
  process.exit(r.ok ? 0 : 1);
}

if (!BUCKET || !ACCOUNT || !KEY_ID || !SECRET) {
  console.error('r2-images: R2_BUCKET, CLOUDFLARE_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY are all required for an upload; nothing was sent');
  process.exit(2);
}

let ok = 0;
const failed = [];
// The keys that really arrived, one per line, for the gate that has to know whether a page
// naming a picture is naming something a visitor can get. The manifest counts; this names.
// It is written into data/ and is not committed: it describes this run's bucket, not the
// repository's.
const KEYS = flag('keys', 'data/r2-keys.txt');
const uploadedKeys = [];
for (const f of files) {
  const r = await putOne(f);
  if (r.ok) { ok += 1; uploadedKeys.push(r.key); } else failed.push(`${f.name} ${r.status || r.why}`);
  if ((ok + failed.length) % 500 === 0) console.log(`r2-images: ${ok + failed.length} of ${files.length}`);
}
try { writeFileSync(KEYS, uploadedKeys.join('\n') + (uploadedKeys.length ? '\n' : '')); }
catch (e) { console.log(`r2-images: could not write ${KEYS} (${String((e && e.message) || e).slice(0, 80)}) - the gate will not know what the bucket holds`); }

// The pictures are only deleted from dist after every one of them answered 200: a file
// that failed to upload stays where it is, and a page that names it still finds it.
const DELETE = args.includes('--delete-after');
let removed = 0;
if (DELETE && !failed.length) {
  const { unlinkSync } = await import('node:fs');
  for (const f of files) { try { unlinkSync(f.path); removed += 1; } catch { /* keep it */ } }
}
const manifest = { bucket: BUCKET, prefix: PREFIX, at: new Date().toISOString(), uploaded: ok, failed: failed.length, removed };
writeFileSync(MANIFEST, JSON.stringify(manifest, null, 0) + '\n');
console.log(`r2-images: ${removed} picture(s) removed from the deployment tree`);
console.log(`r2-images: ${ok} uploaded, ${failed.length} failed; record written to ${MANIFEST}`);
console.log(`r2-images: ${uploadedKeys.length} key(s) listed in ${KEYS} for the asset gate`);
for (const f of failed.slice(0, 20)) console.log('  failed: ' + f);
if (failed.length) process.exit(1);
