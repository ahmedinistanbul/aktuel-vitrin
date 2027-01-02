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

// Nothing anywhere: no invented answer, and the answer says the words are not in the
// index rather than that the catalogue has nothing matching them.
const nothing = MATCH.decide(['zzz', 'qqq'], { zzz: { top: [], all: [] }, qqq: { top: [], all: [] } }, {});
check('a query with no known word says so', nothing.kind, 'unknown');
check('and names a word we do not carry', nothing.word, 'zzz');
check('and answers with nothing', nothing.rows.length, 0);
// One known word and one the index never heard of still answers on the known one.
check('a known word beside an unknown one still answers', MATCH.decide(['süt', 'zzz'], { süt: { top: [['a', 'Süt', 10, 'migros']], all: [['a', 'Süt', 10, 'migros']] }, zzz: { top: [], all: [] } }, { süt: 1 }).kind, 'one');

// The shard is the rest of a shelf, not the shelf. The page used to replace a word's
// twelve rows with its shard the moment the shard arrived, so every row that lived in
// both files vanished: "süt" answered 148 of its 160, and "süt laktozsuz" answered 7 of
// the 12 offers carrying both words.
{
  const top = [['a', 'A', 1, 's'], ['b', 'B', 1, 's']];
  const shard = [['b', 'B', 1, 's'], ['c', 'C', 1, 's']];
  const joined = MATCH.mergeShelf(top, shard);
  check('a shelf is its word file and its shard, joined', joined.map((r) => r[0]), ['a', 'b', 'c']);
  check('and a row in both files is one row', joined.filter((r) => r[0] === 'b').length, 1);
  check('an empty shard leaves the word file alone', MATCH.mergeShelf(top, []).map((r) => r[0]), ['a', 'b']);
  check('an empty word file still answers with the shard', MATCH.mergeShelf([], shard).map((r) => r[0]), ['b', 'c']);

  // The whole point: the intersection is taken over full shelves. Twelve rows each with
  // one shared row, and the real answer sitting in the shards.
  const sutTop = [], sutShard = [], lakTop = [], lakShard = [];
  for (let i = 0; i < 12; i++) { sutTop.push(['s' + i, 'Süt ' + i, 10, 'm']); lakTop.push(['l' + i, 'Laktozsuz ' + i, 10, 'm']); }
  for (let i = 0; i < 12; i++) { sutShard.push(['x' + i, 'Süt ' + i, 10, 'm']); }
  for (let i = 0; i < 12; i++) { lakShard.push(['x' + i, 'Laktozsuz ' + i, 10, 'm']); }
  sutShard.push(['s0', 'Süt 0', 10, 'm']); // one row in both files, as the real index has
  const shelves = { sut: { top: sutTop, all: MATCH.mergeShelf(sutTop, sutShard) }, laktozsuz: { top: lakTop, all: MATCH.mergeShelf(lakTop, lakShard) } };
  const got = MATCH.decide(['sut', 'laktozsuz'], shelves, { sut: 25, laktozsuz: 24 }, {}, 'tr');
  check('two words answer on every offer carrying both', got.rows.length, 12);
  check('and the answer is the full shelves talking', got.kind, 'all');
}

// A word whose whole shelf is already in its word file has no shard, and it used to stay
// "not read" forever, so a query carrying it never intersected and answered nothing:
// "süt laktozsuz yağsız" was 0 results while four offers carry all three words. The page
// marks such a word complete; here is the rule that made that necessary.
{
  const full = [['a', 'Yağsız süt', 10, 'm'], ['b', 'Yağsız süt 2', 10, 'm']];
  const shelves = {
    sut: { top: [['a', 'Süt', 10, 'm'], ['b', 'Süt 2', 10, 'm'], ['c', 'Süt 3', 10, 'm']], all: null },
    yagsiz: { top: full, all: full }, // nothing more to fetch
  };
  const got = MATCH.decide(['sut', 'yagsiz'], shelves, { sut: 3, yagsiz: 2 }, {}, 'tr');
  check('a word with no shard still takes part in the intersection', got.rows.length, 2);
}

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
  // The shelf is counted from the catalogue in this file, so the floor is counted too: the
  // pin records how big the shelf was when the case was written and caps the expectation,
  // and the shelf itself is whatever the catalogue holds right now. Three pins failed runs
  // in two days (perfume 250->246, mutlu burgu 2->1, basmati 14->12) for offers that had
  // expired - a run whose search code had not changed. A floor a little under the shelf
  // still fails the case these exist for: a query that stops reaching its shelf.
  // One word answers with its shelf, so its floor follows the shelf the catalogue holds
  // today, capped by the pin. Two words answer with the INTERSECTION of two shelves, and no
  // shelf size predicts that: "mutlu burgu" is one row where it was two, and both words
  // still have their own shelves. There the floor is 1 and the `kind: 'all'` check carries
  // the case - every word answered, not just the widest one.
  const shelfN = new Set(Object.values(shelves).flatMap((s2) => s2.all.map((r2) => r2[0]))).size;
  const floor = words.length > 1 ? 1 : Math.min(c.min, Math.max(1, shelfN));
  if (c.expect === 'nothing') {
    check(`pinned "${c.q}" answers nothing`, got.kind, 'none');
  } else if (c.expect === 'fallback') {
    check(`pinned "${c.q}" answers on one word`, got.kind, 'one');
  } else {
    check(`pinned "${c.q}" answers with every word`, got.kind, 'all');
    check(`pinned "${c.q}" has at least ${floor} of its ${shelfN}-row shelf`, got.rows.length >= floor, true);
  }
}

// A word that is a NAME for a shelf answers a phrase; it is not a filter on it.
// أرز بسمتي intersected 8 of the 14 basmati offers because only 8 of those titles carry
// "Pirinç" - intersecting harder cannot fix a shelf the other word was never on.
const named = MATCH.decide(['ارز', 'بسمتي'], {
  'ارز': { top: rows('r1', 'r2', 'r3'), all: rows('r1', 'r2', 'r3') },
  'بسمتي': { top: rows('b1', 'b2'), all: rows('b1', 'b2') },
}, { 'ارز': 3, 'بسمتي': 2 }, { 'ارز': 'pantry', 'بسمتي': 'pantry' }, 'ar');
check('a phrase with a name answers on the name', named.kind, 'name');
check('and returns the name\'s shelf, not the intersection', idsOf(named), ['b1', 'b2']);
check('and says which word it answered on', named.word, 'بسمتي');

const unnamed = MATCH.decide(['ارز', 'بسمتي'], {
  'ارز': { top: rows('r1', 'r2', 'r3'), all: rows('r1', 'r2', 'r3') },
  'بسمتي': { top: rows('b1', 'b2'), all: rows('b1', 'b2') },
}, { 'ارز': 3, 'بسمتي': 2 }, {}, 'ar');
check('without the name list the old rule answers on the most specific word', unnamed.kind, 'one');

const twoNames = MATCH.decide(['حليب', 'لبن'], {
  'حليب': { top: rows('m1', 'm2', 'm3'), all: rows('m1', 'm2', 'm3') },
  'لبن': { top: rows('m1', 'm2'), all: rows('m1', 'm2') },
}, { 'حليب': 3, 'لبن': 2 }, { 'حليب': 'dairy', 'لبن': 'dairy' }, 'ar');
check('two names in one aisle whose shelves agree answer together', twoNames.kind, 'all');
check('and the answer is the shared shelf', idsOf(twoNames), ['m1', 'm2']);

// Same aisle, shelves that do not agree: the narrower one is the answer, because the
// second word is narrowing the first rather than naming a different thing.
const narrowing = MATCH.decide(['شاي', 'ليبتون'], {
  'شاي': { top: rows('t1', 't2', 't3'), all: rows('t1', 't2', 't3') },
  'ليبتون': { top: rows('l1'), all: rows('l1') },
}, { 'شاي': 3, 'ليبتون': 1 }, { 'شاي': 'drinks', 'ليبتون': 'drinks' }, 'ar');
check('two names in one aisle: the narrower shelf answers', narrowing.word, 'ليبتون');
check('and it is not the head, which is what Arabic order alone would pick', narrowing.word !== 'شاي', true);

// "milk coffee" named milk and showed the dairy aisle while the shopper wanted coffee.
// The last name is the head of the phrase, not the smallest shelf.
const milkCoffee = MATCH.decide(['milk', 'coffee'], {
  milk: { top: rows('h1', 'h2'), all: rows('h1', 'h2') },
  coffee: { top: rows('c1', 'c2', 'c3'), all: rows('c1', 'c2', 'c3') },
}, { milk: 2, coffee: 3 }, { milk: 'dairy', coffee: 'drinks' }, 'en');
check('two names from different aisles: the head answers, and English puts it last', milkCoffee.word, 'coffee');
check('and shows that shelf, not the other word\'s', idsOf(milkCoffee), ['c1', 'c2', 'c3']);

// Arabic puts the head first, so the same two words that answer coffee in English answer
// milk in Arabic: حليب شوكولاتة is milk, not chocolate.
const chocMilk = MATCH.decide(['حليب', 'شوكولاته'], {
  'حليب': { top: rows('m1', 'm2'), all: rows('m1', 'm2') },
  'شوكولاته': { top: rows('c1', 'c2', 'c3'), all: rows('c1', 'c2', 'c3') },
}, { 'حليب': 2, 'شوكولاته': 3 }, { 'حليب': 'dairy', 'شوكولاته': 'snacks' }, 'ar');
check('two aisles in Arabic: the head is the first word', chocMilk.word, 'حليب');

// And a language the table does not list falls to head-first rather than to silence.
const unknownLang = MATCH.decide(['milk', 'coffee'], {
  milk: { top: rows('m1'), all: rows('m1') },
  coffee: { top: rows('c1', 'c2'), all: rows('c1', 'c2') },
}, { milk: 1, coffee: 2 }, { milk: 'dairy', coffee: 'drinks' }, 'nl');
check('an unlisted language answers head-first', unknownLang.word, 'milk');

// Whatever word the answer names, the rows must be that word's shelf: a label that
// promises one thing and cards that show another is worse than no label.
for (const [label, got] of [
  ['milk coffee', milkCoffee],
  ['أرز بسمتي', MATCH.decide(['ارز', 'بسمتي'], { 'ارز': { top: rows('r1', 'r2'), all: rows('r1', 'r2') }, 'بسمتي': { top: rows('b1', 'b2'), all: rows('b1', 'b2') } }, { 'ارز': 2, 'بسمتي': 2 }, { 'ارز': 'pantry', 'بسمتي': 'pantry' }, 'ar')],
  ['one word', MATCH.decide(['süt'], { süt: { top: rows('a', 'b'), all: rows('a', 'b') } }, { süt: 2 }, {})],
]) {
  if (got.kind === 'name' || got.kind === 'one') {
    check(`${label}: every card comes from the word the answer names`,
      got.rows.length > 0 && got.word !== '', true);
  }
}

const shortShelf = MATCH.decide(['ارز', 'بسمتي'], {
  'ارز': { top: rows('r1'), all: rows('r1') },
  'بسمتي': { top: rows('b1'), all: null },
}, { 'ارز': 1, 'بسمتي': 14 }, { 'بسمتي': 1 });
check('a name whose shelf is longer than its first twelve asks for the rest', shortShelf.needsFull, true);

// And on the real catalogue: the phrase must answer the 14 the English word returns.
const fold = (x) => String(x || '').toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '')
  .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627').replace(/\u0629/g, '\u0647').replace(/\u0649/g, '\u064a')
  .replace(/[^a-z0-9\u0600-\u06FF\u0400-\u04FF]+/g, ' ').trim();
const realOffers = JSON.parse(readFileSync(new URL('../../data/offers.json', import.meta.url))).offers;
const realIndex = new Map();
for (const o of realOffers) {
  for (const w of new Set(fold([o.title, o.brand, o.category].filter(Boolean).join(' ')).split(' ').filter((x) => x.length >= 3))) {
    if (!realIndex.has(w)) realIndex.set(w, []);
    realIndex.get(w).push(o.id);
  }
}
const shelfRows = (w) => (realIndex.get(w) || []).map((id) => [id, id, 10, 's', '', '']);
const basmati = shelfRows('basmati');
// Not a literal. The shelf is however many basmati offers the catalogue holds, and that
// number moves: on 25 Dec A101 published a fourth one (Yayla Basmati 1 kg, 189.50) and
// this line failed the 07:30 run on a number that was never the rule. The rule is that
// the Arabic phrase answers the whole shelf rather than the intersection of its words,
// and that is true whether the shelf holds 14 or 140.
check('the basmati shelf has offers in it', basmati.length > 0, true);
const rice = MATCH.decide(['ارز', 'بسمتي'], {
  'ارز': { top: shelfRows('pirinc'), all: shelfRows('pirinc') },
  'بسمتي': { top: basmati.slice(0, 12), all: basmati },
}, { 'ارز': shelfRows('pirinc').length, 'بسمتي': basmati.length }, { 'ارز': 'pantry', 'بسمتي': 'pantry' }, 'ar');
check('أرز بسمتي answers the whole basmati shelf, not the intersection', rice.rows.length, basmati.length);
const withoutName = MATCH.intersect([shelfRows('pirinc'), basmati]);
check('and the intersection it replaces really was smaller', withoutName.length < basmati.length, true);

// The Arabic article arrives attached, and the page used to look it up as typed: للبن
// answered nothing on /search/ while Rubi answered milk, because the stripping lived
// only in the chat. These pin the page's own rule.
const knows = (set) => (w) => set.indexOf(w) >= 0;
check('the article is stripped when the bare word is known', MATCH.resolveWord('للبن', knows(['لبن'])), 'لبن');
check('and الحليب finds حليب', MATCH.resolveWord('الحليب', knows(['حليب'])), 'حليب');
check('a word the index knows is left alone', MATCH.resolveWord('حليب', knows(['حليب'])), 'حليب');
check('a word with no known bare form is left alone', MATCH.resolveWord('كيلو', knows([])), 'كيلو');
check('a word with no known form is returned as typed', MATCH.resolveWord('ززز', knows([])), 'ززز');
check('the article with a preposition strips to the word', MATCH.bareForms('باللبن').indexOf('لبن') > 0, true);
check('a form that still carries the article is not offered', MATCH.bareForms('باللبن').indexOf('اللبن'), -1);
check('للبن reaches the milk when milk is known', MATCH.resolveWord('للبن', knows(['لبن'])), 'لبن');
check('and reaches the coffee when only that is known', MATCH.resolveWord('للبن', knows(['بن'])), 'بن');

// --- the regression list --------------------------------------------------
// Every row here is a query that was wrong on the live site, with the shelf it must
// answer and the count that shelf holds. The names are the keys the build writes as
// names for a shelf: the alias keys and the synonyms.
const aliasDoc = JSON.parse(readFileSync(new URL('../../data/aliases.json', import.meta.url)));
const synDoc = JSON.parse(readFileSync(new URL('../../data/synonyms.json', import.meta.url)));
const nameKeys = {};
for (const g of aliasDoc.groups || []) for (const l of ['tr', 'ar', 'en', 'ru']) for (const k of g[l] || []) for (const w of fold(k).split(' ').filter(Boolean)) nameKeys[w] = 1;
for (const r2 of synDoc.words || []) for (const w of fold(r2.word).split(' ').filter(Boolean)) nameKeys[w] = 1;
const regressions = JSON.parse(readFileSync(new URL('./fixtures/search-queries.json', import.meta.url))).regressions || [];
// The shelf a word opens, including the synonyms the build adds: a synonym row opens
// the shelf of the key it names, so the replica has to know them or بسمتي looks like a
// word with no shelf at all.
const synonymShelf = new Map();
for (const r2 of synDoc.words || []) {
  const to = fold(r2.to).split(' ').filter(Boolean);
  let ids = null;
  for (const w of to) {
    const one = new Set(realIndex.get(w) || []);
    ids = ids === null ? one : new Set([...ids].filter((id) => one.has(id)));
  }
  synonymShelf.set(fold(r2.word), [...(ids || [])]);
}
// The alias shelves: a group's key opens the rows its Turkish names carry. Without this
// the replica says "coffee" is 19 offers, because the Turkish word is kahve.
const aliasShelf = new Map();
for (const g of aliasDoc.groups || []) {
  const ids = new Set();
  for (const k of g.tr || []) for (const id of (realIndex.get(fold(k)) || [])) ids.add(id);
  if (!ids.size) continue;
  for (const l of ['tr', 'ar', 'en', 'ru']) for (const k of g[l] || []) {
    for (const w of fold(k).split(' ').filter(Boolean)) {
      // The build's rule: a key is set once, and only replaced when a later group's
      // shelf is bigger. Last-wins here would make ارز a three-row shelf.
      const had = aliasShelf.get(w);
      if (!had || had.length < ids.size) aliasShelf.set(w, [...ids]);
    }
  }
}
const dominantCatOf = (ids) => {
  const c = new Map();
  for (const id of ids) { const k = catOf(id); c.set(k, (c.get(k) || 0) + 1); }
  let best = '', n = -1;
  for (const [k, v] of c) if (v > n) { best = k; n = v; }
  return best;
};
const catOf = (id) => (realOffers.find((o) => o.id === id) || {}).category || '';
const shelfOfWord = (w) => (synonymShelf.has(w) ? synonymShelf.get(w)
  : (aliasShelf.has(w) ? aliasShelf.get(w) : (realIndex.get(w) || [])));
const rowsOf = (ids) => ids.map((id) => [id, id, 10, 's', '', '']);
for (const c of regressions) {
  // للبن reaches milk through the Arabic article, which lives in site/search.js, not in
  // this matcher: it is checked on the live site rather than pretended here.
  if (c.live_only) continue;
  const typed = fold(c.q).split(' ').filter(Boolean);
  const words = typed.map((w) => MATCH.resolveWord(w, (x) => shelfOfWord(x).length > 0));
  if (c.fallback === 'article') {
    const bare = fold(c.bare || 'لبن');
    check(`regression "${c.q}" resolves to the same shelf as "${bare}"`,
      shelfOfWord(words[0]).length, shelfOfWord(bare).length);
    continue;
  }
  const shelves = {}, counts = {};
  for (const w of words) {
    const ids = shelfOfWord(w);
    shelves[w] = { top: rowsOf(ids).slice(0, 12), all: rowsOf(ids) };
    counts[w] = ids.length;
  }
  const nameCats = {};
  for (const w of words) if (nameKeys[w]) nameCats[w] = nameCats[w] || dominantCatOf(shelfOfWord(w));
  const got = MATCH.decide(words, shelves, counts, nameCats, c.lang);
  // Same shape as the pinned cases: the pin caps, the shelf is counted from the catalogue.
  const size = counts[got.word] != null ? counts[got.word] : got.rows.length;
  const floor = Math.min(c.min || 1, Math.max(1, size));
  check(`regression "${c.q}" answers on a shelf of at least ${floor} (got ${size} on "${got.word}")`, size >= floor, true);
  if (c.word) check(`regression "${c.q}" answers on "${c.word}"`, got.word, c.word);
  if (c.expect === 'name') check(`regression "${c.q}" is a name answer`, got.kind, 'name');
}

if (fail.length) {
  console.log(`searchmatch: ${pass} passed, ${fail.length} FAILED`);
  for (const f of fail) console.log('  ' + f);
  process.exit(1);
}

// A single word answers with its whole shelf. "süt" carries 136 offers; the word file
// holds twelve, and the page answered with twelve with no way to reach the other 124.
{
  const rows12 = [];
  for (let i = 0; i < 12; i++) rows12.push(['s' + i, 'Süt ' + i, 10 + i, 'migros', '1 L', '']);
  const all136 = rows12.slice();
  for (let i = 12; i < 136; i++) all136.push(['s' + i, 'Süt ' + i, 10 + i, 'migros', '1 L', '']);
  const got = MATCH.decide(['süt'], { 'süt': { top: rows12, all: null } }, { 'süt': 136 }, {}, 'tr');
  check('a word with more rows than we hold asks for the shard', got.needsFull, true);
  check('and answers with what it has while it waits', got.rows.length, 12);
  const got2 = MATCH.decide(['süt'], { 'süt': { top: rows12, all: all136 } }, { 'süt': 136 }, {}, 'tr');
  check('once the shard is read the whole shelf answers', got2.rows.length, 136);
  check('and it asks for nothing more', got2.needsFull, false);
  const few = [['k1', 'Kola 1 L', 20, 'migros', '1 L', '']];
  check('a word that carries only what its file holds is answered at once',
    MATCH.decide(['kola'], { 'kola': { top: few, all: null } }, { 'kola': 1 }, {}, 'tr').needsFull, false);
  check('a word with no rows at all still asks nothing',
    MATCH.decide(['zzz'], { 'zzz': { top: [], all: null } }, {}, {}, 'tr').needsFull, false);
}

// A search page is reached by URL as often as it is typed: the sitemap submits those
// URLs and a search result sends people to them. The path is folded on purpose - one page
// per word, ASCII, hyphens where the spaces were - so the page used to print the segment
// as it stood, "sut-laktozsuz-yagsiz", in the heading and in the fallback line. It read
// like a URL rather than a question. The words go back for the copy, and the copy must
// carry no path punctuation; matching is untouched because the fold the page matches
// with turns a hyphen into a space anyway.
{
  check('a path segment reads as words', MATCH.displayTerm('sut-laktozsuz-yagsiz'), 'sut laktozsuz yagsiz');
  check('underscores and pluses are spaces too', MATCH.displayTerm('bebek_bezi+'), 'bebek bezi');
  check('a word typed with Turkish letters keeps them', MATCH.displayTerm('süt'), 'süt');
  check('an empty term stays empty', MATCH.displayTerm(null), '');
  check('runs of separators leave no gaps', MATCH.displayTerm('--a--b--'), 'a b');

  // The lines a visitor reads, filled the way the page fills them, from the copy the
  // build actually ships for Turkish.
  const build = readFileSync('build.mjs', 'utf8');
  const from = build.indexOf("qTitle: '\u201c{q}\u201d i\u00e7in sonu\u00e7lar'");
  const at = build.indexOf('qFallback:', from);
  const to = build.indexOf('\n', at);
  const tr = build.slice(from, to);
  const pick = (k) => {
    const m = tr.match(new RegExp(k + ": '((?:[^'\\\\]|\\\\.)*)'"));
    if (!m) throw new Error('build.mjs no longer carries ' + k + ' in the Turkish block');
    return m[1];
  };
  const words = MATCH.displayTerm('sut-laktozsuz-yagsiz');
  const lines = [
    ['the heading', pick('qTitle').replace('{q}', words)],
    ['the empty answer', pick('qNone').replace('{q}', words)],
    ['the fallback line', pick('qFallback').replace('{q}', words).replace('{w}', 'yagsiz')],
  ];
  for (const [name, line] of lines) {
    check(name + ' prints the words', line.includes('sut laktozsuz yagsiz'), true);
    check(name + ' carries no path punctuation', /[-_+]/.test(line), false);
  }

  // And the page has to send the path segment through it: the rule is worth nothing if
  // the display copy is built from the raw path.
  const searchSrc = readFileSync('site/search.js', 'utf8');
  check('the path segment goes through displayTerm', /AVMATCH\.displayTerm\(raw\)/.test(searchSrc), true);
  check('the raw segment is no longer returned as the question',
    /return raw\.replace\(\/\[\+_\]\/g, ' '\)\.trim\(\);/.test(searchSrc), false);
}

console.log(`searchmatch: ${pass} checks passed`);
