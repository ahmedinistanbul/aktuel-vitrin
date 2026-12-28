// A _redirects file past Cloudflare's limit is not a file with a trimmed tail.
//
// On 28 Dec 2026 the file had 2,444 rules against a limit of 2,000 static rules, and the
// build printed "Pages keeps 2000, so 444 will be dropped" - an inference written as a
// fact. The measured behaviour was worse: every rule was inert. /api/ingest-status.json,
// the first line of the file, answered 404 on the live domain, and so did all 141 old
// comparison slugs, including the ones inside the first 2,000.
//
// So the comparison redirects moved out of the file and into the middleware, the build
// refuses to publish a file over the limit, and this test holds both in place.
// Run: node scripts/tests/redirectcap.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const build = readFileSync('build.mjs', 'utf8');
const mw = readFileSync('functions/_middleware.js', 'utf8');

check('the build no longer imports the rule generator', /compareRedirectRules/.test(build), false);
check('the comparison map is published as data', build.includes("writeFileSync('dist/data/compare-redirects.json'"), true);
check('an over-limit file stops the build instead of shipping',
  /if \(redir\.length > 2000\) \{\s*\n\s*throw new Error/.test(build), true);
check('and the error says what the measurement was',
  build.includes('every rule in a 2,444-rule file answered 404'), true);
check('the old "will be dropped" line is gone', /will be dropped/.test(build), false);

// The id redirects left the file too: five rules a pair, and the map grew from 360 pairs
// to 1,271 in one day, which is 6,355 rules on its own.
check('no per-id redirect rule is written', /redir\.push\(`\/offer\/\$\{from\}/.test(build), false);
check('the id map is published as data', build.includes("writeFileSync('dist/data/id-redirects.json'"), true);
const proto = readFileSync('functions/_proto.js', 'utf8');
const goneAt = proto.indexOf('async function goneToStore');
assert.ok(goneAt > 0, 'goneToStore is still the fallback for an id the catalogue lost');
const gone = proto.slice(goneAt, proto.indexOf('\n}', goneAt));
check('a moved offer is answered before the store page', gone.indexOf('idRedirectMap') < gone.indexOf('offer-ui.json'), true);
check('the move keeps the language', gone.includes("lang === 'ar' ? '/offer/'"), true);
check('the move is a 301', gone.includes('x-proto-moved'), true);

// A pair can point at an id that moved again, and a cycle is possible when two ids left at
// different times. The loop that resolves the chain is run here as the shipped code.
const loopAt = proto.indexOf('let moved = String(id);');
const loopEnd = proto.indexOf('if (moved && moved !== String(id))', loopAt);
assert.ok(loopAt > 0 && loopEnd > loopAt, 'the chain resolver is in goneToStore');
const resolve = new Function('id', 'map', proto.slice(loopAt, loopEnd) + '\n  return moved && moved !== String(id) ? moved : null;');
check('one hop lands on the new id', resolve('a', { a: 'b' }), 'b');
check('a second hop is followed in the same response', resolve('a', { a: 'b', b: 'c' }), 'c');
check('a cycle is not followed at all', resolve('a', { a: 'b', b: 'a' }), null);
check('a self pair is not a move', resolve('a', { a: 'a' }), null);
check('an unmapped id falls through to the store page', resolve('a', {}), null);
check('the walk is bounded', proto.includes('hop < 4'), true);

// Pages cannot proxy an external domain from _redirects, so the two API paths are proxied
// in the middleware instead. A 200 rule to the worker host is valid-looking and inert.
check('no external proxy rule is left in site/_redirects', /https:\/\/aktuel-vitrin-api/.test(readFileSync('site/_redirects', 'utf8')), false);
check('the middleware proxies the two API paths', mw.includes("new Set(['/api/ingest-status.json', '/api/meta.json'])"), true);
check('the proxy is reached before the static lookup', mw.indexOf('API_ALIASES.has(url.pathname)') < mw.indexOf('await context.next()'), true);
check('a proxy failure is a 502, not a 404', mw.includes("status: 502"), true);

// The middleware answers an old comparison address from the map, in the reader's language.
check('the middleware reads the map', mw.includes("'/data/compare-redirects.json'"), true);
const at = mw.indexOf('const CMP_OLD =');
assert.ok(at > 0, 'the comparison path pattern is in the middleware');
const re = eval(mw.slice(at + 'const CMP_OLD = '.length, mw.indexOf('\n', at)).replace(/;$/, ''));

const shape = (p) => { const m = p.match(re); return m ? [m[1] || 'ar', m[2]] : null; };
check('a bare comparison path is Arabic', shape('/compare/abc-1x2/'), ['ar', 'abc-1x2']);
check('a prefixed comparison path keeps its language', shape('/tr/compare/abc-1x2/'), ['tr', 'abc-1x2']);
check('the trailing slash is optional', shape('/en/compare/abc-1x2'), ['en', 'abc-1x2']);
check('the five top-only languages are not caught here', shape('/fa/compare/abc-1x2/'), null);
check('the index itself is not a slug', shape('/tr/compare/'), null);
check('an offer path is not a comparison path', shape('/tr/offer/abc/'), null);

check('the target keeps the language prefix off for Arabic',
  mw.includes("const pre = lang === 'ar' ? '' : '/' + lang;"), true);
check('a compare target keeps the language', mw.includes('`${pre}/compare/${t.slug}/`'), true);
check('an offer target is encoded', mw.includes('`${pre}/offer/${encodeURIComponent(t.id)}/`'), true);

console.log(`redirect cap: ${pass} checks passed`);
