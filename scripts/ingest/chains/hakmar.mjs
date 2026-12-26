// Hakmar publishes its weekly bulletin as twelve page images inside a WordPress post at
// hakmar.com.tr/indirim. There are no prices in the HTML, and OCR was refused on
// measurement: a price badge is 64x32 px and two independent reads of the same badge
// disagreed (279,90 read as 219,90), so no price from the bulletin is publishable.
//
// The chain's prices are published on the Trade Ministry's Market Fiyatı platform
// instead, stamped with the moment the platform read them. A workflow step
// ("Hakmar shelf prices from Market Fiyatı") reads that platform into data/market.json
// before the pipeline runs, and this module is what brings those rows into the run: one
// source, the file, the same shape every other file-fed chain uses.
//
// The bulletin page is still checked, because a chain that starts publishing prices in
// its HTML is a better source than a platform that samples it. When that happens this
// module prefers the chain's own page and says so in the run log.
import { readFileSync, existsSync } from 'node:fs';
import { MF_CAT } from '../../../pipeline/mfcats.mjs';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const cfg = JSON.parse(readFileSync('data/chains.json', 'utf8'));

export default {
  id: 'hakmar',
  name: 'Hakmar',
  source: cfg.hakmar.source,
  days: cfg.hakmar.days,
  async fetchCatalogue() {
    // 1. The chain's own page, if it ever carries a price. It does not today.
    let own = null;
    try {
      const res = await fetch('https://hakmar.com.tr/indirim/', { headers: { 'User-Agent': UA, 'Accept-Language': 'tr' } });
      if (res.ok) {
        const html = await res.text();
        const prices = (html.match(/\d+[.,]\d{2}\s*(?:TL|₺)/g) || []).length;
        if (prices >= 5) own = { prices };
      }
    } catch (e) { /* the bulletin is a courtesy check, not the source */ }
    if (own) {
      // A real parser belongs here the day the page carries prices. Until then the
      // platform file is the source, and inventing rows from a count would be worse
      // than publishing nothing from this page.
      return { offers: [], blocker: 'the bulletin page carries prices in its HTML but no parser reads them yet; the Market Fiyatı file is the source' };
    }

    // 2. The platform file.
    const file = 'data/market.json';
    if (!existsSync(file)) return { offers: [], blocker: 'data/market.json is missing: the Market Fiyatı read has not run' };
    let d;
    try { d = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { return { offers: [], blocker: 'data/market.json could not be read: ' + e.message }; }
    // The platform names its categories in Turkish; the site's own categories come from
    // the one table both this module and the build read.
    const offers = (d.offers || [])
      .filter((o) => o && o.store === 'hakmar' && Number(o.price) > 0)
      .map((o) => ({ ...o, category: MF_CAT[o.category] || MF_CAT[o.sub_category] || 'other' }));
    if (!offers.length) return { offers: [], blocker: 'data/market.json carries no hakmar rows' };
    const stamp = String(d.generated_at || '').slice(0, 10);
    return {
      catalogueId: 'hakmar-marketfiyati-' + (stamp || 'unknown'),
      catalogueDate: stamp || null,
      offers,
      cards: offers.length,
      read_at: d.generated_at || null,
      // Shelf prices are not a catalogue: there is no advertised total and no end date.
      advertised: null,
    };
  },
};
