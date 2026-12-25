// Farmasi publishes its offers page twelve products at a time, and the whole catalogue
// is 62 rows. The page's own "show more" calls a Next data route with a page number, so
// the file is written by scripts/read/capture-farmasi.mjs rather than crawled here.
//
// Why the chain is file-fed rather than fetched in the run: the site's sitemap crawler
// (the previous reader) was throttled to nothing - 405s on every path after one full
// crawl - and published zero offers while the offers page answered normally. A file with
// a read date is also the only way the store page can say when it was last read.
//
// What this module guarantees is what fileSource.mjs guarantees for every file-fed chain:
// the read time comes from the file, a file with no usable read time publishes nothing,
// an old read is served marked not updated rather than disappearing, and the same row
// rules apply as every other chain. Nothing is repaired and nothing is guessed.
import { loadFileSource } from '../fileSource.mjs';

const SOURCE = 'https://www.farmasi.com.tr/farmasi/product-list/f%C4%B1rsatlar?cid=52fd8666-b087-ee11-83bb-000d3a71539d';

export default {
  id: 'farmasi',
  name: 'Farmasi',
  source: SOURCE,
  // The cadence lives in data/chains.json and nowhere else.
  days: [0, 3],
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'farmasi' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    return {
      catalogueId: `farmasi-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
      stats: r.stats || null,
      partial: r.partial === true,
    };
  },
};
