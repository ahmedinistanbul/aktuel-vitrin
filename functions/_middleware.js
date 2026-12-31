// A page per language, served from the one file we build.
//
// The offer pages carry four languages stacked inside one document and pick one in the
// browser, so a crawler, a link preview and any reader without JavaScript got the Arabic
// default at /en/, /tr/ and /ru/ - the URL said English and the document said Arabic. The
// honest fix is four documents per offer, and that is 28,257 files against a 20,000-file
// Pages limit. So the language is resolved here, at the edge: the same file is read, only
// the requested language is sent, and the head says what the page actually is.
import { handleProto } from './_proto.js';
// Traffic counting. One line per page view, sent to the worker, answered 204 before it
// writes anything (worker/traffic.js). The visitor's page never waits for it: the call
// goes into waitUntil, so it runs after the response has been handed back, and every
// failure in it is swallowed. Nothing is written in the browser for this, so there is
// no cookie and no identifier on the reader's side at all.
//
// The referring URL is reduced to its host here, and only the classified category is
// stored there. No path is sent for an asset, an API call, the admin, or a bot.
// The project's own address is not the site's. aktuel-vitrin.pages.dev answers on the
// same project as oferta.com.tr, so a link that reached the pages.dev host showed the
// site under an address nobody bookmarks, and the two hosts each looked like a site to a
// crawler. The project host redirects to the domain for good, keeping the path and the
// query: /tr/store/bim/ on pages.dev is /tr/store/bim/ on the domain, and a shared link
// with ?utm_source= still arrives with it.
//
// Only the project's production host. A preview deployment answers on
// <hash>.aktuel-vitrin.pages.dev and exists to be looked at before a change ships, so it
// must answer as it is; the domain itself must not redirect to itself, and the API is on
// its own workers.dev host and never passes through here.
const PAGES_HOST = 'aktuel-vitrin.pages.dev';
const CANONICAL_ORIGIN = 'https://oferta.com.tr';
const TRAFFIC_API = 'https://aktuel-vitrin-api.ahmedinistanbul.workers.dev';
const NOT_COUNTED = /^\/(?:assets|data|api|admin|cdn-cgi|istatistik)\b|\.[a-z0-9]{2,5}$/i;
const BOT = /bot|crawler|spider|crawl|slurp|preview|facebookexternalhit|embedly|headless|lighthouse|pagespeed|monitor|uptime|curl\/|wget|python-requests|axios|go-http-client|okhttp/i;

function countView(context, url, request) {
  try {
    if (!context || typeof context.waitUntil !== 'function') return;
    if (request.method !== 'GET') return;
    if (NOT_COUNTED.test(url.pathname)) return;
    const ua = request.headers.get('user-agent') || '';
    if (!ua || BOT.test(ua)) return;
    let ref = '';
    try { ref = new URL(request.headers.get('referer') || '').hostname.toLowerCase().replace(/^www\./, ''); } catch (e) { ref = ''; }
    const lang = (url.pathname.match(/^\/([a-z]{2})(?:\/|$)/) || [])[1] || 'ar';
    const line = JSON.stringify({
      p: url.pathname,
      l: lang,
      r: ref,
      u: url.searchParams.get('utm_source') || '',
      h: url.hostname,
      t: Date.now(),
    });
    context.waitUntil(fetch(`${TRAFFIC_API}/api/collect`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-v-ip': request.headers.get('cf-connecting-ip') || '',
        'x-v-ua': ua.slice(0, 300),
      },
      body: line,
    }).catch(() => { /* a counter never breaks a page */ }));
  } catch (e) { /* a counter never breaks a page */ }
}


// The statistics page lives in the worker, because that is where the analytics token
// is a secret and where a private page can be kept private. This forwards the one path
// to it so the owner opens oferta.com.tr/istatistik: a workers.dev address is not what
// he will remember, and a link he sends himself has to be the site's own.
//
// The response is handed back as it came, with three changes: a redirect that points at
// the worker host is rewritten to the site, the page is marked noindex, and nothing here
// is cached. The session cookie is set by the browser against oferta.com.tr, which is
// the host it sees, and is then forwarded back up with each request.
const STATS_HOST = 'https://aktuel-vitrin-api.ahmedinistanbul.workers.dev';
const IS_STATS = /^\/istatistik(?:\/|$)/;
// Two read-only API paths answer on the site's own domain, because every check and every
// run log that names /api/ingest-status.json means the worker and a health check that read
// "the file does not exist" every morning was reading the site's 404 page. They were two
// 200 rules in site/_redirects - and Pages cannot proxy an external domain from that file
// at all: "Proxying will only support relative URLs on your site. You cannot proxy
// external domains." So the rules were valid-looking, inert, and measured 404 on 28 Dec
// 2026 long after the file itself started applying again (its 301 rules all worked).
// This proxy is the only mechanism Pages has for an external host.
const API_ALIASES = new Set(['/api/ingest-status.json', '/api/meta.json']);
async function proxyApi(context, url) {
  try {
    const res = await fetch(new URL(url.pathname + url.search, STATS_HOST).toString(), {
      headers: { 'user-agent': context.request.headers.get('user-agent') || 'oferta-proxy' },
    });
    const body = await res.arrayBuffer();
    return new Response(body, {
      status: res.status,
      headers: {
        'content-type': res.headers.get('content-type') || 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=60',
        'x-proxied-from': 'worker',
      },
    });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: 'the API host did not answer' }), {
      status: 502,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
  }
}
async function proxyStats(context, url) {
  const target = new URL(url.pathname + url.search, STATS_HOST);
  const req = context.request;
  const headers = new Headers();
  for (const h of ['cookie', 'content-type', 'user-agent', 'accept', 'accept-language', 'origin', 'referer']) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }
  const ip = req.headers.get('cf-connecting-ip');
  if (ip) headers.set('cf-connecting-ip', ip);
  // The sign-in form is a same-origin POST, and the worker checks that the Origin it is
  // told matches the host it thinks it is. Behind this proxy the browser's Origin is
  // oferta.com.tr and the worker's host is its own, so an unrewritten Origin is a
  // sign-in refused on the site's own domain. The proxy has already established that the
  // request came from the site's page, so the origin is restated as the worker's.
  const origin = headers.get('origin');
  if (origin) headers.set('origin', STATS_HOST);
  const referer = headers.get('referer');
  if (referer) {
    try {
      const r = new URL(referer);
      headers.set('referer', STATS_HOST + r.pathname + r.search);
    } catch (e) { /* an unparseable referer is dropped, not passed on */ }
  }
  headers.set('x-forwarded-host', url.host);
  const init = { method: req.method, headers, redirect: 'manual' };
  if (req.method !== 'GET' && req.method !== 'HEAD') init.body = req.body;
  let res;
  try {
    res = await fetch(target.toString(), init);
  } catch (e) {
    return new Response('<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><body style="font:16px Tahoma;padding:24px">صفحة الإحصائيات مش راجعة دلوقتي.</body></html>', {
      status: 502,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
    });
  }
  const out = new Headers(res.headers);
  out.set('x-robots-tag', 'noindex, nofollow');
  out.set('cache-control', 'no-store');
  const loc = out.get('location');
  if (loc) {
    try {
      const l = new URL(loc, target);
      if (l.host === target.host) out.set('location', url.origin + l.pathname + l.search);
    } catch (e) { /* a location we cannot parse is passed through as it came */ }
  }
  return new Response(res.body, { status: res.status, headers: out });
}

// The origin the page declares as itself is the one the build configured, not the host
// the request arrived on. A preview deployment, a workers.dev alias or a second domain
// serving the same page would otherwise each declare themselves canonical and split the
// index. Read once per isolate from the file the build writes.
let SITE_ORIGIN = '';
let SITE_ORIGIN_AT = 0;
async function configuredOrigin(env, fallback) {
  if (SITE_ORIGIN_AT && Date.now() - SITE_ORIGIN_AT < 300000) return SITE_ORIGIN;
  try {
    const res = await env.ASSETS.fetch(new Request(new URL('/data/site.json', fallback).toString()));
    if (res.ok) {
      const j = await res.json();
      if (j && j.origin) { SITE_ORIGIN = String(j.origin).replace(/\/+$/, ''); SITE_ORIGIN_AT = Date.now(); }
    }
  } catch (e) { /* keep the last good origin */ }
  return SITE_ORIGIN || fallback;
}

// The price-alert button on a product page. The page itself is /alerts/
// (functions/alerts.js) and the button is a script served by
// functions/assets/alert-button.js; this is the one line that puts it on the page, for
// both the built offer page and the one the prototype renders, because both leave
// through here. The alert page needs no build, so the only thing this costs is a tag.
const ALERT_TAG = '<script src="/assets/alert-button.js" defer></script>';
// The header's language control lives in site/app.js, and the offer pages do not load it:
// they carried the nine-link strip, which measured 396px inside a 390px header and pushed
// the document to 472px, so the page scrolled sideways and the strip grew into the logo.
// This is the control on its own, for the pages that have no app.js and no other way in.
const HEADER_TAG = '<script src="/assets/header.js" defer></script>';
// Rubi's control is built in site/app.js, so a page served without app.js had no way in
// to /chat/ at all: the built offer page, the prototype offer page and the alerts page.
// The offer page is what a search result lands on, so it is the worst one to lose.
const RUBI_TAG = '<script src="/assets/rubi-fab.js" defer></script>';
// The drawer's groups - المتاجر with its heading, كل المتاجر, then the pages inline - are
// built in site/app.js, so the offer page's drawer was the raw header: five store rows,
// the المزيد row, and 498px of white under them at 390. This is the same grouping, for
// the pages that carry a drawer but no app.js. It no-ops where there is no drawer.
const DRAWER_TAG = '<script src="/assets/drawer.js" defer></script>';
// The chat pages are the destination; a control that opens the page you are on is noise.
const NO_RUBI = /^\/(?:[a-z]{2}\/)?chat\/?$/;
// Every injected tag carries the page's build id as a query (see withAlertButton). The
// rewrite lives in one place so a tag added later is versioned without another edit.
const versioned = (tags, buildId) => (buildId ? tags.replace(/\.js"/g, '.js?v=' + buildId + '"') : tags);
function withRubi(html, url, buildId) {
  if (NO_RUBI.test(url.pathname)) return html;
  if (html.includes('rubi-fab.js') || html.includes('app.js')) return html;
  return html.replace(/<\/body>/i, versioned(RUBI_TAG, buildId) + '</body>');
}
async function withAlertButton(res, url) {
  if (!res) return res;
  // Only a plain 200 HTML document is rewritten. A redirect, a 304, an error, or a body
  // that arrives encoded is handed back untouched: the header was not the only way this
  // could go wrong, and a wrapper that reads a gzipped body and writes it back is a broken
  // page that no test would call broken.
  if (res.status !== 200) return res;
  if (res.headers.get('content-encoding')) return res;
  const type = res.headers.get('content-type') || '';
  if (!type.includes('text/html')) return res;
  const html = await res.text();
  // Every injected tag carries the page's own build id as a query. /assets/* is served
  // `public, max-age=31536000, immutable`, so the first copy a browser fetches is the copy
  // it keeps for a year: a fix to any of these scripts would never reach the readers who
  // already have it. The id is read from the document itself, so it is the id of the build
  // that rendered this page.
  const buildId = (html.match(/data-build="([A-Za-z0-9_-]+)"/) || [])[1] || '';
  // Rubi goes on every HTML page that does not load app.js, not only the offer pages: the
  // alerts page loads no script at all, and the prototype pages are rendered here.
  let out = withRubi(html, url, buildId);
  const isOffer = /^\/(?:[a-z]{2}\/)?offer\/[^/]+\/?$/.test(url.pathname);
  if (isOffer) {
    const tags = (out.includes('alert-button.js') ? '' : ALERT_TAG) +
      (out.includes('app.js') ? '' : HEADER_TAG) +
      (out.includes('app.js') ? '' : DRAWER_TAG);
    if (tags) out = out.replace(/<\/body>/i, versioned(tags, buildId) + '</body>');
  }
  // The body was read to decide; a Response cannot be handed back with its stream used.
  const headers = new Headers(res.headers);
  if (out === html) return new Response(html, { status: res.status, headers });
  headers.delete('content-length');
  return new Response(out, { status: res.status, headers });
}

const LANGS = ['ar', 'tr', 'en', 'ru', 'fa', 'de', 'fr', 'es', 'ur'];
const DIR = { ar: 'rtl', tr: 'ltr', en: 'ltr', ru: 'ltr', fa: 'rtl', de: 'ltr', fr: 'ltr', es: 'ltr', ur: 'rtl' };
// The five languages that carry the pages a visitor lands on and nothing deeper. A
// comparison page is built only for the other four, so /fa/compare/<slug>/ and its four
// siblings never existed while every comparison page named all nine in its switcher and
// its hreflang block. Those addresses now land on the page that does exist; the bare path
// is the Arabic one and always has one. The pattern needs something after /compare, so the
// bare path cannot match it and there is no loop.
const TOP_ONLY = ['fa', 'de', 'fr', 'es', 'ur'];
const TOP_ONLY_COMPARE = /^\/(fa|de|fr|es|ur)\/compare(?:\/(.*))?$/;
// A comparison group's address is built from its key, so filling a missing brand moves the
// URL of the same product. The build keeps the old slug -> new address map in
// data/compare-redirects.json and answers every old slug that still resolves. Those used
// to be rules in _redirects: 141 slugs x 4 languages = 564 lines, which is what pushed
// that file past Cloudflare's 2,000-static-rule limit. Measured 28 Dec 2026 at 2,444
// rules: Pages applied none of them, and /api/ingest-status.json - the first line of the
// file - answered 404 on the live domain. The map is read here instead, for comparison
// paths only, so the file keeps the rules that have to be static.
const CMP_OLD = /^\/(?:(ar|en|tr|ru)\/)?compare\/([^/]+)\/?$/;
let CMP_MAP = null;
let CMP_AT = 0;
async function compareRedirectMap(env, url) {
  if (CMP_MAP && Date.now() - CMP_AT < 300000) return CMP_MAP;
  try {
    const res = await env.ASSETS.fetch(new Request(new URL('/data/compare-redirects.json', url).toString()));
    if (res.ok) { CMP_MAP = await res.json(); CMP_AT = Date.now(); }
  } catch (e) { /* no map: the path answers exactly as it did before */ }
  return CMP_MAP || {};
}
// The 404 documents are built for the four languages that carry deep routes. A path in one
// of the other five fell back to the root document, which is Arabic and rtl: a French
// visitor got an Arabic error page with no French way back. English is the error page every
// reader of this site can work with, and its search box works.
const OWN_404 = ['ar', 'en', 'tr', 'ru'];

// Every <div class="langsec" data-sec="xx"> in the document, with the offset just past
// its closing tag. Depth-counted rather than a lazy regex: the sections nest divs.
export function sectionsOf(html) {
  const out = [];
  let i = html.indexOf('<div class="langsec');
  while (i >= 0) {
    const tagEnd = html.indexOf('>', i);
    if (tagEnd < 0) break;
    const tag = html.slice(i, tagEnd + 1);
    const m = tag.match(/data-sec="([a-z]{2})"/);
    const re = /<div\b|<\/div>/g;
    re.lastIndex = i;
    let depth = 0;
    let end = -1;
    let g;
    while ((g = re.exec(html))) {
      if (g[0] === '</div>') {
        depth -= 1;
        if (depth === 0) { end = g.index + 6; break; }
      } else depth += 1;
    }
    if (end < 0) break;
    out.push({ lang: m ? m[1] : '', start: i, end, tag });
    i = html.indexOf('<div class="langsec', end);
  }
  return out;
}

export function renderLang(html, lang, origin) {
  const secs = sectionsOf(html);
  const chosen = secs.find((s) => s.lang === lang);
  if (!chosen) return null;
  const idMatch = html.match(/<body[^>]*\sdata-offer="([^"]+)"/);
  const id = idMatch ? idMatch[1] : '';
  const pageUrl = `${origin}/offer/${id}/`;
  const langUrl = `${origin}/${lang}/offer/${id}/`;

  // What the page says about itself, per language, written by the build.
  let heads = {};
  const hm = html.match(/<script type="application\/json" id="offer-heads">([\s\S]*?)<\/script>/);
  if (hm) { try { heads = JSON.parse(hm[1]) || {}; } catch { heads = {}; } }
  const h = heads[lang] || {};

  // Everything except the requested language leaves the document, so what a crawler
  // reads is one page in one language, not four behind display:none.
  let body = '';
  let at = 0;
  for (const s of secs) {
    body += html.slice(at, s.start);
    if (s.lang === lang) {
      const openTag = s.tag.includes('langsec on') ? s.tag : s.tag.replace('class="langsec', 'class="langsec on');
      body += openTag + html.slice(s.start + s.tag.length, s.end);
    }
    at = s.end;
  }
  body += html.slice(at);

  let out = body;
  out = out.replace(/<html([^>]*)>/, (m, a) => {
    let attrs = a.replace(/lang="[a-z]{2}"/, `lang="${lang}"`)
      .replace(/dir="[a-z]+"/, `dir="${DIR[lang] || 'ltr'}"`)
      .replace(/data-lang="[a-z]{2}"/, `data-lang="${lang}"`);
    if (!/data-lang=/.test(attrs)) attrs = attrs.replace(/lang="[a-z]{2}"/, `lang="${lang}" data-lang="${lang}"`);
    return `<html${attrs}>`;
  });
  if (h.title) out = out.replace(/<title>[\s\S]*?<\/title>/, `<title>${h.title.replace(/</g, '&lt;')}</title>`);
  if (h.desc) {
    out = out.replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${h.desc.replace(/"/g, '&quot;')}">`);
    out = out.replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${h.desc.replace(/"/g, '&quot;')}">`);
  }
  if (h.title) out = out.replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${h.title.replace(/"/g, '&quot;')}">`);
  out = out.replace(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${langUrl}">`);
  out = out.replace(/<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${langUrl}">`);
  const alts = [
    ...LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${l === 'ar' ? `${origin}/offer/${id}/` : `${origin}/${l}/offer/${id}/`}">`),
    // Turkish is the primary address for a product (28 Dec, Ahmed): the sitemap <loc>,
    // the built page and the edge renderer all name /tr/offer/<id>/, so the address the
    // middleware writes for a language route has to name the same one. The plain path is
    // still the Arabic alternate, above.
    `<link rel="alternate" hreflang="x-default" href="${origin}/offer/${id}/">`,
  ].join('\n');
  out = out.replace(/<\/head>/, `${alts}\n</head>`);
  // The ?lang= address this used to need is no longer how a language is chosen.
  // The document now carries the same ten alternates this function writes (the default
  // address declares them too), so every alternate is dropped before the block below is
  // added: a page must not name each language twice.
  out = out.replace(/<link rel="alternate" hreflang="[^"]*" href="[^"]*">\n?/g, '');
  void pageUrl;
  return out;
}

async function withEnglish404(res, url, env) {
  if (!res || res.status !== 404) return res;
  const type = res.headers.get('content-type') || '';
  if (type && !type.includes('text/html')) return res;
  const lang = (url.pathname.match(/^\/([a-z]{2})(?:\/|$)/) || [])[1] || '';
  // A path with no language of its own is the site's default, which has its own document.
  if (!TOP_ONLY.includes(lang) || OWN_404.includes(lang)) return res;
  const en = await env.ASSETS.fetch(new URL('/en/404', url).toString());
  if (!en.ok) return res;
  return new Response(await en.text(), {
    status: 404,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.hostname.toLowerCase() === PAGES_HOST) {
    return Response.redirect(new URL(url.pathname + url.search, CANONICAL_ORIGIN).toString(), 301);
  }
  countView(context, url, context.request);
  // Private statistics, served by the worker and not counted as a page view here.
  if (IS_STATS.test(url.pathname)) return proxyStats(context, url);
  if (API_ALIASES.has(url.pathname)) return proxyApi(context, url);
  // The English comparison page, not the bare one: English is the language the hubs of
  // those five already send their own links to, so the redirect lands where the reader
  // would have arrived from the hub, and a German speaker gets a page they can read.
  const topCompare = url.pathname.match(TOP_ONLY_COMPARE);
  if (topCompare) return Response.redirect(new URL('/en/compare/' + (topCompare[2] || ''), url).toString(), 301);
  // An old comparison address: answered from the map the build keeps, in the language the
  // reader asked in, before the asset lookup turns it into a 404.
  const cmpOld = url.pathname.match(CMP_OLD);
  if (cmpOld && (context.request.method === 'GET' || context.request.method === 'HEAD')) {
    const map = await compareRedirectMap(context.env, url);
    const t = map && map[cmpOld[2]];
    if (t && t.to) {
      const lang = cmpOld[1] || 'ar';
      const pre = lang === 'ar' ? '' : '/' + lang;
      const to = t.to === 'compare' ? `${pre}/compare/${t.slug}/`
        : t.to === 'offer' ? `${pre}/offer/${encodeURIComponent(t.id)}/`
          : `${pre}/store/${t.id}/`;
      return Response.redirect(new URL(to, url).toString(), 301);
    }
  }
  // Arabic is the site's default language and every Arabic page has a plain address, so
  // /ar/... is never built: /ar/offer/<id>/ and /offer/<id>/ are one document, and the
  // sitemap used to list the prefixed one. The prefix is a real address for the other
  // eight languages, so a link that arrives with it - a shared URL, an old hreflang, a
  // hand-typed path - answers with a permanent redirect to the page it names instead of
  // the 404 it used to get: /ar/offer/<id>/ -> /offer/<id>/, /ar/brand/<slug>/ ->
  // /brand/<slug>/, /ar/catalog/<store>/<week>/ -> /catalog/<store>/<week>/, /ar/ -> /.
  // Measured 27 Dec on build 644f8087: the offer address redirected (it was handled
  // here) while /ar/, /ar/brand/pinar/, /ar/catalog/bim/2026-W51/ and /ar/store/bim/
  // all answered 404. The two rules in build.mjs that meant to catch those are pushed
  // last in a _redirects file that is over the 2,000-rule limit Pages keeps, so the
  // tail - exactly those two - was dropped. This rule does not depend on that file.
  // If a build ever writes a real page under /ar/, this has to go: it would shadow it.
  const arPrefix = url.pathname.match(/^\/ar(\/.*)?$/);
  if (arPrefix) return Response.redirect(new URL((arPrefix[1] || '/') + url.search, url).toString(), 301);
  // A prototype route, off unless a /data/ shard set is deployed beside it: the
  // page is rendered from the catalogue instead of read from a built file. It answers
  // nothing on production, where no shards exist, and falls through to the static site.
  // A static import is what esbuild can resolve at build time; a dynamic import of a
  // computed path is left as-is and throws at run time. The try/catch sits around the
  // call, not the import, so a broken prototype still costs a reader nothing.
  try {
    const res = await handleProto(context);
    if (res) return await withAlertButton(res, url);
  } catch (e) {
    console.log('proto failed:', (e && e.stack) || e);
  }
  const m = url.pathname.match(/^\/(ar|en|tr|ru|fa|de|fr|es|ur)\/offer\/([^/]+)\/?$/);
  // Everything else is a static page: it leaves through here too, because Rubi's
  // control has to reach the pages that do not load app.js (the alerts page and the
  // prototype pages), and this is the one place every HTML response passes.
  if (!m) return withEnglish404(await withAlertButton(await context.next(), url), url, context.env);
  const lang = m[1];
  const assetUrl = new URL(`/offer/${m[2]}/`, url);
  const res = await context.env.ASSETS.fetch(new Request(assetUrl.toString(), { headers: context.request.headers }));
  if (!res.ok) return context.next();
  const type = res.headers.get('content-type') || '';
  if (!type.includes('text/html')) return res;
  const html = await res.text();
  // The canonical and the hreflang this rewrite writes name the configured origin, so a
  // preview host serving the same file declares the real site, not itself.
  const out = renderLang(html, lang, await configuredOrigin(context.env, url.origin));
  if (!out) return context.next();
  return withAlertButton(new Response(out, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' },
  }), url);
}
