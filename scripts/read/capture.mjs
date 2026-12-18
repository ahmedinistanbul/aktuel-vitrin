// Write the file a browser read produces: data/<chain>.json.
//
// The reader (an agent driving our own browser) hands this script either the page
// markup it captured or the rows it extracted in the page. Everything this script
// writes is dated: the file carries the read time, and so does every row, because a
// price without the moment it was read is a claim nobody can check.
//
//   node scripts/read/capture.mjs --chain carrefoursa --html /tmp/page.html
//   node scripts/read/capture.mjs --chain carrefoursa --rows /tmp/rows.json --read-at 2026-12-19T07:40:00Z
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { parseCarrefoursa } from './parse-carrefoursa.mjs';

const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const chain = arg('chain');
const htmlPath = arg('html');
const rowsPath = arg('rows');
const readAt = new Date(arg('read-at', new Date().toISOString())).toISOString();
if (!chain || (!htmlPath && !rowsPath)) {
  console.error('usage: node scripts/read/capture.mjs --chain <carrefoursa> (--html FILE | --rows FILE) [--read-at ISO]');
  process.exit(2);
}

const PARSERS = { carrefoursa: parseCarrefoursa };
const SOURCES = {
  carrefoursa: 'https://www.carrefoursa.com/firsatlar/c/9002',
  teknosa: 'https://www.teknosa.com/tekno-firsat',
  vatan: 'https://www.vatanbilgisayar.com/kampanya',
};
// The label the site groups a chain's rows under. A chain that is not named here
// gets an empty label, which is the honest answer for a read nobody has made yet.
const CATALOGS = {
  carrefoursa: 'Fırsatlar',
  teknosa: 'Tekno Fırsat',
  vatan: 'Kampanyalar',
};
let items = [];
let cards = null;
let unpriced = 0;
if (rowsPath) {
  const raw = JSON.parse(readFileSync(rowsPath, 'utf8'));
  items = Array.isArray(raw) ? raw : (raw.items || []);
} else {
  const parser = PARSERS[chain];
  if (!parser) { console.error(`no parser for ${chain}`); process.exit(2); }
  const out = parser(readFileSync(htmlPath, 'utf8'));
  items = out.items;
  cards = out.cards;
  unpriced = out.unpriced || items.filter((i) => !i.price).length;
}
const priced = items.filter((i) => Number(i.price) > 0);
const doc = {
  chain,
  source_url: SOURCES[chain] || arg('source-url', ''),
  read_at: readAt,
  read_by: 'browser (our own session, one page, human pace)',
  catalog: CATALOGS[chain] || '',
  cards,
  unpriced,
  count: priced.length,
  items: priced.map((i) => ({ ...i, read_at: readAt })),
};
mkdirSync('data', { recursive: true });
writeFileSync(`data/${chain}.json`, JSON.stringify(doc, null, 1) + '\n');
console.log(`${chain}: ${priced.length} priced of ${items.length} rows, read ${readAt}`);
