// The index cap is a ceiling on every two-word query.
//
// The search page answers "çikolata bitter" by intersecting two of the index's per-word
// lists. A word truncated at MORE_CAP can only ever meet the other word inside the rows
// that survived the cut, so the cap silently becomes the recall of every phrase.
//
// Measured on the live catalogue of 29,496 offers, build 10f9e96f, 29 Dec:
//   offers carrying both "çikolata" and "bitter": 59
//   the page answered: 31
//   intersection of the two shipped lists: exactly 31
//   "çikolata" carries 429 offers; the index shipped its 200 cheapest (MORE_CAP = 200)
//   words over the old cap: 115, holding 58,394 rows no search could reach
// At 600 the capped words ship whole ("çikolata" 429), the shards grow from 20.1 MB to
// 22.6 MB (+12.6%), 22,748 rows become reachable, and the same query answers 59.
//
// Run: node scripts/tests/indexcap.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const build = readFileSync('build.mjs', 'utf8');
const cap = Number((build.match(/const MORE_CAP = (\d+);/) || [])[1]);

check('the index carries a long tail per word, not the twelve the first file shows',
  cap >= 600, true);
check('the cap is one number for catalogue words and alias words alike',
  (build.match(/const MORE_CAP = \d+;/g) || []).length, 1);
check('the shard ships the rows between the first twelve and the cap',
  build.includes("byMore.get(k)[w] = [e.n, e.top.slice(12, MORE_CAP)];"), true);
check('rows are cut by price, so the tail is the cheaper part of a word',
  build.includes('for (const e of wordIndex.values()) e.top.sort((a, b) => a[2] - b[2]);'), true);
check('the reason is written where the number is, not only in a commit message',
  build.includes('a ceiling on every two-word query') && build.includes('58,394'), true);

console.log(`indexcap: ${pass}/${pass} passed`);
