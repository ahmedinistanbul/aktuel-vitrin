// Turn an A101 campaign read into data/a101.json.
//
// A101's campaign pages are behind Cloudflare: a plain fetch from a runner answers 403,
// so the pages are read in the cloud browser, one page at a time. Two rules come out of
// the morning of 25 Dec 2026 and they live here, not in the session that ran them:
//
// - Pacing and method. One navigation every two seconds, never a fetch loop: a burst of
//   in-page fetches got the browser a Cloudflare "Attention Required" within a minute,
//   and a navigation read of the same pages was fine. Stop at the first 429 or block.
// - The price prints both ways. "429,50 ₺" on some cards and "₺429,50" on others, so the
//   number is matched on its own, not by where the symbol sits. A first pass that only
//   matched the trailing symbol dropped 44 of 161 rows.
//
// The picture is the second half of the job. The listing carries two campaign banners for
// the whole catalogue (aldin-aldinv3, haftaninyildizlariv3), and a banner on a product
// card is worse than no picture: the product page carries the real one in its JSON-LD
// "image" (og:image as the fallback), a unique file per product. So a row keeps its
// picture only when it is not a banner, and a row whose page had none keeps the neutral
// tile - never a banner standing in for a product photo.

// The two campaign banners, by file name: they are the same picture for every product in
// the campaign, so they can never be a product picture.
export const BANNER = /(?:aldin-aldinv3|haftaninyildizlariv3)/i;
export const isBanner = (url) => BANNER.test(String(url || ''));

// "429,50" and "1.299,00" are Turkish money; anything else is not a price.
export function priceOf(text) {
  const m = String(text || '').match(/(\d{1,3}(?:\.\d{3})*,\d{2})/);
  if (!m) return null;
  const n = Number(m[1].replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}

// A card's own text carries one price, or two when the chain prints an old one beside it.
export function pricesOf(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/(\d{1,3}(?:\.\d{3})*,\d{2})/g)) {
    const n = Number(m[1].replace(/\./g, '').replace(',', '.'));
    if (Number.isFinite(n) && n > 0) out.push(n);
  }
  return out;
}

// rows: [{ href, title, prices: [...], img }] from the campaign cards, plus
// pictures: { [pathname]: url } from each product page's JSON-LD.
export function buildA101({ rows, pictures = {}, readAt, sourceUrl = 'https://www.a101.com.tr/kapida/aldin-aldin' }) {
  const seen = new Set();
  const items = [];
  let unpriced = 0;
  let bannersDropped = 0;
  let pictured = 0;
  for (const r of rows || []) {
    if (!r || !r.href) continue;
    const url = new URL(r.href, 'https://www.a101.com.tr').toString();
    if (seen.has(url)) continue;
    seen.add(url);
    const prices = (r.prices && r.prices.length ? r.prices : []).map((p) => (typeof p === 'number' ? p : priceOf(p))).filter((n) => n);
    if (!prices.length) { unpriced++; continue; }
    const price = prices[0];
    const old = prices[1] && prices[1] > price ? prices[1] : null;
    const path = new URL(url).pathname;
    const fromPage = pictures[path] || '';
    // A banner is not a picture. The listing's own img is a banner by definition here,
    // so the only accepted source is the product page; a row without one keeps ''.
    if (isBanner(fromPage)) bannersDropped++;
    const image = fromPage && !isBanner(fromPage) ? fromPage : '';
    if (image) pictured++;
    items.push({ title: r.title, price, old_price: old, url, image, read_at: readAt });
  }
  return {
    chain: 'a101',
    source_url: sourceUrl,
    catalog: 'Aldın Aldın + Haftanın Yıldızları',
    read_at: readAt,
    read_by: 'cloud browser, both campaign pages scrolled to the end; product pictures from each product page JSON-LD',
    method: 'browser',
    count: items.length,
    cards: (rows || []).length,
    unpriced,
    banners_dropped: bannersDropped,
    pictured,
    items,
  };
}
