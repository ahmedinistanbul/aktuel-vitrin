// The sitemap must list the pages a visitor can actually reach as a 200 canonical, and
// every language that is built, linked and indexable must be in it.
//
// Measured on the live 40 sub-sitemaps on 26 Dec: 686 compare URLs each for root (Arabic),
// en, tr and ru, and exactly one each for de, ur, fa, es and fr - those five being the
// compare hub, which 301s to /en/compare/. A sitemap that lists a redirect is a sitemap
// telling Google to crawl a URL it will not find, and Russian being built while absent
// from the sitemap throws away real pages.
// Run: node scripts/tests/sitemaplangs.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const build = readFileSync('build.mjs', 'utf8');

check('the sitemap carries the four languages that are built',
  build.includes("const SITEMAP_LANGS = ['ar', 'en', 'tr', 'ru'];"), true);
check('and not the five top-only ones',
  /const SITEMAP_LANGS = \[[^\]]*\];/.test(build) && !/'fa'/.test(build.match(/const SITEMAP_LANGS = \[[^\]]*\];/)[0]), true);
check('every sitemap writer filters by that list',
  build.includes('.filter((l) => SITEMAP_LANGS.includes(l))'), true);
// 29 Dec: the sitemap stopped nominating offer pages. They churn every week, 710 of them
// sat in Search Console as crawled and left out, and they stay reachable and crawlable -
// they are simply not submitted. What is submitted is what stays.
check('no offer address is written into the sitemap any more',
  !build.includes("'offer/' + o.id") && !build.includes('const offerLangs = LANGS;'), true);
check('the sitemap is one file per language and type',
  build.includes('sitemap-${f.lang}-${f.type}.xml'), true);
check('a brand page is nominated only in the four languages that carry a brand layer',
  build.includes('const langsForType = (type) => (type === \'brands\' || type === \'catalogs\' ? DEEP_LANGS : LANGS);'), true);
// The compare pages exist in four languages; a top-only language must never reach the
// sitemap through the compare path.
check('compare pages are limited to the languages they are built in',
  build.includes('const COMPARE_LANGS = LANGS.filter((l) => !TOP_ONLY.includes(l));'), true);

// The five foreign compare hubs are still in the live sitemap on 26 Dec and still 301 to
// /en/compare/: /de/compare/, /fr/compare/, /es/compare/, /fa/compare/, /ur/compare/.
// They are compareHub routes, which the top-only rule lets through, so they need their own.
check('the five top-only compare hubs stay out of the sitemap',
  build.includes("if (route.kind === 'compareHub' && TOP_ONLY.includes(l)) continue;"), true);

// 26 Dec: three kinds of URL leave the sitemap on their own numbers, and every entry keeps
// an x-default.
check('search pages leave the sitemap', build.includes("if (route.kind === 'search' || route.kind === 'compare' || route.kind === 'page') continue;"), true);
check('every entry carries an x-default',
  build.includes("+ `\\n    <xhtml:link rel=\"alternate\" hreflang=\"x-default\" href=\"${sitemapLink('ar')}\"/>`;"), true);
check('category pages are listed for the five top-only languages',
  build.includes("&& route.kind !== 'cat') continue;"), true);
check('and a category index exists in every language',
  build.includes('writeFileSync(dir + \'/index.html\', pageCatHub(lang));'), true);

// Two writers build a sitemap in build.mjs: the fallback one and the one that ships when
// SITEMAP=1. On 29 Dec a fix went into the fallback and the live /search/ URL survived a
// whole deploy, so the check names the shipping writer's own skip line.
check('the shipping sitemap writer drops the search index too',
  build.includes("if (route.kind === 'search' || route.kind === 'searchIndex' || route.kind === 'compare' || route.kind === 'page') continue;"), true);
check('and the fallback writer skips it as well',
  (build.match(/route\.kind === 'search' \|\| route\.kind === 'searchIndex'/g) || []).length >= 3, true);

console.log(`sitemap languages: ${pass} checks passed`);
