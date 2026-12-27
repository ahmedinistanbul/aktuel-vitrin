// Vestel is a manufacturer, not a shop. Its catalogue is the product sitemap (819
// products) and each product page's JSON-LD offers.price, read at plain HTTP with no
// browser and no discount filter: the price we publish is the maker's own list price,
// which is what a reader comparing an appliance sees on the brand's page.
//
// The reading happens outside this module (scripts/read/vestel.py, run by the browser
// reads task) and is written to data/vestel.json in the same shape a browser read
// writes: read_at at the top, one row per product with title, price and url. This
// module reads that file exactly like Koctaş's and Onur's: same freshness rule, same
// row rules, same refusal to repair anything. 32 of the 819 sitemap URLs answer 404
// (products the sitemap still lists and the site has removed); those rows are simply
// absent from the file, not guessed at.
import { loadFileSource } from '../fileSource.mjs';

const SOURCE = 'https://www.vestel.com.tr/';

export default {
  id: 'vestel',
  name: 'Vestel',
  source: SOURCE,
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'vestel' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    return {
      catalogueId: `vestel-sitemap-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
      stats: r.stats || null,
      partial: r.partial === true,
    };
  },
};
