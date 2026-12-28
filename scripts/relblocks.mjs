// The two blocks under an offer page, precomputed once for the whole catalogue.
//
// An offer page is rendered at the edge from one shard (about 127 rows), so the strip it
// can build for itself is limited to what happens to share its shard: measured 28 Dec on
// the live shards, 83.5% of offers found something and 16.5% found nothing at all, and
// the ones that did found at most six. The whole catalogue is in hand here, once, so both
// blocks are selected here and written beside the shards, one file per shard; the
// Function reads the file for the shard it has already fetched.
//
// Two blocks, never one:
//   related - other offers of the SAME KIND: the product type the build writes on every
//             row, nearest price first. These carry a price, because they are offers. They
//             are not the same product and the page must not say they are.
//   similar - products the matcher says are the same thing (same brand, same size type,
//             at least three shared words, at least two stores). No price is written into
//             this block at all: a price beside "the same product" reads as a comparison,
//             and this block is not one.
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { similarGroups } from '../pipeline/match.mjs';

export const RELATED_MAX = 12;
export const SIMILAR_MAX = 6;

// "Other offers of the same kind" is the product type the build already writes on every
// row (scripts/offerextras.mjs), not the aisle: on 24 Dec a Saka Su water page
// recommended six Nescafe coffees because water and coffee share the drinks aisle. The
// type word is what the edge page already used for its six-item strip; what changes is
// the pool - the whole catalogue instead of the one shard the Function happened to read.
export function selectRelated(offers, { max = RELATED_MAX } = {}) {
  const toks = new Map();
  for (const x of offers) toks.set(String(x.id), new Set(String(x.title || '').toLowerCase().split(/[^a-zçğıöşü0-9]+/).filter((w) => w.length >= 4)));
  const byType = new Map();
  for (const x of offers) {
    if (!x.t || !(Number(x.price) > 0)) continue;
    const a = byType.get(x.t);
    if (a) a.push(x); else byType.set(x.t, [x]);
  }
  const out = new Map();
  for (const o of offers) {
    if (!o.t || !(Number(o.price) > 0)) continue;
    const pool = byType.get(o.t) || [];
    if (pool.length < 2) continue;
    const mine = toks.get(String(o.id)) || new Set();
    const price = Number(o.price);
    const picked = pool
      .filter((x) => {
        if (String(x.id) === String(o.id)) return false;
        // The type word alone is not enough: it is often an adjective, and "yağlı" put a
        // face-cleansing foam next to a cooking cream. A second shared word means the two
        // rows are talking about the same thing, and the block can say "same kind"
        // without it being a guess.
        const theirs = toks.get(String(x.id)) || new Set();
        for (const w of mine) if (w !== o.t && theirs.has(w)) return true;
        return false;
      })
      .sort((a, b) => (Math.abs(Number(a.price) - price) - Math.abs(Number(b.price) - price))
        || String(a.id).localeCompare(String(b.id)))
      .slice(0, max);
    if (picked.length) out.set(String(o.id), picked);
  }
  return out;
}

export function selectSimilar(offers, { max = SIMILAR_MAX } = {}) {
  const { groups } = similarGroups(offers);
  const out = new Map();
  for (const g of groups) {
    for (const o of g.offers) {
      const others = g.offers.filter((x) => String(x.id) !== String(o.id)).slice(0, max);
      if (others.length) out.set(String(o.id), others);
    }
  }
  return out;
}

// id, title, store and - for related only - price: the fields a block draws, as an array
// so a shard file stays small. No image: the strip shows a name, a store and a price, and
// an image URL is most of the bytes.
const card = (x, withPrice) => (withPrice
  ? [String(x.id), String(x.title || ''), String(x.store || ''), Number(x.price) || 0]
  : [String(x.id), String(x.title || ''), String(x.store || '')]);

if (import.meta.url === `file://${process.argv[1]}`) {
  const OUT = process.argv[2] || 'dist/data/rel';
  const SHARD_DIR = process.argv[3] || 'dist/data/shards';
  const ROWS = process.argv[4] || 'dist/data/shard-rows.json';
  if (!existsSync(`${SHARD_DIR}/index.json`)) { console.error('relblocks: no shard set - nothing to write'); process.exit(2); }
  const index = JSON.parse(readFileSync(`${SHARD_DIR}/index.json`, 'utf8'));
  const src = JSON.parse(readFileSync(ROWS, 'utf8'));
  const offers = Array.isArray(src) ? src : src.rows;
  const related = selectRelated(offers);
  const similar = selectSimilar(offers);
  const perShard = new Map();
  const bucket = (id) => {
    const n = index[String(id)];
    if (n == null) return null;
    if (!perShard.has(n)) perShard.set(n, { related: {}, similar: {} });
    return perShard.get(n);
  };
  for (const [id, list] of related) { const b = bucket(id); if (b) b.related[id] = list.map((x) => card(x, true)); }
  for (const [id, list] of similar) { const b = bucket(id); if (b) b.similar[id] = list.map((x) => card(x, false)); }
  if (existsSync(OUT)) rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  let bytes = 0; let withRelated = 0; let withSimilar = 0;
  for (const [n, body] of perShard) {
    const s = JSON.stringify(body);
    writeFileSync(`${OUT}/shard-${n}.json`, s);
    bytes += Buffer.byteLength(s);
    withRelated += Object.keys(body.related).length;
    withSimilar += Object.keys(body.similar).length;
  }
  const total = offers.length;
  console.log(`related: ${withRelated} of ${total} offers (${(withRelated / total * 100).toFixed(1)}%) carry other offers of the same kind, up to ${RELATED_MAX}`);
  console.log(`similar: ${withSimilar} of ${total} offers (${(withSimilar / total * 100).toFixed(1)}%) carry same-product siblings, up to ${SIMILAR_MAX}, no price`);
  console.log(`rel blocks: ${perShard.size} shard file(s), ${Math.round(bytes / 1024)} KB total, ${Math.round(bytes / Math.max(1, perShard.size) / 1024)} KB each`);
}
