// The alert path answers ?q= from the same index the page reads. This test runs the
// real module against a fake index, because the failure it prevents is a mail: the
// deployed worker answered ?q=milk with 63 rows of hair mask and a lipgloss first.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { foldWord, idxBucket, idxShard, indexRows, shelfIdsFor } from '../../worker/searchindex.js';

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
