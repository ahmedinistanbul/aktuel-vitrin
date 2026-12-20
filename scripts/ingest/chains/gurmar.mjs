// Gürmar: the chain's own offer listings, read from the HTML the server sends.
//
// Gürmar (Eskişehir, ~100 stores) publishes its catalogue discounts and its
// flash deals as listing pages that are rendered on the server: every card
// arrives with its name, price, old price, discount and unit price in the
// markup, so nothing has to be guessed and nothing has to be rendered.
//
// robots.txt allows these pages and disallows /api/, which this module never
// calls: the listing itself is the source. Pagination on the site is done in the
// browser, so the pages read here are the chain's own listing pages - the
// catalogue deals, the flash deals and the per-aisle discount listings - each
// with the cards it renders.
import { classifyBim } from '../../../pipeline/taxonomy.mjs';
import { ceilingFor } from '../lib.mjs';
import { trPrice } from '../../../pipeline/parse.mjs';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: ahmedinistanbul@gmail.com)';
const BASE = 'https://www.gurmar.com.tr';
const SOURCE = BASE + '/katalog-indirimleri-l';
const HOME = BASE + '/';
const DELAY = 600;
// A test aid only, never set by the pipeline.
const MAX_LISTINGS = Number(process.env.GURMAR_MAX_LISTINGS || 0);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const get = async (url) => {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'tr', Accept: 'text/html' },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
  return res.text();
};

const text = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&#39;/g, "'")
  .replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

// The aisle a listing belongs to, from the listing's own path.
const CATS = [
  [/meyve|sebze/, 'fruits-vegetables'],
  [/et-|tavuk|balik|sarkuteri/, 'meat-deli'],
  [/sut|kahvalti|peynir|yogurt/, 'dairy-breakfast'],
  [/firin|pastane|ekmek/, 'bakery'],
  [/dondurulmus/, 'frozen'],
  [/temel-gida|bakliyat|makarna|un-|seker|yag/, 'pantry'],
  [/atistirmalik|cips|kuruyemis|kuru-meyve|cikolata|biskuvi/, 'snacks'],
  [/icecek|cay|kahve|su-|meyve-suyu/, 'drinks'],
  [/deterjan|temizlik|kagit/, 'cleaning'],
  [/kisisel-bakim|kozmetik|saglik|bebek/, 'personal-care'],
  [/ev-|mutfak|yasam/, 'home-living'],
  [/evcil|pet/, 'pets'],
];

function parseListing(html, listingPath) {
  const cards = [];
  const blocks = html.split('data-listing-product="').slice(1);
  for (const b of blocks) {
    const id = (b.match(/^(\d+)/) || [])[1];
    if (!id) continue;
    const name = text((b.match(/aria-label="([^"]+)"/) || [])[1] || (b.match(/<img alt="([^"]*)"/) || [])[1]);
    const href = (b.match(/class="product-card-link-overlay"[^>]*href="([^"]+)"/) || [])[1]
      || (b.match(/href="(\/[^"]*-p)"/) || [])[1];
    const image = (b.match(/<img[^>]+src="([^"]+)"/) || [])[1] || '';
    const priceRaw = (b.match(/class="product-vertical-price">([^<]+)</) || [])[1];
    const oldRaw = (b.match(/class="old-price">([^<]+)</) || [])[1];
    const pctRaw = (b.match(/class="discount-price">%?\s*([\d]+)/) || [])[1];
    const unitRaw = text((b.match(/class="price-per-unit">([^<]+)</) || [])[1]).replace(/[()]/g, '');
    if (!name || !priceRaw) continue;
    cards.push({
      id, name, href: href ? new URL(href, BASE).href : '', image,
      price: trPrice(priceRaw), old: oldRaw ? trPrice(oldRaw) : null,
      pct: pctRaw ? Number(pctRaw) : null, unitPrice: unitRaw, listing: listingPath,
    });
  }
  return cards;
}

// The listing pages the chain itself links from its home page: catalogue deals
// and flash deals end in "-l" or "-k", which is how its own routes are named.
function listingPaths(html) {
  const out = new Set(['/katalog-indirimleri-l', '/cumadan-pazartesiye-flas-indirimler-265-k']);
  for (const m of html.matchAll(/href="(\/[a-z0-9-]+-(?:l|k))(?:\?[^"]*)?"/g)) out.add(m[1]);
  return [...out];
}

export default {
  id: 'gurmar',
  name: 'Gürmar',
  source: SOURCE,
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const home = await get(HOME);
    let paths = listingPaths(home);
    if (MAX_LISTINGS) paths = paths.slice(0, MAX_LISTINGS);
    const seen = new Set();
    const offers = [];
    const notes = [];
    for (const path of paths) {
      await sleep(DELAY);
      let html;
      try {
        html = await get(BASE + path);
      } catch (e) {
        notes.push(`${path}: ${String(e.message || e).slice(0, 60)}`);
        continue;
      }
      const cards = parseListing(html, path);
      notes.push(`${path}: ${cards.length} cards`);
      const cat = (CATS.find(([re]) => re.test(path)) || [])[1] || null;
      for (const c of cards) {
        if (seen.has(c.id)) continue;
        if (!(c.price > 0) || c.price > ceilingFor('gurmar')) continue;
        seen.add(c.id);
        const old = c.old && c.old > c.price ? c.old : null;
        offers.push({
          id: 'gurmar-' + c.id,
          store: 'gurmar',
          title: c.name,
          brand: '',
          unit: (c.name.match(/(\d+(?:[.,]\d+)?\s*(?:kg|gr|g|l|lt|ml|cl|adet)\b.*)$/i) || [])[1] || '',
          price: c.price,
          old_price: old,
          discount_pct: old ? Math.round((1 - c.price / old) * 100) : (c.pct || null),
          image: c.image,
          url: c.href || BASE + path,
          source_url: SOURCE,
          category: cat || classifyBim(c.name, ''),
          valid: null,
          catalog: 'Katalog indirimleri',
        });
      }
    }
    if (!offers.length) {
      throw new Error('no cards parsed from ' + paths.length + ' Gürmar listings: ' + notes.slice(0, 3).join('; '));
    }
    return {
      catalogueId: 'gurmar-listings-' + new Date().toISOString().slice(0, 10),
      offers,
      cards: offers.length,
      note: `${paths.length} listing pages read, ${offers.length} priced cards`,
    };
  },
};
