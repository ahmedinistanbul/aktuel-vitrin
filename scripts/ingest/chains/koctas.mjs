// Koçtaş is a home-improvement chain, not a grocery: it is presented on the site as a
// non-grocery shop so that grocery price comparison stays clean.
//
// Its discount listing answers a plain fetch with 403, so the page is read twice from
// outside the pipeline - once by the crawler's text extraction and once by a real
// browser render - and a row is kept only when both reads give the same product name
// and the same cash price. The installment line on a card ("714,86 TL x 9 Aya Varan
// Taksit") is a monthly figure and is never used as the price; the "Sepette" basket
// price is a conditional price and is not used either. What survives is written to
// data/koctas.json in the same shape a browser read writes, and this module reads that
// file like Onur's and Metro's: same freshness rule (48 hours), same row rules.
import { loadFileSource } from '../fileSource.mjs';

const SOURCE = 'https://www.koctas.com.tr/firsat-urunleri';

export default {
  id: 'koctas',
  name: 'Koçtaş',
  source: SOURCE,
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'koctas' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    return {
      catalogueId: `koctas-listing-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
    };
  },
};
