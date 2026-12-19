// Hakmar publishes its weekly bulletin as page images inside a WordPress post.
// There are no prices in the HTML, so this module does not invent any: it reads
// the page, confirms whether the bulletin is images, and reports the blocker.
// When Turkish OCR data is available it becomes a real parser here and nothing
// else in the pipeline has to change.
import { readFileSync } from 'node:fs';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const cfg = JSON.parse(readFileSync('data/chains.json', 'utf8'));

export default {
  id: 'hakmar',
  name: 'Hakmar',
  source: cfg.hakmar.source,
  days: cfg.hakmar.days,
  async fetchCatalogue() {
    const res = await fetch(this.source, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const html = await res.text();
    const prices = (html.match(/\d+[.,]\d{2}\s*(?:TL|₺)/g) || []).length;
    const images = [...html.matchAll(/<img[^>]+src="([^"]+)"/g)].map((m) => m[1]).filter((u) => /\.(jpe?g|png|webp)/i.test(u));
    if (!prices && images.length) {
      return {
        catalogueId: 'hakmar-bulletin-images',
        offers: [],
        blocker: `bulletin is ${images.length} page images with no prices in the HTML; Turkish OCR data is not installed, so no products are claimed`,
      };
    }
    return { catalogueId: 'hakmar-html', offers: [], blocker: 'no products parsed from the page' };
  },
};

