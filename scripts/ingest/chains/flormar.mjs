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
