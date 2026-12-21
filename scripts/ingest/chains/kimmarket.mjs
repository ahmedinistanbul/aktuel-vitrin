// Kim Market's catalogue is its "İndirim Bülteni", and the bulletin is page images:
// each insert is a 1000x1396 JPG with no product name, no size and no price in the
// HTML at all.
//
// Two things were true at once and they disagreed. This module scraped the bulletin
// page and could only ever report a blocker - the prices are inside the picture, and
// OCR is not used - while scripts/read/capture.mjs wrote the insert's own text layer to
// data/kimmarket.json: 109 rows read by two independent PDF text readers. Nothing
// consumed that file, so the site carried 109 offers no module produced, and the file
// that could produce them was ignored. There is one source now, and it is the file.
import { readFileSync } from 'node:fs';
import { loadFileSource } from '../fileSource.mjs';

const cfg = JSON.parse(readFileSync('data/chains.json', 'utf8'));

export default {
  id: 'kimmarket',
  name: 'Kim Market',
  source: cfg.kimmarket.source,
  days: cfg.kimmarket.days,
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'kimmarket' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    return {
      catalogueId: `kimmarket-read-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
      stale: r.stale === true,
    };
  },
};
