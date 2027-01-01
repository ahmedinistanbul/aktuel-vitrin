// Every character the site can print must exist in one of the fonts it ships.
//
// The Arabic font was a 166 KB variable font (weights 100-900) and the browser
// downloaded all of it before the product picture, so the build now ships two static
// weights of it. Cutting the weight axis is safe; dropping codepoints is not, and a
// missing glyph stays invisible until a shopper reads a word in a fallback face.
//
// This reads the characters the catalogue and the interface actually use and fails
// the build when one of them is in neither font. Coverage comes from
// site/fonts/coverage.json, generated once per font change (fontTools): each entry
// carries the font's sha256, so a font swapped without regenerating the manifest
// fails here instead of quietly passing on stale coverage.
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { stripUnprintable } from './ingest/printable.mjs';

const manifest = JSON.parse(readFileSync('site/fonts/coverage.json', 'utf8'));
const covered = new Set();
const problems = [];
for (const [name, info] of Object.entries(manifest)) {
  const file = `site/fonts/${name}.woff2`;
  if (!existsSync(file)) { problems.push(`${file} is missing`); continue; }
  const sha = createHash('sha256').update(readFileSync(file)).digest('hex');
  if (sha !== info.sha256) { problems.push(`${file} changed without regenerating site/fonts/coverage.json (sha256 ${sha.slice(0, 12)} != ${info.sha256.slice(0, 12)})`); continue; }
  for (const [a, b] of info.ranges) for (let c = a; c <= b; c++) covered.add(c);
}

const used = new Set();
const add = (s) => { for (const ch of String(s || '')) used.add(ch.codePointAt(0)); };
try {
  const data = JSON.parse(readFileSync('data/offers.json', 'utf8'));
  // The catalogue as the build will publish it, not as it sits on disk: ingest cleans a
  // character no font carries (scripts/ingest/printable.mjs), and a gate that reads the
  // uncleaned file fails a build that would have printed nothing of the kind. Run
  // 53204335375's build passed while the committed file still carried U+200B in two
  // Teknosa titles and U+2264 in five Vestel units, because the strip runs in the pipeline
  // and the file is written after it; ci, which builds from the committed file alone, died
  // on the same rows. Cleaning here is the same function, so the two cannot disagree.
  const rows = data.offers || data;
  const cleaned = stripUnprintable(rows);
  if (cleaned.rows) console.log(`font coverage: stripped ${cleaned.chars} character(s) from ${cleaned.rows} row(s) before measuring`);
  for (const o of rows) {
    for (const k of ['title', 'brand', 'unit', 'category', 'raw_category']) add(o[k]);
    add(o.store);
  }
} catch { /* a build without the catalogue still checks the interface */ }
try {
  const chains = JSON.parse(readFileSync('data/chains.json', 'utf8'));
  for (const v of Object.values(chains)) { add(v.name); add(v.scope); }
} catch {}
// The interface strings live in build.mjs's dictionaries: every quoted literal that
// carries a non-ASCII character is text a page can show.
try {
  const src = readFileSync('build.mjs', 'utf8');
  for (const m of src.matchAll(/'([^'\\\n]{1,200})'/g)) if (/[^\x00-\x7F]/.test(m[1])) add(m[1]);
} catch {}

// Every script the site prints has a shipped face now, so nothing is exempt: a
// character in no font fails the build. Combining marks (U+0300-U+036F) attach to the
// letter before them and take its font; a decomposed Turkish title is that case.
const COMBINING = (c) => c >= 0x0300 && c <= 0x036f;
const missing = [...used].filter((c) => c !== 0x20 && c !== 0x09 && c !== 0x0a && !covered.has(c) && !COMBINING(c));
if (missing.length) problems.push(`${missing.length} character(s) in neither shipped font: ${missing.map((c) => String.fromCodePoint(c) + ' U+' + c.toString(16).toUpperCase()).join(', ')}`);

if (problems.length) {
  for (const p of problems) console.error('font coverage: ' + p);
  process.exit(1);
}
console.log(`font coverage: ${used.size} characters used, all covered by ${Object.keys(manifest).length} shipped fonts`);
