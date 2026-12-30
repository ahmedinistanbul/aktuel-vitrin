// A unit price a thousand times the item price is a parse failure, not a price, and the
// renderer must not print it whatever the data says.
// Run: node scripts/tests/unitguard.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { UNIT_ABSURD, PER_100_CAP, absurdUnitPrice, absurdRule } from '../unitguard.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

check('the threshold is a thousand', UNIT_ABSURD, 1000);
check('the weight ceiling is 20,000 per 100 g/ml', PER_100_CAP, 20000);

// Rule 1: a per-kilo figure on something nobody buys by the kilo is meaningless, whatever
// the number. This is the rule that catches every one of the 165 wrong rows.
check('a phone with a per-kilo price is suppressed', absurdUnitPrice({ value: 19999800, unit: 'kg' }, 99999, 'electronics'), true);
check('a phone with a modest per-kilo price is suppressed too', absurdUnitPrice({ value: 500, unit: 'kg' }, 99999, 'electronics'), true);
check('an oven in home-living is judged by the ceiling, not the category', absurdUnitPrice({ value: 500, unit: 'kg' }, 20000, 'home-living'), false);
check('clothing is in the category rule', absurdUnitPrice({ value: 300, unit: 'kg' }, 200, 'clothing'), true);

// Rule 2: the absolute ceiling, for everything else sold by weight or volume.
check('detergent at 90 TL per 100 g is kept', absurdUnitPrice({ value: 90, unit: '100g' }, 9, 'home-living'), false);
check('a 3,999,980 per 100 g figure is suppressed', absurdUnitPrice({ value: 3999980, unit: '100g' }, 199999, 'home-living'), true);
check('butter at 200 TL/kg is kept', absurdUnitPrice({ value: 200, unit: 'kg' }, 20, 'dairy-breakfast'), false);
check('saffron at 15,000 per 100 g is kept', absurdUnitPrice({ value: 15000, unit: '100g' }, 150, 'pantry'), false);

// Rule 3: the ratio is a safety net for the per-piece basis only.
check('a phone per piece is kept', absurdUnitPrice({ value: 99999, unit: 'adet' }, 99999, 'electronics'), false);
check('a per-piece figure a thousand times the price is suppressed', absurdUnitPrice({ value: 200000, unit: 'adet' }, 100, 'pantry'), true);
check('no unit price at all is not absurd', absurdUnitPrice(null, 100, 'electronics'), false);
check('a zero price is not judged', absurdUnitPrice({ value: 500, unit: 'kg' }, 0, 'pantry'), false);

const build = readFileSync('build.mjs', 'utf8');
const proto = readFileSync('functions/_proto.js', 'utf8');
check('the build uses the shared guard with the category', build.includes('absurdRule(o.unit_price, o.price, o.category)'), true);
// Which rule fired, because a bare count cannot be read: 466 suppressed said nothing about
// what it was made of, and 1,000 (the multiplier) was read as a thousand rows.
check('rule 1: a weight on a category nobody sells by weight', absurdRule({ value: 19999.8, unit: 'kg' }, 99999, 'electronics'), 1);
check('rule 2: over the per-100g/ml cap', absurdRule({ value: 300000, unit: 'kg' }, 50, 'pantry'), 2);
check('rule 3: over 1000x the item price on a piece', absurdRule({ value: 30000, unit: 'adet' }, 29.99, 'personal-care'), 3);
check('nothing fired', absurdRule({ value: 84.95, unit: 'kg' }, 42.5, 'pantry'), 0);
check('a home-living weight is judged by the cap, not by the category', absurdRule({ value: 100, unit: 'kg' }, 99, 'home-living'), 0);
check('the deploy record carries the count, named as a count', readFileSync('scripts/pipeline.mjs', 'utf8').includes('unit_suppressed_rows'), true);
check('the deploy record carries the threshold, named as a threshold', readFileSync('scripts/pipeline.mjs', 'utf8').includes('unit_absurd_threshold'), true);
check('the build splits the count by rule', build.includes('unit_suppressed_by_rule'), true);
check('the build publishes the count', build.includes("writeFileSync('dist/data/unit-guard.json'"), true);
check('the edge carries the same category list', proto.includes('electronics|toys|clothing|stationery'), true);
check('the edge carries the same ceiling', proto.includes('per100 > 20000'), true);
check('the edge carries the same ratio', proto.includes('Number(up.value) > Number(o.price) * 1000'), true);
check('the edge no longer prints an unchecked unit price', /unit_price\.value \? `<div><dt>\$\{esc\(L\.unit\)\}/.test(proto), false);

console.log(`unit guard: ${pass} checks passed`);
