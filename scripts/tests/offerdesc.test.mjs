// What an offer page may show as a description.
//
// The catalogue's `desc` is merchant feed copy with literal translations ("Kuşbaşı meat per
// kilogram" in the English field). Rendering it would put Turkish words on English pages,
// so the page reads `descgen` only, and only when the text was written from the listing and
// passed the gate.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { offerDescOf, OFFER_DESC_LANGS } from '../offerdesc.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const ok = (name, v) => { assert.ok(v, name); pass++; };

const build = readFileSync('build.mjs', 'utf8');

check('three languages have a slot', OFFER_DESC_LANGS, ['ar', 'en', 'tr']);
check('a gated description is returned for its language', offerDescOf({ descgen: { tr: 'Pınar Süt 1 L, 32,50 TL.' } }, 'tr'), 'Pınar Süt 1 L, 32,50 TL.');
check('another language gets nothing', offerDescOf({ descgen: { tr: 'x' } }, 'en'), '');
check('the six languages with no slot get nothing', offerDescOf({ descgen: { de: 'x' } }, 'de'), '');
check('whitespace is not a description', offerDescOf({ descgen: { tr: '   ' } }, 'tr'), '');
check('an offer with no field gets nothing', offerDescOf({}, 'tr'), '');
check('a malformed field gets nothing', offerDescOf({ descgen: 'Pınar Süt' }, 'tr'), '');
check('an array gets nothing', offerDescOf({ descgen: ['x'] }, 'tr'), '');

// The rule that matters: feed copy never reaches the page.
{
  const feed = { desc: { ar: 'لحم', en: 'Kuşbaşı meat per kilogram', tr: 'Kuşbaşı et kilo başına' } };
  check('merchant feed copy is never returned', offerDescOf(feed, 'en'), '');
}
ok('and the build never reads the feed field for the offer page', !/o\.desc\[/.test(build) && !/offerDescOf\(o\.desc/.test(build));
ok('the page has the slot', /class="offer-desc"/.test(build));
ok('and it is filled from the gated helper', /const genDesc = offerDescOf\(o, lang\)/.test(build));
ok('the meta description prefers it too', /const desc = \(genDesc \|\| sentence\)/.test(build));

console.log(`${pass} passed, 0 failed`);
