#!/usr/bin/env node
// Which price alerts have fired, decided where the whole catalogue is in memory.
//
//   node scripts/alerts.mjs             decide and queue (writes one KV key)
//   node scripts/alerts.mjs --dry       decide and print, write nothing
//
// The worker can store, confirm, stop and send an alert, but it cannot decide whether
// one has fired: that needs one product's current price out of a 5.5 MB snapshot, and
// parsing that on the edge costs more than the free plan's 10 ms of CPU per request -
// the same limit that answered 503 to the chat. Here the catalogue is already parsed in
// Node, so the comparison costs nothing. The queue is a single KV key, and the worker's
// own five-minute cron drains it (worker/alerts.js, sendOutbox).
//
// WHAT COUNTS AS FIRED
//   The product's current price is at or below the price the reader typed, and it is
//   lower than the price we last told them about (or we have never told them). An alert
//   that fires again at the same price is a nag, and a nag is what makes people stop
//   reading the mail. Nothing fires twice within twenty hours.
//
// WHAT DOES NOT COUNT
//   A product that has left the catalogue is not a drop, so it does not fire. The alert
//   stays active: the chains rotate their catalogues weekly and the same product comes
//   back. A product that matches more than one row keeps the cheaper row, because that
//   is the price a shopper could actually pay.

import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { productKey, normalizeTitle } from './pricehistory.mjs';

const DRY = process.argv.includes('--dry');
const KV_NS = process.env.KV_NAMESPACE_ID;
const TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const TWENTY_H = 20 * 3600e3;
const HAVE_KV = Boolean(KV_NS && TOKEN);

if (!HAVE_KV) {
  console.error('KV_NAMESPACE_ID and CLOUDFLARE_API_TOKEN are required (or --dry to only read the catalogue)');
  if (!DRY) process.exit(1);
}

const wr = (args) => execFileSync('npx', ['wrangler', ...args, '--namespace-id', KV_NS, '--remote'], {
  env: { ...process.env, CLOUDFLARE_API_TOKEN: TOKEN },
  stdio: ['ignore', 'pipe', 'pipe'],
  maxBuffer: 64 * 1024 * 1024,
}).toString();

const readJSON = (p, fallback) => {
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return fallback; }
};

// The catalogue the site is actually serving. data/published.json is what the last build
// published; data/offers.json is the working set a run is still editing. An alert must
// follow what a visitor can see, so published wins and offers is only the fallback.
const snap = readJSON('data/published.json', null) || readJSON('data/offers.json', { offers: [] });
const offers = Array.isArray(snap.offers) ? snap.offers : [];
const day = String(snap.generated_at || '').slice(0, 10);

const priceByKey = new Map();
// The same product without its pack. An alert created from the page's search box has no
// pack string, and the catalogue row it matches has one, so the fallback is what makes
// that alert findable at all.
const priceByLoose = new Map();
const keep = (m, k, row) => { const had = m.get(k); if (!had || row.price < had.price) m.set(k, row); };
for (const o of offers) {
  const k = productKey(o);
  const price = Number(o.price);
  if (!k || !(price > 0)) continue;
  const row = { price, id: o.id, store: o.store, title: o.title };
  keep(priceByKey, k, row);
  keep(priceByLoose, String(o.store || '').trim() + '|' + normalizeTitle(o.title), row);
}
console.log(`catalogue: ${offers.length} offers, ${priceByKey.size} products, read ${day}`);

// KV: every stored alert, then the queue as it already stands. Both are reads.
const keys = [];
if (HAVE_KV) {
  const rawList = wr(['kv', 'key', 'list', '--prefix', 'pa:sub:']) || '[]';
  let listed = [];
  try { listed = JSON.parse(rawList); } catch {
    // A listing that will not parse is a broken run, not "no alerts": printing nothing
    // and exiting 0 would look like a quiet day forever.
    console.error('the KV listing is not JSON:\n' + rawList.slice(0, 800));
    process.exit(1);
  }
  for (const k of listed) if (k && k.name) keys.push(k.name);
  // wrangler pages a listing with a cursor; 1,000 keys is one page, and this site will
  // hold far fewer than that. If the page ever comes back full, say so rather than
  // silently checking only the first thousand.
  if (keys.length >= 1000) console.log('::warning::more than 1000 alerts stored; only the first page was checked');
}

let boxRaw = '';
if (HAVE_KV) { try { boxRaw = wr(['kv', 'key', 'get', 'pa:outbox']).trim(); } catch { boxRaw = ''; } }
let queued = [];
try { queued = JSON.parse(boxRaw || '[]'); } catch { queued = []; }
if (!Array.isArray(queued)) queued = [];
const queuedIds = new Set(queued.map((x) => x && x.id));

const fired = [];
const now = Date.now();
for (const name of keys) {
  let rec = null;
  try { rec = JSON.parse(wr(['kv', 'key', 'get', name]) || 'null'); } catch { rec = null; }
  if (!rec || rec.status !== 'active') continue;
  if (queuedIds.has(rec.id)) continue;
  if (rec.last_fired_at && now - Date.parse(rec.last_fired_at) < TWENTY_H) continue;
  const cur = priceByKey.get(rec.key) || priceByLoose.get(rec.loose);
  if (!cur) continue;                                     // gone from the catalogue, not a drop
  if (!(cur.price <= Number(rec.threshold))) continue;     // still above the reader's price
  if (rec.last_fired_price != null && !(cur.price < Number(rec.last_fired_price))) continue;
  fired.push({ id: rec.id, price: cur.price, day, title: cur.title });
}

console.log(`alerts: ${keys.length} stored, ${queued.length} already queued, ${fired.length} firing`);
for (const f of fired) console.log('  ' + f.id + '  ' + f.price + '  ' + f.title);

if (DRY || !fired.length) process.exit(0);

const next = JSON.stringify([...queued, ...fired]);
writeFileSync('/tmp/pa-outbox.json', next);
wr(['kv', 'key', 'put', 'pa:outbox', '--path', '/tmp/pa-outbox.json']);
console.log(`alerts: queued ${fired.length}; the worker sends them on its next tick`);
