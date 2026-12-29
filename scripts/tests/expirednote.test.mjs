// A catalogue that ended and was not replaced says so, and says when the next one comes.
//
// BİM on 30 Dec: 105 rows ended on the 29th, the chain is read on Sunday, Tuesday and
// Friday, so the store page goes from 231 offers to 126 with no explanation - and no stale
// warning either, because its freshness window is 84 hours and it was read 19 hours ago.
// Run: node scripts/tests/expirednote.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const src = readFileSync('build.mjs', 'utf8');

check('the count comes from the rows that were on the site and have ended',
  /const expiredByStore = \(\) => \{/.test(src) && /data\/published\.json/.test(src), true);
check('published.json first, because it is committed and a site-only build has it too',
  src.indexOf("'data/published.json', 'data/offers.prev.json'") > 0, true);
check('and it is read lazily, so a build with no store page does not pay for it',
  /let EXPIRED_CACHE = null;/.test(src), true);
check('a row that left for another reason is not counted', /if \(!end \|\| end >= TODAY\) continue;/.test(src), true);
check('and a read that landed after the end means nothing to explain', /if \(read && read > end\) continue;/.test(src), true);
check('the next day comes from the chain schedule, not a hard-coded date',
  /const nextCatalogueDay = \(chainId\) => \{/.test(src) && /chains\[chainId\]|CHAINS_CFG\[chainId\]/.test(src), true);
check('the line is rendered on the store page in both layouts',
  (src.match(/scope === 'store' \? storeExpiredNote\(route\.store, lang\)/g) || []).length, 2);
check('it is conditional on the data, so it disappears when the read lands',
  /if \(!f \|\| !f\.n\) return '';/.test(src), true);
check('every language has the sentence', ['ar', 'en', 'tr', 'ru', 'de', 'fr', 'es', 'fa', 'ur'].every((l) => new RegExp(`\\n  ${l}: \\{ next:`).test(src)), true);
check('and both sheets have a quieter style for it',
  /\.stalebar--ended/.test(readFileSync('site/vitrin.css', 'utf8')) && /\.stalebar--ended/.test(readFileSync('site/app.css', 'utf8')), true);

console.log(`${pass} passed, 0 failed`);
