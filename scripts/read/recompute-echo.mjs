// A surgical repair, not a rebuild.
//
// The unit price is computed at ingest and frozen into data/offers.json, so a fixed
// parser does not reach data that was already ingested: on 28 Dec 2026 the size fix in
// pipeline/size.mjs landed after vatan had been ingested, and 166 rows kept a gram size
// built from a title token (a "5 g" unit field echoed from "5G", an "8 g" from "8GB"), so
// a 99,999 TL phone printed 19,999,800 TL per kg. This clears exactly those rows.
//
// It touches a row only when its unit field is a copy of the title (5 g on a 5G title,
// 8 g on an 8GB title) AND the current parser finds no real size in the title. Measured
// on the 26,912-row file: 166 rows changed, every other row byte-identical, top level
// untouched. A wholesale recompute is NOT safe: the stored shape is {qty, unit, base}
// while readSize assumes {qty, base}, and a blanket pass nulls 11,392 correct sizes.
//
// Usage: node scripts/read/recompute-echo.mjs data/offers.json [out.json]
import fs from 'node:fs';
import { parseSize } from '../../pipeline/size.mjs';

const [inPath, outPath] = process.argv.slice(2);
if (!inPath) throw new Error('usage: node scripts/read/recompute-echo.mjs <offers.json> [out.json]');
const src = JSON.parse(fs.readFileSync(inPath, 'utf8'));
const offers = src.offers || [];
const netEcho = /^[345]\s?g$/i;
const storEcho = /^\d{1,4}\s?g$/i;
let fixed = 0;
const byStore = {};
for (const o of offers) {
  const unit = String(o.unit || '').trim();
  const title = String(o.title || '');
  const isEcho = netEcho.test(unit) || (storEcho.test(unit) && /\b\d+\s?(gb|tb)\b/i.test(title));
  if (!isEcho) continue;
  const size = parseSize(title, unit);
  if (size.grams || size.litres) continue;
  if (!o.size && !o.unit_price && !o.size_text) continue;
  o.size = null;
  o.unit_price = null;
  o.size_text = null;
  fixed++;
  byStore[o.store] = (byStore[o.store] || 0) + 1;
}
src.offers = offers;
if (outPath) fs.writeFileSync(outPath, JSON.stringify(src) + '\n');
console.log(JSON.stringify({ rows: offers.length, fixed, byStore }));
