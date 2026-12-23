// Split the catalogue into shards a Pages Function can read one at a time.
//
// A function that renders an offer page from data cannot parse the whole catalogue
// per request: measured 22 Dec 2026, JSON.parse of /data/page.json (3.1 MB, 9,598
// rows) costs 10.2 ms of CPU, which is the entire free-plan budget before any
// rendering happens. A shard of ~100 KB parses in about a third of a millisecond.
//
// Shards are cut by SIZE, not by count: a category that holds a third of the
// catalogue must not become one 400 KB shard. Every shard keeps the light fields a
// related-offers strip needs (id, title, category, price, store, image) and the
// full row, so a related offer can be rendered from the shard it is found in and
// its details read from its own shard when the link is followed.
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';

const MAX_SHARD_BYTES = 120 * 1024;
const OUT = process.argv[2] || 'proto-dist/data';
const src = JSON.parse(readFileSync(process.argv[3] || 'data/offers.json', 'utf8'));
const rows = Array.isArray(src) ? src : (src.offers || []);
if (!rows.length) { console.error('no offers to shard'); process.exit(2); }

const byId = new Map();
for (const o of rows) if (o && o.id) byId.set(String(o.id), o);
const groups = new Map();
for (const o of byId.values()) {
  const k = String(o.category || 'other');
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(o);
}

const shards = [];
let cur = [];
let curBytes = 2;
const flush = () => {
  if (!cur.length) return;
  shards.push(cur);
  cur = [];
  curBytes = 2;
};
for (const [, list] of [...groups.entries()].sort((a, b) => b[1].length - a[1].length)) {
  for (const o of list) {
    const bytes = Buffer.byteLength(JSON.stringify(o)) + 1;
    if (bytes > MAX_SHARD_BYTES) { flush(); shards.push([o]); continue; }
    if (curBytes + bytes > MAX_SHARD_BYTES) flush();
    cur.push(o);
    curBytes += bytes;
  }
}
flush();

if (existsSync(OUT)) rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const index = {};
let total = 0;
shards.forEach((list, n) => {
  const body = JSON.stringify(list);
  writeFileSync(`${OUT}/shard-${n}.json`, body);
  total += Buffer.byteLength(body);
  for (const o of list) index[String(o.id)] = n;
});
writeFileSync(`${OUT}/index.json`, JSON.stringify(index));
const sizes = shards.map((l) => Buffer.byteLength(JSON.stringify(l)));
console.log(`shards: ${shards.length} files, ${(total / 1e6).toFixed(2)} MB, rows ${byId.size}, largest ${(Math.max(...sizes) / 1024).toFixed(0)} KB, index ${(Buffer.byteLength(JSON.stringify(index)) / 1024).toFixed(0)} KB`);
