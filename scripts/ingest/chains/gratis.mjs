// Gratis: the store's own search API (a retter.io call), the same one its category
// pages use. No login: the query travels base64-encoded in the URL and the prices
// come back in kuruş.
//
// The catalogue is the first page of each top-level category, the unit the store
// itself pages in. Gratis prints a second, lower price on every product ("Gratis
// Kart ile", Gold/Platinum), but that price needs the loyalty card, so the offer
// carries the shelf price the store charges everyone.
import { readFileSync } from 'node:fs';
import { classifyBim } from '../../../pipeline/taxonomy.mjs';
import { lira } from '../../../pipeline/parse.mjs';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const BASE = 'https://api.gratis.retter.io/1oakekr4e/CALL/Search/search/default';
const SITE = 'https://www.gratis.com';
const CATEGORIES = ['501', '502', '503', '504', '505', '506', '507', '508', '509', '510', '511', '514', '515', '516'];
const PAGE_SIZE = 24;
const DELAY = 400;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function searchUrl(query) {
  const data = Buffer.from(JSON.stringify({ query }), 'utf8').toString('base64');
  return `${BASE}?__culture=tr_TR&__platform=WEB&data=${data}&__isbase64=true`;
}

export async function searchCategory(categoryId, from = 0, size = PAGE_SIZE) {
  const url = searchUrl({ filters: [{ filterId: 'categories', filterValues: [categoryId] }], from, searchTerm: '', size, sortBy: [] });
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json', 'Accept-Language': 'tr' },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} on category ${categoryId}`);
  const body = await res.json();
  if (!body || !Array.isArray(body.data)) throw new Error(`unexpected payload on category ${categoryId}`);
  return body;
}

// Gratis names its own top-level shelf for every product; the shared keyword rules
// only decide the supermarket items, whose own shelf is food.
const GRATIS_CATS = {
  'Makyaj': 'personal-care',
  'Cilt Bakım': 'personal-care',
  'Saç Bakım': 'personal-care',
  'Parfüm & Deodorant': 'personal-care',
  'Erkek Bakım': 'personal-care',
  'Kişisel Bakım': 'personal-care',
  'Duş & Banyo': 'personal-care',
  'Hijyen & Bakım': 'personal-care',
  'Güneş Ürünleri': 'personal-care',
  'Anne & Bebek': 'baby-kids',
  'Ev & Yaşam': 'home-living',
  'Elektrikli Ürünler': 'home-living',
  'Moda & Aksesuar': 'clothing',
};

const categoryOf = (a, brand) => {
  const shelf = (a.categories || [])[0];
  const slug = GRATIS_CATS[shelf];
  return slug || classifyBim(a.displayName, brand);
};

const sizeTail = (name) => (String(name).match(/(\d+(?:[.,]\d+)?\s*(?:kg|gr|g|l|lt|ml|cl|adet|li|lu)\b.*)$/i) || [])[1] || '';
const imageOf = (p) => ((p.imageUrls || [])[0] || {}).fileUrl || '';

// Gratis prints one shelf price and, under it, a card price ("Gratis Kart ile") on every
// product. The card price is not a discount on the shelf price and needs the card, so it
// is not read here: the shelf price is what the store charges everyone. What the reader
// did not do until 25 Dec was look for a discount on the shelf price at all - old_price
// was null unconditionally, so "the store states no discount" and "nobody looked" were the
// same row. It reads the comparison now. Measured that day on 168 products across seven
// categories: normalPrice equalled discountedPrice on every one, so the shelf price still
// stands alone and the null is now the store's answer rather than ours.
export function toOffer(p) {
  const a = p.attributes || {};
  const prices = p.prices || {};
  const before = lira(prices.normalPrice);
  const after = lira(prices.discountedPrice);
  const shelf = before || after;
  const oldPrice = before && after && before > after ? before : null;
  const price = oldPrice ? after : shelf;
  const rate = Number(prices.discountRate);
  const discount = oldPrice ? (rate > 0 ? rate : Math.round((1 - after / before) * 100)) : null;
  const brand = a.brand || '';
  const cats = a.categories || [];
  return {
    id: 'gratis-' + p.id,
    store: 'gratis',
    title: a.displayName,
    brand,
    unit: sizeTail(a.displayName),
    price,
    old_price: oldPrice,
    discount_pct: discount,
    image: imageOf(p),
    url: p.shareLink || SITE,
    source_url: BASE,
    category: categoryOf(a, brand),
    valid: null,
    catalog: cats[cats.length - 1] || 'Gratis',
  };
}

// The cadence lives in data/chains.json and nowhere else: when a module also carried
// its own days the two disagreed (migros was Wednesday here and Mon+Thu there), and the
// due check read one while the freshness report read the other.
const DAYS = JSON.parse(readFileSync(new URL('../../../data/chains.json', import.meta.url), 'utf8')).gratis.days;

export default {
  id: 'gratis',
  name: 'Gratis',
  source: BASE,
  days: DAYS, // from data/chains.json, the only source of cadence
  async fetchCatalogue() {
    const seen = new Set();
    const offers = [];
    let rows = 0;
    for (const [i, categoryId] of CATEGORIES.entries()) {
      if (i) await sleep(DELAY);
      const body = await searchCategory(categoryId);
      for (const p of body.data) {
        rows++;
        if (!p.id || p.isActive === false) continue;
        if (p.stockStatus === 'OUT_OF_STOCK') continue;
        const o = toOffer(p);
        if (!o.title || !o.image || !(o.price > 0) || seen.has(o.id)) continue;
        seen.add(o.id);
        offers.push(o);
      }
    }
    if (!offers.length) throw new Error('no products parsed from ' + BASE);
    return {
      catalogueId: 'gratis-top-categories',
      offers,
      cards: rows,
      note: `${offers.length} products from the first page of ${CATEGORIES.length} top-level categories`,
    };
  },
};

