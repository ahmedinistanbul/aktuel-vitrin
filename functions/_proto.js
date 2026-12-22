// A prototype offer page rendered from data at the edge, not built as a file.
//
// The site writes one HTML file per offer (9,598 of them today), and Cloudflare Pages
// refuses a deployment above 20,000 files: the build is at 18,776, so a chain with a
// 4,184-product catalogue cannot be published as pages. This route reads a shard of
// the catalogue and renders the page instead.
//
// Measured before writing it, 22 Dec 2026: JSON.parse of the whole catalogue
// (/data/page.json, 3.1 MB) costs 10.2 ms of CPU per request - the entire free-plan
// budget - while a 116 KB shard costs 0.32 ms and the index 1.70 ms. That is why the
// data is sharded by size (scripts/shards.mjs) and a request reads exactly one shard.
//
// The output is a complete document: lang, dir, title, description, canonical, the
// four hreflang alternates, the offer's own text, its picture and links. Nothing on it
// needs JavaScript to be read, which is the condition for a crawler to see it.
const LANGS = ['ar', 'en', 'tr', 'ru'];
const DIR = { ar: 'rtl', tr: 'ltr', en: 'ltr', ru: 'ltr' };
const SITE = 'https://aktuel-vitrin.pages.dev';

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const money = (n) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return '';
  return v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₺';
};

const T = {
  ar: { offers: 'عروض', price: 'السعر', was: 'كان', at: 'عند', related: 'عروض مشابهة', home: 'الرئيسية' },
  en: { offers: 'offers', price: 'Price', was: 'Was', at: 'at', related: 'Related offers', home: 'Home' },
  tr: { offers: 'fırsat', price: 'Fiyat', was: 'Eski fiyat', at: 'satıcı', related: 'Benzer fırsatlar', home: 'Ana sayfa' },
  ru: { offers: 'акций', price: 'Цена', was: 'Было', at: 'в', related: 'Похожие акции', home: 'Главная' },
};

async function jsonFrom(env, origin, path) {
  const res = await env.ASSETS.fetch(new Request(new URL(path, origin).toString()));
  if (!res.ok) return null;
  return res.json();
}

export async function protoOffer(request, env, id, lang) {
  const started = Date.now();
  try {
  const origin = new URL(request.url).origin;
  const index = await jsonFrom(env, origin, '/data/index.json');
  if (!index) return null;
  const shardNo = index[String(id)];
  if (shardNo == null) return null;
  const shard = await jsonFrom(env, origin, `/data/shard-${shardNo}.json`);
  if (!Array.isArray(shard)) return null;
  const o = shard.find((x) => String(x.id) === String(id));
  if (!o) return null;

  const t = T[lang] || T.ar;
  const related = shard
    .filter((x) => String(x.id) !== String(id) && x.category === o.category && Number(x.price) > 0)
    .sort((a, b) => Math.abs(Number(a.price) - Number(o.price)) - Math.abs(Number(b.price) - Number(o.price)))
    .slice(0, 6);

  const canonical = `${SITE}/${lang}/offer/${encodeURIComponent(o.id)}/`;
  const alts = LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${SITE}/${l}/offer/${encodeURIComponent(o.id)}/">`).join('\n');
  const title = `${o.title} - ${money(o.price)} | Aktüel Vitrin`;
  const desc = `${o.title} ${t.at} ${o.store} - ${t.price} ${money(o.price)}${o.old_price ? `, ${t.was} ${money(o.old_price)}` : ''}.`;
  const relatedHtml = related.map((r) => `
      <li><a href="/${lang}/offer/${encodeURIComponent(r.id)}/">
        ${r.image ? `<img src="${esc(r.image)}" alt="${esc(r.title)}" width="160" height="160" loading="lazy">` : ''}
        <span class="t">${esc(r.title)}</span>
        <span class="p">${esc(money(r.price))}</span>
      </a></li>`).join('');

  const html = `<!doctype html>
<html lang="${lang}" dir="${DIR[lang] || 'ltr'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(canonical)}">
${alts}
<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: o.title,
    image: o.image || undefined,
    offers: { '@type': 'Offer', price: Number(o.price), priceCurrency: 'TRY', availability: 'https://schema.org/InStock', url: canonical },
  }).replace(/</g, '\\u003c')}</script>
<style>body{font-family:system-ui,sans-serif;margin:0;padding:16px;max-width:900px}
nav{font-size:14px;margin-bottom:12px}a{color:inherit}
.p{font-size:28px;font-weight:700}.w{color:#777;text-decoration:line-through;margin-inline-start:8px}
ul{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px}
li img{width:100%;height:auto;border-radius:8px}li a{text-decoration:none;display:block}
.t{display:block;font-size:13px;line-height:1.3}.p2{font-weight:600}</style>
</head>
<body>
<nav><a href="/${lang}/">${esc(t.home)}</a> › <a href="/${lang}/store/${esc(o.store)}/">${esc(o.store)}</a></nav>
<h1>${esc(o.title)}</h1>
${o.image ? `<img src="${esc(o.image)}" alt="${esc(o.title)}" width="320" height="320">` : ''}
<p class="p">${esc(money(o.price))}${o.old_price && Number(o.old_price) > Number(o.price) ? `<span class="w">${esc(money(o.old_price))}</span>` : ''}</p>
<p><a href="${esc(o.url || '#')}" rel="nofollow noopener">${esc(o.store)}</a></p>
<h2>${esc(t.related)}</h2>
<ul>${relatedHtml}
</ul>
</body>
</html>`;
  // The function reports how long its own work took, so the measurement does not
  // depend on a dashboard that may not render in the session reading it. This is wall
  // time inside the invocation (asset fetches included), not the CPU figure the plan
  // is billed on; the two are reported side by side, never as the same number.
  } catch (e) {
    // A prototype that throws turns into a 500 on a URL a crawler may already hold.
    // Falling through to the static site is the honest failure: the reader gets a
    // page, and the log line says the render did not happen.
    console.log('proto render failed', id, String((e && e.message) || e));
    return null;
  }
  return new Response(html, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=300',
      'x-proto-render-ms': String(Date.now() - started),
    },
  });
}

// The entry point the middleware calls. It claims only the prototype's own path and
// returns null for everything else, so the middleware can call it unconditionally and
// fall through to the static site when it answers nothing.
export async function handleProto(context) {
  const url = new URL(context.request.url);
  const m = url.pathname.match(/^\/proto\/(ar|en|tr|ru)\/offer\/([^/]+)\/?$/);
  if (!m) return null;
  return protoOffer(context.request, context.env, m[2], m[1]);
}
