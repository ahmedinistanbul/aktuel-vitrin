// What an offer page needs that the shard row does not carry.
//
// The offer page used to be a static document, built by build.mjs, which read every
// file in data/history and the whole catalogue to write three blocks: the price
// history, the cheaper-in-the-same-aisle line, and the pack size. When the pages
// moved to functions/_proto.js the build stopped computing them and the blocks
// disappeared from the live site (measured 23 Dec 2026: the same offer had 7 fact
// rows and a price-history block as a static page, 5 rows and none as a function).
//
// A Pages Function cannot do that work per request - the history index is built from
// every file in data/history and the aisle check scans the catalogue - so the build
// computes the numbers once and the function only formats them. This module is that
// computation, and it is the only copy: build.mjs and the preview workflow both call
// it, so what the preview shows is what production publishes.
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { buildPriceHistory, deltaFor, normalizeTitle } from './pricehistory.mjs';

// Words that say nothing about what a product is: grammar, unit noise. The category
// words are learned from the catalogue instead of listed, because a hand list drifts
// the moment a chain is added.
const STOP = new Set(['ve', 'ile', 'veya', 'icin', 'için', 'the', 'and', 'with', 'for', 'of', 'to', 'in', 'on', 'bir',
  'adet', 'ml', 'kg', 'gr', 'lt', 'pk', 'cm', 'mm', 'li', 'lu', 'siz', 'suz',
  'من', 'في', 'على', 'مع', 'أو', 'و', 'ال', 'هذا', 'هذه', 'عدد', 'كيلو', 'جرام']);

const tokens = (title) => normalizeTitle(title).split(' ')
  .filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\u00c0-\u024f\u0600-\u06ff]+/g, ' ').trim();
const unitCost = (x) => {
  const u = x && x.unit_price;
  if (u && Number(u.value) > 0) return Number(u.value);
  return null;
};

// The words that every product in an aisle shares ("süt", "peynir") are not type
// words for the purpose of matching one product to another: a word that leads five
// or more products is a brand word, and a word that appears in a fifth of an aisle
// is an aisle word. Both are learned here, on every run, from the rows themselves.
function wordSets(rows) {
  const lead = new Map();
  const inCat = new Map();
  const catSize = new Map();
  for (const o of rows) {
    const t = tokens(o.title);
    if (t[0]) lead.set(t[0], (lead.get(t[0]) || 0) + 1);
    const c = String(o.category || 'other');
    catSize.set(c, (catSize.get(c) || 0) + 1);
    for (const w of new Set(t)) {
      if (!inCat.has(c)) inCat.set(c, new Map());
      const m = inCat.get(c);
      m.set(w, (m.get(w) || 0) + 1);
    }
  }
  const brand = new Set();
  for (const [w, n] of lead) if (n >= 5) brand.add(w);
  const aisle = new Set();
  for (const [c, m] of inCat) {
    const size = catSize.get(c) || 0;
    if (size < 20) continue;
    for (const [w, n] of m) if (n / size >= 0.2) aisle.add(w);
  }
  return { brand, aisle };
}

// A cheaper offer in the same aisle is only an alternative if it is the same kind of
// thing: two shared type words, or one shared word when that is all the title has.
// A fifth of the price is a different product, not a cheaper one.
function sharesType(a, b, sets) {
  const A = tokens(a).filter((w) => !sets.brand.has(w) && !sets.aisle.has(w));
  const B = new Set(tokens(b).filter((w) => !sets.brand.has(w) && !sets.aisle.has(w)));
  const shared = A.filter((w) => B.has(w));
  return shared.length >= 2;
}

const key = (x) => unitCost(x) || Number(x.price) || Infinity;
const cheaper = (o, x) => {
  const mine = unitCost(o); const u = unitCost(x);
  if (mine && u) return u < mine;
  if (!mine && !u) return Number(x.price) < Number(o.price);
  return false;
};

export function altIndex(rows) {
  const sets = wordSets(rows);
  const byTitle = new Map();
  const byCat = new Map();
  for (const o of rows) {
    if (!(Number(o.price) > 0)) continue;
    const t = normalizeTitle(o.title);
    if (!byTitle.has(t)) byTitle.set(t, []);
    byTitle.get(t).push(o);
    const c = String(o.category || 'other');
    if (!byCat.has(c)) byCat.set(c, []);
    byCat.get(c).push(o);
  }
  for (const m of [byTitle, byCat]) for (const list of m.values()) list.sort((a, b) => key(a) - key(b));
  return { sets, byTitle, byCat };
}

export function altFor(o, idx) {
  const pool = (idx.byTitle.get(normalizeTitle(o.title)) || []).filter((x) => x.id !== o.id && x.store !== o.store);
  for (const x of pool) if (cheaper(o, x)) return { x, same: true };
  const mine = Number(o.price);
  const cat = idx.byCat.get(String(o.category || 'other')) || [];
  for (const x of cat) {
    if (x.id === o.id || x.store === o.store) continue;
    const theirs = Number(x.price);
    if (!(theirs > 0) || theirs >= mine) continue;
    if (theirs < mine * 0.35) continue;
    const mu = unitCost(o); const xu = unitCost(x);
    if (mu && xu && xu < mu * 0.35) continue;
    if (!sharesType(o.title, x.title, idx.sets)) continue;
    return { x, same: false };
  }
  return null;
}

export function loadHistory(dir = 'data/history') {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    let j = null;
    try { j = JSON.parse(readFileSync(dir + '/' + f, 'utf8')); } catch { continue; }
    if (!Array.isArray(j.rows) && Array.isArray(j.offers)) {
      const day = (j.valid && (j.valid.start || j.valid.end)) || j.day || '';
      j = { week: f.replace('.json', ''), day, rows: j.offers.map((o) => ({ ...o, store: o.store || j.store, day: o.day || day })) };
    }
    if (Array.isArray(j.rows)) out.push(j);
  }
  return out;
}

// The row the function reads. `hist` and `alt` are numbers and dates only: the
// function formats them in the reader's language, so nothing here is a sentence.
export function enrich(rows, { history = [], today = null } = {}) {
  const PH = buildPriceHistory(history);
  const idx = altIndex(rows);
  let withHist = 0, withAlt = 0;
  const out = rows.map((o) => {
    const row = { ...o };
    const ph = deltaFor({ ...o, __day: today }, PH);
    if (ph && ph.points && ph.points.length) {
      row.hist = {
        points: ph.points.slice(-7).map((p) => [p.day, Number(p.price)]),
        prev: ph.prev && ph.prev.day ? ph.prev.day : null,
        delta: ph.delta, pct: ph.pct, lowest: !!ph.lowest,
      };
      withHist++;
    }
    const alt = altFor(o, idx);
    if (alt && alt.x) {
      row.alt = { id: alt.x.id, store: alt.x.store, price: Number(alt.x.price), same: !!alt.same, unit: alt.x.unit || '', unit_price: alt.x.unit_price || null };
      withAlt++;
    }
    return row;
  });
  return { rows: out, withHist, withAlt };
}

// CLI: node scripts/offerextras.mjs <in.json> <out.json> [historyDir]
if (process.argv[1] && process.argv[1].endsWith('offerextras.mjs')) {
  const [inPath, outPath, histDir] = process.argv.slice(2);
  if (!inPath || !outPath) { console.error('usage: offerextras.mjs <in.json> <out.json> [historyDir]'); process.exit(2); }
  const src = JSON.parse(readFileSync(inPath, 'utf8'));
  const rows = Array.isArray(src) ? src : (src.offers || []);
  const today = (src && (src.generated_at || src.generated)) || null;
  const history = loadHistory(histDir || 'data/history');
  const { rows: enriched, withHist, withAlt } = enrich(rows, { history, today });
  writeFileSync(outPath, JSON.stringify(enriched));
  console.log(`offer extras: ${enriched.length} rows, ${withHist} with price history, ${withAlt} with a cheaper alternative`);
}
