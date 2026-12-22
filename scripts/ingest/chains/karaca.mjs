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
import { classifyBim } from '../../../pipeline/taxonomy.mjs';
import { ceilingFor } from '../lib.mjs';
import { trPrice } from '../../../pipeline/parse.mjs';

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
function parseListing(html) {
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
    const priceRaw = (label.match(/indirimli fiyat\s*([\d.,]+)\s*TL/i) || [])[1];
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
    const html = await get(SOURCE);
    // The listing states its own size in the header ("(4.184 ürün)") and is paginated
    // on the server: page one carries 40 cards, and ?page=2 answers with 40 different
    // ids (measured 22 Dec 2026). This read takes page one only, because publishing
    // 4,184 products means 4,184 offer pages against a 20,000-file Pages limit - the
    // build is at 18,776. So the number the page states travels with the result: the
    // completeness gate sees 25 of 4,184 and marks the chain a partial read instead of
    // presenting a fortieth of Karaca's catalogue as the whole selection.
    const advMatch = html.match(/\(([\d.]+)\s*ürün\)/i);
    const advertised = advMatch ? Number(advMatch[1].replace(/\./g, '')) : null;
    const cards = parseListing(html);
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
        category: classifyBim(c.name, ''),
        valid: null,
        catalog: 'İndirimli ürünler',
      });
    }
    if (!offers.length) throw new Error(`no priced cards parsed from ${cards.length} Karaca cards`);
    return {
      catalogueId: 'karaca-indirimli-' + new Date().toISOString().slice(0, 10),
      offers,
      cards: cards.length,
      advertised,
      note: `${cards.length} cards on page one of the listing, ${offers.length} priced offers${advertised ? `, the page states ${advertised} in the whole listing` : ''}`,
    };
  },
};
