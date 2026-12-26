// The unprefixed offer address is the Arabic default: langBase('ar') is '/', so
// /offer/<id>/ and /ar/offer/<id>/ are the same document in the same language. The
// language address carried ten hreflang alternates; the default address carried none,
// with a canonical pointing at itself. Measured 26 Dec on /offer/bim-74865/: 200, Arabic
// html, self-canonical, zero alternates.
//
// The fix is the alternates, on the default address, naming the same nine language URLs
// the middleware serves. No redirect, no deletion: the language pages stay exactly as
// they are. These checks pin both halves - the block the build writes, and the
// middleware dropping it before writing its own, so no page names a language twice.
// Run: node scripts/tests/offeralts.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const build = readFileSync('build.mjs', 'utf8');
const mw = readFileSync('functions/_middleware.js', 'utf8');

check('the default offer page declares every language the middleware serves',
  build.includes('...LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${SITE}/${l}/offer/${o.id}/">`)'), true);
check('and names Arabic as x-default',
  build.includes('`<link rel="alternate" hreflang="x-default" href="${SITE}/ar/offer/${o.id}/">`'), true);
check('the default page still canonicalises to itself, so nothing is deleted or redirected',
  build.includes('`<link rel="canonical" href="${url}">`') && build.includes("const url = SITE + '/offer/' + o.id + '/';"), true);
check('the middleware strips every alternate before writing its own',
  mw.includes('<link rel="alternate" hreflang="[^"]*" href="[^"]*">'), true);
check('the middleware still writes the ten',
  mw.includes('...LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${origin}/${l}/offer/${id}/">`)')
  && mw.includes('hreflang="x-default" href="${origin}/ar/offer/${id}/"'), true);

console.log(`offer alternates: ${pass} checks passed`);
