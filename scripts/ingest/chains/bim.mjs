// BİM: the chain's own aktüel page, which carries this week's waves plus the
// live discount and home-delivery tabs. Publication days: Tuesday and Friday,
// with an extra wave on Sunday.
import { collect } from '../../../pipeline/fetch.mjs';

export default {
  id: 'bim',
  name: 'BİM',
  source: 'https://www.bim.com.tr/Categories/100/aktuel-urunler.aspx',
  // Sunday, Tuesday, Thursday, Friday. [0,2,5] left a 72h gap against an 84h gate, and
  // one missed read on 1 Jan put the chain at 90.7h and failed the run; the longest gap
  // here is 48h against a 63h limit.
  days: [0, 2, 4, 5],
  async fetchCatalogue() {
    const res = await collect({ stores: ['bim'], delay: 400 });
    const src = (res.sources || []).find((s) => s.store === 'bim') || {};
    const offers = (res.offers || []).filter((o) => o.store === 'bim');
    const labels = (src.catalogs || []).map((c) => c.label).filter(Boolean);
    return {
      catalogueId: labels.join(' + ') || 'bim',
      catalogueDate: (offers[0] && offers[0].valid && offers[0].valid.start) || null,
      offers,
      cards: src.cards || null,
      note: src.status,
    };
  },
};
