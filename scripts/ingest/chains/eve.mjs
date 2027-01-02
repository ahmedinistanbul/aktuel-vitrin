// Eve Shop: a cosmetics shop on Shopify, and the only chain where the catalogue is
// served as JSON by the store itself.
//
// The site answers 403 to a plain request from our own machine (Cloudflare), but its
// own collection JSON is open to the browser that is already on the page:
// /collections/<handle>/products.json, 250 products a page. Read on 2 Jan 2027 in our
// own session at a human pace: 6 pages, 1,345 products in the "Seçili Kategorilerde
// İndirim" collection, every one of them with a picture and a URL.
//
// What the collection does NOT carry is a strike price: compare_at_price is null on
// every variant we read (checked on the product JSON too), so these are shelf prices
// with no discount to show. The chain is added for its catalogue, not for a discount
// figure, and the run record says so rather than inventing an old_price.
//
// Like every browser-read chain, this module never touches the network: it reads
// data/eve.json with the same row rules and the same refusal to repair anything.
import { loadFileSource } from '../fileSource.mjs';

const SOURCE = 'https://www.eveshop.com.tr/';

export default {
  id: 'eve',
  name: 'Eve Shop',
  source: SOURCE,
  // Weekly: a cosmetics catalogue moves with the brand's campaigns, not daily.
  days: [6],
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'eve' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    return {
      catalogueId: `eve-read-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
      stats: r.stats || null,
      partial: r.partial === true,
    };
  },
};
