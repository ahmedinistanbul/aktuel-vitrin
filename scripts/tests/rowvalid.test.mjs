// A row's own window. Hakmar's flyers each end on their own date, and the file used to
// carry one valid_until for the whole read - the latest catalogue's - so on 30 Dec the
// site sold 125 offers from flyers that had ended on the 29th and 30th. The reader now
// stamps each row with its own catalogue's last day, the ingest passes it through, and
// stillOnSale drops the expired rows one by one.
// Run: node scripts/tests/rowvalid.test.mjs
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadFileSource } from '../ingest/fileSource.mjs';
import { stillOnSale } from '../ingest/lib.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const dir = mkdtempSync(join(tmpdir(), 'rowvalid-'));
const file = join(dir, 'hakmarexpress.json');
const readAt = new Date().toISOString();
writeFileSync(file, JSON.stringify({
  chain: 'hakmarexpress',
  source_url: 'https://hakmarexpress.com.tr/kataloglar',
  read_at: readAt,
  count: 4,
  items: [
    { title: 'Ürün bir', price: 10, url: '/a', valid: { end: '2026-12-28' } },   // ended
    { title: 'Ürün iki', price: 20, url: '/b', valid: { end: '2027-01-11' } },   // running
    { title: 'Ürün üç', price: 30, url: '/c' },                                   // no window
    { title: 'Ürün dört', price: 40, url: '/d', valid: { end: 'yarın' } },        // unusable
  ],
}));

const r = loadFileSource({ id: 'hakmarexpress', file, maxAgeHours: 9999 });
check('every row survives the ingest', r.offers.length, 4);
check('a row keeps its own end date', r.offers[0].valid, { end: '2026-12-28' });
check('a row with no window has none', r.offers[2].valid, null);
check('an unusable end date is not a window', r.offers[3].valid, null);

const onSale = stillOnSale(r.offers, '2026-12-30');
check('the ended row is not on sale', onSale.some((o) => o.title === 'Ürün bir'), false);
check('the running row is', onSale.some((o) => o.title === 'Ürün iki'), true);
check('a row with no window is kept, not guessed at', onSale.some((o) => o.title === 'Ürün üç'), true);
check('three of four are on sale: the ended one is the only one dropped', onSale.length, 3);

console.log(`${pass} passed, 0 failed`);
