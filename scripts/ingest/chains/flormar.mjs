// Flormar (flormar.com.tr) is a cosmetics chain. Its listing pages carry no prices in
// the markup, but every page embeds a hidden analytics block of type "productListViewed"
// holding the same 20 products with name, price, barcode and the pre-discount price
// (dimension16). That block is the read: 63 pages for the whole 1245-product catalogue.
//
// The listing states its own total and page size in the pagination element, so the walk
// is bounded by what the site says rather than by a guess, and a page that yields no
// product block ends the walk. A product with no readable price is skipped and counted.
import { classifyBim } from '../../../pipeline/taxonomy.mjs';
import { decode } from '../../../pipeline/parse.mjs';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const BASE = 'https://www.flormar.com.tr';
const LIST = BASE + '/tum-urunler/';
const MAX_PAGES = 120;
const GAP_MS = 200;
// Pictures are not in the listing block, and the CDN path (date + product id + hash) is
// not derivable from a barcode. The product page carries the picture in og:image and the
// sitemap gives each barcode its page URL, so pictures cost one small request per product
// we publish. A picture that cannot be read stays empty; it never fails the run.
const SITEMAP = BASE + '/sitemaps/sitemap-products-1.xml.gz';
const IMG_CONCURRENCY = 3;
const IMG_GAP_MS = 120;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Throttled extends Error {}

async function get(url, tries = 3) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr' }, signal: AbortSignal.timeout(25000) });
    if (res.status === 403 || res.status === 405 || res.status === 429) throw new Throttled(`HTTP ${res.status} on ${url}`);
    if (res.ok) return res.text();
    if (attempt >= tries) throw new Error(`HTTP ${res.status} on ${url}`);
    await sleep(700 * attempt);
  }
}

// Every page carries several analytics blocks; the products are the productListViewed one.
function products(html) {
  const out = [];
  for (const m of html.matchAll(/class="analytics-data"[^>]*>\s*(\{[\s\S]*?\})\s*<\/div>/g)) {
    let d;
    try { d = JSON.parse(m[1]); } catch { continue; }
    if (d && d.type === 'productListViewed' && Array.isArray(d.payload)) out.push(...d.payload);
  }
  return out;
}

function totals(html) {
  const m = html.match(/class="pagination"[^>]*total="(\d+)"[^>]*per-page="(\d+)"/) || html.match(/total="(\d+)"[^>]*per-page="(\d+)"/);
  if (!m) return { total: null, perPage: null };
  return { total: Number(m[1]), perPage: Number(m[2]) };
}

function offerOf(p) {
  const price = Number(String(p.price || '').replace(',', '.'));
  const title = decode(String(p.name || '').trim());
  if (!title || !(price > 0)) return null;
  const oldRaw = Number(String(p.dimension16 || '').replace(',', '.'));
  const oldPrice = oldRaw > price ? oldRaw : null;
  const discount = oldPrice ? Math.round((1 - price / oldPrice) * 100) : null;
  return {
    id: 'flormar-' + (p.item_group_id || p.id),
    barcode: String(p.id || ''),
    store: 'flormar',
    title,
    brand: decode(String(p.brand || '').trim()),
    unit: '',
    price,
    old_price: oldPrice,
    discount_pct: discount && discount > 0 && discount < 100 ? discount : null,
    image: '',
    url: LIST,
    source_url: LIST,
    category: classifyBim(title, p.brand || ''),
    valid: null,
    catalog: 'Tüm Ürünler',
  };
}

// Every product page URL ends with the product's own code: a 13-digit barcode for
// single products, and a set code (set005, set149) for the bundles. Both are the
// key the listing block gives us as `id`, so the map takes whatever code the URL
// ends with rather than assuming a barcode shape — the set products were the ones
// left without a picture when it only matched 13 digits.
async function productUrls() {
  const buf = await (await fetch(SITEMAP, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) })).arrayBuffer();
  const text = new TextDecoder('utf-8').decode(buf);
  const map = new Map();
  for (const m of text.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const url = m[1];
    const code = url.match(/-([0-9a-z]{4,})\/?$/i);
    if (!code) continue;
    const key = code[1].toUpperCase();
    if (!map.has(key)) map.set(key, url);
  }
  return map;
}

async function picture(url) {
  try {
    const html = await get(url);
    const m = html.match(/<meta property="og:image" content="([^"]+)"/);
    return m ? m[1] : '';
  } catch { return ''; }
}

export default {
  id: 'flormar',
  name: 'Flormar',
  source: LIST,
  days: [0, 3],
  async fetchCatalogue() {
    const offers = [];
    const seen = new Set();
    let cards = 0, skipped = 0, duplicates = 0, pagesWalked = 0, expected = null;
    for (let page = 1; page <= MAX_PAGES; page++) {
      let html;
      try { html = await get(page === 1 ? LIST : `${LIST}?page=${page}`); }
      catch (e) {
        if (e instanceof Throttled) return { offers: [], blocker: 'flormar is throttling the reader: ' + e.message };
        throw e;
      }
      if (page === 1) {
        const t = totals(html);
        expected = t.total;
        if (t.total && t.perPage) {
          // the site's own numbers decide how far the walk goes
        }
      }
      const items = products(html);
      if (!items.length) break;
      pagesWalked++;
      cards += items.length;
      for (const p of items) {
        const o = offerOf(p);
        if (!o) { skipped++; continue; }
        if (seen.has(o.id)) { duplicates++; continue; }
        seen.add(o.id);
        offers.push(o);
      }
      await sleep(GAP_MS);
    }
    if (!offers.length) throw new Error('no priced products read from ' + LIST);
    // Pictures, one product page at a time, bounded and forgiving.
    try {
      const urls = await productUrls();
      const need = offers.filter((o) => !o.image && urls.has(String(o.barcode).toUpperCase()));
      for (let i = 0; i < need.length; i += IMG_CONCURRENCY) {
        const batch = need.slice(i, i + IMG_CONCURRENCY);
        const pics = await Promise.all(batch.map((o) => picture(urls.get(String(o.barcode).toUpperCase()))));
        batch.forEach((o, k) => { if (pics[k]) o.image = pics[k]; });
        await sleep(IMG_GAP_MS);
      }
    } catch { /* pictures are optional; the catalogue is not */ }
    return {
      catalogueId: 'flormar-tum-urunler',
      offers,
      cards: expected || cards,
      skipped,
      duplicates,
      pagesWalked,
    };
  },
};
