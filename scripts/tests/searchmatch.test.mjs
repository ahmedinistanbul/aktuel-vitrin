// The two-word answer. A visitor typing two words used to be answered from the twelve
// rows each word file carries, so "bebek bezi" said the catalogue had nothing while it
// held thirty-seven offers carrying both words. These are the rules that decide which
// of the three answers a query gets, and the ten pinned queries they were measured on.
// Run: node scripts/tests/searchmatch.test.mjs
import { readFileSync } from 'node:fs';
import MATCH from '../searchmatch-shim.mjs';

let pass = 0;
const fail = [];
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};
const rows = (...ids) => ids.map((id) => [id, id, 10, 'bim', '', '']);
const idsOf = (r) => r.rows.map((x) => x[0]);

// One word behaves as it always did.
check('one word with rows answers on it', MATCH.decide(['süt'], { süt: { top: rows('a', 'b'), all: null } }, {}).kind, 'all');
check('one word with no rows answers nothing', MATCH.decide(['zzz'], { zzz: { top: [], all: null } }, {}).kind, 'none');

// Two words that share a row in their first twelve: answered, no extra fetch.
const both = MATCH.decide(['bebek', 'bezi'], {
  bebek: { top: rows('a', 'b', 'c'), all: rows('a', 'b', 'c') },
  bezi: { top: rows('b', 'c', 'd'), all: rows('b', 'c', 'd') },
}, {});
check('two words sharing a row answer together', both.kind, 'all');
check('two words sharing a row return the shared row', idsOf(both), ['b', 'c']);
check('two words sharing a row need no more fetch', both.needsFull, false);

// The bug: nothing shared in the first twelve, but the rest of the shelf shares plenty.
const deep = MATCH.decide(['bebek', 'bezi'], {
  bebek: { top: rows('a', 'b'), all: null },
  bezi: { top: rows('c', 'd'), all: null },
}, {});
check('nothing in the first twelve asks for the rest of the shelves', deep.needsFull, true);
check('nothing in the first twelve is not yet a no', deep.kind, 'all');

const afterFetch = MATCH.decide(['bebek', 'bezi'], {
  bebek: { top: rows('a', 'b'), all: rows('a', 'b', 'e', 'f') },
  bezi: { top: rows('c', 'd'), all: rows('c', 'd', 'e', 'f') },
}, {});
check('the rest of the shelves answers the query', afterFetch.kind, 'all');
check('the rest of the shelves returns every shared row', idsOf(afterFetch), ['e', 'f']);

// The honest nothing: both words exist, no offer carries both.
const none = MATCH.decide(['çay', 'şekeri'], {
  'çay': { top: rows('a'), all: rows('a', 'b') },
  'şekeri': { top: rows('c'), all: rows('c', 'd') },
}, { 'çay': 209, 'şekeri': 13 });
check('two words with no shared offer answer on the most specific one', none.kind, 'one');
check('the most specific word is the one with the fewest offers', none.word, 'şekeri');
check('the answer carries that word’s rows', idsOf(none), ['c', 'd']);

// A word the index does not have at all: the other word answers and says so.
const missing = MATCH.decide(['süt', 'fiyatı'], {
  'süt': { top: rows('a'), all: rows('a', 'b') },
  'fiyatı': { top: [], all: [] },
}, { 'süt': 136, 'fiyatı': 0 });
check('a word missing from the index still answers', missing.kind, 'one');
check('it answers on the word that exists', missing.word, 'süt');

// Nothing anywhere: no invented answer.
check('no word with rows answers nothing', MATCH.decide(['zzz', 'qqq'], { zzz: { top: [], all: [] }, qqq: { top: [], all: [] } }, {}).kind, 'none');

// The pinned queries, against the catalogue in the repo. The shelves are built the way
// the build builds them: the title's words, three letters and up, cheapest first.
const FOLD = (v) => String(v == null ? '' : v).toLowerCase()
  .replace(/ı/g, 'i').replace(/İ/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
  .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/â/g, 'a')
  .normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '')
  .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627').replace(/\u0629/g, '\u0647').replace(/\u0649/g, '\u064a')
  .replace(/[^a-z0-9\u0600-\u06FF\u0400-\u04FF]+/g, ' ').trim();

const data = JSON.parse(readFileSync(new URL('../../data/offers.json', import.meta.url)));
const index = new Map();
for (const o of data.offers || []) {
  const words = new Set(FOLD([o.title, o.brand, o.category].filter(Boolean).join(' ')).split(' ').filter((w) => w.length >= 3));
  for (const w of words) {
    if (!index.has(w)) index.set(w, { n: 0, top: [] });
    const e = index.get(w);
    e.n++;
    e.top.push([o.id, o.title, o.price, o.store, o.unit || '', '']);
  }
}
for (const e of index.values()) e.top.sort((a, b) => a[2] - b[2]);
const shelfOf = (w) => (index.has(w)
  ? { top: index.get(w).top.slice(0, 12), all: index.get(w).top.slice(0, 200) }
  : { top: [], all: [] });
const counts = {};
for (const w of index.keys()) counts[w] = index.get(w).n;

const fixture = JSON.parse(readFileSync(new URL('./fixtures/search-queries.json', import.meta.url)));
for (const c of fixture.two_word.concat(fixture.single_word || [])) {
  const words = FOLD(c.q).split(' ').filter(Boolean);
  const shelves = {};
  for (const w of words) shelves[w] = shelfOf(w);
  const got = MATCH.decide(words, shelves, counts);
  if (c.expect === 'nothing') {
    check(`pinned "${c.q}" answers nothing`, got.kind, 'none');
  } else if (c.expect === 'fallback') {
    check(`pinned "${c.q}" answers on one word`, got.kind, 'one');
  } else {
    check(`pinned "${c.q}" answers with every word`, got.kind, 'all');
    check(`pinned "${c.q}" has at least ${c.min} rows`, got.rows.length >= c.min, true);
  }
}

if (fail.length) {
  console.log(`searchmatch: ${pass} passed, ${fail.length} FAILED`);
  for (const f of fail) console.log('  ' + f);
  process.exit(1);
}
console.log(`searchmatch: ${pass} checks passed`);
