// Kim Market, read from its own weekly insert.
//
// The insert is a PDF of page images with one exception: the type is live, so
// every card's brand, product name, unit, old price and new price are text
// objects with positions. That makes the catalogue readable without OCR, and
// scripts/read/pdf_text_catalog.py reads it twice - once with PyMuPDF's span
// list, once with poppler's pdftotext -bbox-layout - and keeps only the rows both
// readers produce for the same card. The result lands in data/kimmarket.json.
//
// Nothing here touches the network, and nothing here invents a price: a file
// with no read time, or one older than the file-source limit, publishes nothing
// and says why (see scripts/ingest/fileSource.mjs).
import { loadFileSource } from '../fileSource.mjs';

const SOURCE = 'https://www.kimmarket.com/kurumsal/kim-insert.html';

export default {
  id: 'kimmarket',
  name: 'Kim Market',
  source: SOURCE,
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'kimmarket' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    return {
      catalogueId: `kimmarket-read-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
    };
  },
};
