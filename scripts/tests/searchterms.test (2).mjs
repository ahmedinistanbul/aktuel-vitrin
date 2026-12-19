// Search terms that get their own page. Run: node scripts/tests/searchterms.test.mjs
import { topTerms, termSlug } from '../search-terms.mjs';

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) { pass++; return; }
  fail++;
  console.log(`FAIL ${name}\n  got  ${a}\n  want ${b}`);
};
const offer = (title, over) => ({ id: title, store: 'sok', title, brand: '', price: 10, ...over });

eq('turkish letters transliterate', termSlug('Şeker'), 'seker');
eq('dotted i', termSlug('Süt'), 'sut');
eq('spaces become dashes', termSlug('türk kahvesi'), 'turk-kahvesi');
eq('nothing left is empty', termSlug('  '), '');

// A word on two offers is a coincidence, not a search page.
const few = [offer('Süt 1 L'), offer('Süt 500 ml')];
eq('below the minimum: no term', topTerms(few, { minOffers: 12 }), []);

const many = [];
for (let i = 0; i < 14; i++) many.push(offer(`Pınar Süt ${i} L`));
for (let i = 0; i < 13; i++) many.push(offer(`Banvit Piliç ${i} kg`));
for (let i = 0; i < 3; i++) many.push(offer(`Nadir Ürün ${i} g`));
const terms = topTerms(many, { minOffers: 12 });
eq('the common words come back, ties in alphabetical order', terms.map((t) => t.term).slice(0, 3), ['pinar', 'sut', 'banvit']);
eq('a rare word is not a page', terms.some((t) => t.term === 'nadir'), false);
eq('unit words are not terms', terms.some((t) => ['kg', 'lt', 'ml', 'adet'].includes(t.term)), false);
eq('short words are not terms', terms.some((t) => t.term.length < 3), false);

// One offer that repeats a word five times still counts as one offer.
const repeated = [offer('Kahve Kahve Kahve Kahve Kahve 100 g')];
for (let i = 0; i < 11; i++) repeated.push(offer(`Kahve ${i} g`));
eq('counted per offer', topTerms(repeated, { minOffers: 12 })[0], { term: 'kahve', count: 12 });
eq('twelve offers is enough', topTerms(repeated, { minOffers: 12 }).length, 1);

const manyTerms = [];
for (let w = 0; w < 30; w++) for (let i = 0; i < 15; i++) manyTerms.push(offer(`Urun${'abcdefghijklmnopqrstuvwxyzabcd'[w]} ${i} g`));
eq('the limit holds', topTerms(manyTerms, { minOffers: 12, limit: 5 }).length, 5);

// Slugs have to be unique per term, or two pages land on one URL.
const slugSet = new Set(['Şeker', 'Seker', 'şeker '].map(termSlug));
eq('the same word in different shapes is one slug', slugSet.size, 1);

console.log(`searchterms: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
