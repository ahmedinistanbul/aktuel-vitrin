// A read that walked the source's own pages to their end is whole whatever its size.
//
// 2 Jan: Mopaş's discounted listing held 172 products against 618 on 27 Dec, because the
// holiday discounts had ended. The 40% rule read a real seasonal shrink as a broken parser
// and kept three-day-old prices on the site for six days. The reader now reports the walk it
// made, and the validator accepts the drop only when that walk proves the read was whole -
// every page rendered, and the parser kept up with the cards.
// Run: node scripts/tests/validatewalk.test.mjs
import assert from 'node:assert/strict';
import { validate } from '../ingest/lib.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const rows = (n) => Array.from({ length: n }, (_, i) => ({ id: 'mopas-' + i, title: 'Ürün ' + i, price: 10 + i, old_price: null, store: 'mopas' }));
const prev = { parsed_count: 618, count: 618 };
const opts = (extra = {}) => ({ partialOk: false, ...extra });

// The rule as it stood: 172 against 618 is a 72% drop, and without a walk to vouch for it
// the read is refused.
const r1 = validate('mopas', rows(172), prev, 20, opts());
check('a big drop with no page walk is still refused', r1.ok, false);
check('and it is named as the drop', /product count dropped 72%/.test(r1.problems.join(' ')), true);

// The 2 Jan read: eight pages of 24 cards walked to an empty page, 172 parsed.
const r2 = validate('mopas', rows(172), prev, 20, opts({ wholeWalk: { pages: 8, cards: 192, parsed: 172 } }));
check('a whole walk is accepted', r2.ok, true);
check('with no problems left', r2.problems, []);

// A parser that broke: the pages rendered their cards and the parser kept only a quarter.
// The walk is real, so the drop rule stands down, but the read is not whole and the walk
// does not vouch for it.
const r3 = validate('mopas', rows(172), prev, 20, opts({ wholeWalk: { pages: 8, cards: 700, parsed: 172 } }));
check('a walk whose cards were not parsed is still refused', r3.ok, false);

// A walk that hit the page cap vouches for nothing: the reader sends null there, and this is
// the same shape a reader that never sends one produces.
const r4 = validate('mopas', rows(172), prev, 20, opts({ wholeWalk: null }));
check('no walk reported is the old rule', r4.ok, false);

// A chain that states its own total is judged by the completeness gate, not by this rule.
const r5 = validate('mopas', rows(172), prev, 20, opts({ advertised: 700, wholeWalk: null }));
check('an advertised total keeps its own gate', r5.ok, true);

// The floor still applies whatever the walk says.
const r6 = validate('mopas', rows(5), prev, 20, opts({ wholeWalk: { pages: 1, cards: 5, parsed: 5 } }));
check('a whole walk does not lower the minimum', r6.ok, false);
check('and the minimum is what refused it', /under the 20 minimum/.test(r6.problems.join(' ')), true);

console.log(`validatewalk: ${pass} passed, 0 failed`);
