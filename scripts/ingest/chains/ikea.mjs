// IKEA Türkiye: its sale pages, read in our own browser.
//
// IKEA's category and sale pages render their product cards in the browser, so a
// server fetch returns the page shell and no products. The sale pages do render
// the cards for us - each one carries the name, the price, the crossed-out price
// and the discount the page itself states - so they are read by our browser at a
// human pace and written to data/ikea.json by scripts/read/capture.mjs.
//
// The same rules as every file-fed chain apply: every row carries the moment it
// was read, a file older than 48 hours publishes nothing and says why, and a row
// without a name or a positive price is dropped and counted (fileSource.mjs).
import { readFileSync } from 'node:fs';
import { loadFileSource } from '../fileSource.mjs';

// A product family name is not a page title. IKEA sells the same chair in a dozen
// fabric and leg combinations and the sale cards carry only the family name, so on
// 27 Dec 2026, 863 of the 1,669 published rows shared their title with another row:
// "LÅNGFJÄLL çalışma sandalyesi" appeared 26 times, each a different article at a
// different price. To a search engine those are near-duplicate pages.
//
// The difference the card leaves out is in the product's own URL:
// /urun/langfjall-gunnared-bej-beyaz-calisma-sandalyesi-19252366 is the chair in
// Gunnared beige fabric with white legs, article 19252366. So a row whose title is
// shared takes the words the title does not already use, and where that still
// collides (the same fabric and legs in several sizes) the article number the shop
// itself puts in the URL separates them, in brackets. A title no other row shares is
// left exactly as the shop wrote it. Measured on the 23 Dec read: 787 unique of
// 1,716 (45.9%) -> 1,258 (73.3%) after the variant -> 1,716 (100%) after the number.
const fold = (s) => String(s || '').replace(/ı/g, 'i').replace(/İ/g, 'I')
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const slugify = (s) => fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const urlParts = (url) => {
  const m = String(url || '').match(/\/urun\/(.+?)-(\d{6,})\/?$/);
  return m ? { slug: m[1], article: m[2] } : { slug: '', article: null };
};

// The words in the URL that the title does not already say, in the shop's own order.
const variantOf = (offer) => {
  const { slug } = urlParts(offer.url);
  if (!slug) return '';
  let rest = slug;
  for (const token of slugify(offer.title).split('-')) {
    if (!token) continue;
    rest = rest.replace(new RegExp(`(^|-)${token}(-|$)`, ''), '$1$2');
  }
  return rest.replace(/-+/g, '-').replace(/^-|-$/g, '').replace(/-/g, ' ').trim();
};

const titleKey = (t) => String(t || '').trim().toLowerCase();
const countsOf = (rows) => {
  const n = new Map();
  for (const r of rows) n.set(titleKey(r.title), (n.get(titleKey(r.title)) || 0) + 1);
  return n;
};

export const uniqueTitles = (offers) => {
  const first = countsOf(offers);
  const step1 = offers.map((o) => {
    if ((first.get(titleKey(o.title)) || 0) < 2) return o;
    const v = variantOf(o);
    return v ? { ...o, title: `${o.title}, ${v}` } : o;
  });
  const second = countsOf(step1);
  return step1.map((o) => {
    if ((second.get(titleKey(o.title)) || 0) < 2) return o;
    const { article } = urlParts(o.url);
    if (!article || o.title.includes(article)) return o;
    return { ...o, title: `${o.title} (${article})` };
  });
};

const SOURCE = 'https://www.ikea.com.tr/sayfalar/kis-indirimi';

// The cadence lives in data/chains.json and nowhere else: when a module also carried
// its own days the two disagreed (migros was Wednesday here and Mon+Thu there), and the
// due check read one while the freshness report read the other.
const DAYS = JSON.parse(readFileSync(new URL('../../../data/chains.json', import.meta.url), 'utf8')).ikea.days;

export default {
  id: 'ikea',
  name: 'IKEA',
  source: SOURCE,
  days: DAYS, // from data/chains.json, the only source of cadence
  async fetchCatalogue() {
    const r = loadFileSource({ id: 'ikea' });
    if (r.blocker) return { offers: [], blocker: r.blocker, withhold: r.withhold };
    return {
      catalogueId: `ikea-read-${String(r.read_at).slice(0, 10)}`,
      catalogueDate: String(r.read_at).slice(0, 10),
      offers: uniqueTitles(r.offers),
      cards: r.items.length,
      read_at: r.read_at,
    };
  },
};
