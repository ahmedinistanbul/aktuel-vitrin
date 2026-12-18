// Vatan Bilgisayar, read in a browser and kept as a file: data/vatan.json.
//
// A server fetch never gets in. Measured on a GitHub runner on 2026-12-18: the
// robots.txt is served, but the homepage and /kampanya answer 403 with Cloudflare's
// "Just a moment" challenge, over http and https, and the m. and api. hosts do not
// resolve. The campaign page is public and renders prices in the markup, so our own
// browser reads it at a human pace and scripts/read/capture.mjs writes the result
// here. Nothing in this module touches the network.
import { loadFileSource } from '../fileSource.mjs';

const SOURCE = 'https://www.vatanbilgisayar.com/kampanya';

export default {
  id: 'vatan',
  name: 'Vatan Bilgisayar',
  source: SOURCE,
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'vatan' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    return {
      catalogueId: `vatan-read-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
    };
  },
};
