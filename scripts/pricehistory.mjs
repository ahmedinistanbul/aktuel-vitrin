// What a product's price did since we last saw it.
//
// The site already keeps what it read: data/history/<week>.json holds one row per
// product per week (the lowest price seen that week), and the older per-chain files
// hold one row per product per day. Nothing here invents a trend: a product with a
// single observation has no delta and shows nothing.
//
// Matching is by product, not by offer id. An offer id belongs to one catalogue -
// BİM's 74506 this week is not necessarily 74506 next week - so a history keyed by
// id would either lose the product or, worse, attach another product's price to it.
// The key is the chain, the normalised title and the normalised pack, which is the
// same product across catalogues.
const UNIT_WORDS = 'g|gr|kg|ml|cl|l|lt|adet|li|pk|paket';

export function normalizeTitle(t) {
  return String(t || '')
    .toLowerCase()
    .replace(/[’'`´]/g, '')
    .replace(new RegExp(`(\\d)\\s+(${UNIT_WORDS})\\b`, 'g'), '$1$2')
    .replace(/[^a-z0-9çğıöşü]+/g, ' ')
    .trim();
}

export function productKey(row) {
  if (!row) return null;
  const store = String(row.store || '').trim();
  const title = normalizeTitle(row.title);
  if (!store || !title) return null;
  return store + '|' + title + '|' + normalizeTitle(row.unit || '');
}

// Every observation in the files we have, per product key, oldest first.
// A file is { rows: [...] } where a row is either the full object the pipeline
// writes today or the compact [id, store, price, day] tuple older files carry.
// A tuple has no title, so it cannot be matched to a product and is skipped rather
// than guessed at from the id.
export function buildPriceHistory(files = []) {
  const byKey = new Map();
  for (const f of files) {
    const rows = (f && f.rows) || [];
    for (const r of rows) {
      if (!r || Array.isArray(r)) continue;
      const key = productKey(r);
      const day = String(r.day || (f && f.day) || '').slice(0, 10);
      const price = Number(r.price);
      if (!key || !day || !Number.isFinite(price) || price <= 0) continue;
      if (!byKey.has(key)) byKey.set(key, new Map());
      const days = byKey.get(key);
      const had = days.get(day);
      // Two reads on the same day: the lower price is the one a shopper could pay.
      if (had === undefined || price < had) days.set(day, price);
    }
  }
  const timeline = new Map();
  for (const [key, days] of byKey) {
    const points = [...days.entries()].map(([day, price]) => ({ day, price })).sort((a, b) => (a.day < b.day ? -1 : 1));
    timeline.set(key, points);
  }
  return timeline;
}

// The delta a card or an offer page shows: against the most recent observation
// strictly before this one, so a product seen twice today does not compare to itself.
export function deltaFor(offer, timeline) {
  const key = productKey(offer);
  if (!key || !timeline || !timeline.has(key)) return null;
  const points = timeline.get(key);
  if (!points.length) return null;
  const price = Number(offer.price);
  if (!Number.isFinite(price)) return null;
  const today = String(offer.__day || '').slice(0, 10);
  const earlier = today ? points.filter((p) => p.day < today) : points.slice(0, -1);
  // "Lowest we have seen" needs more than one sighting to mean anything. With a
  // single recorded price every product would be at its own all-time low, which is
  // a claim about a history that does not exist yet.
  const lowest = points.length >= 2 && price <= Math.min(...points.map((p) => p.price));
  if (!earlier.length) return { points, lowest, delta: null };
  const prev = earlier[earlier.length - 1];
  const delta = Math.round((price - prev.price) * 100) / 100;
  const pct = prev.price > 0 ? Math.round((delta / prev.price) * 1000) / 10 : null;
  return { prev, delta, pct, lowest, points };
}
