// Metro is a cash&carry, so its flyer prices a case, not a shelf: a card that says
// "5.000 adet 259,90" is the price of a case, and publishing it as a shop price would
// be a lie about what a person pays.
//
// The flyer also states an explicit unit price on many cards - "100 g fiyatı: 145,83 TL"
// - and that number is a real price per 100 grams. This module publishes only those
// rows, and only when the arithmetic holds: pack_price x 100 / grams has to equal the
// stated unit price to within 1%, so a misread digit cannot slip through as a price.
// Cards that state a per-piece price beside a case price ("Adet fiyatı: 30,40 TL
// 364,90") are case rows and stay out of the file entirely.
//
// The reading is done outside this module (PDF text layer, one reader, the arithmetic
// check above), and what survives is written to data/metro.json in the same shape a
// browser read writes. This module reads that file exactly like Onur's: same freshness
// rule (48 hours), same row rules, same refusal to repair anything.
import { loadFileSource } from '../fileSource.mjs';
import { loadAggregatorChain } from '../aggregatorSource.mjs';

const SOURCE = 'https://brosurler.metro-tr.com/';

export default {
  id: 'metro',
  name: 'Metro',
  source: SOURCE,
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'metro' });
    if (r.blocker) {
      // Ahmed's rule: a chain that fails its own read falls back to the aggregator,
      // automatically, on every run. Aggregator rows are marked indirect.
      const agg = await loadAggregatorChain({ id: 'metro' });
      if (agg.offers.length) {
        return { catalogueId: 'metro-aggregator-' + new Date().toISOString().slice(0, 10), offers: agg.offers, cards: agg.offers.length, note: `flyer unreadable (${r.blocker}); ${agg.offers.length} indirect rows from ${agg.source_url}` };
      }
      return { offers: [], blocker: `${r.blocker}; aggregator: ${agg.blocker || 'no rows'}`, withhold: r.withhold };
    }
    return {
      catalogueId: `metro-unit-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
    };
  },
};
