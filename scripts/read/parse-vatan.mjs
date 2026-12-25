// Turn the Vatan Bilgisayar campaign page into offer rows.
//
// Written against the page's own markup, read in our browser on 25 Dec 2026 (the server
// answers a Cloudflare challenge, so there is no HTML to fetch from a runner).
//
// A card is `.product-list`, and it prints its price in two spans:
//   <span class="product-list__price">2.399</span><span class="product-list__decimals">,90</span>
// A campaign card ("Son 10 Günün En Düşük Fiyatı!") also prints the price it is reduced
// from in a third span:
//   <span class="product-list__current-price"> <span>2.499,00 </span></span>
// and a "Web'e Özel" card prints the same three elements with the last one empty:
//   <span class="product-list__current-price"></span>
// So the second number is read only when the page states one: a card with an empty
// current-price is a card with one price, and giving it an old price would invent a
// discount the shop never claimed.
//
// The price to pay is `__price` + `__decimals`; the comparison is the number inside
// `__current-price`, and it counts only when it is larger than the price.
const text = (s) => String(s || '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/<[^>]+>/g, ' ')
  .replace(/\s+/g, ' ').trim();
const numOf = (s) => {
  const m = String(s || '').match(/(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?/);
  if (!m) return null;
  const whole = Number(m[1].replace(/\./g, ''));
  const cents = m[2] ? Number((m[2] + '0').slice(0, 2)) : 0;
  const v = whole + cents / 100;
  return Number.isFinite(v) && v > 0 ? v : null;
};
const attr = (tag, name) => {
  const m = String(tag).match(new RegExp(name + '="([^"]*)"'));
  return m ? m[1] : '';
};

export function parseVatan(html) {
  const h = String(html || '');
  const items = [];
  const seen = new Set();
  let withComparison = 0;
  // Every card starts with the same class; the block runs to the next card.
  const parts = h.split(/<div class="product-list\b/).slice(1);
  for (const block of parts) {
    const nameTag = (block.match(/<[^>]*class="[^"]*product-list__product-name[^"]*"[^>]*>[\s\S]*?<\/(?:div|a|h3|span)>/) || [''])[0];
    const title = text(nameTag);
    const linkTag = (block.match(/<a[^>]*href="([^"]+\.html)"[^>]*>/) || [''])[0];
    const href = attr(linkTag, 'href');
    const imgTag = (block.match(/<img[^>]*>/) || [''])[0];
    const image = attr(imgTag, 'data-src') || attr(imgTag, 'src');
    const priceTag = (block.match(/<[^>]*class="[^"]*product-list__price[^"]*"[^>]*>([\s\S]*?)<\//) || ['', ''])[1];
    const decTag = (block.match(/<[^>]*class="[^"]*product-list__decimals[^"]*"[^>]*>([\s\S]*?)<\//) || ['', ''])[1];
    const curTag = (block.match(/<[^>]*class="[^"]*product-list__current-price[^"]*"[^>]*>([\s\S]*?)<\/span>\s*<\//) || ['', ''])[1]
      || (block.match(/<[^>]*class="[^"]*product-list__current-price[^"]*"[^>]*>([\s\S]*?)<\/(?:span|div)>/) || ['', ''])[1];
    const price = numOf(text(priceTag) + String(text(decTag) || ''));
    if (!title || !href || price == null) continue;
    const slug = href.replace(/\.html$/, '').replace(/^\//, '');
    if (seen.has(slug)) continue;
    seen.add(slug);
    const was = numOf(text(curTag));
    const old_price = was != null && was > price ? was : null;
    if (old_price) withComparison++;
    items.push({
      id: 'vatan-' + slug,
      title,
      brand: '',
      price,
      old_price,
      image: image || '',
      url: 'https://www.vatanbilgisayar.com' + href,
    });
  }
  return { items, cards: parts.length, unpriced: parts.length - items.length, withComparison };
}
