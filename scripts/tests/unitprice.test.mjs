// A unit price is the store's number or no number. Never ours.
//
// Three rows measured on 26 Dec decided this: Molped 30'lu states 2,81 per piece and the
// site showed 1,50 (the reader divided the pack price by a piece count it parsed out of
// the title), Nescafe 10'lu states 631,90 on a 109,95 pack and the site showed 11 (the
// reader computed a stand-in for an impossible number), and Koleston states 1.817,73 on
// 199,95 and was already right because it was hidden.
import assert from 'node:assert/strict';
import { feedUnitPrice } from '../ingest/chains/cagri.mjs';

let checks = 0;
const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };

eq(feedUnitPrice({ per: 'Adet', price: 199.95, feedPer: 1817.73 }), null,
  'a feed number above the pack price is not a unit price: Koleston shows none');
eq(feedUnitPrice({ per: 'Adet', price: 109.95, feedPer: 631.9 }), null,
  'Nescafe 10\'lu shows none rather than a computed 11');
eq(feedUnitPrice({ per: 'Adet', price: 84.3, feedPer: 2.81 }), { value: 2.81, unit: 'adet' },
  'Molped 30\'lu publishes the feed\'s 2,81 as printed');
eq(feedUnitPrice({ per: 'Kg', price: 49.95, feedPer: 99.9 }), { value: 99.9, unit: 'kg' },
  'a kilo price is published as printed even when it is above a small pack price');
eq(feedUnitPrice({ per: '100g', price: 49.95, feedPer: 99.9 }), { value: 99.9, unit: '100g' },
  'so is a per-100 g price');
eq(feedUnitPrice({ per: '100ml', price: 39.95, feedPer: 12.5 }), { value: 12.5, unit: '100ml' },
  'and a per-100 ml price');
eq(feedUnitPrice({ per: 'Litre', price: 39.95, feedPer: 39.95 }), { value: 39.95, unit: 'L' },
  'a litre price keeps its own label');
eq(feedUnitPrice({ per: 'Adet', price: 12.5, feedPer: 0 }), null,
  'no feed number and no pack count in this API: no unit price, never a guess');
eq(feedUnitPrice({ per: 'Adet', price: 12.5, feedPer: Number('') }), null, 'an empty field is no number');
let unknownSeen = null;
eq(feedUnitPrice({ per: 'Koli', price: 100, feedPer: 10, unknown: (u) => { unknownSeen = u; } }), null,
  'an unknown unit publishes nothing');
eq(unknownSeen, 'Koli', 'and is counted so the next read can look at it');
eq(feedUnitPrice({ per: '', price: 100, feedPer: 10 }), null, 'no unit label, no unit price');

console.log(`unitprice: ${checks} checks passed`);
