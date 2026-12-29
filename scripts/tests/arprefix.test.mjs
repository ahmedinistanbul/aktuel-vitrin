// The Arabic prefix redirects on every shape it can arrive in, not only the offer one.
//
// Arabic is the default language and every Arabic page has a plain address, so /ar/...
// is never built. The offer address was handled in the middleware and redirected; the
// rest of the prefix was left to two rules at the end of _redirects - /ar/ and /ar/* -
// and those never shipped: Pages keeps the first 2,000 static rules and drops the tail
// without saying so, and this file is over that limit.
//
// Measured on the live site, build 644f8087, 27 Dec:
//   /ar/offer/bim-74865/  301 -> /offer/bim-74865/   (middleware, worked)
//   /ar/                  404
//   /ar/brand/pinar/      404
//   /ar/catalog/bim/2026-W51/ 404
//   /ar/store/bim/        404
//   /ar/aktuel/           404
// The sitemap before this build listed those shapes - 944 brand and 53 catalog addresses
// under /ar/ - so each one was a link a search engine already knew that ended on a 404
// instead of the page it named.
//
// Run: node scripts/tests/arprefix.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const mw = readFileSync('functions/_middleware.js', 'utf8');
const build = readFileSync('build.mjs', 'utf8');

check('the middleware matches the whole prefix, not just the offer shape',
  mw.includes('const arPrefix = url.pathname.match(/^\\/ar(\\/.*)?$/);'), true);
check('and redirects permanently to the plain path, keeping the query string',
  mw.includes("Response.redirect(new URL((arPrefix[1] || '/') + url.search, url).toString(), 301)"), true);
check('the redirect runs before the prototype and the static site can answer',
  mw.indexOf('const arPrefix') < mw.indexOf('const m = url.pathname.match(/^\\/(ar|en|tr|ru|fa|de|fr|es|ur)\\/offer\\/'), true);

// The rule itself, run over the shapes measured on the live site.
const RE = /^\/ar(\/.*)?$/;
const target = (path, search = '') => {
  const m = path.match(RE);
  return m ? (m[1] || '/') + search : null;
};
const cases = [
  ['/ar/offer/bim-74865/', '/offer/bim-74865/'],
  ['/ar/offer/bim-74865', '/offer/bim-74865'],
  ['/ar/', '/'],
  ['/ar', '/'],
  ['/ar/brand/pinar/', '/brand/pinar/'],
  ['/ar/catalog/bim/2026-W51/', '/catalog/bim/2026-W51/'],
  ['/ar/store/bim/', '/store/bim/'],
  ['/ar/chat/', '/chat/'],
  ['/ar/aktuel/', '/aktuel/'],
];
for (const [from, to] of cases) check(`${from} redirects to ${to}`, target(from), to);
check('a query string survives the redirect', target('/ar/brand/pinar/', '?page=2'), '/brand/pinar/?page=2');
check('a path that only starts with those two letters is not a language', target('/araclar/'), null);
check('an English offer address is left alone', target('/en/offer/bim-74865/'), null);
check('the root is left alone', target('/'), null);

check('the build no longer writes the two rules that never shipped',
  !build.includes("redir.push('/ar/* /:splat 301')") && !build.includes("redir.push('/ar/ / 301')"), true);
// The build stopped warning about this and started refusing: a 2,444-rule file on 28 Dec
// answered 404 for every rule in it, so a file past the limit is not trimmed, it is
// ignored. The assertion kept looking for the console.error that was replaced.
check('and refuses to publish when _redirects outgrows the 2,000 rules Pages keeps',
  build.includes('if (redir.length > 2000) {') && build.includes('_redirects has ${redir.length} rules, over the 2,000'), true);

console.log(`arprefix: ${pass}/${pass} passed`);
