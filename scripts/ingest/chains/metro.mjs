// Metro, read in a browser. Its homepage and /Guncel-Fiyatlar are server-rendered
// but carry no price: the product tiles link out to guncelfiyatlar.metro-tr.com,
// its own per-product price shop, which is where a price exists at all. The tiles
// themselves are public and metro-tr.com's robots.txt allows them, so the read is a
// browser read and the result lands in data/metro.json. Nothing here touches the
// network.
import { loadFileSource } from '../fileSource.mjs';

const SOURCE = 'https://www.metro-tr.com/Guncel-Fiyatlar';

export default {
  id: 'metro',
  name: 'Metro',
  source: SOURCE,
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'metro' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    return {
      catalogueId: `metro-read-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
    };
  },
};
