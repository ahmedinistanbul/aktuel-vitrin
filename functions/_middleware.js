// A page per language, served from the one file we build.
//
// The offer pages carry four languages stacked inside one document and pick one in the
// browser, so a crawler, a link preview and any reader without JavaScript got the Arabic
// default at /en/, /tr/ and /ru/ - the URL said English and the document said Arabic. The
// honest fix is four documents per offer, and that is 28,257 files against a 20,000-file
// Pages limit. So the language is resolved here, at the edge: the same file is read, only
// the requested language is sent, and the head says what the page actually is.
const LANGS = ['ar', 'tr', 'en', 'ru'];
const DIR = { ar: 'rtl', tr: 'ltr', en: 'ltr', ru: 'ltr' };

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
    ...LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${origin}/${l}/offer/${id}/">`),
    `<link rel="alternate" hreflang="x-default" href="${origin}/ar/offer/${id}/">`,
  ].join('\n');
  out = out.replace(/<\/head>/, `${alts}\n</head>`);
  // The ?lang= address this used to need is no longer how a language is chosen.
  out = out.replace(/<link rel="alternate" hreflang="[a-z]{2}" href="[^"]*\?lang=[^"]*">\n?/g, '');
  void pageUrl;
  return out;
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  // A prototype route, off unless a /proto-data/ shard set is deployed beside it: the
  // page is rendered from the catalogue instead of read from a built file. It answers
  // nothing on production, where no shards exist, and falls through to the static site.
  const proto = url.pathname.match(/^\/proto\/(ar|en|tr|ru)\/offer\/([^/]+)\/?$/);
  if (proto) {
    // Fail open, always. This file serves the live site, and the prototype it can call
    // is experimental code that may not exist in a given deployment or may throw. A
    // missing or broken prototype must cost a reader nothing: the import is dynamic and
    // wrapped, and every failure falls through to the static site as if the route were
    // never there.
    try {
      const { protoOffer } = await import('./_proto.js');
      const res = await protoOffer(context.request, context.env, proto[2], proto[1]);
      if (res) return res;
    } catch (e) {
      console.log('proto route unavailable:', String((e && e.message) || e).slice(0, 200));
    }
    return context.next();
  }
  const m = url.pathname.match(/^\/(ar|en|tr|ru)\/offer\/([^/]+)\/?$/);
  if (!m) return context.next();
  const lang = m[1];
  const assetUrl = new URL(`/offer/${m[2]}/`, url);
  const res = await context.env.ASSETS.fetch(new Request(assetUrl.toString(), { headers: context.request.headers }));
  if (!res.ok) return context.next();
  const type = res.headers.get('content-type') || '';
  if (!type.includes('text/html')) return res;
  const html = await res.text();
  const out = renderLang(html, lang, url.origin);
  if (!out) return context.next();
  return new Response(out, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' },
  });
}
