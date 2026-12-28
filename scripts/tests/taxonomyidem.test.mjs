// A category rule that moves a row must not move it back on the next build.
//
// "Otacı Botanics+ Makyaj Temizleyici Misel Su 400 ml" was on the water shelf in one
// build, off it in the next two, and back again - because the row was not changing, the
// rule was: normalizeCategory('drinks', title) answered personal-care and
// normalizeCategory('personal-care', title) answered drinks. Every build re-reads the
// stored category, so the row changed aisle every build, and the water shelf with it.
//
// The cause was the folded title: foldTr upper-cases, maps İ to I and strips the marks,
// so the text is ASCII - and the keyword regexes were written with Turkish letters
// (SÜT, ÇAY, İÇECEK, MİSEL), so they never matched, the drink evidence was dead, and the
// aisle rescue fired on rows it should have left alone. 348 of the 26,860 rows on 28 Dec
// were flipping between two categories.
//
// This pins the property over the whole catalogue: one application is enough.
// Run: node scripts/tests/taxonomyidem.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeCategory } from '../../pipeline/taxonomy.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const cat = JSON.parse(readFileSync(new URL('../../data/offers.json', import.meta.url), 'utf8'));
const offers = cat.offers || cat;

const flips = [];
for (const o of offers) {
  const once = normalizeCategory(o.category, o.title, o.store);
  const twice = normalizeCategory(once, o.title, o.store);
  if (once !== twice) flips.push(`${o.store}: ${o.title} (${once} -> ${twice})`);
}
check(`every row of ${offers.length} keeps the category a second read gives it`, flips.slice(0, 5), []);

// The row that started this, read from both sides.
const MICEL = 'Otacı Botanics+ Makyaj Temizleyici Misel Su 400 ml';
check('a micellar water is personal care from the drinks aisle', normalizeCategory('drinks', MICEL, 'rossmann'), 'personal-care');
check('and stays personal care when it is read again', normalizeCategory('personal-care', MICEL, 'rossmann'), 'personal-care');
check('a juice stays a drink from the fruit aisle', normalizeCategory('fruits-vegetables', 'Sosi Limon Suyu 500 ml', 'kimmarket'), 'drinks');
check('and stays a drink when it is read again', normalizeCategory('drinks', 'Sosi Limon Suyu 500 ml', 'kimmarket'), 'drinks');
check('a Lego set stays a toy from the stationery aisle', normalizeCategory('stationery', 'Lego Technic Ağır İş Buldozeri 195 Parça', 'migros'), 'toys');
check('and stays a toy when it is read again', normalizeCategory('toys', 'Lego Technic Ağır İş Buldozeri 195 Parça', 'migros'), 'toys');

console.log(`taxonomyidem: ${pass} checks passed, ${offers.length} rows read twice`);
