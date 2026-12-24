// Farmasi (farmasi.com.tr) is a cosmetics chain whose whole catalogue is listed in its
// own sitemap and priced on its own product pages, server-rendered: no browser, no app
// payload. The sitemap holds product-detail URLs with a pid; each page carries the name
// in og:title and the price in a span marked data-testid="priceText".
//
// What is read here is the shelf price the site prints. Gift cards ("hediye kartı") are
// in the same sitemap and are not products, so a pid that starts with hdy is dropped.
// A page with no readable price is skipped and counted, never published with a guess.
import { readFileSync } from 'node:fs';
import { classifyBim } from '../../../pipeline/taxonomy.mjs';
import { decode, trPrice } from '../../../pipeline/parse.mjs';
import { readSize } from '../packsize.mjs';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const BASE = 'https://www.farmasi.com.tr';
const SITEMAP = BASE + '/sitemap.xml';
// The site throttles: one full crawl at concurrency 8 was followed by 405s on every
// path, so the reader walks slowly and treats a 405/429 as a stop signal, not a retry
// loop. A run that gets throttled reports a blocker and publishes nothing rather than
// a half-read catalogue.
const CONCURRENCY = 3;
const GAP_MS = 250;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Throttled extends Error {}
const get = async (url, tries = 3) => {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr' }, signal: AbortSignal.timeout(25000) });
    if (res.status === 405 || res.status === 429 || res.status === 403) throw new Throttled(`HTTP ${res.status} on ${url}`);
    if (res.ok) return res.text();
    if (attempt >= tries) throw new Error(`HTTP ${res.status} on ${url}`);
    await sleep(800 * attempt);
  }
};

// The sitemap is a flat list of product-detail URLs, one per product.
function productUrls(xml) {
  const urls = [...String(xml).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
  return urls.filter((u) => u.includes('/product-detail/') && /[?&]pid=/.test(u));
}

function pageOffer(html, url) {
  const pid = (url.match(/[?&]pid=([^&]+)/) || [])[1];
  if (!pid || /^hdy/i.test(pid)) return null; // gift card, not a product
  const ogTitle = (html.match(/<meta property="og:title" content="([^"]*)"/) || [])[1] || '';
  const title = decode(ogTitle).replace(/\s*-\s*Farmasi TR\s*$/i, '').trim();
  const priceRaw = (html.match(/data-testid="priceText"[^>]*>([^<]+)</) || [])[1] || '';
  const price = trPrice(decode(priceRaw).replace(/[^\d.,]/g, ''));
  if (!title || !(price > 0)) return null;
  const image = decode((html.match(/<meta property="og:image" content="([^"]*)"/) || [])[1] || '');
  const size = readSize(title, '');
  return {
    id: 'farmasi-' + pid,
    store: 'farmasi',
    title,
    brand: '',
    unit: size ? `${size.qty} ${size.base === 'adet' ? 'Adet' : size.base}` : '',
    price,
    old_price: null,
    discount_pct: null,
    image,
    url,
    source_url: SITEMAP,
    category: classifyBim(title, ''),
    valid: null,
    catalog: 'Farmasi katalog',
  };
}

// The cadence lives in data/chains.json and nowhere else: when a module also carried
// its own days the two disagreed (migros was Wednesday here and Mon+Thu there), and the
// due check read one while the freshness report read the other.
const DAYS = JSON.parse(readFileSync(new URL('../../../data/chains.json', import.meta.url), 'utf8')).farmasi.days;

export default {
  id: 'farmasi',
  name: 'Farmasi',
  source: SITEMAP,
  days: DAYS, // from data/chains.json, the only source of cadence
  async fetchCatalogue() {
    let urls;
    try { urls = productUrls(await get(SITEMAP)); }
    catch (e) {
      if (e instanceof Throttled) return { offers: [], blocker: 'farmasi is throttling the reader: ' + e.message };
      throw e;
    }
    if (!urls.length) throw new Error('no product URLs in ' + SITEMAP);
    const offers = [];
    let skipped = 0;
    for (let i = 0; i < urls.length; i += CONCURRENCY) {
      const batch = urls.slice(i, i + CONCURRENCY);
      let throttled = null;
      const pages = await Promise.all(batch.map(async (u) => {
        try { return pageOffer(await get(u), u); }
        catch (e) { if (e instanceof Throttled) throttled = e; return null; }
      }));
      if (throttled) return { offers: [], blocker: 'farmasi throttled the reader mid-crawl: ' + throttled.message };
      for (const o of pages) { if (o) offers.push(o); else skipped++; }
      await sleep(GAP_MS);
    }
    if (!offers.length) throw new Error('no priced products read from ' + SITEMAP);
    return {
      catalogueId: 'farmasi-catalogue',
      offers,
      cards: urls.length,
      skipped,
    };
  },
};
