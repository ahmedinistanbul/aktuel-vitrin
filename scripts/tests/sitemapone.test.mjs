// One address per page in the sitemap, not one per language.
//
// On 28 Dec the sitemap listed 112,280 URLs against 7,847 built pages: four copies of
// every one of 26,813 offers (plain, en, tr, ru), four of every brand, catalog and
// store. Google had indexed 2.32K of them and said 652 more were crawled and left out,
// and Search Console reported the sitemap as "Couldn't fetch" while all 23 parts
// answered 200 - the list was asking for four times the crawl the site could earn.
//
// A page's other languages are still named, as the hreflang alternates inside its one
// entry, which is how a search engine finds them. An offer with no picture leaves: a
// price and a title with nothing to look at is not a page worth a crawl.
// Run: node scripts/tests/sitemapone.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const src = readFileSync(new URL('../../build.mjs', import.meta.url), 'utf8');

// The offer loop writes the plain address once and keeps every language as an alternate.
// Since 28 Dec the offer entry is written at the Turkish address: the site sells to
// Turkey and the Arabic base as primary left Turkish at 16 of 917 indexed offer URLs,
// 1.7 percent, in the market the site sells to. No URL moves and nothing redirects - the
// plain /offer/<id>/ still serves Arabic and is still named, as the hreflang="ar"
// alternate.
check('the offer entry is written once, at the Turkish address',
  (src.match(/allUrls\.push\(`  <url>\\n    <loc>\$\{langUrl\('tr'\)\}<\/loc>/g) || []).length, 1);
check('and x-default names the address the entry is written at',
  /hreflang="x-default" href="\$\{langUrl\('tr'\)\}"/.test(src), true);
check('the plain Arabic address is still an alternate, not dropped',
  /offerLangs\.map\(\(l\) => `    <xhtml:link rel="alternate"/.test(src), true);
check('and an offer with no picture leaves the sitemap',
  src.includes('if (!o.image) continue;'), true);
check('the offer alternates still name every sitemap language',
  /offerLangs\.map\(\(l\) => `    <xhtml:link rel="alternate" hreflang="\$\{l\}" href="\$\{langUrl\(l\)\}"\/>`\)/.test(src), true);

// Every other kind writes one entry too: the loop is guarded down to the one language.
check('a route writes one entry, in the plain language',
  src.includes("if (l !== (langs.includes('ar') ? 'ar' : langs[0])) continue;"), true);
check('and the route entry keeps its alternates',
  (src.match(/const alts = langs\.map\(\(l\) => `    <xhtml:link rel="alternate"/g) || []).length >= 1, true);

console.log(`sitemapone: ${pass} checks passed`);
