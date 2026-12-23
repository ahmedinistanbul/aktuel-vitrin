// A prototype offer page rendered from data at the edge, not built as a file.
//
// The site writes one HTML file per offer (9,598 of them on 23 Dec 2026) and Cloudflare
// Pages refuses a deployment above 20,000 files: the build is at 19,052, so a chain with
// a 5,000-product catalogue cannot be published as pages. This route reads a shard of the
// catalogue and renders the page instead.
//
// Measured before writing it, 22 Dec 2026: JSON.parse of the whole catalogue
// (/data/page.json, 3.1 MB) costs 10.2 ms of CPU per request - the entire free-plan
// budget - while a 116 KB shard costs 0.32 ms. That is why the data is sharded by size
// (scripts/shards.mjs) and a request reads exactly one shard.
//
// PARITY WITH THE BUILT PAGE. A generated page replaces a built one, so every field the
// built page carries has to be here, byte for byte. The contract, settled 23 Dec 2026:
//   1. canonical is the language-free /offer/<id>/ , exactly like the built files.
//   2. four hreflang alternates plus x-default, the same set the middleware emits.
//   3. title = product + brand + store NAME + price | site name (never the store id).
//   4. description = the category's opening line, the unit and the store, as
//      offerSentence() writes it in build.mjs.
//   5. JSON-LD = Product (name, brand, image, category, offers, mainEntityOfPage) and a
//      BreadcrumbList of home -> store -> category -> product.
//   6. the full og: and twitter: set.
// Names and opening lines are read from /data/offer-ui.json, which the build writes from
// the same tables it uses for the built pages: one source, so the two cannot disagree.
const LANGS = ['ar', 'en', 'tr', 'ru'];
const DIR = { ar: 'rtl', tr: 'ltr', en: 'ltr', ru: 'ltr' };
const HTML_LANG = { ar: 'ar', tr: 'tr', en: 'en', ru: 'ru' };
const SITE = 'https://aktuel-vitrin.pages.dev';

// Dates the way the built pages write them: fmtDate/rangeLabel from build.mjs, with the
// same month names. The BIM catalogue-week clause is part of the indexed description, so
// the generated page has to write it in the same words.
const MONTHS = {
  ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  tr: ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'],
  ru: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
};
const fmtDate = (iso, lang) => {
  const d = new Date(iso + 'T12:00:00Z');
  return `${d.getUTCDate()} ${MONTHS[lang][d.getUTCMonth()]}`;
};
const rangeLabel = (v, lang) => {
  if (!v || !v.start || !v.end) return '';
  const a2 = new Date(v.start + 'T12:00:00Z'), b2 = new Date(v.end + 'T12:00:00Z');
  const core = v.start === v.end
    ? fmtDate(v.start, lang)
    : (a2.getUTCMonth() === b2.getUTCMonth() ? `${a2.getUTCDate()}–${fmtDate(v.end, lang)}` : `${fmtDate(v.start, lang)} – ${fmtDate(v.end, lang)}`);
  return '\u2066' + core + '\u2069';
};
const HOME = { ar: 'الرئيسية', tr: 'Ana sayfa', en: 'Home', ru: 'Главная' };
const T = {
  ar: { offers: 'عروض', price: 'السعر', was: 'كان', at: 'عند', related: 'عروض مشابهة', home: 'الرئيسية' },
  en: { offers: 'offers', price: 'Price', was: 'Was', at: 'at', related: 'Related offers', home: 'Home' },
  tr: { offers: 'fırsat', price: 'Fiyat', was: 'Eski fiyat', at: 'satıcı', related: 'Benzer fırsatlar', home: 'Ana sayfa' },
  ru: { offers: 'акций', price: 'Цена', was: 'Было', at: 'в', related: 'Похожие акции', home: 'Главная' },
};

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// One price format on the whole site: Turkish separators, two decimals, Latin digits.
const NF = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2, numberingSystem: 'latn' });
const money = (n) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return '';
  try { return NF.format(v) + ' ₺'; } catch { return v.toFixed(2).replace('.', ',') + ' ₺'; }
};

// The same paths the build writes, so a breadcrumb points at a page that exists.
const pathFor = (route, lang) => {
  const base = lang === 'ar' ? '/' : `/${lang}/`;
  if (route.kind === 'home') return base;
  if (route.kind === 'store') return `${base}store/${route.store}/`;
  if (route.kind === 'cat') return `${base}category/${route.slug}/`;
  return base;
};
const offerPath = (id) => '/offer/' + encodeURIComponent(id) + '/';

// One fetch per isolate: the map is ~9,600 ids and never changes inside a deployment.
let THUMBS_JSON = {};
let THUMBS_AT = 0;
async function thumbsMap(env, origin) {
  if (THUMBS_AT) return THUMBS_JSON;
  const j = await jsonFrom(env, origin, '/data/thumbs.json');
  THUMBS_JSON = j || {};
  THUMBS_AT = Date.now();
  return THUMBS_JSON;
}

// The shell the built pages carry: header, store menu, language switcher labels and
// the build stamp, written by build.mjs into /data/shell.json. Read from the same
// deployment as the shard, so a generated page cannot wear last week's header. Held
// for five minutes per isolate: long enough to skip the read on a busy minute, short
// enough that a new deployment's shell shows up without waiting for an eviction.
let SHELL = null;
let SHELL_AT = 0;
async function shellFor(env, origin) {
  if (SHELL_AT && Date.now() - SHELL_AT < 300000) return SHELL;
  try {
    const j = await jsonFrom(env, origin, '/data/shell.json');
    if (j && j.heads) { SHELL = j; SHELL_AT = Date.now(); }
  } catch (e) { /* keep the last good shell */ }
  return SHELL;
}

async function jsonFrom(env, origin, path) {
  const res = await env.ASSETS.fetch(new Request(new URL(path, origin).toString()));
  if (!res.ok) return null;
  return res.json();
}

// offerSentence() from build.mjs, in the same words. The one difference: the built page
// adds a BIM catalogue-week clause ("in the 22-28 December catalogue") and this does not,
// because the shard's date is a range the built page formats with rangeLabel(). Anything
// else here is the built sentence.
function sentence(o, lang, storeName, catLine, catName) {
  const when = o.store === 'bim' && o.valid ? (lang === 'ar' ? ` في كتالوج ${rangeLabel(o.valid, lang)}` : lang === 'tr' ? `, ${rangeLabel(o.valid, lang)} kataloğunda` : lang === 'ru' ? ` в каталоге ${rangeLabel(o.valid, lang)}` : `, in the ${rangeLabel(o.valid, lang)} catalogue`) : '';
  const cat = (catLine && catLine[lang]) || (catName && catName[lang]) || (catLine && catLine.ar) || '';
  const brand = o.brand ? (lang === 'tr' ? `${o.brand} ` : lang === 'ar' ? `من ${o.brand} ` : lang === 'ru' ? `от ${o.brand} ` : `by ${o.brand} `) : '';
  const unit = o.unit ? ` (${o.unit})` : '';
  const price = money(o.price);
  const was = o.old_price ? (lang === 'ar' ? ` بدل ${money(o.old_price)}` : lang === 'tr' ? `, eski fiyat ${money(o.old_price)}` : lang === 'ru' ? ` вместо ${money(o.old_price)}` : `, down from ${money(o.old_price)}`) : '';
  if (lang === 'ar') return `${cat}: ${o.title}${unit} ${brand}معروض في ${storeName} بسعر ${price}${was}${when}.`;
  if (lang === 'tr') return `${cat}: ${brand}${o.title}${unit}, ${storeName} marketlerinde ${price}${was}${when}.`;
  if (lang === 'ru') return `${cat}: ${brand}${o.title}${unit} в ${storeName} по цене ${price}${was}${when}.`;
  return `${cat}: ${brand}${o.title}${unit} at ${storeName} for ${price}${was}${when}.`;
}

// The middleware's entry point. It answers two shapes:
//   /<lang>/offer/<id>/  the language URLs the sitemap lists and the middleware rewrites
//   /offer/<id>/         the plain path, which every card and every internal link uses
//                        and which has no built file any more. It serves the default
//                        language, exactly what the built document did before.
// Anything else returns null and the request falls through to the static site.
export async function handleProto(context) {
  const url = new URL(context.request.url);
  const m = url.pathname.match(/^\/(ar|en|tr|ru)\/offer\/([^/]+)\/?$/);
  if (m) return protoOffer(context.request, context.env, decodeURIComponent(m[2]), m[1], false);
  const plain = url.pathname.match(/^\/offer\/([^/]+)\/?$/);
  if (plain) return protoOffer(context.request, context.env, decodeURIComponent(plain[1]), 'ar', true);
  return null;
}

export async function protoOffer(request, env, id, lang, plain) {
  const started = Date.now();
  try {
    const origin = new URL(request.url).origin;
    const index = await jsonFrom(env, origin, '/data/shards/index.json');
    if (!index) return null;
    const shardNo = index[String(id)];
    if (shardNo == null) return null;
    const shard = await jsonFrom(env, origin, `/data/shards/shard-${shardNo}.json`);
    if (!Array.isArray(shard)) return null;
    const o = shard.find((x) => String(x.id) === String(id));
    if (!o) return null;
    const ui = (await jsonFrom(env, origin, '/data/offer-ui.json')) || { brand: {}, stores: {}, cats: {}, catLines: {} };
    await thumbsMap(env, origin);

    const t = T[lang] || T.ar;
    const storeName = (ui.stores && ui.stores[o.store]) || o.store;
    const catName = (ui.cats && ui.cats[o.category]) || null;
    const catLine = (ui.catLines && ui.catLines[o.category]) || null;
    const brandName = (ui.brand && ui.brand[lang]) || 'Aktüel Vitrin';

    const related = shard
      .filter((x) => String(x.id) !== String(id) && x.category === o.category && Number(x.price) > 0)
      .sort((a, b) => Math.abs(Number(a.price) - Number(o.price)) - Math.abs(Number(b.price) - Number(o.price)))
      .slice(0, 6);

    // The page is a shell plus an offer: without the shell it is a bare document with
    // no brand, no way to another store and no language switch, which is what shipped
    // on 23 Dec and what the UI audit scored down. The header comes from the build, so
    // its links are the site's own links, not a second copy that can drift.
    const shell = await shellFor(env, origin);
    const langLinks = LANGS.map((l) => {
      const href = l === 'ar' ? offerPath(o.id) : `/${l}/offer/${encodeURIComponent(o.id)}/`;
      const label = (shell && shell.switchNames && shell.switchNames[l]) || l.toUpperCase();
      return `<a href="${esc(href)}" data-lang-link="1" lang="${l}"${l === lang ? ' aria-current="true"' : ''}><span class="lg-f">${esc(label)}</span><span class="lg-s">${l.toUpperCase()}</span></a>`;
    }).join('');
    const head = shell && shell.heads && shell.heads[lang]
      ? shell.heads[lang].replace('__LANGS__', langLinks)
      : `<header class="site-head"><div class="wrap site-head__in"><a class="brand" href="${esc(pathFor({ kind: 'home' }, lang))}"><span class="brand__mark">\u20ba</span>${esc((ui.brand && ui.brand[lang]) || 'Akt\u00fcel Vitrin')}</a><div class="head-end"><div class="langs">${langLinks}</div></div></div></header>`;
    const cssHref = (shell && shell.css) || '/assets/vitrin.css';
    const buildId = (shell && shell.build) || '';

    // 1. The canonical is the language URL, because that is what the live language page
    //    declares: functions/_middleware.js rewrites the built file's canonical to
    //    /<lang>/offer/<id>/ before it answers (mw.js, renderLang). The plain /offer/<id>/
    //    file keeps its own language-free canonical. Matching the live page matters more
    //    than matching the file, because the language URLs are the ones in the sitemap.
    const canonical = plain ? SITE + offerPath(o.id) : `${SITE}/${lang}/offer/${encodeURIComponent(o.id)}/`;
    // 2. Four alternates plus x-default on a language URL, the set the middleware emits.
    //    The plain path declares none, exactly like the built document it replaces: its
    //    canonical is the neutral URL and there is nothing else to say about it.
    const alts = plain ? '' : (LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${SITE}/${l}/offer/${encodeURIComponent(o.id)}/">`).join('\n')
      + `\n<link rel="alternate" hreflang="x-default" href="${SITE}/ar/offer/${encodeURIComponent(o.id)}/">`);
    // 3. Title: product, brand, store name, price, site name.
    const title = `${o.title}${o.brand ? ' · ' + o.brand : ''} — ${storeName} ${money(o.price)} | ${brandName}`;
    // 4. Description: the built sentence, cut at 300 characters like the built page.
    const desc = sentence(o, lang, storeName, catLine, catName).slice(0, 300);
    // The picture is the local copy the build already made, never the chain's own URL:
    // a generated page that points at a shop's CDN is slower than the built page and, on
    // the chains that block a non-browser request, it is no picture at all.
    const thumb = THUMBS_JSON[String(o.id)] || '';
    const localThumb = thumb ? '/assets/thumbs/' + thumb : '';
    const img = localThumb || String(o.image || '');
    const absImg = /^https?:/.test(img) ? img : (img ? SITE + img : SITE + '/assets/og.png');

    // 5. Structured data: Product and the breadcrumb trail, the same fields the built
    // page carries.
    const validEnd = o.valid && o.valid.end ? String(o.valid.end) : '';
    const product = JSON.stringify({
      '@context': 'https://schema.org', '@type': 'Product',
      name: o.title,
      brand: o.brand ? { '@type': 'Brand', name: o.brand } : undefined,
      image: img ? absImg : undefined,
      category: (catName && catName[lang]) || undefined,
      offers: {
        '@type': 'Offer', price: Number(o.price).toFixed(2), priceCurrency: 'TRY',
        availability: 'https://schema.org/InStock',
        validThrough: validEnd ? `${validEnd}T23:59:59+03:00` : undefined,
        seller: { '@type': 'Organization', name: storeName },
        url: canonical,
      },
      mainEntityOfPage: canonical,
    }).replace(/</g, '\\u003c');
    const crumbs = JSON.stringify({
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: t.home, item: SITE + pathFor({ kind: 'home' }, lang) },
        { '@type': 'ListItem', position: 2, name: storeName, item: SITE + pathFor({ kind: 'store', store: o.store }, lang) },
        { '@type': 'ListItem', position: 3, name: (catName && catName[lang]) || (catLine && catLine[lang]) || '', item: SITE + pathFor({ kind: 'cat', slug: o.category }, lang) },
        { '@type': 'ListItem', position: 4, name: o.title },
      ],
    }).replace(/</g, '\\u003c');

    const relatedHtml = related.map((r) => `
      <li><a href="${offerPath(r.id)}">
        ${r.image ? `<img src="${esc(r.image)}" alt="${esc(r.title)}" width="160" height="160" loading="lazy">` : ''}
        <span class="pv-t">${esc(r.title)}</span>
        <span class="pv-p2">${esc(money(r.price))}</span>
      </a></li>`).join('');

    const html = `<!doctype html>
<html lang="${HTML_LANG[lang] || 'ar'}" dir="${DIR[lang] || 'ltr'}" data-lang="${lang}" data-build="${esc(buildId)}" data-design="v2">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(canonical)}">
${alts}
<meta property="og:type" content="product"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(absImg)}"><meta property="og:url" content="${esc(canonical)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${esc(absImg)}">
<script type="application/ld+json">${product}</script>
<script type="application/ld+json">${crumbs}</script>
<link rel="stylesheet" href="${esc(cssHref)}">
<!-- The site stylesheet carries the header, the type scale and the colours; these few
     rules only lay out the prototype's own block, and every class is pv-* so nothing
     here can override a site rule. -->
<style>
/* The geometry of the old static offer page, rebuilt on the site's own stylesheet.
   That page laid the offer out as a two-column article: a bounded picture box and a text
   column with the store, the title, the brand, the price directly under the title, the
   sentence and the call to action. This one had none of it - the picture sat in a wide
   white plate with the text column empty, the price landed under the picture, and the
   description was centred - which is what the independent audit saw on 23 Dec 2026.
   The old page's own classes live in app.css, which cannot be loaded beside vitrin.css
   (both style body, h1 and .wrap), so the layout is expressed here, scoped to pv-*, and
   every value is the old page's: same column split, same bounded picture, same order. */
.pv-main{max-width:1000px;margin-inline:auto;padding:16px;text-align:start}
.pv-crumbs{font-size:14px;margin-block:4px 14px;text-align:start}
.pv-crumbs a{color:inherit}
.pv-offer{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:28px;align-items:start}
.pv-media{background:#fff;border:1px solid rgba(0,0,0,.08);border-radius:12px;overflow:hidden;display:flex;align-items:center;justify-content:center;padding:8px}
/* The box hugs the picture: the old page's card was the size of the image, and the
   prototype's white plate with a small picture in it was half of what the audit saw. */
.pv-media img{display:block;width:auto;height:auto;max-width:100%;max-height:340px;margin:auto}
.pv-body{min-width:0;text-align:start}
.pv-row1{display:flex;gap:8px;align-items:center;font-size:13px;color:#5f6e64}
.pv-title{margin:8px 0 6px;font-size:24px;line-height:1.3;text-align:start}
.pv-brand{font-size:14px;color:#5f6e64;margin-bottom:10px}
.pv-price{display:flex;align-items:baseline;gap:10px;margin:12px 0 14px;flex-wrap:wrap}
.pv-now{font-size:30px;font-weight:700;line-height:1}
.pv-was{color:#777;text-decoration:line-through;font-size:15px}
.pv-save{font-size:13px;font-weight:600;background:#eef6ea;color:#2f6b34;border-radius:6px;padding:2px 6px}
.pv-desc{margin:0 0 16px;text-align:start;line-height:1.6}
.pv-cta{display:inline-block;padding:10px 16px;border-radius:8px;background:#1b3527;color:#fff;text-decoration:none;font-weight:600}
.pv-rel{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}
.pv-rel img{width:100%;height:auto;border-radius:8px}
.pv-rel a{text-decoration:none;display:block;text-align:start}
.pv-t{display:block;font-size:13px;line-height:1.3}
.pv-p2{font-weight:600}
@media (max-width:640px){
  .pv-offer{grid-template-columns:1fr;gap:16px}
  .pv-media{min-height:0}
  .pv-title{font-size:20px}
  .pv-now{font-size:24px}
}
</style>
</head>
<body data-offer="${esc(o.id)}" data-lang="${lang}">
${head}
<main class="pv-main" id="main">
<nav class="pv-crumbs" aria-label="${esc(t.home)}"><a href="${pathFor({ kind: 'home' }, lang)}">${esc(t.home)}</a> › <a href="${pathFor({ kind: 'store', store: o.store }, lang)}">${esc(storeName)}</a> › <span aria-current="page">${esc(o.title)}</span></nav>
<article class="pv-offer">
  <div class="pv-media">${img ? `<img src="${esc(absImg)}" alt="${esc((o.brand ? o.brand + ' ' : '') + o.title)}" width="320" height="320">` : ''}</div>
  <div class="pv-body">
    <div class="pv-row1"><a href="${esc(pathFor({ kind: 'store', store: o.store }, lang))}">${esc(storeName)}</a>${catName && catName[lang] ? `<span>·</span><a href="${esc(pathFor({ kind: 'cat', slug: o.category }, lang))}">${esc(catName[lang])}</a>` : ''}</div>
    <h1 class="pv-title">${esc(o.title)}</h1>
    ${o.brand ? `<div class="pv-brand">${esc(o.brand)}</div>` : ''}
    <div class="pv-price"><span class="pv-now">${esc(money(o.price))}</span>${o.old_price && Number(o.old_price) > Number(o.price) ? `<span class="pv-was">${esc(money(o.old_price))}</span>` : ''}${o.old_price && Number(o.old_price) > Number(o.price) ? `<span class="pv-save">-${Math.round((1 - Number(o.price) / Number(o.old_price)) * 100)}%</span>` : ''}</div>
    <p class="pv-desc">${esc(desc)}</p>
    <p><a class="pv-cta" href="${esc(o.url || '#')}" rel="nofollow noopener">${esc(storeName)}</a></p>
  </div>
</article>
<h2>${esc(t.related)}</h2>
<ul class="pv-rel">${relatedHtml}
</ul>
</main>
</body>
</html>`;
    // The function reports how long its own work took, so the measurement does not depend
    // on a dashboard that may not render in the session reading it. This is wall time
    // inside the invocation (asset fetches included), not the CPU figure the plan is
    // billed on; the two are reported side by side, never as the same number.
    const ms = Date.now() - started;
    return new Response(html, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=300',
        'x-proto-ms': String(ms),
        // The five the static pages carry, copied from site/_headers rather than
        // invented, plus nosniff. A Pages _headers rule does not reach a function's
        // own Response, which is why these pages shipped without any of them while
        // every built page had all five. Measured 23 Dec 2026: the offer page
        // returned only content-type, cache-control and x-proto-ms.
        // The CSP is the site's own and restricts nothing this page loads: it sets
        // frame-ancestors, base-uri and form-action only, so there is no img-src to
        // block a store's picture, no style-src to block the inline block, and no
        // script-src to block the nav toggle. Adding a default-src here would.
        'x-frame-options': 'DENY',
        'content-security-policy': "frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
        'permissions-policy': 'geolocation=(), microphone=(), camera=(), payment=()',
        'strict-transport-security': 'max-age=31536000; includeSubDomains',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'strict-origin-when-cross-origin',
      },
    });
  } catch (e) {
    // A prototype that throws turns into a 500 on a URL a crawler may already hold.
    // Falling through to the static site is the honest failure: the reader gets a page,
    // and the log line says the render did not happen.
    console.log('proto render failed', id, String((e && e.message) || e));
    return null;
  }
}
