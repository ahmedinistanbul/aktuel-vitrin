// What the grid is allowed to show. Ahmed's rule, 24 Dec, in his words: "طالما مفيش خصم
// مش محتاجينه ف الموقع" - if there is no discount we do not need it on the site. The
// standard he will judge the grid by, and the one the review docked us for, is that no
// card sits in the grid without a saving line or a named reason it is there.
//
// This file does two things. It pins the classification on fixtures, so the rule cannot
// drift. And it counts the real catalogue into four buckets, so the number is in every
// run log instead of in an audit nobody re-runs:
//   saving        old price above the price: the card carries a saving line
//   card-price    no saving, but a card price below the shelf price: a named reason
//   no-comparison the chain states no old price anywhere: a named reason
//   unexplained   neither, on a chain that does state old prices elsewhere: the gap
//
// Unexplained rows are reported, not asserted to zero yet: 3,779 of them are Cagri's
// unread rows, which are unproven rather than proven full price, and the owner has not
// said what to do with them. The moment that is decided this becomes an assertion and a
// failing count stops the build.
//
// Read chain by chain on 25 Dec, into each chain's own source file. The unexplained
// bucket is not one thing and it is not a parser failure:
//   - the source states no comparison price at all: avon (its own API answers
//     IsOnSale false with the list price equal to the price), gratis (6 of 6 product
//     pages sampled carry discountRate 0), carrefoursa, yunus, vatan, onurmarket and
//     metro (no old price on any row of their files), and the flyer feeds bim, bizim
//     toptan, decathlon, mediamarkt, hakmarexpress (one price per product);
//   - the "was" price is not a saving: teknosa has 200 of 238 rows with old == price,
//     ikea 20 rows with old below the price, farmasi 10 equal, a101 44 with none.
//
// The defect this leaves is in the data, not in this file: every reader writes
// old_price null both when its source states no discount and when it never read one, so
// the catalogue cannot tell the two apart. Gratis and watsons write null
// unconditionally, so they cannot report a discount even if their pages show one, and
// watsons answers a plain fetch with a block. Until a reader records whether its source
// carries a comparison price at all, "no-comparison" and "unexplained" are a guess about
// the source rather than a fact about it - and no row may be dropped on that guess.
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

// A chain "states an old price" when any of its rows carries one above the price. That
// is a property of the chain, measured from the same catalogue, not a hand-kept list.
function classify(offers) {
  const states = new Map();
  for (const o of offers) if (saving(o)) states.set(o.store, true);
  const out = { saving: [], card: [], noComparison: [], unexplained: [] };
  for (const o of offers) {
    if (saving(o)) out.saving.push(o);
    else if (cardOnly(o)) out.card.push(o);
    else if (!states.get(o.store)) out.noComparison.push(o);
    else out.unexplained.push(o);
  }
  return out;
}

// Fixtures: the rule, not the catalogue.
const row = (store, price, old_price, card_price) => ({ store, price, old_price: old_price ?? null, card_price: card_price ?? null, id: store + price });
{
  const got = classify([
    row('a', 10, 20),           // a saving
    row('a', 10, null, 8),      // card price only
    row('a', 10, 10),           // old price equal to the price is not a saving
    row('b', 10, null),         // chain b states no old price anywhere
    row('c', 10, null),         // chain c states one elsewhere -> unexplained
    row('c', 10, 20),
  ]);
  check('a saving is a saving', got.saving.length, 2);
  check('a card price below the price is its own reason', got.card.length, 1);
  check('a chain that states no old price is a reason', got.noComparison.length, 1);
  // Two rows are the gap: chain c's full price, and chain a's old price that equals its
  // price - a "was" the same as the price is a full price with a crossed-out line drawn on.
  check('a full price on a chain that does discount is the gap', got.unexplained.length, 2);
  check('every offer lands in exactly one bucket', got.saving.length + got.card.length + got.noComparison.length + got.unexplained.length, 6);
  check('an old price equal to the price is not a saving', saving(row('a', 10, 10)), false);
  check('a card price above the price is not a card price', cardOnly(row('a', 10, null, 12)), false);
  check('a card price equal to the price is not a card price', cardOnly(row('a', 10, null, 10)), false);
  check('the renderer decides what a card price is', CARD.applies({ price: 10, card_price: 8 }), true);
}

// The real catalogue, counted.
const offers = JSON.parse(readFileSync(new URL('../../data/offers.json', import.meta.url))).offers;
const real = classify(offers);
const byStore = {};
for (const o of real.unexplained) byStore[o.store] = (byStore[o.store] || 0) + 1;
const top = Object.entries(byStore).sort((a, b) => b[1] - a[1]).slice(0, 6)
  .map(([s, n]) => `${s} ${n}`).join(', ');
console.log(`discounts: ${offers.length} offers - ${real.saving.length} with a saving, `
  + `${real.card.length} with a card price, ${real.noComparison.length} on a chain that states no old price, `
  + `${real.unexplained.length} unexplained${top ? ` (${top})` : ''}`);

check('the catalogue splits into the four buckets with nothing lost',
  real.saving.length + real.card.length + real.noComparison.length + real.unexplained.length, offers.length);
check('every card-price row is one the renderer would show',
  real.card.filter((o) => !CARD.applies(o)).length, 0);
check('every saving row really has an old price above it',
  real.saving.filter((o) => !(Number(o.old_price) > Number(o.price))).length, 0);
check('a chain counted as stating no old price has no saving row at all',
  real.noComparison.filter((o) => saving(o)).length, 0);

console.log(`discount: ${pass} checks passed`);
