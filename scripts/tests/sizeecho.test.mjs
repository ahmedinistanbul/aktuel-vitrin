// A phone titled "Samsung Galaxy S26 Ultra 5G 12/512 Gb" read "Samsung Galaxy S26 Ultra
// 5G ... (5 g)" on the live site: the chain's unit field said "5 g", the size parser
// already refused it as an echo of "5G", but size_text fell back to the unit field
// anyway, so the echo reached the title and the meta description. 40 rows.
// Run: node scripts/tests/sizeecho.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { parseSize } from '../../pipeline/size.mjs';
import { readSize, sizeText } from '../ingest/packsize.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

// The rule as both ingest files now apply it.
const sizeTextFor = (title, unit) => {
  const fromTitle = readSize(title, '');
  const bare = String(unit || '').trim().toLowerCase();
  const bareSize = !fromTitle && /^(kg|kilo)$/.test(bare) ? '1 kg' : !fromTitle && /^(lt|l|litre)$/.test(bare) ? '1 L' : '';
  const fromUnit = parseSize(title, unit);
  const unitIsEcho = !(fromUnit && (fromUnit.grams || fromUnit.litres || fromUnit.pieces));
  return fromTitle ? sizeText(fromTitle) : (bareSize || (unitIsEcho ? '' : unit || ''));
};

check('a 5G phone carries no size text', sizeTextFor('Samsung Galaxy S26 Ultra 5G 12/512 Gb Akıllı Telefon Gök Mavisi', '5 g'), '');
check('an 8GB card carries no size text', sizeTextFor('Ekran Kartı 8GB RTX 3050 8G OC', '8 g'), '');
check('a real weight in the unit field still shows', sizeTextFor('Süt', '1 L'), '1 L');
check('a title size still wins over the unit field', sizeTextFor('Makarna 500 g', '1 Adet'), '500 g');
check('a bare kg still reads as one kilo', sizeTextFor('Patates Taze Kg', 'kg'), '1 kg');

// Both ingest copies carry the rule, or the echo comes back the moment one runs alone.
for (const f of ['scripts/ingest/enrich.mjs', 'scripts/pipeline.mjs']) {
  const src = readFileSync(f, 'utf8');
  check(f + ' refuses the unit fallback when the unit echoes the title', /const unitIsEcho = !\(fromUnit && \(fromUnit\.grams \|\| fromUnit\.litres \|\| fromUnit\.pieces\)\);/.test(src), true);
  check(f + ' uses it in size_text', /bareSize \|\| \(unitIsEcho \? '' : o\.unit \|\| ''\)/.test(src), true);
}

console.log(`sizeecho: ${pass} checks passed`);
