// When an ended offer's address is declared gone, and what it answers then.
//
// Measured 31 Dec: /offer/bim-74923/ ended on 29 Dec and answered 301 to /store/bim/ - a
// soft 404, which tells a crawler the product page still exists somewhere. The review of
// the archiving rule (31 Dec) settled the shape: out of the sitemap in the build the end
// date passes, gone with a 410 after a grace period, never a 301 to a store page.
// Run: node scripts/tests/goneoffers.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { goneOffers, mergeGone, recentlyGone, daysBetween, GONE_AFTER_DAYS, ADVERTISE_GONE_DAYS } from '../prune.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

check('the grace period is two weeks, one full catalogue cycle plus crawl lag', GONE_AFTER_DAYS, 14);
check('days between two dates', daysBetween('2026-12-29', '2026-12-31'), 2);

const offer = (id, end) => ({ id, valid: end ? { end } : null });
const list = [
  offer('bim-1', '2026-12-31'),   // ends today: still current
  offer('bim-2', '2026-12-30'),   // one day past: in the grace period
  offer('bim-3', '2026-12-17'),   // exactly 14 days: still in grace
  offer('bim-4', '2026-12-16'),   // 15 days: gone
  offer('bim-5', null),           // no end date: never expires
  { id: 'bim-6', valid: { end: 'not-a-date' } },
];
check('only an offer past the grace period is gone', goneOffers(list, '2026-12-31'), { 'bim-4': '2026-12-16' });
check('and nothing at all on a day with nothing expired', goneOffers([offer('a', '2027-01-04')], '2026-12-31'), {});

check('an offer the chain read again after its end date is not gone - a mistyped date, not an expiry',
  goneOffers([{ id: 'bim-7', valid: { end: '2026-12-16' }, read_at: '2026-12-30T05:00:00.000Z' }], '2026-12-31'), {});
check('but one read before its end date and never again is gone',
  goneOffers([{ id: 'bim-8', valid: { end: '2026-12-16' }, read_at: '2026-12-15T05:00:00.000Z' }], '2026-12-31'), { 'bim-8': '2026-12-16' });

check('a dead address is advertised for one week after it dies', ADVERTISE_GONE_DAYS, 7);
check('day 21 is the last day it is advertised',
  recentlyGone([{ id: 'bim-9', valid: { end: '2026-12-10' } }], '2026-12-31').map((x) => x.id), ['bim-9']);
check('day 22 is not',
  recentlyGone([{ id: 'bim-9', valid: { end: '2026-12-09' } }], '2026-12-31'), []);

check('the published map keeps what it already had',
  mergeGone({ 'old-1': '2026-11-01' }, { 'new-1': '2026-12-16' }, '2026-12-31'),
  { 'old-1': '2026-11-01', 'new-1': '2026-12-16' });
check('and drops an address gone for more than a year',
  mergeGone({ 'ancient': '2025-01-01' }, {}, '2026-12-31'), {});

const build = readFileSync('build.mjs', 'utf8');
const proto = readFileSync('functions/_proto.js', 'utf8');
check('the build publishes the gone map as data the edge can read',
  build.includes("writeFileSync('dist/data/gone-offers.json'") && build.includes("const gonePath = 'data/gone-offers.json';"), true);
check('an ended offer leaves the catalogue in the same build',
  build.includes('data.offers = dropExpired(data.offers);'), true);
check('the dead address is listed one more week in every language file',
  build.includes('for (const g of RECENTLY_GONE)') && build.includes('<lastmod>${g.end}</lastmod>'), true);
check('the edge answers 410 for an address in that map',
  proto.includes('const gone = await goneOffers(env, origin);') && proto.includes('status: 410,'), true);
check('and it does so before the store bridge, not after',
  proto.indexOf('const gone = await goneOffers(env, origin);') < proto.indexOf('x-proto-gone\': prefix'), true);

console.log(`gone offers: ${pass} checks passed`);
