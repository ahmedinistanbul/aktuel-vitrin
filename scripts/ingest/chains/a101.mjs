// A101, read in a browser from its campaign page. Cloudflare refuses a plain fetch,
// a browser user-agent and a real Chromium on a GitHub runner (measured 2026-12-18),
// so the page is read by our own browser at a human pace and the result lands in
// data/a101.json. Nothing here touches the network, and fileSource.mjs owns the two
// rules that make a file-fed price honest: every offer carries the time it was read,
// and a file older than 48 hours publishes nothing and reports why.
import { loadFileSource } from '../fileSource.mjs';

const SOURCE = 'https://www.a101.com.tr/kapida/aldin-aldin';

export default {
  id: 'a101',
  name: 'A101',
  source: SOURCE,
  // A campaign page changes when A101 changes it, not on a weekly wave, so the read
  // is due every day; the 48h limit in fileSource is what stops an old one publishing.
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'a101' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    return {
      catalogueId: `a101-read-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
    };
  },
};
