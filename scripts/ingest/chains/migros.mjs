// Migros: the chain's own "Tüm İndirimli Ürünler" listing. The page is an Angular
// app and the products arrive from its search API as JSON; the endpoint needs no
// login and carries the price in kuruş (58995 is 589,95 TL).
//
// Only rows the store itself marks down are kept. The same screen also lists
// products whose saving hangs on a basket threshold or a coupon tag ("50 TL
// sepette 299 TL"), and those are not a price on the card.
import { readFileSync } from 'node:fs';
import { classifyBim } from '../../../pipeline/taxonomy.mjs';
import { lira } from '../../../pipeline/parse.mjs';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const BASE = 'https://www.migros.com.tr';
const SCREEN = '/rest/search/screens/tum-indirimli-urunler-dt-0';
const SOURCE = BASE + SCREEN;
const DELAY = 400;
const MAX_PAGES = 200;
// A test aid only, never set by the pipeline: the module walks every page the
// store reports, and this lets a dry check stop early.
const LIMIT = Number(process.env.MIGROS_MAX_PAGES || 0);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchPage(page) {
  const res = await fetch(`${SOURCE}?page=${page}`, {
    headers: { 'User-Agent': UA, Accept: 'application/json', 'Accept-Language': 'tr' },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} on page ${page}`);
  const body = await res.json();
  const info = body && body.data && body.data.searchInfo;
  if (!info || !Array.isArray(info.storeProductInfos)) throw new Error(`unexpected payload on page ${page}`);
  return info;
}

// Migros publishes its own aisle for every product; using it beats guessing from
// the name. Anything it does not name falls back to the shared keyword rules.
const MIGROS_CATS = {
  'Meyve, Sebze': 'fruits-vegetables',
  'Et, Tavuk, Balık': 'meat-deli',
  'Süt, Kahvaltılık': 'dairy-breakfast',
  'Fırın, Pastane': 'bakery',
  'Dondurulmuş Gıda': 'frozen',
  'Temel Gıda': 'pantry',
  'Atıştırmalık': 'snacks',
  'İçecek': 'drinks',
  'Hazır Yemek, Meze': 'ready-food',
  'Deterjan, Temizlik': 'cleaning',
  'Kişisel Bakım, Kozmetik, Sağlık': 'personal-care',
  'Kağıt, Islak Mendil': 'paper',
  'Bebek': 'baby-kids',
  'Ev, Yaşam': 'home-living',
  'Evcil Hayvan': 'pets',
};

const categoryOf = (p, brand) => {
  const aisle = (p.categoryAscendants || []).map((c) => c.name);
  for (let i = aisle.length - 1; i >= 0; i--) {
    const slug = MIGROS_CATS[aisle[i]];
    if (slug) return slug;
  }
  return classifyBim(p.name, brand);
};

const sizeTail = (name) => (String(name).match(/(\d+(?:[.,]\d+)?\s*(?:kg|gr|g|l|lt|ml|cl|adet)\b.*)$/i) || [])[1] || '';
const imageOf = (p) => {
  const first = (p.images || [])[0];
  return (first && first.urls && (first.urls.PRODUCT_DETAIL || first.urls.PRODUCT_LIST)) || '';
};

function toOffer(p) {
  const price = lira(p.shownPrice);
  const old = lira(p.regularPrice);
  const brand = (p.brand && p.brand.name) || '';
  const pct = Number(p.discountRate) || Math.round((1 - price / old) * 100);
  return {
    id: 'migros-' + (p.sku || p.id),
    store: 'migros',
    title: p.name,
    brand,
    unit: sizeTail(p.name),
    price,
    old_price: old,
    discount_pct: pct > 0 ? pct : null,
    image: imageOf(p),
    url: p.prettyName ? `${BASE}/${p.prettyName}` : SOURCE,
    source_url: SOURCE,
    category: categoryOf(p, brand),
    valid: null,
    catalog: 'Tüm İndirimli Ürünler',
  };
}

// The cadence lives in data/chains.json and nowhere else: when a module also carried
// its own days the two disagreed (migros was Wednesday here and Mon+Thu there), and the
// due check read one while the freshness report read the other.
const DAYS = JSON.parse(readFileSync(new URL('../../../data/chains.json', import.meta.url), 'utf8')).migros.days;

export default {
  id: 'migros',
  name: 'Migros',
  source: SOURCE,
  days: DAYS, // from data/chains.json, the only source of cadence
  async fetchCatalogue() {
    const first = await fetchPage(1);
    const reported = Math.min(Number(first.pageCount) || 1, MAX_PAGES);
    const pageCount = LIMIT ? Math.min(LIMIT, reported) : reported;
    const rows = [...first.storeProductInfos];
    for (let page = 2; page <= pageCount; page++) {
      await sleep(DELAY);
      const info = await fetchPage(page);
      rows.push(...info.storeProductInfos);
    }
    const seen = new Set();
    const offers = [];
    for (const p of rows) {
      if (p.status && p.status !== 'IN_SALE') continue;
      if (!(p.shownPrice > 0) || !(p.regularPrice > p.shownPrice)) continue;
      const o = toOffer(p);
      if (!o.title || !o.image || seen.has(o.id)) continue;
      seen.add(o.id);
      offers.push(o);
    }
    if (!offers.length) throw new Error('no discounted products parsed from ' + SOURCE);
    return {
      catalogueId: 'migros-tum-indirimli',
      offers,
      cards: rows.length,
      note: `${rows.length} rows read over ${pageCount} of ${reported} pages`,
    };
  },
};

