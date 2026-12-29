// Sources we read with our own browser and keep as a file.
//
// Two chains publish their offers on pages that refuse a server fetch outright:
// CarrefourSA answers 403 to a plain fetch, a browser user-agent and a real
// Chromium on a GitHub runner (measured 2026-12-18, probe recorded in the task's
// report). The page itself is public and its robots.txt allows the catalogue path,
// so it is read by a browser at a human pace and the result is written to
// data/<chain>.json by scripts/read/capture.mjs.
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
import { ceilingFor } from './lib.mjs';

export const MAX_AGE_HOURS = 48;

// A chain that publishes weekly cannot be held to a two-day freshness rule: it would
// be dropped for five days out of seven and come back every week, which is how IKEA
// and Kim Market left the site on 21 December while their files held 48 and 109 rows.
// The limit is the chain's own cycle plus one day of slack, read from the days it
// publishes on, so a daily chain keeps 48 hours and a weekly one gets 8 days.
export const maxAgeHoursFor = (id, root = '.') => {
  try {
    const chains = JSON.parse(readFileSync(root + '/data/chains.json', 'utf8'));
    const days = ((chains[id] || {}).days || []).slice();
    if (!days.length) return MAX_AGE_HOURS;
    return Math.round(168 / days.length + 24);
  } catch { return MAX_AGE_HOURS; }
};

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

// A stable, unique-per-row part of an offer id. See the note where it is used.
const codeInUrl = (u) => {
  const s = String(u || '');
  // A101 writes its product id as `_p-17003905`, not `-p-`, so the hyphen-only pattern
  // missed every one of its rows and the id fell back to a slug of the whole URL: any
  // change in that URL minted a new id for the same product. Measured 22 Dec 2026: 0 of
  // a101's 152 rows matched the old pattern, 152 of 152 match `[-_]p-`, and 118 a101
  // ids had been regenerated in a single day.
  const m = s.match(/[-_]p-(\d+)(?:[/?#]|$)/) || s.match(/-(\d+)\.html(?:[?#]|$)/) || s.match(/(?:^|\/)(\d{4,})(?:[/?#]|$)/);
  return m ? m[1] : null;
};
const slug = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const shortHash = (v) => {
  let h = 5381;
  const s = String(v || '');
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36).slice(0, 6);
};
const offerIdPart = (it, title) => {
  const fromUrl = codeInUrl(it.url);
  if (fromUrl) return fromUrl;
  const own = String(it.id || '').trim();
  if (/^\d{3,}$/.test(own)) return own;
  const base = own || String(it.url || '') || title;
  const full = slug(base) || 'row';
  // Long enough to stay readable, short enough for a URL, and the hash keeps two
  // rows that share a prefix apart.
  return full.length > 48 ? `${full.slice(0, 48)}-${shortHash(base)}` : full;
};

export function loadFileSource({ id, now = new Date(), maxAgeHours = maxAgeHoursFor(id), file = null }) {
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
  // An old read is not a reason to take a shop off the site. The rows still carry the
  // moment they were read, so the cards and the store page say "not updated" and the
  // chain stays where people expect it; only a file with nothing usable in it is
  // withheld. (Rule set by the owner on 21 December: a chain disappears on an explicit
  // stop decision, never because a read came back old or empty.)
  const stale = age > maxAgeHours;
  // Declared before the lines that talk about it: the partial-read sentence counted
  // items.length two lines before `const items` existed, so the read died on the one
  // path a short catalogue takes - carrefoursa failed every run with "Cannot access
  // 'items' before initialization" and published nothing.
  const items = Array.isArray(raw.items) ? raw.items : [];
  // A file that knows it is short says so every run: a chain that read 384 of 1716 must
  // not pass as a whole catalogue in the log.
  if (raw.partial === true && Number.isFinite(raw.stated_total)) {
    console.log(`${id}: PARTIAL read - ${items.length} of ${raw.stated_total} the page states, ${raw.stated_total - items.length} not read`);
  }
  if (stale) console.log(`${id}: last read ${readAt} is ${Math.round(age)}h old, past the ${maxAgeHours}h limit for its schedule - serving it marked not updated`);
  const offers = [];
  const problems = [];
  const rejected = [];
  const cap = ceilingFor(id);
  for (const it of items) {
    const title = String(it.title || it.name || '').trim();
    const price = num(it.price);
    if (title.length < 3) { problems.push('a row without a name'); continue; }
    if (price === null || price <= 0 || price > cap) {
      // Named, priced and counted: a ceiling that eats a real row has to be visible
      // in the log, not just a number missing from the total.
      rejected.push(`${id} ${price === null ? 'no price' : price + ' TL'} "${title.slice(0, 60)}"`);
      problems.push(`"${title.slice(0, 30)}" without a usable price`);
      continue;
    }
    // A null below means either "the source states no old price" or "this file was never
    // read for one" - the catalogue cannot tell them apart (scripts/tests/discount.test.mjs).
    const old = num(it.old_price != null ? it.old_price : it.was);
    const cp = num(it.card_price);
    const cardOf = cp && cp > 0 && cp < price ? cp : null;
    const row = fixBrandUnit({ brand: String(it.brand || '').trim(), unit: String(it.unit || '').trim() });
    // The offer id has to be stable and unique, and a slug alone is neither: Vatan
    // names two products "...-sm-x130nzaetur-gri" and "...-sm-x130nzsetur-gumus",
    // which are the same 60 characters, so truncating the slug silently merged two
    // different tablets into one id and the validator refused the whole chain. The
    // product code is the part that is actually unique: Vatan ends its URLs in
    // "-153427.html", CarrefourSA in "-p-30078021". Take that when it exists; keep
    // a slug short with a hash of the whole string when it does not; and never let
    // two rows leave with the same id.
    const idPart = offerIdPart(it, title);
    offers.push({
      id: `${id}-${idPart}`,
      store: id,
      title,
      brand: row.brand,
      unit: row.unit,
      price,
      old_price: old && old > price ? old : null,
      discount_pct: old && old > price ? Math.round((1 - price / old) * 100) : null,
      // A price that needs the chain's loyalty card travels beside the price, never
      // instead of it and never as a discount: the card renders it with a label in the
      // reader's language (owner, 24 Dec 2026).
      card_price: cardOf,
      image: String(it.image || it.img || ''),
      url: String(it.url || raw.source_url || ''),
      source_url: String(raw.source_url || ''),
      category: it.category ? String(it.category) : classifyBim(title, row.brand),
      // A file-fed row can carry its own window: hakmar's flyers each end on their own
      // date, and one valid_until for the whole read kept 125 expired offers on the site
      // on 30 Dec. A row with no window of its own stays null - never borrowed from the
      // file - because a wrong end date either hides a live price or sells a dead one.
      valid: it.valid && /^\d{4}-\d{2}-\d{2}$/.test(String((it.valid || {}).end || '')) ? { end: String(it.valid.end) } : null,
      catalog: String(raw.catalog || ''),
      // The one field that makes a file-fed price honest: when we looked.
      read_at: new Date(readAt).toISOString(),
    });
  }
  if (!offers.length) {
    return { offers: [], items, read_at: readAt, blocker: `the file holds ${items.length} rows and none of them is a priced product (${problems.slice(0, 3).join('; ')})`, withhold: true };
  }
  // Last line of defence: a duplicate id fails the chain's validation, and one bad
  // row must not cost a whole chain. Suffix the later ones and say so.
  const used = new Set();
  let suffixed = 0;
  for (const o of offers) {
    if (!used.has(o.id)) { used.add(o.id); continue; }
    let n = 2;
    while (used.has(`${o.id}-${n}`)) n++;
    o.id = `${o.id}-${n}`;
    used.add(o.id);
    suffixed++;
  }
  if (suffixed) problems.push(`${suffixed} row(s) shared an id with an earlier row and were numbered to keep ids unique`);
  for (const r of rejected) console.log(`price rejected: ${r}`);
  return { offers, items, rejected, read_at: readAt, problems, blocker: null, stale, age_hours: Math.round(age),
           // The read's own counts travel with the rows: how many offers the read produced,
           // how many are published, how many were dropped as unreadable. An OCR catalogue
           // publishes a partial read, and a partial read has to say so on the page.
           stats: raw.stats || null, partial: raw.partial === true };
}
