// The alert path answers ?q= from the same index the page reads. This test runs the
// real module against a fake index, because the failure it prevents is a mail: the
// deployed worker answered ?q=milk with 63 rows of hair mask and a lipgloss first.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { foldWord, idxBucket, idxShard, indexRows, shelfIdsFor, articleCandidates, shelfFirst, SHELF_MAJORITY } from '../../worker/searchindex.js';

let checks = 0;
const ok = (c, m) => { checks++; assert.ok(c, m); };
const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };

// A fake site: one word file per bucket, one shard for the words longer than twelve.
const FILES = {
  'w-m.json': { milk: [2, [['m1', 'Pınar Süt 1 L', 100], ['m2', 'Sütaş Süt 1 L', 110]]] },
  'w-k.json': {
    kahve: [13, [['k1', 'Kurukahve 100 g', 90], ['k2', 'Kahve 250 g', 120]]],
    krem: [2, [['r1', 'Krem Peynir', 80], ['r2', 'El Kremi', 60]]],
  },
  'more/k/k.json': { kahve: [13, [['k3', 'Filtre Kahve 500 g', 200]]] },
  'w-ar.json': {
    'لبن': [2, [['l1', 'Pınar Süt 1 L', 100], ['l2', 'Sütaş Süt 1 L', 110]]],
    'بن': [1, [['b1', 'Kurukahve 100 g', 90]]],
  },
};
let fetched = [];
const fakeFetch = async (url) => {
  fetched.push(url);
  const path = String(url).replace('https://aktuel-vitrin.pages.dev/data/idx/', '');
  const body = FILES[path];
  if (!body) return { ok: false, json: async () => ({}) };
  return { ok: true, json: async () => body };
};
globalThis.fetch = fakeFetch;

// foldWord is the page's fold, not a second one: Turkish letters, Arabic hamza, tatweel.
eq(foldWord('SÜT'), 'sut', 'Turkish folds to ascii');
eq(foldWord('أرز'), foldWord('ارز'), 'hamza is a spelling variant');
eq(foldWord('  milk   coffee '), 'milk coffee', 'whitespace collapses');

// Buckets and shards: Latin by letter, Arabic and Cyrillic by code point, the rest xx.
eq(idxBucket('sut'), 's', 'latin bucket');
eq(idxBucket('حليب'), 'ar', 'arabic bucket');
eq(idxBucket('молоко'), 'ru', 'cyrillic bucket');
eq(idxShard('حليب'), 'u62d', 'arabic shard is its code point, unpadded as the build writes it');
eq(idxShard('молоко'), 'u43c', 'cyrillic shard is its code point, unpadded as the build writes it');

// A word in the index answers with the index rows, shard included.
{
  fetched = [];
  const rows = await indexRows({}, 'milk');
  eq(rows.map((r) => r[0]), ['m1', 'm2'], 'milk answers the index rows');
  ok(fetched.some((u) => u.endsWith('w-m.json')), 'the word file is read');
  ok(!fetched.some((u) => u.includes('/more/')), 'a shelf inside the first file reads no shard');
}
{
  fetched = [];
  const rows = await indexRows({}, 'kahve');
  eq(rows.map((r) => r[0]), ['k1', 'k2', 'k3'], 'a shelf longer than the word file reads its shard');
  ok(fetched.some((u) => u.endsWith('more/k/k.json')), 'the shard for that word is read');
}

// A word the index does not have returns null, which is what makes the caller fall
// back to the old substring match instead of answering nothing.
{
  const rows = await indexRows({}, 'lipgloss');
  eq(rows, null, 'an unknown word is null, not an empty shelf');
  eq(await shelfIdsFor({}, 'lipgloss'), null, 'so the caller can fall back');
}

// A phrase is the intersection of its words, the same rule the page uses.
{
  const ids = await shelfIdsFor({}, 'milk lipgloss');
  eq(ids, null, 'a phrase with a word outside the index falls back too');
  const ids2 = await shelfIdsFor({}, 'kahve krem');
  eq([...ids2], [], 'two known words with nothing shared answer nothing, not everything');
}


// Arabic glues its article on, and the alert path has no lexicon to strip it with: the
// index decides. "للبن" is "ل"+"ال"+"لبن", and it also reads as "بن" (coffee) - the
// longer reading wins, because a shopper asking for milk does not want coffee.
{
  eq(articleCandidates('للبن')[0], 'للبن', 'the typed word is tried first');
  eq(articleCandidates('للبن')[1], 'لبن', 'the longer strip comes before the shorter one');
  eq(articleCandidates('للبن')[2], 'بن', 'the shorter strip is the last resort');
  eq(articleCandidates('حليب'), ['حليب'], 'a word with no article is left alone');
  eq(articleCandidates('سو'), ['سو'], 'a short word is never stripped');

  const rows = await indexRows({}, 'للبن');
  eq(rows.map((r) => r[0]), ['l1', 'l2'], 'للبن answers the milk shelf, not the coffee one');

  const ids = await shelfIdsFor({}, 'للبن');
  eq([...ids].sort(), ['l1', 'l2'], 'the alert path answers the same shelf the chat does');

  // The failure this guards: the word was not in the index at all, so the caller fell
  // back to a substring match that no Arabic title satisfies and the answer was zero.
  const before = await shelfIdsFor({}, 'لبن');
  eq([...before].sort(), ['l1', 'l2'], 'the bare word answers the same rows as the article form');
}


// The order of the answer. A shelf comes first only when it really is a shelf: the
// dominant category holding at least 55% of the rows. /api/offers.json?q=milk opened on
// a Rossmann shower gel because the endpoint kept catalogue order; organik must not open
// on deodorant because 21 of 129 rows are personal care.
{
  eq(SHELF_MAJORITY, 0.55, 'the gate is 55%');
  const row = (cat, id) => ({ id, category: cat, title: id });
  // milk: 8 of 10 dairy, so the shelf clears the gate and comes first.
  const milk = [row('personal-care', 'p1'), row('dairy-breakfast', 'd1'), row('dairy-breakfast', 'd2'),
    row('personal-care', 'p2'), row('dairy-breakfast', 'd3'), row('dairy-breakfast', 'd4'),
    row('dairy-breakfast', 'd5'), row('dairy-breakfast', 'd6'), row('dairy-breakfast', 'd7'), row('snacks', 's1')];
  const m = shelfFirst(milk);
  eq(m.slice(0, 7).map((r) => r.id), ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7'], 'the dairy shelf opens the answer');
  eq(m.length, milk.length, 'nothing is dropped');
  eq(m.slice(7).map((r) => r.id), ['p1', 'p2', 's1'], 'the strays keep their own order under it');
  // organik: 2 of 12 personal care is 17%, under the gate, so the order is untouched.
  // organik's real shape: no category holds more than a fifth, so nothing is a shelf.
  const organik = [];
  const spread = ['personal-care', 'dairy-breakfast', 'snacks', 'pantry', 'drinks', 'fruits-vegetables'];
  for (let i = 0; i < 12; i++) organik.push(row(spread[i % spread.length], 'o' + i));
  eq(shelfFirst(organik), organik, 'a modifier keeps catalogue order');
  // A unit or a generic noun is not a product, however lopsided its rows look.
  const units = [];
  for (let i = 0; i < 3; i++) units.push(row('toys', 't' + i));
  for (let i = 0; i < 9; i++) units.push(row('personal-care', 'u' + i));
  eq(shelfFirst(units, 'adet'), units, 'adet is a unit, not a shelf');
  eq(shelfFirst(units, 'parca'), units, 'parca is a generic noun, not a shelf');
  ok(shelfFirst(units, 'peynir').map((r) => r.category).join() !== units.map((r) => r.category).join(), 'a real product word still sorts');
  // Two rows are not a shelf.
  const two = [row('personal-care', 'a'), row('dairy-breakfast', 'b')];
  eq(shelfFirst(two), two, 'two rows are left alone');
  // Exactly at the gate it applies: 11 of 20 is 55%.
  const edge = [];
  for (let i = 0; i < 11; i++) edge.push(row('drinks', 'd' + i));
  for (let i = 0; i < 9; i++) edge.push(row('snacks', 's' + i));
  eq(shelfFirst(edge)[0].id, 'd0', '55% exactly clears the gate');
}

// A network failure is the fallback, never a thrown error in the request path.
{
  globalThis.fetch = async () => { throw new Error('offline'); };
  eq(await indexRows({}, 'milk'), null, 'a failed fetch is null');
  eq(await shelfIdsFor({}, 'milk'), null, 'and the alert path falls back');
  globalThis.fetch = fakeFetch;
}

// The route must import the shared module: a copy left behind in index.js would keep
// the old behaviour while this test passed.
{
  const src = readFileSync(new URL('../../worker/index.js', import.meta.url), 'utf8');
  ok(/from '\.\/searchindex\.js'/.test(src), 'worker/index.js imports the shared index reader');
  ok(!/^const foldWord =/m.test(src), 'worker/index.js no longer defines its own foldWord');
  ok(!/^async function shelfIdsFor/m.test(src), 'worker/index.js no longer defines its own shelfIdsFor');
}

console.log(`alertpath: ${checks} checks passed`);
