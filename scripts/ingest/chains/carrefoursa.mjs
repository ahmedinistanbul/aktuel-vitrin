// CarrefourSA, read in a browser from the chain's own discounted listing,
// /firsatlar/indirimli-urunlerr: robots.txt allows that path, and a server fetch is
// refused - 403 to a plain fetch, a browser UA and Chromium on a GitHub runner - so
// the page is read by our browser and the result lands in data/carrefoursa.json.
// The listing draws 40 cards and loads the rest as the page is scrolled; a full
// scroll brings all of them (measured 27 Dec 2026: 678 cards for the 678 the page
// states). /firsatlar/c/9002 was the path named here until 26 Dec 2026; it now
// redirects to /carrefoursa-urunler/c/9699, which is the own-brand product listing
// (309 products) and not the discounted one, so it is not a fallback.
// Nothing here touches the network.
import { readFileSync } from 'node:fs';
import { loadFileSource } from '../fileSource.mjs';

const SOURCE = 'https://www.carrefoursa.com/firsatlar/indirimli-urunlerr';

// The cadence lives in data/chains.json and nowhere else: when a module also carried
// its own days the two disagreed (migros was Wednesday here and Mon+Thu there), and the
// due check read one while the freshness report read the other.
const DAYS = JSON.parse(readFileSync(new URL('../../../data/chains.json', import.meta.url), 'utf8')).carrefoursa.days;

export default {
  id: 'carrefoursa',
  name: 'CarrefourSA',
  source: SOURCE,
  days: DAYS, // from data/chains.json, the only source of cadence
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
