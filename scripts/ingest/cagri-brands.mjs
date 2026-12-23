// A brand map for Çağrı Market, built once and then kept up to date.
//
// Çağrı's listing API does not send a brand, but its product endpoint does
// (/product/product/id/{id}?platform=WEB returns brand.name). Fetching one page per
// product on every run would be 5407 requests, so this script keeps the answer in
// data/cagri-brands.json: it walks the listing for the ids on sale, fetches only the
// ids the map does not know yet, and writes the file after every batch so an
// interrupted run keeps what it already learned.
//
// It is NOT part of the pipeline: the pipeline reads data/cagri-brands.json when it is
// there and simply publishes without brands when it is not.
//
//   node scripts/ingest/cagri-brands.mjs            # fill in what is missing
//   node scripts/ingest/cagri-brands.mjs --limit 500 # stop after 500 new products
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const UA = 'AktuelVitrinBot/1.0 (+catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const LIST = 'https://api.cagri.com/product/product/all/WEB';
const PRODUCT = 'https://api.cagri.com/product/product/id/';
const OUT = 'data/cagri-brands.json';
const CONCURRENCY = 6;
const GAP_MS = 120;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const limitArg = process.argv.indexOf('--limit');
const LIMIT = limitArg > -1 ? Number(process.argv[limitArg + 1]) || 0 : 0;

function load() {
  if (!existsSync(OUT)) return { generated_at: null, brands: {} };
  try { return JSON.parse(readFileSync(OUT, 'utf8')); } catch { return { generated_at: null, brands: {} }; }
}

async function listIds() {
  const ids = [];
  const first = await (await fetch(`${LIST}?page=1`, { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/json' }, body: '{}' })).json();
  const count = Number(first.count) || 0;
  for (const p of first.data || []) ids.push(p.id);
  const pages = Math.ceil(count / 25);
  for (let n = 2; n <= pages; n++) {
    const r = await fetch(`${LIST}?page=${n}`, { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/json' }, body: '{}' });
    if (!r.ok) throw new Error(`listing HTTP ${r.status} on page ${n}`);
    const j = await r.json();
    for (const p of j.data || []) ids.push(p.id);
    await sleep(60);
  }
  return [...new Set(ids)];
}

async function brandOf(id) {
  try {
    const r = await fetch(`${PRODUCT}${id}?platform=WEB`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) return null;
    const j = await r.json();
    const b = j && j.brand;
    const name = b && (b.display_name || b.name);
    return name ? String(name).trim() : null;
  } catch { return null; }
}

const state = load();
const ids = await listIds();
const missing = ids.filter((id) => !(String(id) in state.brands));
console.log(`on sale ${ids.length}, known ${Object.keys(state.brands).length}, missing ${missing.length}`);
const todo = LIMIT ? missing.slice(0, LIMIT) : missing;
let done = 0, found = 0;
for (let i = 0; i < todo.length; i += CONCURRENCY) {
  const batch = todo.slice(i, i + CONCURRENCY);
  const names = await Promise.all(batch.map((id) => brandOf(id)));
  batch.forEach((id, k) => { state.brands[String(id)] = names[k] || null; if (names[k]) found++; done++; });
  state.generated_at = new Date().toISOString();
  if (!existsSync(dirname(OUT))) mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(state));
  await sleep(GAP_MS);
}
console.log(`fetched ${done}, with a brand ${found}, map size ${Object.keys(state.brands).length}`);
