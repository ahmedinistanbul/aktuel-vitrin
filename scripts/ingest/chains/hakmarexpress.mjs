// Hakmar Express publishes its flyers on its own catalogue page,
// https://hakmarexpress.com.tr/kataloglar, as an index of catalogues: each entry
// carries the dates it runs and a PDF behind it, exported with the type still live.
//
// This module reads the file that scripts/read/hakmar_express.py writes from that
// index - the route, not just the parse: the reader picks the catalogues running
// today, downloads each PDF, reads it with two independent readers (PyMuPDF and
// pdftotext in raw order) and keeps a row only when both agree on the price and on
// the name. What it publishes is the flyer price, which is what this site is about,
// not the online store's department prices (the module that read those is in the
// history at 21 December; it described a different assortment at different prices).
//
// A read that produces nothing does not overwrite the last good file: the reader
// exits without writing, and the chain then shows as not updated.
import { loadFileSource } from '../fileSource.mjs';

const SOURCE = 'https://hakmarexpress.com.tr/kataloglar';

export default {
  id: 'hakmarexpress',
  name: 'Hakmar Express',
  source: SOURCE,
  // The index is read every day: flyers start on Tuesday and Thursday and the weekly
  // one on Monday, so a fixed weekday would miss a flyer that started the day before.
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'hakmarexpress' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    return {
      catalogueId: `hakmarexpress-flyer-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
      stats: r.stats || null,
      partial: r.partial === true,
    };
  },
};
