// Rebuild the chat's packed index and the meta file, and put them in KV, without
// touching the catalogue or the site. The full pipeline scrapes and builds 14,800
// pages first, which is 40 minutes; a Worker fix that only needs the index cannot
// wait for that. Everything here comes from data/published.json in the repo, the same
// file the pipeline publishes, so the index cannot disagree with the catalogue.
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const KV_NS = process.env.KV_NAMESPACE_ID;
const TOKEN = process.env.CLOUDFLARE_API_TOKEN;
if (!KV_NS) throw new Error('KV_NAMESPACE_ID is not set');
if (!TOKEN) throw new Error('CLOUDFLARE_API_TOKEN is not set');

globalThis.self = globalThis;
const require = createRequire(import.meta.url);
require('../site/lexicon.js');
const { dedupe, packedIndex, indexKey, IDX_POINTER } = await import('../worker/assistant.js');

// data/offers.json is the file the site is built from, so the index and the pages
// cannot disagree about how many offers exist. published.json is the pipeline's own
// copy and lagged by 40 offers once, which showed up as a count that did not match
// the site. The pipeline's push-index step publishes published.json, so this one
// follows the pages.
const catalogue = JSON.parse(readFileSync('data/offers.json', 'utf8'));
const published = { generated_at: catalogue.generated_at || new Date().toISOString(), offers: catalogue.offers || catalogue };
const offers = dedupe(published.offers || []);
if (!offers.length) throw new Error('data/published.json carries no offers');

const packed = packedIndex(offers);
const key = indexKey(published.generated_at, offers.length);
writeFileSync('/tmp/chat-index.json', JSON.stringify(packed));
writeFileSync('/tmp/chat-pointer.txt', key);
const byStore = {};
for (const o of offers) byStore[o.store] = (byStore[o.store] || 0) + 1;
const meta = {
  generated_at: published.generated_at,
  // The count the site shows, not the count after dedupe: 40 rows are the same
  // product listed twice, and the chat hides the duplicate while the pages still
  // count it. Reporting the deduped number made the API disagree with the site.
  offers: (published.offers || []).length,
  chat_offers: offers.length,
  stores: byStore,
  categories: offers.reduce((m, o) => { const k = o.category || 'other'; m[k] = (m[k] || 0) + 1; return m; }, {}),
};
writeFileSync('/tmp/chat-meta.json', JSON.stringify(meta));

const env = { ...process.env, CLOUDFLARE_API_TOKEN: TOKEN };
const put = (k, path) => execFileSync('npx', ['wrangler', 'kv', 'key', 'put', '--namespace-id', KV_NS, k, '--path', path, '--remote'], { env, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 });
put(key, '/tmp/chat-index.json');
put(IDX_POINTER, '/tmp/chat-pointer.txt');
put('chat:meta:v1', '/tmp/chat-meta.json');
// The shelves the chat obeys, written by the build. Guarded: an index-only run that did
// not build the site has no shelves file, and it should say so rather than fail.
try {
  const shelfBytes = statSync('dist/data/shelves.json').size;
  if (shelfBytes > 1024 * 1024) console.log(`shelves: dist/data/shelves.json is ${Math.round(shelfBytes / 1024)} KB, past the 1 MB single-key size; shelves:v1 not written`);
  else { put('shelves:v1', 'dist/data/shelves.json'); console.log(`shelves:v1 written (${Math.round(shelfBytes / 1024)} KB)`); }
} catch (e) {
  console.log('shelves: no dist/data/shelves.json in this run, shelves:v1 left as it was');
}
console.log(`index ${key}: ${offers.length} offers, records ${packed.r ? packed.r.length : 0}, ${Math.round(JSON.stringify(packed).length / 1024)} KB; pointer and meta written`);
