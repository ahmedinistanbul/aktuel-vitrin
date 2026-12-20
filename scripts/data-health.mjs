// Data-health pass over the offers the site publishes.
//
//   node scripts/data-health.mjs              # compact report on data/published.json
//   node scripts/data-health.mjs --json       # the same numbers as JSON
//   node scripts/data-health.mjs --file data/offers.json
//
// It answers one question: is anything on the site wrong in a way a visitor would
// notice? Each check is deliberately conservative, because a false alarm here
// costs a real product:
//
// - a price that is missing, not a number, zero or negative;
// - an offer whose own valid window has already ended but that is still published;
// - a row read more than 48 hours ago (file-fed chains date every row);
// - rows that share a store, a title and a price - reported, but never called a
//   duplicate on that alone: BİM sells two different cheeses under one name at
//   one price, and the earlier attempt to merge those dropped seven real products;
// - a name that is empty, ends in an ellipsis or in punctuation, or ends in a
//   single stray letter;
// - a discount percentage that does not match price against old_price.
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const file = arg('file', 'data/published.json');
const asJson = args.includes('--json');
const now = new Date(arg('now', new Date().toISOString()));

let data;
try {
  data = JSON.parse(readFileSync(file, 'utf8'));
} catch (e) {
  console.error(`cannot read ${file}: ${String(e.message || e)}`);
  process.exit(2);
}
const offers = Array.isArray(data.offers) ? data.offers : [];
if (!offers.length) {
  console.error(`${file} holds no offers`);
  process.exit(2);
}

const day = (v) => {
  const t = new Date(String(v).slice(0, 10) + 'T00:00:00Z');
  return Number.isNaN(t.getTime()) ? null : t;
};
const hoursSince = (v) => {
  const t = new Date(v);
  return Number.isNaN(t.getTime()) ? null : (now.getTime() - t.getTime()) / 3600000;
};

const badPrice = [];
const expired = [];
const stale = [];
const badName = [];
const badDiscount = [];
const nameGroups = new Map();

for (const o of offers) {
  const price = o.price;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) badPrice.push(o);

  const end = o.valid && o.valid.end ? day(o.valid.end) : null;
  if (end && end.getTime() < Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) expired.push(o);

  const age = o.read_at ? hoursSince(o.read_at) : null;
  if (age !== null && age > 48) stale.push(o);

  const t = String(o.title || '').trim();
  if (!t) badName.push(o);
  else if (/(\.\.\.|…)$/.test(t)) badName.push(o);
  else if (/[,;/|(&-]$/.test(t)) badName.push(o);
  else {
    const last = t.split(/\s+/).pop();
    // a single trailing letter is a unit (g, l, m for metre) or a cut word
    // a lone trailing character is a cut word unless it is a unit (g/l/m) or a
    // closing bracket: "( Törpü - Cımbız - Makas )" is the store's own name.
    if (last.length === 1 && !/^[glm)]$/i.test(last) && !/^\d$/.test(last)) badName.push(o);
  }

  const old = o.old_price;
  const pct = o.discount_pct;
  if (typeof old === 'number' && old > 0 && typeof pct === 'number') {
    const calc = Math.round((1 - price / old) * 100);
    if (Math.abs(calc - pct) > 2) badDiscount.push(o);
  }

  const key = `${o.store}|${t.toLowerCase()}|${price}`;
  if (!nameGroups.has(key)) nameGroups.set(key, []);
  nameGroups.get(key).push(o);
}

// Same store, same title, same price is a question, not a verdict: the answer is
// in the brand, the image and the product id.
const sameName = [...nameGroups.values()].filter((g) => g.length > 1);
const sameNameSameBrand = sameName.filter((g) => {
  const brands = new Set(g.map((o) => String(o.brand || '').trim().toLowerCase()));
  const ids = new Set(g.map((o) => String(o.id || '')));
  return brands.size === 1 && ids.size === g.length;
});

const byStore = (list) => {
  const m = {};
  for (const o of list) m[o.store] = (m[o.store] || 0) + 1;
  return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 6);
};

const report = {
  file,
  as_of: now.toISOString(),
  offers: offers.length,
  stores: new Set(offers.map((o) => o.store)).size,
  bad_price: { count: badPrice.length, stores: byStore(badPrice) },
  expired: { count: expired.length, stores: byStore(expired) },
  stale_over_48h: { count: stale.length, stores: byStore(stale) },
  bad_name: { count: badName.length, stores: byStore(badName) },
  bad_discount: { count: badDiscount.length, stores: byStore(badDiscount) },
  same_name_price: {
    groups: sameName.length,
    rows: sameName.reduce((n, g) => n + g.length, 0),
    same_brand_groups: sameNameSameBrand.length,
    note: 'same store+title+price; a group is a real duplicate only when brand and product id also match',
    samples: sameName.slice(0, 3).map((g) => ({ store: g[0].store, title: g[0].title, price: g[0].price, ids: g.map((o) => o.id), brands: g.map((o) => o.brand || '') })),
  },
};

if (asJson) {
  console.log(JSON.stringify(report, null, 1));
} else {
  const line = (label, v) => console.log(`${label.padEnd(26)} ${String(v.count).padStart(6)}${v.stores.length ? '  ' + v.stores.map(([s, n]) => `${s} ${n}`).join(', ') : ''}`);
  console.log(`${report.offers} offers on ${report.stores} stores - ${file}`);
  line('price missing/zero', report.bad_price);
  line('expired but published', report.expired);
  line('read >48h ago', report.stale_over_48h);
  line('malformed name', report.bad_name);
  line('discount % mismatch', report.bad_discount);
  console.log(`${'same name+price'.padEnd(26)} ${String(report.same_name_price.groups).padStart(6)}  groups (${report.same_name_price.rows} rows, ${report.same_name_price.same_brand_groups} with one brand - check those)`);
}
