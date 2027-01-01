// One resolver, three answers: in dist, in the bucket, nowhere.
//
// The pictures moved to R2 on 1 Jan and two gates in a row failed on pictures that are
// served perfectly well - asset-gate on 843, visitor-gate on 3,178 dead links. Both now ask
// this file. The bucket is only believed for keys r2-images got a 200 for, so a picture
// nobody uploaded is still a picture nobody can get.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assetExists, inBucket, loadBucket } from '../assetexists.mjs';

const root = mkdtempSync(join(tmpdir(), 'assetexists-'));
mkdirSync(join(root, 'dist/assets/thumbs'), { recursive: true });
writeFileSync(join(root, 'dist/assets/thumbs/here.webp'), 'x');
writeFileSync(join(root, 'keys.txt'), 'oferta/assets/thumbs/uploaded.webp\n');

let failures = 0;
const ok = (cond, msg) => { if (!cond) { failures++; console.error('FAIL ' + msg); } };

const bucket = loadBucket({ file: join(root, 'keys.txt'), prefix: 'oferta' });
const dist = join(root, 'dist');

ok(assetExists('/assets/thumbs/here.webp', { dist }), 'a file in dist is there');
ok(!assetExists('/assets/thumbs/uploaded.webp', { dist }), 'without a bucket a picture dist lost is gone');
ok(assetExists('/assets/thumbs/uploaded.webp', { dist, bucket }), 'a key the uploader got a 200 for is there');
ok(!assetExists('/assets/thumbs/never.webp', { dist, bucket }), 'a picture nobody uploaded is still gone');
ok(!assetExists('/assets/app.css', { dist, bucket }), 'a stylesheet is not in the key list and is still gone');
ok(inBucket(bucket, '/assets/thumbs/uploaded.webp?v=2'), 'a query string does not hide the key');
ok(!inBucket(bucket, 'assets/thumbs/uploaded.webp'), 'a path that is not site-absolute is not looked up');
ok(!inBucket(null, '/assets/thumbs/uploaded.webp'), 'no bucket means no answer from it');

// No file, no bucket: the callers' old behaviour, exactly.
ok(loadBucket({ file: join(root, 'nope.txt') }) === null, 'a missing key file means no bucket');
writeFileSync(join(root, 'empty.txt'), '\n\n');
ok(loadBucket({ file: join(root, 'empty.txt') }) === null, 'an empty key file means no bucket');

// The prefix is stripped of slashes, so R2_PREFIX="/oferta/" still matches the uploader.
const slashed = loadBucket({ file: join(root, 'keys.txt'), prefix: '/oferta/' });
ok(slashed.prefix === 'oferta', `the prefix is normalised (got ${slashed.prefix})`);
ok(inBucket(slashed, '/assets/thumbs/uploaded.webp'), 'and still answers');

rmSync(root, { recursive: true, force: true });
console.log(failures ? `assetexists: ${failures} failure(s)` : 'assetexists: all checks passed');
process.exit(failures ? 1 : 0);
