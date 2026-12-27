// The shelf question pages: which products answer a question, and in what order.
//
// The defect this pins is the one the contract was written for: a shelf keyword on its
// own puts a chocolate egg at the head of "cheapest eggs" and Haribo at the head of
// "cheapest sugar". A word has to be a word, the aisle has to agree, and the cheapest
// row is the cheapest row.
import { foldTitle, matchesPage, matchesShelf, pickCheapest, shelfCounts, shelfLineFor, onShelf } from '../qapages.mjs';
import { PLAN_LINES } from '../../worker/basket.js';

let pass = 0, fail = 0;
const ok = (name, cond, got) => {
  if (cond) { pass++; return; }
  fail++;
  console.error('FAIL ' + name + '  got: ' + JSON.stringify(got));
};

// Folding: Turkish lower-casing, then the diacritics, so a list written without them works.
ok('İ folds to i', foldTitle('İçim Süt') === 'icim sut', foldTitle('İçim Süt'));
ok('ş folds to s', foldTitle('Şeker') === 'seker', foldTitle('Şeker'));
ok('ç folds to c', foldTitle('Çikolata') === 'cikolata', foldTitle('Çikolata'));
ok('ı folds to i', foldTitle('Irmak') === 'irmak', foldTitle('Irmak'));

const eggs = { slug: 'eggs', key: 'eggs', match: { must: ['yumurta'], not: ['cikolata', 'supriz', 'kutusu'] } };
const row = (id, title, price, category = 'dairy-breakfast') => ({ id, title, price, category, store: 's' });

ok('a real egg answers the eggs page', matchesPage(eggs, row('a', 'Türe Yumurta Kapaklı 6lı', 43.9)), true);
ok('a chocolate egg does not', !matchesPage(eggs, row('b', 'Sonic Joy Süpriz Yumurta 19.5 g', 19.95)), true);
ok('an egg holder does not', !matchesPage(eggs, row('c', 'Gondol Yumurta Kutusu 30lu', 99)), true);
ok('a word has to be a word: "sut" does not match "sutlu"', !matchesPage({ match: { must: ['sut'], not: [] } }, row('d', 'Gofret Sütlü Çikolatalı', 8)), true);

// The must list is alternatives, not a checklist: bread is ekmek OR pide OR simit.
const bread = { match: { must: ['ekmek', 'pide', 'simit'], not: ['kraker'] } };
ok('any must word is enough', matchesPage(bread, row('e', 'Kepekli Pide', 10)), true);
ok('a word from the not list takes it out', !matchesPage(bread, row('f', 'Susamlı Kraker Ekmek', 10)), true);

// Cheapest first, one row per id, and a row with no price is never "cheapest".
const picks = pickCheapest([row('a', 'Su 5 L', 30), row('b', 'Su 1 L', 6), row('c', 'Su 0,5 L', 0), row('b', 'Su 1 L', 6)], { match: { must: ['(^|\\s)su(\\s|$)'], not: [] } }, 10);
ok('the cheapest matching row comes first', picks[0].id === 'b', picks.map((p) => p.id));
ok('a row with no price is left out', !picks.some((p) => p.id === 'c'), picks.map((p) => p.id));
ok('a repeated id is listed once', picks.filter((p) => p.id === 'b').length === 1, picks.map((p) => p.id));
ok('the list is capped', pickCheapest([row('a', 'Su 1 L', 6), row('b', 'Su 2 L', 7)], { match: { must: ['su'], not: [] } }, 1).length === 1, 'cap');

// The shelf line the chat uses: the page and the basket name the same products.
const waterLine = shelfLineFor({ key: 'water' }, PLAN_LINES);
ok('the water page stands on the chat water shelf', waterLine && waterLine.key === 'water', waterLine && waterLine.key);
ok('the detergent page stands on the cleaning shelf', (shelfLineFor({ key: 'detergent' }, PLAN_LINES) || {}).key === 'clean', (shelfLineFor({ key: 'detergent' }, PLAN_LINES) || {}).key);
ok('a key with no shelf line returns null', shelfLineFor({ key: 'nonsense' }, PLAN_LINES) === null, shelfLineFor({ key: 'nonsense' }, PLAN_LINES));
ok('the shelf line names the aisle the page draws from', waterLine.cats.includes('drinks'), waterLine.cats);
// The page takes the aisle and the contract's words, not the basket's household sizes: a
// 0,5 L bottle is a real answer to "cheapest water" and a basket for four people would
// pass over it. That difference is deliberate, and this is where it is written down.
const waterPage = { key: 'water', match: { must: ['(^|\\s)su(\\s|$)'], not: ['maden', 'aromali'] } };
ok('a half-litre bottle answers the water page', matchesPage(waterPage, row('h', 'Abant Su 0,5 Lt', 6.75, 'drinks')), true);
ok('the basket shelf would pass over that same bottle', !onShelf(waterLine, row('h', 'Abant Su 0,5 Lt', 6.75, 'drinks')), true);
ok('the count agrees with what the page lists', shelfCounts([row('h', 'Abant Su 0,5 Lt', 6.75, 'drinks'), row('i', 'Maden Suyu', 8, 'drinks')], waterPage, null).matching === 1, shelfCounts([row('h', 'Abant Su 0,5 Lt', 6.75, 'drinks'), row('i', 'Maden Suyu', 8, 'drinks')], waterPage, null));

// The rule the pages use: the pool is the shelf, and inside the shelf the contract's
// regexes decide. Measured against the live shelf index and the live catalogue, the ten
// pages reproduce the chat agent's counts exactly (water 57, milk 102, eggs 33, bread 49,
// cooking-oil 33, sugar 20, rice 60, pasta 153, chicken 14, detergent 64).
const shelfEggs = { match: { must: ['yumurta'], not: ['cikolata', 'supriz', 'kutusu'] } };
ok('inside a shelf, a real egg answers', matchesShelf(shelfEggs, row('a', 'Türe Yumurta Kapaklı 6lı', 43.9)), true);
ok('inside a shelf, a chocolate egg does not', !matchesShelf(shelfEggs, row('b', 'Sonic Joy Süpriz Yumurta', 19.95)), true);
ok('inside a shelf, a holder does not', !matchesShelf(shelfEggs, row('c', 'Gondol Yumurta Kutusu', 99)), true);
ok('a must list with no patterns takes the whole shelf', matchesShelf({ match: { must: [], not: [] } }, row('d', 'anything', 1)), true);
ok('the water pattern keeps its own boundaries', !matchesShelf({ match: { must: ['(^|\\s)su(\\s|$)'], not: [] } }, row('e', 'Susamli Simit', 5)), true);

if (fail) { console.error(`qa pages: ${fail} failed, ${pass} passed`); process.exit(1); }
console.log(`qa pages: ${pass} checks passed`);
