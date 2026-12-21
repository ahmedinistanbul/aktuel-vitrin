// Onur Market publishes its weekly insert as a PDF whose pages are pictures: the file
// comes out of Adobe's image-conversion plug-in and holds no text layer at all, so
// every price and every name on it exists only as pixels.
//
// The reading is done outside this module, by scripts/read/ocr_catalog.py's sibling
// /workspace/ocr/onur_build.py, which renders the pages at 300 dpi, anchors each card on
// its yellow price flash, reads the amount twice (RapidOCR and tesseract) and the name
// twice as well, and keeps a row only when both reads of both agree. What survives is
// written to data/onurmarket.json in the same shape a browser read writes, and this
// module reads that file exactly like CarrefourSA's: same freshness rule (48 hours),
// same row rules, same refusal to repair anything.
//
// Why the yield is small and why that is deliberate: the insert sets the price as a
// 20 px digit and the name under a photograph, so a good share of cards cannot be read
// twice to the same answer. Those rows are dropped and counted in
// data/onur-rejects.jsonl, one line per row with its reason, rather than guessed.
import { loadFileSource } from '../fileSource.mjs';

const SOURCE = 'https://kurumsal.onurmarket.com/tr/kampanyalar/insertlerimiz?region=istanbul';

export default {
  id: 'onurmarket',
  name: 'Onur Market',
  source: SOURCE,
  days: [3],
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'onurmarket' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    return {
      catalogueId: `onurmarket-ocr-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
      stats: r.stats || null,
      partial: r.partial === true,
    };
  },
};
