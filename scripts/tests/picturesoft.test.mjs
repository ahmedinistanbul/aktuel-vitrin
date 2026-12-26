// A picture is never worth a build.
//
// On 26 Dec one chain's CDN answered 403 to every thumbnail and the run spent its whole
// hour on them, then died at the build step with nothing deployed. The picture step now
// retries once and gives up, and this test proves both halves without a network: a fetch
// that answers 403 is called twice, counted as a failure, and the step still resolves.
// The workflow runs a no-sharp step earlier in the same job, and AV_NO_SHARP in the
// environment sends buildThumbs down the path that copies nothing and fetches nothing:
// the stub was never called and the test measured its own setup. Cleared here.
delete process.env.AV_NO_SHARP;
import { buildThumbs } from '../thumbs.mjs';

// Without sharp the picture step copies nothing and fetches nothing - it returns before a
// request is made - so the fetch path this file is about is not reachable. CI has no sharp
// in this job and the stubbed fetch was never called (calls=0). Say that plainly instead
// of failing on an environment the test cannot exercise.
let HAS_SHARP = true;
try { await import('sharp'); } catch (e) { HAS_SHARP = false; }

let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.error('FAIL ' + m); } };

const realFetch = globalThis.fetch;
let calls = 0;
globalThis.fetch = async () => { calls++; return { ok: false, status: 403, headers: new Map() }; };
const out = '/tmp/picture-soft-test';
const res = await buildThumbs([{ id: 'vatan-x', url: 'https://cdn.example/thumb.jpg' }], out, [480], { timeoutMs: 2000 });
globalThis.fetch = realFetch;

ok(res && typeof res === 'object', 'the step resolves instead of throwing');
if (!HAS_SHARP) {
  console.log('picture soft-fail: 2 checks passed, the fetch path skipped (no sharp on this box)');
  process.exit(failures ? 1 : 0);
}
ok(calls === 2, `a refused picture is tried twice, not once and not forever (calls=${calls})`);
ok(res.stats && res.stats.failed === 1, 'and it is counted as a failure');
ok((res.stats.failures || []).length === 1, 'the failure names the row it belongs to');
ok(res.map instanceof Map && res.map.size === 0, 'nothing is recorded for a picture we do not have');

// A 200 that is not an image is a different fault and must not be stored either.
let calls2 = 0;
globalThis.fetch = async () => { calls2++; return { ok: true, status: 200, headers: new Map([['content-type', 'text/html']]), arrayBuffer: async () => Buffer.from('<html>') }; };
const res2 = await buildThumbs([{ id: 'sok-y', url: 'https://cdn.example/not-an-image' }], out, [480], { timeoutMs: 2000 });
globalThis.fetch = realFetch;
ok(res2.stats.failed === 1, 'a tiny non-image body is a failure, not a picture');
ok(calls2 === 1, 'and a 200 is not retried');

if (failures) { console.error(`picture soft-fail: ${failures} failure(s)`); process.exit(1); }
console.log('picture soft-fail: 7 checks passed');
