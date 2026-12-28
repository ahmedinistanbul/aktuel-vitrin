// Vatan Bilgisayar, read in a browser and kept as a file: data/vatan.json.
//
// A server fetch never gets in. Measured on a GitHub runner on 2026-12-18: the
// robots.txt is served, but the homepage and /kampanya answer 403 with Cloudflare's
// "Just a moment" challenge, over http and https, and the m. and api. hosts do not
// resolve. The campaign page is public and renders prices in the markup, so our own
// browser reads it at a human pace and scripts/read/capture.mjs writes the result
// here. Nothing in this module touches the network.
//
// Two pages carry prices, and only one of them carries a comparison price:
//   /kampanya         953 products, one price each, no old price on any card;
//   /firsat-urunler   282 products, and every card prints the price it is reduced from
//                     (.product-list__current-price, e.g. 3.299,00 struck through above
//                     2.999). Measured 28 Dec 2026: 24 of 24 cards on page 1 and 282 of
//                     282 across twelve pages, every one higher than the price to pay.
// A read of /kampanya alone is why vatan carried no discount at all: the firsat rows are
// merged in by url, and a product on both pages takes its old price from the firsat one.
import { readFileSync } from 'node:fs';
import { loadFileSource } from '../fileSource.mjs';
// What the last published catalogue says about this chain's comparison prices, so a
// capture that lost them is a change and not a first-time absence.
function previousHadComparison() {
  try {
    const d = JSON.parse(readFileSync(new URL('../../../data/offers.json', import.meta.url), 'utf8'));
    const rows = (d.offers || d).filter((o) => o.store === 'vatan');
    return rows.filter((o) => Number(o.old_price) > Number(o.price)).length;
  } catch (e) {
    return 0;
  }
}


const SOURCE = 'https://www.vatanbilgisayar.com/kampanya';

export default {
  id: 'vatan',
  name: 'Vatan Bilgisayar',
  source: SOURCE,
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'vatan' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    // /kampanya prints one price per card and /firsat-urunler prints the price each is
    // reduced from; the two are merged by url, and a capture that took only the first
    // publishes a chain of reference prices with no discount at all. On 28 Dec that is
    // what happened: 830 rows, 0 with a comparison price, and the catalogue quietly went
    // from 281 rows with an old price to 211 while 945 of 1,156 carried none. A chain
    // that publishes comparison prices cannot drop to zero without saying so.
    const withComparison = r.offers.filter((o) => Number(o.old_price) > Number(o.price)).length;
    if (r.offers.length > 50 && withComparison === 0 && previousHadComparison()) {
      return {
        offers: [],
        blocker: `the capture holds ${r.offers.length} rows and none carries the price it is reduced from - /firsat-urunler was not captured, and this chain published ${previousHadComparison()} such rows before`,
        withhold: true,
      };
    }
    return {
      catalogueId: `vatan-read-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: r.offers,
      cards: r.items.length,
      read_at: r.read_at,
    };
  },
};
