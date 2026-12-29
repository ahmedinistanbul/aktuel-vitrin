// Build-time SEO gate. Runs over dist/ after a build and fails the publish if a
// page ships without the things search needs: a title, a description, a
// canonical, a complete hreflang set, parseable structured data, and sized images.
// Run: node scripts/seo-check.mjs [--limit 50]

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const limit = parseInt((args[args.indexOf('--limit') + 1] || '0'), 10) || 0;

// The origin this build publishes. It was hardcoded to the pages.dev address, which was
// the origin until 24 Dec 2026: when the canonical moved to oferta.com.tr, every sitemap
// URL stopped matching that string, so all 283,549 of them were reported as having no
// page and the gate refused a build that was correct. The build writes the origin it
// used to dist/data/site.json for the Functions, so the check reads the same fact from
// the same place instead of keeping a second copy that can go stale.
const SITE = (() => {
  try {
    const j = JSON.parse(readFileSync('dist/data/site.json', 'utf8'));
    if (j && typeof j.origin === 'string' && /^https?:\/\//.test(j.origin)) return j.origin.replace(/\/+$/, '');
  } catch { /* no site.json: fall back to the address the site had before the move */ }
  return 'https://oferta.com.tr';
})();

const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (name.endsWith('.html')) out.push(p);
  }
  return out;
};

const files = walk('dist');
const problems = [];
const seenTitles = new Map();
const LANGS = ['ar', 'en', 'tr'];

// A language-prefixed offer URL has no file of its own: functions/_middleware.js reads
// /offer/<id>/ and sends only the requested language, which is how one document serves
// four URLs inside the 20,000-file Pages limit. So a sitemap URL in any language is
// served by the unprefixed file, and a check that looks for dist/<lang>/offer/<id>/
// reports every offer page in the sitemap as missing. Measured 22 Dec 2026: that
// reported 38,452 "without a page" against a sitemap whose 24 sampled URLs all
// answered 200 on the live site.
// Every language the sitemap writes, not only the four the offer pages are built for.
// The five top-only languages were left out, so /fa/offer/..., /de/offer/..., /fr/...,
// /es/... and /ur/... were each reported as "without a page" - 202,220 of them on 26 Dec -
// while the middleware serves them from the same unprefixed file.
const LANG_OFFER = /^\/(ar|en|tr|ru|fa|de|fr|es|ur)\/offer\/([^/]+)\/?$/;
const fileFor = (p) => {
  const m = String(p).match(LANG_OFFER);
  const q = m ? `/offer/${m[2]}/` : String(p);
  return 'dist' + (q.endsWith('/') ? q + 'index.html' : q);
};

const attr = (html, re) => (html.match(re) || [])[1] || '';

const links = new Map();
let checked = 0;
for (const f of files) {
  if (limit && checked >= limit) break;
  checked++;
  if (f.endsWith('/404.html')) continue;
  const html = readFileSync(f, 'utf8');
  const url = '/' + f.replace(/^dist\//, '').replace(/index\.html$/, '');

  // The links this page carries, kept so the run can say whether a crawler can walk
  // to it. Only <a href> counts: a canonical or an hreflang is a statement about a
  // page, not a way in.
  {
    const targets = new Set();
    for (const a of html.matchAll(/<a\b[^>]*\shref="([^"]+)"/g)) {
      let h = a[1];
      if (!h || h.startsWith('#') || /^(mailto:|tel:|javascript:|data:)/i.test(h)) continue;
      if (/^https?:\/\//i.test(h)) {
        if (!h.startsWith(SITE)) continue;
        h = h.slice(SITE.length) || '/';
      }
      if (!h.startsWith('/')) continue;
      h = h.split('#')[0].replace(/\?.*$/, '');
      if (!h) h = '/';
      if (!h.endsWith('/') && !/\.[a-z0-9]+$/i.test(h)) h += '/';
      targets.add(h);
    }
    links.set(url, targets);
  }
  const title = attr(html, /<title>([^<]*)<\/title>/i).trim();
  if (!title) problems.push({ url, problem: 'no <title>' });
  const desc = attr(html, /<meta name="description" content="([^"]*)"/i).trim();
  if (!desc) problems.push({ url, problem: 'no meta description' });
  else if (desc.length < 50) problems.push({ url, problem: `meta description too short (${desc.length})` });

  const canonical = attr(html, /<link rel="canonical" href="([^"]*)"/i);
  if (!canonical) problems.push({ url, problem: 'no canonical' });

  const alts = [...html.matchAll(/<link rel="alternate" hreflang="([a-z-]+)" href="([^"]*)"/g)].map((m) => m[1]);
  // An offer page is one URL carrying every language inside it (div.langsec per
  // language, chosen in the browser), so there are no separate language URLs to
  // declare: ?lang= is the same document. Declaring four alternates that all resolve
  // to one Arabic-by-default document is what a search engine reads as duplicate
  // language versions. Such a page is checked for its canonical only; every other
  // page still has to declare each language.
  const oneUrlManyLanguages = /class="langsec"/.test(html);
  // A page that declares its own alternate set (data-alt-langs) is checked against that
  // set: the Turkish blog has no Arabic or English version, and declaring one would be a
  // lie a search engine acts on.
  const declared = (html.match(/data-alt-langs="([a-z,-]+)"/) || [])[1];
  const want = declared ? declared.split(',') : LANGS;
  const missing = oneUrlManyLanguages ? [] : want.filter((l) => !alts.includes(l));
  if (missing.length) problems.push({ url, problem: `hreflang missing ${missing.join(',')}` });

  // A tag that is never closed swallows whatever follows it. An unterminated
  // <link rel="icon" href="data:..."> ate the JSON-LD script on every shell page:
  // the regex above still found a parseable block in the raw string, while the
  // browser rendered that JSON as visible text and the page shipped with no
  // structured data at all. So the head's tags must be closed, and nothing may be
  // escaped into text where a script was meant.
  if (/&lt;script/i.test(html)) problems.push({ url, problem: 'a script tag is escaped into visible text' });
  for (const line of html.split('\n')) {
    if (line.startsWith('<link') && !line.trimEnd().endsWith('>')) problems.push({ url, problem: 'unclosed <link> tag' });
  }

  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  if (!blocks.length) problems.push({ url, problem: 'no JSON-LD' });
  for (const b of blocks) {
    try {
      const j = JSON.parse(b);
      if (j['@type'] === 'Product' && j.offers) {
        if (!j.offers.price || !j.offers.priceCurrency) problems.push({ url, problem: 'Product offer missing price or currency' });
        // We never invent a validity date: an offer with no catalogue end date (or a
        // live shelf price) simply has none. Reported, not fatal.
        if (!j.offers.validThrough && url.includes('/offer/')) problems.push({ url, problem: 'no validThrough (no catalogue end date for this offer)' });
      }
    } catch { problems.push({ url, problem: 'JSON-LD does not parse' }); }
  }

  const imgs = [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
  for (const tag of imgs.slice(0, 40)) {
    if (!/\bwidth=/.test(tag) || !/\bheight=/.test(tag)) { problems.push({ url, problem: 'img without width/height' }); break; }
  }

  const key = title.toLowerCase();
  if (title) seenTitles.set(key, (seenTitles.get(key) || 0) + 1);
}

// Can a crawler walk to every page? A page nothing links to is only found through the
// sitemap, and a page in neither is invisible. This follows the links the built pages
// actually carry, starting at the home page, and counts what is never reached.
{
  const reached = new Set();
  const queue = ['/'];
  while (queue.length) {
    const p = queue.pop();
    if (reached.has(p)) continue;
    reached.add(p);
    for (const t of links.get(p) || []) if (!reached.has(t)) queue.push(t);
  }
  const pages = [...links.keys()];
  const unreached = pages.filter((p) => !reached.has(p));
  const kind = {};
  for (const p of unreached) {
    const k = '/' + (p.split('/').filter(Boolean)[0] || '(home)');
    kind[k] = (kind[k] || 0) + 1;
  }
  const top = Object.entries(kind).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ${n}`).join(', ');
  console.log(`links: ${pages.length} pages, ${reached.size} reachable from the home page, ${unreached.length} never linked${top ? ` (${top})` : ''}`);
}

// A page that returns 404 must not be in the sitemap, and every sitemap URL must
// exist as a file in this build.
try {
  const sm = readFileSync('dist/sitemap.xml', 'utf8');
  const locs = (body) => [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  // The sitemap is a sitemapindex: sitemap.xml names the child files and the page
  // URLs live in them. Reading the index alone checked three child files and called
  // them "3 URLs", so the orphan check covered nothing; the pages it exists to check
  // were never looked at.
  let urls = locs(sm);
  if (/<sitemapindex/.test(sm)) {
    urls = [];
    for (const child of locs(sm)) {
      const childPath = 'dist/' + child.replace(/^https?:\/\/[^/]+\//, '');
      urls.push(...locs(readFileSync(childPath, 'utf8')));
    }
  }
  const missing = [];
  for (const u of urls) {
    const path = u.replace(SITE, '').replace(/\?.*$/, '');
    const file = fileFor(path);
    try { statSync(file); } catch { missing.push(path); }
  }
  if (missing.length) problems.push({ url: '/sitemap.xml', problem: `${missing.length} sitemap URLs have no page (e.g. ${missing.slice(0, 3).join(', ')})` });
  console.log(`sitemap: ${urls.length} URLs, ${missing.length} without a page`);
} catch { problems.push({ url: '/sitemap.xml', problem: 'sitemap missing from the build' }); }

// robots.txt is the other half of discovery: the sitemap is only found because
// robots.txt points at it, so a build that ships one without the other publishes a
// sitemap nothing asks for. A whole-site Disallow is the same failure with a worse
// symptom, and it is one line away from the rule that points at the sitemap.
try {
  const robots = readFileSync('dist/robots.txt', 'utf8');
  const sitemapLine = new RegExp('^Sitemap:\\s*' + SITE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/sitemap\\.xml\\s*$', 'm');
  if (!sitemapLine.test(robots)) {
    problems.push({ url: '/robots.txt', problem: 'robots.txt has no Sitemap line for this site' });
  }
  if (/^Disallow:\s*\/\s*$/m.test(robots)) problems.push({ url: '/robots.txt', problem: 'robots.txt disallows the whole site' });
  console.log(`robots.txt: ${robots.split('\n').filter((l) => l.trim()).length} lines`);
} catch { problems.push({ url: '/robots.txt', problem: 'robots.txt missing from the build' }); }

// The top-level 404.html is what stops Cloudflare Pages from falling back to
// index.html: without it, every path it cannot match - /sitemap.xml included -
// answers 200 with the home page, and Search Console refuses a sitemap it is handed
// the home page for. The page itself must not claim to be the home page either: a
// 404 whose canonical points at the site root tells Google the junk URL is the site.
try {
  const nf = readFileSync('dist/404.html', 'utf8');
  const home = readFileSync('dist/index.html', 'utf8');
  const titleOf = (h) => ((h.match(/<title>([^<]*)<\/title>/) || [])[1] || '').trim();
  if (!/<meta name="robots" content="noindex">/.test(nf)) problems.push({ url: '/404.html', problem: '404.html does not carry noindex' });
  if (/rel="canonical"/.test(nf)) problems.push({ url: '/404.html', problem: '404.html claims a canonical' });
  if (!titleOf(nf)) problems.push({ url: '/404.html', problem: '404.html has no title' });
  else if (titleOf(nf) === titleOf(home)) problems.push({ url: '/404.html', problem: '404.html carries the home page title' });
  console.log(`404.html: noindex ${/<meta name="robots" content="noindex">/.test(nf) ? 'yes' : 'no'}, canonical ${/rel="canonical"/.test(nf) ? 'yes' : 'no'}`);
  // Each language tree answers its own 404s, in its own language and direction:
  // Pages serves /en/404.html for an English missing path before it looks at the
  // root page, and one Arabic page for the whole site is what we just replaced.
  for (const [lang, dir] of [['en', 'en'], ['tr', 'tr']]) {
    try {
      const sub = readFileSync(`dist/${dir}/404.html`, 'utf8');
      const langAttr = (sub.match(/<html lang="([^"]+)"/) || [])[1] || '';
      const dirAttr = (sub.match(/<html[^>]*dir="([^"]+)"/) || [])[1] || '';
      const want = 'ltr';
      if (langAttr !== lang) problems.push({ url: `/${dir}/404.html`, problem: `/${dir}/404.html is in ${langAttr || 'no language'} instead of ${lang}` });
      if (dirAttr !== want) problems.push({ url: `/${dir}/404.html`, problem: `/${dir}/404.html has dir ${dirAttr || 'unset'}` });
      if (/rel="canonical"/.test(sub)) problems.push({ url: `/${dir}/404.html`, problem: `/${dir}/404.html claims a canonical` });
    } catch { problems.push({ url: `/${dir}/404.html`, problem: `/${dir}/404.html missing from the build: an English or Turkish missing path would be answered by the root page` }); }
  }
} catch { problems.push({ url: '/404.html', problem: '404.html missing from the build: Pages would answer every missing path with the home page' }); }

const dupTitles = [...seenTitles.entries()].filter(([, n]) => n > 3).slice(0, 10);
for (const [t, n] of dupTitles) problems.push({ url: `${n} pages`, problem: `duplicate title: ${t.slice(0, 60)}` });

const byProblem = {};
for (const p of problems) {
  const k = p.problem.replace(/\(\d+\)/, '').trim();
  byProblem[k] = (byProblem[k] || 0) + 1;
}
// These are the ones that must never ship. Image dimensions and short descriptions
// are reported but do not block, because a fix for them is cosmetic next to a
// page with no canonical at all.
const FATAL = [/^no <title>/, /^no meta description/, /^no canonical/, /^hreflang missing/, /^no JSON-LD/, /^JSON-LD does not parse/, /^unclosed <link>/, /^a script tag is escaped/, /^offer missing/, /^sitemap missing from the build/, /^robots\.txt missing from the build/, /^robots\.txt has no Sitemap line/, /^robots\.txt disallows/, /^404\.html missing from the build/, /^404\.html claims a canonical/, /^404\.html does not carry noindex/, /^404\.html carries the home page title/, /^404\.html has no title/, /\/404\.html is in /, /\/404\.html has dir /, /\/404\.html claims a canonical/, /\/404\.html missing from the build/];
const fatal = problems.filter((p) => FATAL.some((re) => re.test(p.problem)));
console.log(`checked ${checked} pages, ${problems.length} problems, ${fatal.length} fatal`);
for (const [k, n] of Object.entries(byProblem).sort((a, b) => b[1] - a[1])) {
  const isFatal = FATAL.some((re) => re.test(k));
  console.log(`  ${n}  ${k}${isFatal ? '  [fatal]' : ''}`);
}
for (const p of problems.slice(0, 12)) console.log(`  - ${p.url}  ${p.problem}`);
process.exit(fatal.length ? 1 : 0);

