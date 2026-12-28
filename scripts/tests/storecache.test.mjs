// The page phase spent 37 percent of its time answering one question: which stores have
// an offer. HEAD_NAV asks it, the store chips ask it, the page header asks it - three and
// a half times per page - and each answer walked the whole catalogue. Measured on the
// full catalogue, 28 Dec: 7,146 calls and 203 million rows for 2,000 pages, 3,585 ms.
//
// It is answered once per build now. data.offers is fixed before the first page is
// written, so the answer cannot change inside a build; this test pins that shape so a
// later edit cannot quietly put the scan back, and so the assumption is written down
// where the next person will look.
// Run: node scripts/tests/storecache.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const build = readFileSync('build.mjs', 'utf8');
const at = build.indexOf('const ACTIVE_STORES = () => {');
check('ACTIVE_STORES exists', at > 0, true);
const body = build.slice(at, at + 900);

check('it returns the cached answer first', /const ACTIVE_STORES = \(\) => \{\s*\n\s*if \(__activeStores\) return __activeStores;/.test(body), true);
check('it stores the answer it built', /__activeStores = out;/.test(body), true);
check('the cache is declared beside it', /let __activeStores = null;/.test(build), true);
check('and the immutability assumption is written down', /If a later change starts mutating\s*\n\/\/ data\.offers after the first page, this cache has to be dropped/.test(build), true);

// The scan has to still be there: a cache that returns an empty array would be just as
// fast and completely wrong.
check('it still scans the catalogue on a miss', /for \(const o of data\.offers\) \{/.test(body), true);
check('and still names every store it finds', /out\.push\(storeMeta\(o\.store\)\);/.test(body), true);

console.log(`store cache: ${pass} checks passed`);
