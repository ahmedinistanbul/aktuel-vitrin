// Karaca: the chain's own discounted listing, read from the HTML the server sends.
//
// Karaca (kitchen and home) publishes /indirimli-urunler as a server-rendered
// listing: every card arrives with the product name, the product URL, the image,
// and one aria-label that states the old price and the current discounted price
// ("Eski fiyat 2.499 TL, sepette %20 indirim, indirimli fiyat 1.999 TL").
//
// What is published is the card's own "indirimli fiyat" - the price a shopper pays
// without joining anything. The "sepette %N indirim" in the same label is a
// basket-conditional discount and is never used as the price, for the same reason
// Koçtaş's "Sepette" price is not used. The old price is the label's "Eski fiyat".
//
// robots.txt allows /indirimli-urunler (it disallows /plp/*, /product/, search
// parameters and the account/cart routes, none of which this module touches).
import { readFileSync } from 'node:fs';
import { classifyBim } from '../../../pipeline/taxonomy.mjs';
import { ceilingFor } from '../lib.mjs';
import { trPrice } from '../../../pipeline/parse.mjs';

// The store's own category, not a guess from the title.
//
// Measured on 27 Dec 2026: this chain's 4,143 offers were classified by the title
// classifier, and a chain of kitchenware came out as 1,260 "other" plus 433 in FOOD
// categories - "Karaca Rcr Etna Su Bardağı" (a water glass) in drinks, "Daisy Çay
// Fincanı" (a tea cup) in drinks, "Blender Set" in snacks. The listing carries no
// category on its cards, so the map is built from the store's own category listings
// (data/karaca-cats.json, with the date it was read) and refreshed by a scheduled
// capture, the same way the vatan tiles are. An id that is not in the map falls back to
// the title classifier rather than to a guess.
const CATS = (() => {
  try {
    const d = JSON.parse(readFileSync(new URL('../../../data/karaca-cats.json', import.meta.url), 'utf8'));
    return d && d.map ? d.map : {};
  } catch (e) {
    console.error('data/karaca-cats.json could not be read (' + e.message + '): karaca falls back to the title classifier');
    return {};
  }
})();
const catOf = (id, name) => CATS[String(id)] || classifyBim(name, '');

const UA = 'AktuelVitrinBot/1.0 (+catalogue reader; contact: ahmedinistanbul@gmail.com)';
const BASE = 'https://www.karaca.com';
const SOURCE = BASE + '/indirimli-urunler';

const get = async (url) => {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'tr', Accept: 'text/html' },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
  return res.text();
};

const text = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&#x27;/gi, "'").replace(/&#x2F;/gi, '/')
  .replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

// One card: <li data-product-id="7291418"> ... <img alt="name"> ... aria-label="Eski fiyat 2.499 TL, sepette %20 indirim, indirimli fiyat 1.999 TL"
export function parseListing(html) {
  const cards = [];
  for (const b of html.split('<li data-product-id="').slice(1)) {
    const id = (b.match(/^(\d+)/) || [])[1];
    if (!id) continue;
    const name = text((b.match(/<img[^>]*alt="([^"]+)"/) || [])[1]);
    const href = (b.match(/href="(https:\/\/www\.karaca\.com\/urun\/[^"]+)"/) || [])[1]
      || (b.match(/href="(\/urun\/[^"]+)"/) || [])[1];
    const image = (b.match(/<img[^>]*src="([^"]+)"/) || [])[1] || '';
    const label = (b.match(/aria-label="([^"]*Eski fiyat[^"]*)"/) || [])[1] || '';
    const oldRaw = (label.match(/Eski fiyat\s*([\d.,]+)\s*TL/i) || [])[1];
    let priceRaw = (label.match(/indirimli fiyat\s*([\d.,]+)\s*TL/i) || [])[1];
    if (!priceRaw) {
      // A card with no struck old price carries no price label at all: 11 of the 40 cards
      // on page 5 stated one amount and no "Eski fiyat" (measured 26 Dec). One amount in
      // the card is that price; two or more is a card we cannot read with certainty (an
      // installment line, a basket price), and it stays out rather than guessed at.
      const amounts = [...new Set((text(b).match(/\d[\d.]*(?:,\d{1,2})?\s*TL/g) || []).map((x) => x.trim()))];
      if (amounts.length === 1) priceRaw = amounts[0];
    }
    if (!name || !priceRaw) continue;
    cards.push({
      id, name,
      href: href ? new URL(href, BASE).href : '',
      image,
      price: trPrice(priceRaw),
      old: oldRaw ? trPrice(oldRaw) : null,
    });
  }
  return cards;
}

export default {
  id: 'karaca',
  name: 'Karaca',
  source: SOURCE,
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const first = await get(SOURCE);
    // The listing states its own size in the header ("(4.689 ürün)") and is paginated on
    // the server: page one carries 40 cards, and ?page=2 answers with 40 different ids
    // (measured 26 Dec: pages 1 and 2 share none, page 118 carries 12, page 200 is empty,
    // so the listing is ~118 pages for the 4.689 it states). robots.txt allows ?page=; it
    // disallows ?limit, ?sort, ?filter and ?q, and this read uses none of them.
    //
    // This used to read page one only, because the comment here said publishing 4,184
    // products meant 4,184 offer pages against the 20,000-file Pages limit. That is no
    // longer true: offer pages are rendered on request by functions/_proto.js, the deploy
    // builds 0 of them, and the 26 Dec build says "built 7063 pages, 20222 offers". So the
    // whole listing is read now, and the completeness gate sees the real number.
    let html = first;
    const advMatch = html.match(/\(([\d.]+)\s*ürün\)/i);
    const advertised = advMatch ? Number(advMatch[1].replace(/\./g, '')) : null;
    const cards = parseListing(html);
    const seenIds = new Set(cards.map((c) => c.id));
    const perPage = cards.length || 40;
    // The stated size decides how many pages to ask for. Without it the loop keeps going
    // until two batches in a row bring nothing new, with a hard cap so a page that answers
    // forever cannot turn this read into a crawl.
    const lastPage = advertised ? Math.ceil(advertised / perPage) + 1 : 200;
    const pageFailures = [];
    const PAGE_BATCH = 4;
    let empties = 0;
    for (let from = 2; from <= lastPage; from += PAGE_BATCH) {
      const batch = [];
      for (let p = from; p < Math.min(from + PAGE_BATCH, lastPage + 1); p++) batch.push(p);
      const answers = await Promise.all(batch.map(async (p) => {
        try { return parseListing(await get(SOURCE + '?page=' + p)); }
        catch (e) { pageFailures.push(`${p}: ${e.message}`); return []; }
      }));
      let added = 0;
      for (const pageCards of answers) {
        for (const c of pageCards) {
          if (seenIds.has(c.id)) continue;
          seenIds.add(c.id);
          cards.push(c);
          added++;
        }
      }
      if (!advertised) {
        empties = added ? 0 : empties + 1;
        if (empties >= 2) break;
      }
    }
    const seen = new Set();
    const offers = [];
    for (const c of cards) {
      if (seen.has(c.id)) continue;
      if (!(c.price > 0) || c.price > ceilingFor('karaca')) continue;
      seen.add(c.id);
      const old = c.old && c.old > c.price ? c.old : null;
      offers.push({
        id: 'karaca-' + c.id,
        store: 'karaca',
        title: c.name,
        brand: '',
        unit: (c.name.match(/(\d+(?:[.,]\d+)?\s*(?:kg|gr|g|l|lt|ml|cl|adet|kişilik|parça))\b/i) || [])[1] || '',
        price: c.price,
        old_price: old,
        discount_pct: old ? Math.round((1 - c.price / old) * 100) : null,
        image: c.image,
        url: c.href || SOURCE,
        source_url: SOURCE,
        category: catOf(c.id, c.name),
        valid: null,
        catalog: 'İndirimli ürünler',
      });
    }
    if (!offers.length) throw new Error(`no priced cards parsed from ${cards.length} Karaca cards`);
    if (pageFailures.length) {
      // Named, not swallowed: a read that lost pages is a read that lost rows, and the
      // number it reports has to say so rather than look complete.
      console.error(`karaca: ${pageFailures.length} listing page(s) failed - ${pageFailures.slice(0, 5).join(' | ')}`);
    }
    return {
      catalogueId: 'karaca-indirimli-' + new Date().toISOString().slice(0, 10),
      offers,
      cards: cards.length,
      advertised,
      note: `${cards.length} cards read across ${lastPage} listing pages, ${offers.length} priced offers${advertised ? `, the page states ${advertised} in the whole listing` : ''}${pageFailures.length ? `, ${pageFailures.length} page(s) failed` : ''}`,
    };
  },
};
