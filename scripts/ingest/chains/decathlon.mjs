// Decathlon Türkiye: its own site first, the competitor aggregator when that fails.
//
// decathlon.com.tr renders its listings in the browser; a server fetch returns a
// page with a handful of price strings and no product cards, so no direct read is
// possible from the pipeline today (measured 21 Dec 2026). The rows therefore come
// from the aggregator that carries this store, marked indirect, and a direct read
// replaces them as soon as the chain's own listing is readable.
import { loadAggregatorChain } from '../aggregatorSource.mjs';

const UA = 'AktuelVitrinBot/1.0 (+catalogue reader; contact: ahmedinistanbul@gmail.com)';
const SOURCE = 'https://www.decathlon.com.tr/';

const ownPriceTokens = async () => {
  try {
    const res = await fetch(SOURCE, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr' }, signal: AbortSignal.timeout(25000) });
    if (!res.ok) return `HTTP ${res.status}`;
    const html = await res.text();
    return (html.match(/\d+[.,]\d{2}\s*(?:TL|₺)/g) || []).length;
  } catch (e) {
    return String(e.message || e).slice(0, 60);
  }
};

export default {
  id: 'decathlon',
  name: 'Decathlon',
  source: SOURCE,
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const own = await ownPriceTokens();
    const agg = await loadAggregatorChain({ id: 'decathlon' });
    if (agg.offers.length) {
      return {
        catalogueId: 'decathlon-aggregator-' + new Date().toISOString().slice(0, 10),
        offers: agg.offers,
        cards: agg.offers.length,
        note: `own site gave no product listing (${own} price-like values); ${agg.offers.length} indirect rows from ${agg.source_url}`,
      };
    }
    throw new Error(`own site: ${own} price-like values, no product listing; aggregator: ${agg.blocker || 'no rows'}`);
  },
};
