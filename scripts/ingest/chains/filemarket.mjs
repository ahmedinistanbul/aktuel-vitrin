// File Market publishes no product prices on its own site. Its aisle and brand
// pages are text and photographs, and the only place it sells with prices is the
// "File Market Online" mobile app, which cannot be read as a catalogue. The
// weekly brochure that circulates is republished by third-party brochure sites
// as page images, which are neither the chain's own pages nor readable text.
//
// So this module checks the chain's own site for a price list, and when there is
// none it reports that as the blocker instead of reading a third party's scan.
import { readFileSync } from 'node:fs';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const cfg = JSON.parse(readFileSync('data/chains.json', 'utf8'));
const PAGES = [
  'https://www.file.com.tr/',
  'https://www.file.com.tr/icerik/8/file-online-satis',
  'https://www.file.com.tr/reyon/1/et-sarkuteri',
];

const priceTokens = (html) => (html.match(/\d+[.,]\d{2}\s*(?:TL|₺)/g) || []).length;

const get = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr' }, signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
  return res.text();
};

export default {
  id: 'filemarket',
  name: 'File Market',
  source: cfg.filemarket.source,
  days: cfg.filemarket.days,
  async fetchCatalogue() {
    let prices = 0;
    let appOnly = false;
    let pages = 0;
    for (const url of PAGES) {
      const html = await get(url);
      pages++;
      prices += priceTokens(html);
      if (/play\.google\.com\/store|apps\.apple\.com|onelink\.to/i.test(html) && /uygulama/i.test(html)) appOnly = true;
    }
    if (prices) {
      return { catalogueId: 'filemarket-site', offers: [], blocker: `${prices} price-like values appear on ${pages} of the chain's own pages, but no product listing with a name and a price was found; no products claimed` };
    }
    return {
      catalogueId: 'filemarket-site',
      offers: [],
      blocker: `the chain's own site publishes no product prices on ${pages} pages checked${appOnly ? '; its only selling route is the File Market Online mobile app' : ''}, and its brochure is only republished by third-party brochure sites as page images`,
    };
  },
};

