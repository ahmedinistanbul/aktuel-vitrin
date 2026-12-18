// CarrefourSA, read in a browser from the only catalogue page its robots.txt allows:
// /firsatlar/c/9002 (allowed exactly; pagination on that path is disallowed, so one
// page is the whole read). A server fetch is refused - 403 to a plain fetch, a
// browser UA and Chromium on a GitHub runner - so the page is read by our browser
// and the result lands in data/carrefoursa.json. Nothing here touches the network.
import { loadFileSource } from '../fileSource.mjs';

const SOURCE = 'https://www.carrefoursa.com/firsatlar/c/9002';

export default {
  id: 'carrefoursa',
  name: 'CarrefourSA',
  source: SOURCE,
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'carrefoursa' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    return {
      catalogueId: `carrefoursa-read-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
    };
  },
};
