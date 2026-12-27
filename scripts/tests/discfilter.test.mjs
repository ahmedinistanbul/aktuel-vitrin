// "Show only what is reduced" is the filter a shopper asks for first, and it has to mean
// one thing: the chain printed an old price above the price. It used to include a
// card-only price, so the chip that said "with a discount" showed rows with no printed
// old price at all - and the count beside it could not be stated honestly. The count is
// the number of offers the chip shows, so it is recomputed against the live list.
// Run: node scripts/tests/discfilter.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const app = readFileSync('site/app.js', 'utf8');
const build = readFileSync('build.mjs', 'utf8');

// The rule itself.
check('reduced means an old price above the price',
  /function isReduced\(o\) \{ return Number\(o\.old_price\) > Number\(o\.price\); \}/.test(app), true);
check('the discount filter asks isReduced, not "any saving"',
  /state\.disc === 'any'\) \{ if \(!isReduced\(o\)\) return false; \}/.test(app), true);
check('a card-only price keeps its own chip',
  /state\.disc === 'card'\) \{ if \(!isCardOnly\(o\)\) return false; \}/.test(app), true);

// The count beside the chip.
check('every discount chip carries a count in the built page',
  /data-f-disc=""[\s\S]{0,200}<span class="n">/.test(build) &&
  /data-f-disc="any"[\s\S]{0,200}<span class="n">/.test(build) &&
  /data-f-disc="card"[\s\S]{0,200}<span class="n">/.test(build), true);
check('the build counts the reduced rows the same way the page filters them',
  /if \(Number\(o\.old_price\) > Number\(o\.price\)\) discN\.red\+\+;/.test(build), true);
check('and the chip shows that count', /countTR\(discN\.red\)/.test(build), true);
check('counted in one pass over the page offers, not one filter per chip',
  /for \(const o of offers\) \{/.test(build) && /discN\.all\+\+;/.test(build), true);
check('the page recomputes the counts after every change',
  /function refreshDiscCounts\(\)/.test(app) && /refreshDiscCounts\(\);/.test(app), true);
check('the recomputed count uses the same predicate as the grid',
  /if \(v === 'any'\) return base\.filter\(isReduced\)\.length;/.test(app), true);
check('a chip that would show nothing says so and does not open an empty grid',
  /aria-disabled/.test(app) && /if \(b\.getAttribute\('aria-disabled'\) === 'true'\) return;/.test(app), true);

// The state travels in the link, and the default visit is unchanged.
check('the filter is read from the link', /if \(u\.get\('disc'\)\) state\.disc = u\.get\('disc'\);/.test(app), true);
check('the filter is written back to the link', /if \(state\.disc\) u\.set\('disc', state\.disc\);/.test(app), true);
check('the default visit has no discount filter',
  /var state = \{[^}]*disc: ''/.test(app) || /state\.disc = ''/.test(app), true);

console.log(`discfilter: ${pass} checks passed`);
