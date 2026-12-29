// A phone titled "Samsung Galaxy S26 Ultra 5G 12/512 Gb" read "Samsung Galaxy S26 Ultra
// 5G ... (5 g)" on the live site: the chain's unit field said "5 g", the size parser
// already refused it as an echo of "5G", but size_text fell back to the unit field
// anyway, so the echo reached the title and the meta description.
//
// Two bugs came out of the first fix, and this test exists for both:
//   1. enrich.mjs called parseSize without importing it, so every pipeline run died
//      with "ReferenceError: parseSize is not defined" while the source-reading test
//      passed. The pass is now run for real over real titles.
//   2. "the parser cannot read this unit" was treated as "this unit is an echo", which
//      stripped the size from 343 rows that had an honest one ("3.6 GRAMS",
//      "2 PIECE(S)"). The rule is now the parser's own echo predicate.
// Run: node scripts/tests/sizeecho.test.mjs
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { enrichOffers } from '../ingest/enrich.mjs';
import { echoesTitle, parseSize } from '../../pipeline/size.mjs';
import { unitEchoesTitle } from '../../functions/_proto.js';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const offers = [
  { id: 'phone', title: 'Samsung Galaxy S26 Ultra 5G 12/512 Gb Akıllı Telefon Gök Mavisi', unit: '5 g', price: 64999 },
  { id: 'card', title: 'Ekran Kartı 8GB RTX 3050 8G OC', unit: '8 g', price: 8999 },
  { id: 'milk', title: 'Süt', unit: '1 L', price: 30 },
  { id: 'pasta', title: 'Makarna 500 g', unit: '1 Adet', price: 12 },
  { id: 'meat', title: 'Dana Kuşbaşı kg.', unit: 'kg', price: 675 },
  { id: 'choc', title: 'Çikolata 80 g', unit: '80 g', price: 25 },
  { id: 'serum', title: 'Anew Canlandırıcı Serum Ruj', unit: '3.6 GRAMS', price: 340 },
  { id: 'set', title: 'Kiss & Glow Dudak Bakım Yağı Hediye Seti', unit: '2 PIECE(S)', price: 210 },
];
enrichOffers(offers);
const by = Object.fromEntries(offers.map((o) => [o.id, o]));

check('a 5G phone carries no size text', by.phone.size_text, '');
check('a 5G phone gets no invented size', by.phone.size, undefined);
check('an 8GB card carries no size text', by.card.size_text, '');
check('a real weight in the unit field still shows', by.milk.size_text, '1 L');
check('a real weight still gets its unit price', by.milk.unit_price, { value: 30, unit: 'L' });
check('a title size still wins over the unit field', by.pasta.size_text, '500 g');
check('a title size still gets its unit price', by.pasta.unit_price, { value: 24, unit: 'kg' });
check('a bare kg still reads as one kilo', by.meat.size_text, '1 kg');
check('an honest unit is untouched', by.choc.size_text, '80 g');
check('a unit the parser cannot read is not an echo', by.serum.size_text, '3.6 GRAMS');
check('a piece count is not an echo', by.set.size_text, '2 PIECE(S)');

for (const f of ['scripts/ingest/enrich.mjs', 'scripts/pipeline.mjs']) {
  const src = readFileSync(f, 'utf8');
  check(f + ' asks the parser whether the unit is an echo', /const unitIsEcho = echoesTitle\(unitSize && unitSize\.grams, o\.title\);/.test(src), true);
  check(f + ' reads the unit field on its own', /const unitSize = parseSize\('', o\.unit\);/.test(src), true);
  check(f + ' uses it in size_text', /bareSize \|\| \(unitIsEcho \? '' : o\.unit \|\| ''\)/.test(src), true);
  check(f + ' imports the names it calls', /import \{[^}]*\bparseSize\b[^}]*\bechoesTitle\b[^}]*\} from '[^']*pipeline\/size\.mjs'/.test(src), true);
}

const cat = 'data/offers.json';
if (existsSync(cat)) {
  const offs = (JSON.parse(readFileSync(cat, 'utf8')).offers) || [];
  const before = offs.map((o) => String(o.size_text || ''));
  const units = offs.map((o) => String(o.unit || ''));
  enrichOffers(offs, { reviewedBrands: (JSON.parse(readFileSync('data/brands.json', 'utf8')).brands) || [] });
  const lost = offs.filter((o, i) => before[i] && !String(o.size_text || '') && !echoesTitle((parseSize('', units[i]) || {}).grams, o.title));
  check('no row loses an honest size text', lost.length, 0);
  check('the row that started this carries no size text', (offs.find((o) => o.id === 'vatan-156552') || {}).size_text, '');
}

// The edge renderer keeps its own copy of the rule, because its bundle carries only
// functions/ and cannot import pipeline/size.mjs. Two copies of one rule drift, so the
// cases are run through both and must agree. This is the copy that was wrong on 29 Dec:
// the data said size_text "" and the page still printed "(5 g)" from the unit field.
const CASES = [
  ['5 g', 'Samsung Galaxy S26 Ultra 5G 12/512 Gb Akıllı Telefon Gök Mavisi', true],
  ['8 g', 'Ekran Kartı 8GB RTX 3050 8G OC', true],
  ['3 g', 'Franke Neptune 3G TC XS C Gri Ocak', true],
  ['4 g', 'O-Kam OK-332 Premium 4G 12MP Kamera', true],
  ['80 g', 'Çikolata 80 g', false],
  ['500 g', 'Makarna 500 g', false],
  ['1 L', 'Süt', false],
  ['3.6 GRAMS', 'Anew Canlandırıcı Serum Ruj', false],
  ['2 PIECE(S)', 'Kiss & Glow Dudak Bakım Yağı Hediye Seti', false],
  ['kg', 'Dana Kuşbaşı kg.', false],
];
for (const [unit, title, want] of CASES) {
  check(`both copies agree on "${unit}" / ${title.slice(0, 28)}`, [unitEchoesTitle(unit, title), echoesTitle((parseSize('', unit) || {}).grams, title)], [want, want]);
}

console.log(`sizeecho: ${pass} checks passed`);
