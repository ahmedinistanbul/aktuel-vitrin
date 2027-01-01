// The catalogue is written in whichever form fits under the cap, and read back either way.
//
// 1 Jan: the deployment was refused because dist/data/offers.json was 27.1 MiB and a Pages
// file may be 25. Nothing on the site fetches that file - the worker answers the API from KV
// and the pages read shards - so it is written gzipped when it has to be, and the gates read
// it through one module instead of assuming a plain .json is there.
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { writeOffersIn, readOffersIn, offersPathIn } from '../offerfile.mjs';

const root = mkdtempSync(join(tmpdir(), 'offerfile-'));
let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.error('FAIL ' + m); } };

// Small enough to be written plainly.
const small = { offers: [{ id: 'a', store: 'bim' }, { id: 'b', store: 'sok' }] };
const d1 = join(root, 'd1'); mkdirSync(join(d1, 'data'), { recursive: true });
const w1 = writeOffersIn(d1, small);
ok(!w1.gz, 'a small catalogue is written plain');
ok(existsSync(join(d1, 'data/offers.json')), 'and the plain file is there');
ok(offersPathIn(d1).endsWith('data/offers.json'), 'the reader finds the plain file first');
ok(readOffersIn(d1).offers.length === 2, 'and reads it back');

// A catalogue over the cap is written gzipped, and the plain file is not written at all.
const big = { offers: Array.from({ length: 20000 }, (_, i) => ({ id: 'x' + i, store: 's', name: 'n'.repeat(1400) })) };
const d2 = join(root, 'd2'); mkdirSync(join(d2, 'data'), { recursive: true });
const w2 = writeOffersIn(d2, big);
ok(w2.gz, 'a catalogue over 24 MB is written gzipped');
ok(!existsSync(join(d2, 'data/offers.json')), 'and no oversized plain file is left behind');
ok(w2.bytes < 24 * 1024 * 1024, `the gzipped file is under the cap (${(w2.bytes / 1048576).toFixed(1)} MB)`);
ok(readOffersIn(d2).offers.length === 20000, 'the reader reads the gzipped catalogue back');

// A tree with neither is null, not a throw: the caller decides.
const d3 = join(root, 'd3'); mkdirSync(join(d3, 'data'), { recursive: true });
ok(readOffersIn(d3) === null && offersPathIn(d3) === null, 'no catalogue is null, not an exception');

// An older tree with only the plain file still reads.
const d4 = join(root, 'd4'); mkdirSync(join(d4, 'data'), { recursive: true });
writeFileSync(join(d4, 'data/offers.json'), JSON.stringify(small));
ok(readOffersIn(d4).offers.length === 2, 'a plain file written by an older build still reads');
writeFileSync(join(d4, 'data/offers.json.gz'), gzipSync(Buffer.from(JSON.stringify(big))));
ok(readOffersIn(d4).offers.length === 2, 'the plain file wins when both exist');

rmSync(root, { recursive: true, force: true });
console.log(failures ? `offerfile: ${failures} failure(s)` : 'offerfile: all checks passed');
process.exit(failures ? 1 : 0);
