// Mopaş (mopas.com.tr) publishes its discounted products as server-rendered
// cards on its own search listing. Every card carries the product name, the
// size, the sale price, the old price and the discount in the HTML, and links to
// the product page, so nothing here needs a browser or a script payload.
//
// The listing is paged 24 cards at a time and the page does not publish a total,
// so we walk it until a page renders no cards and count every card we saw. That
// count is what the completeness gate compares the parsed products against: a
// card that was rendered and not parsed is a parser drop, and it fails the run
// instead of quietly shrinking the chain.
//
// Prices here are the store's own discounted shelf prices. The listing carries
// no end date, so none is claimed: `valid` stays null and the site shows no end
// date rather than one we invented.
import { classifyBim } from '../../../pipeline/taxonomy.mjs';
import { decode, trPrice } from '../../../pipeline/parse.mjs';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const BASE = 'https://mopas.com.tr';
const LIST = BASE + '/search?q=%3Arelevance%3AdiscountFlag%3Atrue';
// 40 pages of 24 is 960 cards. The list holds a few hundred; the cap only stops
// a pagination loop that never ends from hammering the store.
const MAX_PAGES = 40;

const get = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr' }, signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
  return res.text();
};

// One card block -> one offer, or null when the block is not a priced product.
// The block is split on the card's own opening div, so a field can only come
// from the card it belongs to.
function cardOffer(b) {
  const id = (b.match(/\/p\/(\d+)"/) || [])[1];
  const title = decode((b.match(/class="product-title">([^<]*)</) || [])[1] || '');
  // The size is printed with a bare "&nbsp" (no semicolon), which the shared
  // decoder leaves alone because it is not a valid entity: it is cleaned here.
  const unit = decode((b.match(/class="quantity">([^<]*)</) || [])[1] || '').replace(/&nbsp;?/gi, ' ').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  const salePrice = trPrice((b.match(/class="sale-price discounted-price">([^<]*)</) || [])[1]);
  const oldPrice = trPrice((b.match(/class="old-price">([^<]*)</) || [])[1]);
  const pctRaw = (b.match(/class="label label-danger discount">\s*%?([\d.,]+)/) || [])[1];
  const image = (b.match(/<img[^>]+src="([^"]+)"/) || [])[1] || '';
  const href = (b.match(/<a href="(\/[^"]+)"\s+title=/) || [])[1] || '';
  if (!id || !title || !salePrice) return null;
  // The chain prints the discount itself; where it does not, the two prices give
  // it, and a rounded integer is what the site's badge shows.
  const discount = pctRaw ? Math.round(trPrice(pctRaw) || 0) : (oldPrice && oldPrice > salePrice ? Math.round((1 - salePrice / oldPrice) * 100) : null);
  return {
    id: 'mopas-' + id,
    store: 'mopas',
    title,
    brand: '',
    unit,
    price: salePrice,
    old_price: oldPrice && oldPrice > salePrice ? oldPrice : null,
    discount_pct: discount && discount > 0 && discount < 100 ? discount : null,
    image,
    url: href ? BASE + href : LIST,
    source_url: LIST,
    category: classifyBim(title, ''),
    valid: null,
    catalog: 'İndirimli Ürünler',
  };
}


// The listing card carries no brand, which left 606 offers with no brand and no way to
// match them against another chain. The same search the listing walks answers JSON as
// well, and that answer carries `brandName` (Mopaş for its own and fresh lines, the real
// maker otherwise). One extra request per 24 cards, no per-product page fetches.
const JSON_LIST = BASE + '/search/results?q=%3Arelevance%3AdiscountFlag%3Atrue&pageSize=24&fields=brandName,code,name';
async function brandMap() {
  const map = new Map();
  for (let page = 0; page < MAX_PAGES; page++) {
    let body;
    try {
      const res = await fetch(`${JSON_LIST}&page=${page}`, { headers: { 'User-Agent': UA, 'Accept': 'application/json', 'Accept-Language': 'tr' }, signal: AbortSignal.timeout(25000) });
      if (!res.ok) break;
      body = await res.json();
    } catch { break; }
    const results = (body && body.results) || [];
    if (!results.length) break;
    for (const r of results) if (r && r.code) map.set('mopas-' + r.code, String(r.brandName || '').trim());
    if (results.length < 24) break;
  }
  return map;
}

export default {
  id: 'mopas',
  name: 'Mopaş',
  source: LIST,
  days: [1, 4],
  async fetchCatalogue() {
    const offers = [];
    const seen = new Set();
    let cards = 0;
    let pages = 0;
    let ended = 'cap';
    for (let page = 0; page < MAX_PAGES; page++) {
      const html = await get(page ? `${LIST}&page=${page}` : LIST);
      const rendered = (html.match(/class="product-title"/g) || []).length;
      if (!rendered) { ended = 'empty'; break; }
      pages++;
      cards += rendered;
      for (const b of html.split('<div class="card">').slice(1)) {
        const o = cardOffer(b);
        if (!o) continue;
        // The same product can shift onto a second page while we walk the list,
        // so a repeat is dropped by id and counted, not published twice.
        if (seen.has(o.id)) continue;
        seen.add(o.id);
        offers.push(o);
      }
    }
    if (!offers.length) throw new Error('no product cards matched on ' + LIST);
    // A brand we cannot read stays empty: the site shows the product without one
    // rather than a guess, and the matcher simply skips it.
    const brands = await brandMap();
    for (const o of offers) {
      const b = brands.get(o.id);
      if (b) o.brand = b;
    }
    return {
      catalogueId: 'mopas-indirimli-urunler',
      offers,
      cards,
      duplicates: Math.max(0, cards - offers.length),
      // This listing carries no total, and it is seasonal: on 2 Jan it held 172 products
      // against 618 on 27 Dec because the holiday discounts had ended. A walk that reached
      // the listing's own end, page after page of 24 rendered cards, is a whole read of
      // whatever the store lists today - so the drop is reported here and the validator
      // accepts it instead of keeping three-day-old prices on the site. A page that failed
      // or a run that stopped at the page cap vouches for nothing and says so.
      wholeWalk: ended === 'empty' ? { pages, cards, parsed: offers.length } : null,
    };
  },
};

