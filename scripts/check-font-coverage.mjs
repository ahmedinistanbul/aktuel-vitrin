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
  for (const o of data.offers || data) {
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

// Russian is served by the system font stack on purpose: the four web fonts are the
// Arabic and Latin faces, and a Cyrillic webfont would be a fifth file for a language
// that reads fine in the platform's own font. Cyrillic text is therefore allowed to
// be uncovered; nothing else is.
// Combining marks (U+0300-U+036F) attach to the base letter and take its font; a
// decomposed "İ" in a Turkish title is the case this covers.
const COMBINING = (c) => c >= 0x0300 && c <= 0x036f;
const CYRILLIC = (c) => (c >= 0x0400 && c <= 0x04ff) || (c >= 0x0500 && c <= 0x052f) || c === 0x0451 || c === 0x0401;
const missing = [...used].filter((c) => c !== 0x20 && c !== 0x09 && c !== 0x0a && !covered.has(c) && !CYRILLIC(c) && !COMBINING(c));
if (missing.length) problems.push(`${missing.length} character(s) in neither shipped font: ${missing.map((c) => String.fromCodePoint(c) + ' U+' + c.toString(16).toUpperCase()).join(', ')}`);

if (problems.length) {
  for (const p of problems) console.error('font coverage: ' + p);
  process.exit(1);
}
console.log(`font coverage: ${used.size} characters used, all covered by ${Object.keys(manifest).length} shipped fonts`);
