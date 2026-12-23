// Avon: the store's own product search API, the same one its category pages call.
//
// The site is an Angular app, and its HTML arrives as an empty shell - the products
// are fetched afterwards from /Api/SearchApi/SearchProducts. That endpoint answers a
// plain request with no cookies and no login, which is why this chain needs no
// browser: the catalogue comes back as JSON with the name, the list price and the
// sale price on every product.
//
// Two things this module is careful about:
//   * a product with no price is counted, not published and not guessed. Avon lists
//     some products with an availability note and no amount, and inventing one would
//     be a price nobody can pay;
//   * it stops the moment the store says stop. A 405 or a 429 ends the run with the
//     reason attached, instead of hammering a store that has just refused us.

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const BASE = 'https://kozmetik.avon.com.tr/Api/SearchApi/SearchProducts';
const SITE = 'https://kozmetik.avon.com.tr';
// The search response carries ProfileNumber, and that number is the picture's own
// name on the site's image host - the same file the product page shows. So a picture
// costs no extra request: the catalogue response already holds the key to it.
const imageOf = (p) => (p.ProfileNumber
  ? `${SITE}/assets/tr-tr/images/product/prod_${p.ProfileNumber}_1_613x613.jpg`
  : '');
const PAGE_SIZE = 25;   // 808 products is 33 requests, not 41
const DELAY = 400;      // between pages, so the store sees a person, not a burst

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function pageUrl(from, to) {
  return `${BASE}?q=&getVariants=false&isDesktop=true&from=${from}&to=${to}&forceDatabase=true`;
}

async function fetchPage(from, to) {
  const res = await fetch(pageUrl(from, to), {
    headers: { 'User-Agent': UA, Accept: 'application/json', 'Accept-Language': 'tr' },
    signal: AbortSignal.timeout(30000),
  });
  if (res.status === 405 || res.status === 429) {
    throw new Error(`Avon refused the read with HTTP ${res.status} at products ${from}-${to} - stopping, not retrying`);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status} at products ${from}-${to}`);
  const body = await res.json();
  const data = body && body.Data;
  if (!data || !Array.isArray(data.Products)) throw new Error(`unexpected payload at products ${from}-${to}`);
  return data;
}

function toOffer(p) {
  const list = Number(p.ListPrice) > 0 ? Number(p.ListPrice) : null;
  const sale = Number(p.SalePrice) > 0 ? Number(p.SalePrice) : null;
  const price = sale || list;
  if (!price) return null;
  const brand = String(p.Brand || '').trim();
  return {
    id: 'avon-' + p.Id,
    store: 'avon',
    title: String(p.Name || '').trim(),
    brand,
    unit: String(p.PricePerUnitInformation || '').trim(),
    price,
    old_price: list && list > price ? list : null,
    discount_pct: list && list > price ? Math.round((1 - price / list) * 100) : null,
    image: imageOf(p),
    url: `${SITE}/urun/${p.Id}/${p.Slug || ''}`,
    source_url: BASE,
    // Avon is a cosmetics house: every product it lists is personal care, and the
    // shared keyword rules would file half of them under "other".
    category: 'personal-care',
    valid: null,
    catalog: String(p.Category || 'Avon'),
  };
}

export default {
  id: 'avon',
  name: 'Avon',
  source: SITE,
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const seen = new Set();
    const offers = [];
    let rows = 0;
    let unpriced = 0;
    let total = null;
    for (let from = 1; total === null || from <= total; from += PAGE_SIZE) {
      if (from > 1) await sleep(DELAY);
      const data = await fetchPage(from, from + PAGE_SIZE - 1);
      if (total === null) total = Number(data.ProductCount) || 0;
      for (const p of data.Products) {
        rows++;
        if (!p || !p.Id) continue;
        const o = toOffer(p);
        if (!o) { unpriced++; continue; }
        if (!o.title || seen.has(o.id)) continue;
        seen.add(o.id);
        offers.push(o);
      }
      if (!data.Products.length) break;
    }
    if (!offers.length) throw new Error('no priced products parsed from ' + BASE);
    return {
      catalogueId: 'avon-search-api',
      offers,
      cards: rows,
      note: `${offers.length} priced products of ${rows} listed; ${unpriced} had no price and were not published`,
    };
  },
};
