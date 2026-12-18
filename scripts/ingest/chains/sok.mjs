// Şok: the chain's own "indirimli ürünler" listing, one week's deals.
// Publication day: Wednesday.
import { collect } from '../../../pipeline/fetch.mjs';

export default {
  id: 'sok',
  name: 'Şok',
  source: 'https://www.sokmarket.com.tr/indirimli-urunler-cms-pl1',
  days: [3], // Wednesday
  async fetchCatalogue() {
    const res = await collect({ stores: ['sok'], delay: 400, maxSokPages: 80 });
    const src = (res.sources || []).find((s) => s.store === 'sok') || {};
    const offers = (res.offers || []).filter((o) => o.store === 'sok');
    return {
      catalogueId: `sok-${src.pages || 0}p`,
      advertised: src.advertised || null,
      duplicates: src.duplicate_links || 0,
      totalPages: src.total_pages || null,
      catalogueDate: null,
      offers,
      note: src.status,
      // When the completeness gate fails the chain the offers are empty, and the
      // only useful sentence is the gate's own: "advertised 30, the walk read 27".
      // Without it the run log says "no products parsed", which names the symptom
      // and hides the cause.
      error: src.error || null,
    };
  },
};
