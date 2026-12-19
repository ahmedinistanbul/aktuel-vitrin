// IKEA Türkiye: its sale pages, read in our own browser.
//
// IKEA's category and sale pages render their product cards in the browser, so a
// server fetch returns the page shell and no products. The sale pages do render
// the cards for us - each one carries the name, the price, the crossed-out price
// and the discount the page itself states - so they are read by our browser at a
// human pace and written to data/ikea.json by scripts/read/capture.mjs.
//
// The same rules as every file-fed chain apply: every row carries the moment it
// was read, a file older than 48 hours publishes nothing and says why, and a row
// without a name or a positive price is dropped and counted (fileSource.mjs).
import { loadFileSource } from '../fileSource.mjs';

const SOURCE = 'https://www.ikea.com.tr/sayfalar/kis-indirimi';

export default {
  id: 'ikea',
  name: 'IKEA',
  source: SOURCE,
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'ikea' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    return {
      catalogueId: `ikea-read-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
    };
  },
};
