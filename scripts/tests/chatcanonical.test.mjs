// The chat page's canonical, hreflang alternates and structured data must name the
// origin the rest of the site names. They did not: chat-build.mjs defaulted SITE to
// pages.dev and ran with no SITE from the pipeline, so /chat/ was the one page on
// oferta.com.tr whose canonical pointed at the old host. This pins the source
// contract, not the state of the world: the old host may appear exactly once, as the
// fallback constant, and every emitted URL must interpolate SITE.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const chat = readFileSync('chat-build.mjs', 'utf8');
const build = readFileSync('build.mjs', 'utf8');
let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

const PAGES = 'https://aktuel-vitrin.pages.dev';
const occurrences = chat.split(PAGES).length - 1;
ok(occurrences === 1, `chat-build.mjs names the old host ${occurrences} times, expected exactly 1 (the SITE_PAGES fallback)`);

const constLine = chat.match(/const SITE_PAGES = '([^']+)';/);
ok(constLine && constLine[1] === PAGES, 'chat-build.mjs SITE_PAGES is the old host');
ok(build.includes(`const SITE_PAGES = '${PAGES}';`), 'build.mjs and chat-build.mjs disagree on the fallback host');

ok(/const SITE_PREFERRED = 'https:\/\/oferta\.com\.tr';/.test(chat), 'chat-build.mjs preferred host is not oferta.com.tr');
ok(/process\.env\.SITE\s*\n?\s*\?/.test(chat) || /process\.env\.SITE \?/.test(chat), 'an explicit SITE is not honoured as given');
ok(chat.includes('siteAnswers(SITE_PREFERRED)'), 'chat-build.mjs no longer asks the preferred host whether it answers');

const canonical = chat.match(/<link rel="canonical" href="([^"]+)">/);
ok(canonical && canonical[1] === '${SITE}${pathFor(lang, \'chat\')}', `canonical is ${canonical ? canonical[1] : 'missing'}, expected \${SITE}\${pathFor(lang, 'chat')}`);

const alts = chat.match(/hreflang="\$\{l\}" href="([^"]+)"/);
ok(alts && alts[1].startsWith('${SITE}'), 'hreflang alternates do not interpolate SITE');

const ld = chat.match(/<script type="application\/ld\+json">(\{[^\n]+)<\/script>/);
ok(ld, 'no structured-data block found');
ok(ld[1].includes('"url":"${SITE}"'), 'structured data WebSite url does not interpolate SITE');
ok(!ld[1].includes(PAGES), 'structured data still hardcodes the old host');

console.log(`chatcanonical: ${n} checks passed`);
