// Arçelik is a manufacturer, not a shop, and it reads like Vestel: the product
// sitemap plus each product page's JSON-LD offers.price at plain HTTP (an unlabelled
// request answers 403, so the reader sends browser headers). No discount filter: the
// price is the maker's own list price.
//
// The read is partial on purpose and says so. The sitemap lists 5,560 products; the
// first read covered the first 3,350 and stopped when Arçelik started answering 403,
// and the file carries partial: true with the counts, so the store page can say the
// catalogue is not complete instead of passing a third of it off as the whole range.
// scripts/read/arcelik.py does the reading; this module reads data/arcelik.json with
// the same freshness and row rules as every other file-fed chain.
import { loadFileSource } from '../fileSource.mjs';

const SOURCE = 'https://www.arcelik.com.tr/';

export default {
  id: 'arcelik',
  name: 'Arçelik',
  source: SOURCE,
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'arcelik' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    return {
      catalogueId: `arcelik-sitemap-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
      stats: r.stats || null,
      partial: r.partial === true,
    };
  },
};
