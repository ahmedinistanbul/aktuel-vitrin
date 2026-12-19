// Onur Market publishes its weekly inserts as downloadable PDFs. The campaign
// pages around them carry the insert's title and dates and no prices at all, and
// the PDFs are page images: they come out of Adobe's image-conversion plug-in and
// hold no readable text.
//
// So this module does not invent prices and does not run OCR. It reads the
// insert pages for the region we serve, collects the current insert PDFs, reads
// the first pages of one of them and reports what it actually found. The check is
// a range read of the file's opening, not a download: the file server holds a
// plain GET open until it times out, and a check that fails for that reason says
// nothing about the catalogue.
import { readFileSync } from 'node:fs';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const cfg = JSON.parse(readFileSync('data/chains.json', 'utf8'));
const REGION = 'https://kurumsal.onurmarket.com/tr/kampanyalar/insertlerimiz?region=istanbul';

const get = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr' }, signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
  return res.text();
};

const priceTokens = (html) => (html.match(/\d+[.,]\d{2}\s*(?:TL|₺)/g) || []).length;

export default {
  id: 'onurmarket',
  name: 'Onur Market',
  source: cfg.onurmarket.source,
  days: cfg.onurmarket.days,
  async fetchCatalogue() {
    const region = await get(REGION);
    const campaigns = [...new Set([...region.matchAll(/insertlerimiz\?region=istanbul(?:&amp;|&)campaign=([a-z0-9-]+)/g)].map((m) => m[1]))];
    const pdfs = [];
    let pricesInHtml = priceTokens(region);
    for (const c of campaigns) {
      const page = await get(`${REGION}&campaign=${c}`);
      pricesInHtml += priceTokens(page);
      // The first "download/....pdf" on a campaign page is its current insert; the
      // page also links the previous one under "Geçmiş İnsert", which is not the
      // catalogue on sale today.
      const first = (page.match(/href="(download\/[^"]+\.pdf)"/) || [])[1];
      if (first) pdfs.push(new URL(first, 'https://kurumsal.onurmarket.com/').href);
    }
    if (!pdfs.length) {
      return { catalogueId: 'onurmarket-inserts', offers: [], blocker: 'no insert PDF link found on the insert pages for Istanbul' };
    }
    // What the file is made of decides whether this can ever be read: a PDF whose
    // opening pages carry image XObjects and no font resources is page pictures,
    // and its prices are only in the pictures.
    let shape = 'the PDF could not be read';
    let images = 0;
    let fonts = 0;
    try {
      const res = await fetch(pdfs[0], { headers: { 'User-Agent': UA, Range: 'bytes=0-262143' }, signal: AbortSignal.timeout(20000) });
      if (res.ok) {
        const head = Buffer.from(await res.arrayBuffer()).toString('latin1');
        images = (head.match(/\/Subtype\s*\/Image/g) || []).length;
        fonts = (head.match(/\/Font|\/ToUnicode/g) || []).length;
        shape = images && !fonts ? `page images with no font resources in its first pages` : `${images} image and ${fonts} font references in its first pages`;
      }
    } catch { /* the page-level evidence below still stands */ }
    return {
      catalogueId: 'onurmarket-inserts',
      offers: [],
      blocker: `weekly insert is ${pdfs.length} PDF files (${pdfs[0].split('/').pop()}: ${shape}) and the insert pages carry ${pricesInHtml} prices in their HTML; the prices exist only inside the page images, and OCR is not used`,
    };
  },
};

