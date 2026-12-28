// A store page must not promise a discount its store does not publish.
//
// Vestel's 784 rows are reference prices from its own product pages: no old price on any
// of them, no discount on any card, and the store page's "İndirimli" chip counts 0. The
// description above the grid still said "784 ürünün fiyatı, indirim oranı ve birim
// fiyatı" - a discount rate for a catalogue that has none. The search result promised
// something the page never showed.
//
// The build now asks the store's own rows and drops the discount from the sentence when
// there is none. This pins both halves at the source: every language's description takes
// the flag, and the store page passes it.
import { readFileSync } from 'node:fs';

let failures = 0;
const ok = (cond, msg) => { if (!cond) { failures++; console.error('FAIL ' + msg); } };

const src = readFileSync(new URL('../../build.mjs', import.meta.url), 'utf8');
const block = src.slice(src.indexOf('const STORE_CAT = {'), src.indexOf('\n};', src.indexOf('const STORE_CAT = {')));
ok(block.length > 500, 'STORE_CAT is still where this test looks for it (' + block.length + ' chars)');

const descs = [...block.matchAll(/desc:\s*\(([^)]*)\)/g)].map((m) => m[1]);
ok(descs.length >= 9, 'every language carries a store description (' + descs.length + ')');
for (const params of descs) {
  ok(/plain/.test(params), 'the store description takes the no-discount flag: (' + params + ')');
}

// The call site: the store page counts its own reduced rows and passes the answer.
ok(/storeReduced\s*=\s*data\.offers\.filter\(/.test(src) && /storeReduced\s*=\s*data\.offers\.filter\([\s\S]{0,200}old_price/.test(src), 'the store page counts the rows that really are reduced');
ok(/sc\.desc\(s\.name, countTR\(nStore\), readDay, storeReduced === 0\)/.test(src), 'and passes that answer into the description');

if (failures) { console.error(`storedesc: ${failures} failure(s)`); process.exit(1); }
console.log(`storedesc: ${descs.length} descriptions take the no-discount flag, and the store page passes it`);
