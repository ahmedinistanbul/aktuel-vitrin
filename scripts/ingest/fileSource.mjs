// Sources we read with our own browser and keep as a file.
//
// Two chains publish their offers on pages that refuse a server fetch outright:
// CarrefourSA answers 403 to a plain fetch, a browser user-agent and a real
// Chromium on a GitHub runner (measured 2026-12-18, see data/sources-notes.md),
// and Metro does the same. The pages themselves are public and their robots.txt
// allows the catalogue paths, so they are read by a browser at a human pace and
// the result is written to data/<chain>.json by scripts/read/capture.mjs.
//
// What this module guarantees about that file, because a file is easy to fake and
// easy to forget:
// - every offer carries the time it was read (read_at), taken from the file, and
//   an offer whose read time is missing or unparseable is not published at all;
// - a file older than 48 hours publishes nothing: a price nobody has looked at for
//   two days is not a price we show, and the chain reports itself blocked with the
//   age that stopped it, so the run log says why rather than going quiet;
// - the same row rules as every other chain are applied (fixBrandUnit), and a row
//   without a name or a positive price is dropped and counted, never repaired.
import { readFileSync, existsSync } from 'node:fs';
import { fixBrandUnit } from './rowrules.mjs';
import { classifyBim } from '../../pipeline/taxonomy.mjs';

export const MAX_AGE_HOURS = 48;

const num = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s/g, '').replace(/\./g, '').replace(',', '.').replace(/[^\d.]/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

export const ageHours = (readAt, now = new Date()) => {
  const t = new Date(readAt).getTime();
  if (Number.isNaN(t)) return null;
  return (now.getTime() - t) / 3600000;
};

export function loadFileSource({ id, now = new Date(), maxAgeHours = MAX_AGE_HOURS, file = null }) {
  const path = file || `data/${id}.json`;
  if (!existsSync(path)) {
    return { offers: [], items: [], read_at: null, blocker: `no browser read yet: ${path} does not exist`, withhold: true };
  }
  let raw = null;
  try { raw = JSON.parse(readFileSync(path, 'utf8')); } catch (e) {
    return { offers: [], items: [], read_at: null, blocker: `${path} is not readable JSON: ${String(e.message || e).slice(0, 120)}`, withhold: true };
  }
  const readAt = raw.read_at;
  const age = ageHours(readAt, now);
  if (age === null) {
    return { offers: [], items: [], read_at: null, blocker: `${path} has no usable read_at, so nothing from it can be dated`, withhold: true };
  }
  if (age > maxAgeHours) {
    return {
      offers: [], items: [], read_at: readAt,
      blocker: `last browser read ${readAt} is ${Math.round(age)}h old, past the ${maxAgeHours}h limit - nothing from this source is published`,
      withhold: true,
    };
  }
  const items = Array.isArray(raw.items) ? raw.items : [];
  const offers = [];
  const problems = [];
  for (const it of items) {
    const title = String(it.title || it.name || '').trim();
    const price = num(it.price);
    if (title.length < 3) { problems.push('a row without a name'); continue; }
    if (price === null || price <= 0 || price > 100000) { problems.push(`"${title.slice(0, 30)}" without a usable price`); continue; }
    const old = num(it.old_price != null ? it.old_price : it.was);
    const row = fixBrandUnit({ brand: String(it.brand || '').trim(), unit: String(it.unit || '').trim() });
    const idPart = String(it.id || it.url || title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
    offers.push({
      id: `${id}-${idPart}`,
      store: id,
      title,
      brand: row.brand,
      unit: row.unit,
      price,
      old_price: old && old > price ? old : null,
      discount_pct: old && old > price ? Math.round((1 - price / old) * 100) : null,
      image: String(it.image || it.img || ''),
      url: String(it.url || raw.source_url || ''),
      source_url: String(raw.source_url || ''),
      category: it.category ? String(it.category) : classifyBim(title, row.brand),
      valid: null,
      catalog: String(raw.catalog || ''),
      // The one field that makes a file-fed price honest: when we looked.
      read_at: new Date(readAt).toISOString(),
    });
  }
  if (!offers.length) {
    return { offers: [], items, read_at: readAt, blocker: `the file holds ${items.length} rows and none of them is a priced product (${problems.slice(0, 3).join('; ')})`, withhold: true };
  }
  return { offers, items, read_at: readAt, problems, blocker: null };
}
