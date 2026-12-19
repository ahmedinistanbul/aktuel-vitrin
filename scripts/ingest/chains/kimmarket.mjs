// Kim Market's catalogue is its "İndirim Bülteni", and the bulletin is page
// images: each insert is a 1000x1396 JPG linked from the chain's own site, with
// the insert's dates as its only text. There is no product name, no size and no
// price in the HTML at all.
//
// So this module reads the bulletin page, lists the inserts it finds, checks
// that what is linked is really an image, and reports the blocker. Prices that
// exist only inside a picture are not read here, and OCR is not used.
import { readFileSync } from 'node:fs';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const cfg = JSON.parse(readFileSync('data/chains.json', 'utf8'));
const BASE = 'https://www.kimmarket.com/kurumsal/';

// The site is served as windows-1254, so a UTF-8 decode turns every Turkish
// letter into a replacement character. The charset is read from the page itself
// rather than assumed.
function decodeBody(buf, contentType) {
  const head = buf.slice(0, 2048).toString('latin1');
  const declared = (head.match(/charset=["']?([\w-]+)/i) || [])[1] || (contentType.match(/charset=([\w-]+)/i) || [])[1] || 'utf-8';
  try { return new TextDecoder(declared.toLowerCase()).decode(buf); } catch { return buf.toString('utf8'); }
}

const getPage = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr' }, signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
  return { html: decodeBody(Buffer.from(await res.arrayBuffer()), res.headers.get('content-type') || ''), url };
};

export default {
  id: 'kimmarket',
  name: 'Kim Market',
  source: cfg.kimmarket.source,
  days: cfg.kimmarket.days,
  async fetchCatalogue() {
    const { html } = await getPage(cfg.kimmarket.source);
    // Each insert is one <li> with a detail link, a page image and the insert's
    // own label. Reading them as blocks keeps the label with its image.
    const inserts = [];
    for (const block of html.split('<li class="grid-item').slice(1)) {
      const img = (block.match(/<img src="([^"]+insert[^"]*\.(?:jpe?g|png))"/i) || [])[1];
      if (!img) continue;
      const detail = (block.match(/<a href="(insert-detay-[^"]+)"/) || [])[1] || '';
      const label = (block.match(/<span class="alt-font[^"]*">([^<]+)</) || [])[1] || '';
      inserts.push({ img: new URL(img, BASE).href, detail: detail ? new URL(detail, BASE).href : '', label: label.replace(/\s+/g, ' ').trim() });
    }
    const prices = (html.match(/\d+[.,]\d{2}\s*(?:TL|₺)/g) || []).length;
    if (!inserts.length) {
      return { catalogueId: 'kimmarket-inserts', offers: [], blocker: 'no insert images found on the bulletin page; the page shape may have changed' };
    }
    // What is linked must actually be an image, not an HTML page behind a .jpg
    // name: the first insert's bytes are checked rather than trusted.
    let isImage = false;
    try {
      // A ranged read of the first bytes: the file server answers a range but
      // holds a plain GET open until it times out, and a check that waits for the
      // whole picture is a check that fails for the wrong reason.
      const res = await fetch(inserts[0].img, { headers: { 'User-Agent': UA, Range: 'bytes=0-3' }, signal: AbortSignal.timeout(15000) });
      const head = Buffer.from(await res.arrayBuffer()).slice(0, 4);
      isImage = res.ok && /image\//.test(res.headers.get('content-type') || '') && head[0] === 0xff && head[1] === 0xd8;
    } catch { isImage = false; }
    if (!isImage) {
      return { catalogueId: 'kimmarket-inserts', offers: [], blocker: `the ${inserts.length} bulletin items are not served as images, so the catalogue shape changed and no prices are claimed` };
    }
    return {
      catalogueId: 'kimmarket-inserts',
      offers: [],
      blocker: `bulletin is ${inserts.length} JPG page images (${inserts.map((i) => i.label).filter(Boolean).slice(0, 3).join(' / ')}), with ${prices} prices in the HTML; every price is inside the page image, and OCR is not used`,
    };
  },
};

