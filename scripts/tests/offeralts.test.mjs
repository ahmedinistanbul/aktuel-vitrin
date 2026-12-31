// One address for an offer page, and which one is primary.
//
// 28 Dec: the sitemap <loc>, the built page and the edge renderer name /tr/offer/<id>/
// as the product's primary address and as x-default, because the site sells to Turkey
// and the Arabic base was being kept for 917 offer URLs. The plain /offer/<id>/ is still
// the Arabic alternate and still answers 200 in Arabic. This file pinned the older
// decision (plain path as x-default) and failed the 07:35 pipeline on 29 Dec at step 40
// after the change shipped - the test has to name the decision that is in force.
//
// Until 27 Dec the build named /ar/offer/<id>/ as the canonical of the unprefixed
// document and declared no alternates on it, while the middleware served /ar/offer/<id>/
// with ten alternates and a canonical of its own: two addresses, one document, neither
// naming the other, and the sitemap listing the prefixed one while every card, breadcrumb
// and internal link used the plain one. Measured 27 Dec on /offer/bim-74865/: 200, Arabic
// html, self-canonical, zero alternates; /ar/offer/bim-74865/: 200, ten alternates,
// self-canonical.
//
// The decision (Ahmed, 27 Dec, via the site owner): the plain path is the Arabic address.
// These checks pin the three halves of it - the built document, the middleware (redirect
// and the alternates it writes for the other languages) and the sitemap.
// Run: node scripts/tests/offeralts.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const build = readFileSync('build.mjs', 'utf8');
const mw = readFileSync('functions/_middleware.js', 'utf8');
const proto = readFileSync('functions/_proto.js', 'utf8');
const pageOfferAll = build.slice(build.indexOf('function pageOfferAll'), build.indexOf('function pageOfferAll') + 4000);

check('the default offer page declares every language the middleware serves',
  pageOfferAll.includes('...LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${l === \'ar\' ? SITE + \'/offer/\' + o.id + \'/\' : `${SITE}/${l}/offer/${o.id}/`}">`)'), true);
// 31 Dec (Ahmed, via the site owner): Arabic is the default on every page type, so an
// offer's x-default is the plain address of the same page, /offer/<id>/, not /tr/offer/<id>/.
// hreflang="tr" still names the Turkish page.
check('and names the plain Arabic address as x-default',
  pageOfferAll.includes('`<link rel="alternate" hreflang="x-default" href="${SITE}/offer/${o.id}/">`'), true);
check('the default page canonicalises to itself',
  pageOfferAll.includes("const url = SITE + '/offer/' + o.id + '/';") && pageOfferAll.includes('`<link rel="canonical" href="${url}">`'), true);
check('and the document itself writes no redirect',
  !/status:\s*30[128]/.test(pageOfferAll), true);

check('the middleware redirects the prefixed Arabic address to the plain one',
  mw.includes('const arPrefix = url.pathname.match(/^\\/ar(\\/.*)?$/);')
  && mw.includes("Response.redirect(new URL((arPrefix[1] || '/') + url.search, url).toString(), 301)"), true);
check('the redirect runs before the prototype and the static site can answer',
  mw.indexOf('const arPrefix') < mw.indexOf('const m = url.pathname.match(/^\\/(ar|en|tr|ru|fa|de|fr|es|ur)\\/offer\\/'), true);
check('the middleware strips every alternate before writing its own',
  mw.includes('<link rel="alternate" hreflang="[^"]*" href="[^"]*">'), true);
check('the middleware writes ten, naming the plain Arabic path for x-default',
  mw.includes('href="${l === \'ar\' ? `${origin}/offer/${id}/` : `${origin}/${l}/offer/${id}/`}"')
  && mw.includes('hreflang="x-default" href="${origin}/offer/${id}/"'), true);

check('the prototype writes the same ten on a rendered page, plain or not',
  proto.includes("const offerAlt = (l) => (l === 'ar' ? SITE + offerPath(o.id) : `${SITE}/${l}/offer/${encodeURIComponent(o.id)}/`);")
  && proto.includes("+ `\\n<link rel=\"alternate\" hreflang=\"x-default\" href=\"${offerAlt('ar')}\">`"), true);
check('and its category, list and store alternates name the plain path for Arabic',
  proto.includes("const catAlt = (l) => SITE + '/' + (l === 'ar' ? '' : l + '/')")
  && proto.includes("const listAlt = (l) => SITE + '/' + (l === 'ar' ? '' : l + '/')")
  && proto.includes("const storeAlt = (l) => SITE + '/' + (l === 'ar' ? '' : l + '/')"), true);

// The offer page itself still declares all nine alternates (the checks above), but from
// 29 Dec the sitemap does not list the address at all: an offer page is a week's price.
check('the sitemap no longer lists an offer address',
  !build.includes("+ 'offer/' + o.id + '/'"), true);
check('and no code writes the prefixed Arabic offer address any more',
  !/SITE \+ '\/ar\/offer\//.test(build) && !/origin\}\/ar\/offer\//.test(mw), true);

console.log(`offer alternates: ${pass} checks passed`);
