// What the grid is allowed to show. Ahmed's rule, 24 Dec, in his words: "طالما مفيش خصم
// مش محتاجينه ف الموقع" - if there is no discount we do not need it on the site. The
// standard he will judge the grid by, and the one the review docked us for, is that no
// card sits in the grid without a saving line or a named reason it is there.
//
// This file does two things. It pins the classification on fixtures, so the rule cannot
// drift. And it counts the real catalogue into four buckets, so the number is in every
// run log instead of in an audit nobody re-runs:
//   saving      old price above the price: the card carries a saving line
//   card-price  no saving, but a card price below the shelf price: a named reason
//   no-discount the chain publishes one price, or its reader reads the comparison price
//               and the source states none for that product: a price, not a gap
//   unread      the reader cannot see a comparison price, or the source is unverified:
//               a gap in the reading, and never evidence that the product is full price
//
// The chain declares which case it is in, in data/chains.json as "comparison":
//   read   the source carries a comparison price and the reader maps it
//   none   the source publishes one price per product
//   unread the reader cannot see one, or the source is unverified (the default)
// build.mjs copies that into meta.json so the site filters on the same flag the rule uses.
//
// Read chain by chain on 25 Dec, into each chain's own source file. The rows that used to
// be called "unexplained" are not one thing:
//   - the source states no comparison price at all: avon (its own API answers
//     IsOnSale false with the list price equal to the price), and the flyer feeds bim and
//     sok, which publish one price per product;
//   - the "was" price is not a saving: teknosa has 200 of 238 rows with old == price,
//     ikea 20 rows with old below the price, farmasi 10 equal, a101 44 with none;
//   - the reader cannot see a comparison price at all: gratis writes old_price null
//     unconditionally although its pages carry normalPrice and a discountRate (6 of 6
//     sampled at rate 0, so nothing lost there yet), watsons likewise and it blocks a
//     plain fetch, tarimkredi writes null unconditionally, cagri maps a list price only
//     when its own discount check passes, and the file-fed chains whose capture reader
//     never looks for a struck price (carrefoursa, vatan, yunus, onurmarket, metro,
//     koctas, bizimtoptan, decathlon, mediamarkt) stay unread until their readers say
//     otherwise. Those are the number that has to come down by reading, not by deleting.
import { readFileSync } from 'node:fs';
import CARD from '../cardprice-shim.mjs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const saving = (o) => o.old_price != null && Number(o.old_price) > Number(o.price);
// The card price is the renderer's business, not this file's: site/cardprice.js owns the
// rule that it is only a card price when it is below the shelf price, and nothing here
// repeats that comparison - a second copy is how a card price ends up winning a sort.
const cardOnly = (o) => !saving(o) && CARD.applies(o);

// Which case a chain is in comes from data/chains.json, not from a guess over its rows:
// a chain that discounts one product and not the next cannot be classified by looking at
// the rows, because a row without an old price looks the same whether the source stated
// none or the reader never looked. A store the file does not name counts as unread.
function classify(offers, flagOf) {
  const out = { saving: [], card: [], noDiscount: [], unread: [] };
  for (const o of offers) {
    if (saving(o)) out.saving.push(o);
    else if (cardOnly(o)) out.card.push(o);
    else if (flagOf(o.store) === 'unread') out.unread.push(o);
    else out.noDiscount.push(o);
  }
  return out;
}

// Fixtures: the rule, not the catalogue.
const row = (store, price, old_price, card_price) => ({ store, price, old_price: old_price ?? null, card_price: card_price ?? null, id: store + price });
{
  const flags = { a: 'read', b: 'none', c: 'read', d: 'unread' };
  const flagOf = (store) => flags[store] || 'unread';
  const got = classify([
    row('a', 10, 20),           // a saving
    row('a', 10, null, 8),      // card price only
    row('a', 10, 10),           // old price equal to the price is not a saving
    row('b', 10, null),         // a chain that publishes one price per product
    row('c', 10, null),         // its reader reads the comparison price; the source states none
    row('c', 10, 20),
    row('d', 10, null),         // the reader cannot see one: a gap, not a full price
  ], flagOf);
  check('a saving is a saving', got.saving.length, 2);
  check('a card price below the price is its own reason', got.card.length, 1);
  check('a full price on a chain that publishes one price, or states none, is a price',
    got.noDiscount.length, 3);
  check('a row on a chain whose reader cannot see a comparison price is the gap',
    got.unread.length, 1);
  check('every offer lands in exactly one bucket',
    got.saving.length + got.card.length + got.noDiscount.length + got.unread.length, 7);
  check('a chain declared none never lands in the gap',
    got.unread.filter((o) => o.store === 'b').length, 0);
  check('an unread row is never counted as a full price',
    got.noDiscount.filter((o) => o.store === 'd').length, 0);
  check('a store the file does not name counts as unread',
    classify([row('zz', 10, null)], flagOf).unread.length, 1);
  check('an old price equal to the price is not a saving', saving(row('a', 10, 10)), false);
  check('a card price above the price is not a card price', cardOnly(row('a', 10, null, 12)), false);
  check('a card price equal to the price is not a card price', cardOnly(row('a', 10, null, 10)), false);
  check('the renderer decides what a card price is', CARD.applies({ price: 10, card_price: 8 }), true);
}

// The real catalogue, counted. The flag comes from data/chains.json, the same file the
// build copies into meta.json, so the rule, the run log and the site read one answer.
const CHAINS = JSON.parse(readFileSync(new URL('../../data/chains.json', import.meta.url)));
const declared = (store) => (CHAINS[store] && CHAINS[store].comparison) || 'unread';
const offers = JSON.parse(readFileSync(new URL('../../data/offers.json', import.meta.url))).offers;
const real = classify(offers, declared);
console.log(`discounts: ${offers.length} offers - ${real.saving.length} with a saving, `
  + `${real.card.length} with a card price, ${real.noDiscount.length} with no discount stated, `
  + `${real.unread.length} unread`);
{
  const per = {};
  for (const o of offers) {
    const r = per[o.store] || (per[o.store] = { flag: declared(o.store), offers: 0, saving: 0, card: 0, noDiscount: 0, unread: 0 });
    r.offers++;
  }
  for (const b of ['saving', 'card', 'noDiscount', 'unread']) for (const o of real[b]) per[o.store][b]++;
  const rows = Object.entries(per).sort((a, b) => b[1].unread - a[1].unread || b[1].offers - a[1].offers);
  for (const [st, r] of rows) {
    console.log(`  ${st.padEnd(13)} ${r.flag.padEnd(6)} ${String(r.offers).padStart(5)} offers: `
      + `saving ${r.saving}, card ${r.card}, no discount ${r.noDiscount}, unread ${r.unread}`);
  }
  check('every chain in the catalogue declares a comparison flag', Object.keys(per).filter((st) => !CHAINS[st]).length, 0);
  // card: the source states a card price instead of a list price (CarrefourSA). It is a
  // saving a shopper can get, so it is not a gap in the reading, and a row without one is
  // a row with no saving - never an unread row.
  check('every declared flag is one the rule knows',
    Object.values(CHAINS).filter((c) => !['read', 'none', 'card', 'unread'].includes(c.comparison)).map((c) => c.name), []);
  check('a chain declared card is never a gap in the reading',
    real.unread.filter((o) => declared(o.store) === 'card').length, 0);
  check('a chain declared card keeps its card prices as card prices',
    real.card.filter((o) => declared(o.store) === 'card').length > 0, true);
  check('a chain declared none carries no saving row',
    real.saving.filter((o) => declared(o.store) === 'none').length, 0);
  check('no unread row is counted as a full price',
    real.noDiscount.filter((o) => declared(o.store) === 'unread').length, 0);
}

check('the catalogue splits into the four buckets with nothing lost',
  real.saving.length + real.card.length + real.noDiscount.length + real.unread.length, offers.length);
check('every card-price row is one the renderer would show',
  real.card.filter((o) => !CARD.applies(o)).length, 0);
check('every saving row really has an old price above it',
  real.saving.filter((o) => !(Number(o.old_price) > Number(o.price))).length, 0);

// The guard that keeps a card price out of the old-price field lives in
// scripts/ingest/fileSource.mjs (`old && old > price ? old : null`) and in every chain's
// row path. These two checks assert that guard on what actually ships rather than on the
// raw snapshot, because the snapshot is written by hand sometimes: on 28 Dec 2026 a
// browser read of carrefoursa's substitute listing wrote 36 card prices into old_price
// (a 98,50 row "was" 69,95), and the guard is the only reason none of them reached the
// site. A test on the snapshot itself would have gone red and stayed red.
{
  const atOrBelow = offers.filter((o) => o.old_price != null && Number(o.old_price) <= Number(o.price));
  check('no shipped row carries an old price at or below its own price', atOrBelow.length, 0);

  // A price that is a size taken out of the row's own title, and low enough that nothing
  // of that size could cost it, is a mis-read rather than a price. The same 28 Dec read
  // priced a 0,33 L bottle of water at 0,33 TL. The size must be written with a unit, so
  // an ordinary cheap row ("Kasa Poşeti" at 1 TL) is never caught by this.
  const sizeInTitle = /(\d+(?:[.,]\d+)?)\s*(kg|gr|g|lt|l|ml|cl|adet)\b/i;
  const pricedLikeASize = offers.filter((o) => {
    const p = Number(o.price);
    if (!(p > 0) || p >= 5) return false;
    const m = String(o.title || '').match(sizeInTitle);
    return !!(m && Math.abs(Number(m[1].replace(',', '.')) - p) < 0.005);
  });
  check('no shipped price is a size taken out of its own title', pricedLikeASize.length, 0);
  console.log(`price sanity: ${offers.length} rows, ${atOrBelow.length} with an old price at or below the price, ${pricedLikeASize.length} priced like a size`);
}

console.log(`discount: ${pass} checks passed`);
