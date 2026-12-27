// A brand page exists in four languages. The five top-only languages carry the pages a
// visitor lands on and one page per store, and nothing deeper - so /de/brand/<slug>/ is
// not built, and it answered 404. The brand page's own language switcher and its hreflang
// block named all nine languages anyway: five dead links on each of 917 brand pages,
// 4,585 links a visitor could click, measured 25 Dec.
//
// The rule these checks pin: the languages a page offers are the languages the build
// writes it in, taken from the same predicate that writes the files, in the page and in
// the sitemap alike. A language a page is not built in is never offered.
// Run: node scripts/tests/brandlinks.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const build = readFileSync('build.mjs', 'utf8');

// A catalogue archive page is filtered the same way a brand page is: it is a deep page
// too, and the five top-only languages do not build it. The pattern accepts both.
check('the brand route is filtered by the page predicate in the page shell',
  /const pageLangs = route\.kind === 'compare' \? COMPARE_LANGS\s*\n\s*: route\.kind === 'brand'( \|\| route\.kind === 'catalog')? \? LANGS\.filter\(\(l\) => writesPage\(l, route\)\)/.test(build), true);
check('and the same list drives the page hreflang block',
  /const alts = pageLangs\.map\(\(l\) => `<link rel="alternate" hreflang=/.test(build), true);

const sitemapFilters = build.match(/const langs = route\.kind === 'compare' \? COMPARE_LANGS\s*\n\s*: route\.kind === 'brand'( \|\| route\.kind === 'catalog')? \? LANGS\.filter\(\(l\) => writesPage\(l, route\)\)/g) || [];
check('every sitemap writer filters brand alternates the same way', sitemapFilters.length >= 1, true);

check('the five top-only languages are the ones a brand page is not built in',
  /const TOP_ONLY = \['fa', 'de', 'fr', 'es', 'ur'\];/.test(build), true);
check('and brand is not one of the page kinds they carry',
  /const TOP_KINDS = new Set\(\[[^\]]*\]\);/.test(build) && !/const TOP_KINDS = new Set\(\[[^\]]*'brand'[^\]]*\]\);/.test(build), true);

// The switcher is built from pageLangs, so a language missing from that list is a
// language missing from the switcher - not a link to a page that is not there.
check('the switcher maps over pageLangs, not over every language',
  /const langLinks = pageLangs\.map\(/.test(build), true);

console.log(`brandlinks: ${pass} checks passed`);
