// The sitemap dedupe at the size it actually runs: 200,000 blocks, the five top-only
// languages doubled, and the same order kept. The first version spread the array into one
// push and died with "Maximum call stack size exceeded" on a real run, after every gate
// had passed - a test that never saw 200,000 rows would not have caught it.
import { dedupeSitemapBlocks } from '../sitemap-urls.mjs';

const block = (loc) => `  <url>\n    <loc>${loc}</loc>\n    <lastmod>2026-12-26</lastmod>\n  </url>`;
const LANGS = ['ar', 'en', 'tr', 'ru', 'fa', 'de', 'fr', 'es', 'ur'];
const blocks = [];
for (let i = 0; i < 20000; i += 1) {
  for (const l of LANGS) blocks.push(block(`https://oferta.com.tr/${l}/offer/item-${i}/`));
}
// Every top-only language appears twice, exactly as the live file had it.
const topOnly = ['fa', 'de', 'fr', 'es', 'ur'];
for (let i = 0; i < 20000; i += 1) {
  for (const l of topOnly) blocks.push(block(`https://oferta.com.tr/${l}/offer/item-${i}/`));
}
let out;
try {
  out = dedupeSitemapBlocks(blocks);
} catch (e) {
  console.error('sitemap: dedupe threw on ' + blocks.length + ' blocks: ' + e.message);
  process.exit(1);
}
const fail = [];
const total = 20000 * (LANGS.length + topOnly.length);
if (blocks.length !== total) fail.push(`expected ${total} blocks, built ${blocks.length}`);
if (out.length !== 20000 * LANGS.length) fail.push(`expected ${20000 * LANGS.length} unique, got ${out.length}`);
if (new Set(out).size !== out.length) fail.push('output still holds duplicates');
if (out[0] !== blocks[0]) fail.push('order changed: the first block is not the first in');
if (!out.every((b) => /<loc>https:\/\/oferta\.com\.tr\//.test(b))) fail.push('a block lost its loc');
if (fail.length) {
  console.error('sitemap: ' + fail.length + ' failed');
  for (const f of fail) console.error('  FAIL ' + f);
  process.exit(1);
}
console.log(`sitemap: ${blocks.length} blocks -> ${out.length} unique, ${blocks.length - out.length} duplicates dropped, no stack error`);
