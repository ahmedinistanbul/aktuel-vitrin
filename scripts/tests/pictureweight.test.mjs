// The picture step could not tell anyone which chains it had failed to store a picture
// for. On 30 Dec it reported "tried 308, ok 0, failed 5" while thousands had failed, and
// no line named a chain - the failure list is bounded to 40 entries on purpose, which is
// exactly why the count cannot come from it. And the order of the 12,000 candidates was
// search visibility alone, so an 8 MB picture on a phone-sized card kept its place in the
// queue behind a 6 KB one.
// Run: node scripts/tests/pictureweight.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { heavyFirst, HEAVY_BYTES } from '../pictures.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const offer = (id) => ({ id });
const list = ['a', 'b', 'c', 'd'].map(offer);

// Heavy first, in weight order; everything else keeps the order it came in with.
const weights = new Map([['a', 6 * 1024], ['b', 8 * 1024 * 1024], ['c', 3.6 * 1024 * 1024]]);
check('the heaviest go first and the light keep their order',
  heavyFirst(list, weights).map((o) => o.id), ['b', 'c', 'a', 'd']);

// A picture we could not weigh is not heavy and is not guessed at: it stays where the
// visibility order put it.
check('an unweighed picture keeps its place', heavyFirst([offer('x'), offer('y')], new Map([['y', 400 * 1024]])).map((o) => o.id), ['y', 'x']);

// Exactly at the line is not over it.
check('the line is exclusive', heavyFirst([offer('p')], new Map([['p', HEAVY_BYTES]])).map((o) => o.id), ['p']);
check('one byte over it is over it', heavyFirst([offer('q'), offer('r')], new Map([['r', HEAVY_BYTES + 1]])).map((o) => o.id), ['r', 'q']);

// The build must actually use it, and count per chain when it reports.
const src = readFileSync('build.mjs', 'utf8');
check('the build weighs before it cuts the list', /restAll = heavyFirst\(restAll, weights\)/.test(src), true);
check('and the probe is bounded in time', /PROBE_MS = \d+/.test(src), true);
check('the probe runs once per run, not once per pass', /if \(OWNS_SHARED && !process\.env\.AV_NO_SHARP && restAll\.length > TOP_OFFERS_FOR_PICTURES\)/.test(src), true);
check('the report is per chain', /res\.stats\.byStore/.test(src), true);
check('a chain over half failing is named', /pictures DEGRADED: \$\{b\.store\} \$\{b\.failed\} of \$\{b\.tried\} failed/.test(src), true);

// thumbs.mjs counts per chain as it goes, because the failures list is capped at 40.
const thumbs = readFileSync('scripts/thumbs.mjs', 'utf8');
check('thumbs counts per chain', /stats\.byStore\[c\] = \{ tried: 0, ok: 0, failed: 0/.test(thumbs), true);
check('every outcome increments a chain bucket', (thumbs.match(/chain\.(ok|failed|cached|local|noPicture)\+\+/g) || []).length >= 5, true);

console.log(`${pass} passed, 0 failed`);
