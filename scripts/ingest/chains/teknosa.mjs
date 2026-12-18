// Teknosa, read in a browser and kept as a file: data/teknosa.json.
//
// A server fetch never gets in. Measured on a GitHub runner on 2026-12-18: the
// homepage, the category pages, the sitemap and robots.txt all answer 403 with
// Cloudflare's block page, and api.teknosa.com does the same; the one JSON route
// the storefront itself uses (/inform/gowit/homePageProducts) is disallowed by
// their robots.txt anyway, so it is not a route we would take even if it answered.
// The category pages are public and render prices in the markup, so our own
// browser reads them at a human pace and scripts/read/capture.mjs writes the
// result here. Nothing in this module touches the network.
import { loadFileSource } from '../fileSource.mjs';

const SOURCE = 'https://www.teknosa.com/tekno-firsat';

export default {
  id: 'teknosa',
  name: 'Teknosa',
  source: SOURCE,
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'teknosa' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    return {
      catalogueId: `teknosa-read-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
    };
  },
};
