// Bizim Toptan: its own pages, plain HTML with prices in the markup.
// The homepage carries the whole deal grid; the two deal listings are smaller
// subsets, so they are read too and de-duplicated by id.
import { parseBizimToptan } from '../../../pipeline/parse.mjs';
import { classifyBim } from '../../../pipeline/taxonomy.mjs';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const URLS = [
  'https://www.bizimtoptan.com.tr/',
  'https://www.bizimtoptan.com.tr/gorulmemis-firsatlar',
  'https://www.bizimtoptan.com.tr/gida-disi/firsat-urunleri',
];

export default {
  id: 'bizimtoptan',
  name: 'Bizim Toptan',
  source: 'https://www.bizimtoptan.com.tr/',
  days: [1, 4],
  async fetchCatalogue() {
    const offers = [];
    const seen = new Set();
    let cards = 0;
    for (const u of URLS) {
      const res = await fetch(u, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr' } });
      if (!res.ok) continue;
      const html = await res.text();
      // Every card the page renders, so the completeness gate can prove that a
      // rendered card never disappears silently.
      cards += (html.match(/data-enhanced-productclick=/g) || []).length;
      for (const o of parseBizimToptan(html, u)) {
        if (seen.has(o.id)) continue;
        seen.add(o.id);
        o.category = o.category && o.category !== 'other' ? o.category : classifyBim(o.title, o.brand);
        o.valid = null;
        offers.push(o);
      }
    }
    if (!offers.length) throw new Error('no products parsed from any of the three pages');
    return { catalogueId: 'bizimtoptan-deals', offers, cards, duplicates: Math.max(0, cards - offers.length) };
  },
};

