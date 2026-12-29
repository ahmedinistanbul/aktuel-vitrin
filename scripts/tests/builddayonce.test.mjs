// One run, one day. The pipeline crosses midnight normally, and the invariant used to
// recompute "today" from the clock: run 52617080722 started 23:09, built with BİM's
// catalogue still valid at 231 rows, then at 00:19 recomputed stillOnSale against the new
// day, saw 126, and failed the run with "bim built 231 vs on sale 126". Nothing published.
// Run: node scripts/tests/builddayonce.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const src = readFileSync('scripts/pipeline.mjs', 'utf8');

check('the run decides its day once', /const BUILD_DAY = istDate\(\);/.test(src), true);
const calls = src.split('\n').filter((l) => /stillOnSale\(/.test(l) && !/^import|^\s*\/\//.test(l));
check('every stillOnSale call is given that day', calls.length > 0 && calls.every((l) => /BUILD_DAY/.test(l)), true);
check('and nothing recomputes the day from the clock',
  (src.match(/const todayISO = BUILD_DAY;/g) || []).length, 2);
check('no todayISO is formatted from a fresh Date()', /const todayISO = new Intl\.DateTimeFormat/.test(src), false);

console.log(`${pass} passed, 0 failed`);
