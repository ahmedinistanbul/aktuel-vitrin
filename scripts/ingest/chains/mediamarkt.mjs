// MediaMarkt Türkiye: its own site first, the competitor aggregator when that fails.
//
// mediamarkt.com.tr is a JavaScript storefront: a server fetch returns the page
// shell and no product cards with prices (measured 21 Dec 2026), so there is no
// direct read to be had from the pipeline today. Per Ahmed's rule the row comes
// from the aggregator that already carries this store's products, and it is
// marked indirect so the site can show where it came from and so a direct read
// replaces it the moment the chain's own listing becomes readable.
import { loadAggregatorChain } from '../aggregatorSource.mjs';

const UA = 'AktuelVitrinBot/1.0 (+catalogue reader; contact: ahmedinistanbul@gmail.com)';
const SOURCE = 'https://www.mediamarkt.com.tr/';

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
  id: 'mediamarkt',
  name: 'MediaMarkt',
  source: SOURCE,
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const own = await ownPriceTokens();
    const agg = await loadAggregatorChain({ id: 'mediamarkt' });
    if (agg.offers.length) {
      return {
        catalogueId: 'mediamarkt-aggregator-' + new Date().toISOString().slice(0, 10),
        offers: agg.offers,
        cards: agg.offers.length,
        note: `own site gave no product listing (${own} price-like values); ${agg.offers.length} indirect rows from ${agg.source_url}`,
      };
    }
    throw new Error(`own site: ${own} price-like values, no product listing; aggregator: ${agg.blocker || 'no rows'}`);
  },
};
