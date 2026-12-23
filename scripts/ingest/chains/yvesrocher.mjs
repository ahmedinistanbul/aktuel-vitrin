// Yves Rocher: a real store with shelf prices, and a site that refuses scripts.
//
// Every plain request is turned away by Cloudflare before any HTML comes back - the
// pages, robots.txt and sitemap.xml all answer 403 - and the only XHRs the page makes
// are its own mini-cart and tracking on the same origin. There is no API to fall back
// on. So the catalogue is read in our own browser at a human pace and lands in
// data/yvesrocher.json, exactly like CarrefourSA and Yunus.
//
// This module never touches the network: it reads that file, with the same freshness
// rule (48 hours), the same row rules, and the same refusal to repair anything.
import { loadFileSource } from '../fileSource.mjs';

const SOURCE = 'https://www.yvesrocher.com.tr/';

export default {
  id: 'yvesrocher',
  name: 'Yves Rocher',
  source: SOURCE,
  // Weekly: the catalogue changes with the brand's campaigns, not daily.
  days: [2],
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'yvesrocher' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    return {
      catalogueId: `yvesrocher-read-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
      stats: r.stats || null,
      partial: r.partial === true,
    };
  },
};
