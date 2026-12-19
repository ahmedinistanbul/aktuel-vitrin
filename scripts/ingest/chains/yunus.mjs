// Yunus Market, read from the chain's own online store (Yunus Online).
//
// yunusonline.com answers our browser with its catalogue and its "İndirim
// Kataloğu", but refuses a server fetch outright: a plain fetch from the box
// times out after 40s with no response at all (measured 2026-12-19), and the
// pipeline runs on GitHub runners that are not in Turkey either. So the pages are
// read by our browser at a human pace and the result lands in data/yunus.json,
// exactly like CarrefourSA and Teknosa. Nothing here touches the network.
//
// The chain's corporate site (yunusmarket.com.tr) publishes no prices at all -
// only campaign text and the brochure as page images - which is why the online
// store is the source and not the corporate site.
import { loadFileSource } from '../fileSource.mjs';

const SOURCE = 'https://www.yunusonline.com/';

export default {
  id: 'yunus',
  name: 'Yunus Market',
  source: SOURCE,
  // Read every day: a browser-fed file goes stale in 48h, and a price nobody has
  // looked at for two days is not published.
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'yunus' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    return {
      catalogueId: `yunus-read-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
    };
  },
};
