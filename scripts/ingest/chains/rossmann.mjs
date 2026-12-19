// Rossmann Türkiye: its own "İndirimli Ürünler" listing, read page by page.
//
// robots.txt forbids /catalog/, /catalog/product/, /catalogsearch/result/* and the
// query patterns *?dir*, *?categoryId* and *product_list_dir*. This module never
// builds one of those: it reads the public listing (/indirimli-urunler) and its own
// ?p= pages, which are allowed, and nothing else.
//
// What the site publishes, and what we take from it:
//   price        the shelf price every customer pays.
//   crm_price    the lower "Rossmann Card ile" price. That price needs their card,
//                so it is carried as card_price and never shown as the price.
//   special_price / ross_60_price
//                a lower price open to everyone, when Rossmann publishes one. When
//                it does, that is the price and the shelf price is the old price.
//                Today both are empty on every product, which is why Rossmann's
//                rows carry no discount badge: inventing one from the card price
//                would claim a price the shopper cannot get at the till.
import { classifyBim } from '../../../pipeline/taxonomy.mjs';
import { decode } from '../../../pipeline/parse.mjs';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const LIST = 'https://www.rossmann.com.tr/indirimli-urunler';
const CDN = 'https://cdn.rossmann.com.tr/media/catalog/product';
const SITE = 'https://www.rossmann.com.tr/';
const PER_PAGE = 12; // the listing serves 12 product cards a page
const MAX_PAGES = Number(process.env.ROSSMANN_MAX_PAGES) || 220; // a guard, not a target: the listing's own count decides
const CONCURRENCY = 4;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getText(url) {
  let lastErr = null;
  for (let i = 0; i < 2; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, 'Accept-Language': 'tr,en;q=0.8', Accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.text();
    } catch (e) {
      lastErr = e;
      await sleep(1200);
    }
  }
  throw lastErr;
}

// The listing renders its products into an `initialProducts: [ ... ]` array. The
// array is JSON, but the page around it is not, so it is cut out by matching
// brackets and quotes rather than by a regular expression.
function cutArray(html, marker) {
  const at = html.indexOf(marker);
  if (at < 0) return null;
  const start = html.indexOf('[', at);
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '[') depth++;
    else if (c === ']') {
      depth--;
      if (depth === 0) return html.slice(start, i + 1);
    }
  }
  return null;
}

// The page carries more than one `itemCount:` (the popup offer widget ships 0).
// The listing's own count is the largest one on the page.
const pageTotal = (html) => {
  const all = [...html.matchAll(/itemCount:\s*(\d+)/g)].map((m) => Number(m[1]));
  return all.length ? Math.max(...all) : null;
};

function products(html) {
  const raw = cutArray(html, 'initialProducts: [');
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return arr.map((x) => x && x._source).filter(Boolean);
  } catch {
    return [];
  }
}

const breadcrumbOf = (s) => {
  try {
    const bc = JSON.parse(s.breadcrumb || '[]');
    return Array.isArray(bc) ? bc.filter((b) => b && b.name) : [];
  } catch {
    return [];
  }
};

// Rossmann names its own departments; this maps them onto the site's categories so
// a Rossmann row lands where a shopper would look for it. Anything Rossmann files
// under "Tüm Ürünler" falls back to the name rules the other chains use.
const DEPT = {
  'Kişisel Bakım': 'personal-care',
  'Cilt Bakımı': 'personal-care',
  'Makyaj': 'personal-care',
  'Temizlik': 'cleaning',
  'Anne & Bebek': 'baby-kids',
  'Sağlık & Gıda': 'supplements',
};
const SUB = {
  'Kağıt Ürünleri': 'paper',
  'Gıda': 'pantry',
  'Evcil Hayvan': 'pets',
  'Mutfak & Gıda Gereçleri': 'home-living',
  'Kırtasiye Malzemeleri': 'home-living',
};
const categoryOf = (title, brand, bc) => {
  for (const b of bc) {
    const sub = SUB[b.name];
    if (sub) return sub;
  }
  for (const b of bc) {
    const top = DEPT[b.name];
    if (top) return top;
  }
  if (bc[0] && bc[0].name === 'Ev & Yaşam') return 'home-living';
  return classifyBim(title, `${brand || ''} ${bc.map((b) => b.name).join(' ')}`);
};

// The size the shelf writes on the pack, kept as its own line under the title.
const sizeOf = (title) => (String(title).match(/(\d+\s*[xX×]\s*\d+\s*(?:gr|g|ml|lt|l)\b.*|\d+\s*(?:kg|gr|g|l|lt|ml|cl|adet|li|lu)\b.*)$/i) || [])[1] || '';

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export default {
  id: 'rossmann',
  name: 'Rossmann',
  source: LIST,
  days: [1], // Monday: Rossmann's campaigns turn over weekly
  async fetchCatalogue() {
    const first = await getText(LIST);
    const advertised = pageTotal(first);
    const bySku = new Map();
    const add = (list) => {
      for (const s of list) {
        if (!s || !s.sku || bySku.has(s.sku)) continue;
        bySku.set(s.sku, s);
      }
    };
    add(products(first));

    const pages = advertised ? Math.ceil(advertised / PER_PAGE) : 1;
    const last = Math.min(pages, MAX_PAGES);
    // A short pool with a pause between requests: the listing is the chain's own
    // public page, and reading 160 of them must not look like a hammer.
    let next = 2;
    const worker = async () => {
      while (next <= last) {
        const p = next++;
        await sleep(250);
        const html = await getText(`${LIST}?p=${p}`);
        add(products(html));
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));

    const offers = [];
    let cardPriceCarried = 0;
    for (const s of bySku.values()) {
      const shelf = num(s.price);
      if (!shelf) continue;
      const openToAll = num(s.ross_60_price) || num(s.special_price);
      const paid = openToAll > 0 && openToAll < shelf ? openToAll : shelf;
      const card = num(s.crm_price);
      const title = decode(s.name);
      if (!title) continue;
      const offer = {
        id: 'rossmann-' + String(s.sku).toLowerCase(),
        store: 'rossmann',
        title,
        brand: decode(s.brand),
        unit: sizeOf(title),
        price: paid,
        old_price: paid < shelf ? shelf : null,
        discount_pct: paid < shelf ? Math.round((1 - paid / shelf) * 100) : null,
        image: s.image ? CDN + s.image : '',
        url: s.url_key ? SITE + s.url_key : LIST,
        source_url: LIST,
        category: categoryOf(title, s.brand, breadcrumbOf(s)),
        valid: null,
        catalog: 'Rossmann fiyatları',
      };
      // The card price is real, published and lower, and it is not what everyone
      // pays. It rides along as data for a future "with card" line; nothing renders it.
      if (card > 0 && card < paid) {
        offer.card_price = card;
        cardPriceCarried++;
      }
      offers.push(offer);
    }
    if (!offers.length) throw new Error('no products parsed from ' + LIST);
    return {
      catalogueId: `rossmann-${last}p`,
      advertised,
      totalPages: last,
      duplicates: 0,
      catalogueDate: null,
      offers,
      note: `${offers.length} of ${advertised ?? '?'} listed products; ${cardPriceCarried} carry a Rossmann Card price, kept as data and not shown`,
    };
  },
};

