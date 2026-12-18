// Turn the CarrefourSA campaign page into offer rows.
//
// Written against the page's own markup: a 17 Dec 2026 capture of
// /firsatlar/c/9002 is the fixture in scripts/tests/fixtures. The price element is
// the anchor, because it carries the clean number in its content attribute
// ("183.5") while the visible text splits it into "183," + "50 TL". A card that also
// prints a struck-through price is a card price: the struck number is what it costs
// without the chain's loyalty card, so it is kept as the old price and never as the
// price a shopper pays.
const text = (s) => String(s || '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\s+/g, ' ').trim();
const numOf = (s) => {
  const m = String(s || '').match(/([\d.]+),(\d{2})/);
  return m ? Number(m[1].replace(/\./g, '') + '.' + m[2]) : null;
};

export function parseCarrefoursa(html) {
  const h = String(html || '');
  const items = [];
  const seen = new Set();
  // The whole price element is the anchor, so the card around it is read from a
  // window that starts before it: the title, image and product link all sit above.
  const anchors = [...h.matchAll(/<span class="item-price[^"]*"[^>]*content="([\d.]+)"[^>]*itemprop="price"/g)];
  for (const m of anchors) {
    const at = m.index;
    const before = h.slice(Math.max(0, at - 4000), at);
    const after = h.slice(at, at + 4000);
    const idMatch = (before.match(/id="(\d{5,})"/g) || []).pop();
    const productId = idMatch ? idMatch.replace(/\D/g, '') : null;
    if (!productId || seen.has(productId)) continue;
    seen.add(productId);
    const titleNode = (before.match(/<h3 class="item-name"[^>]*>([^<]+)<\/h3>/g) || []).pop() || '';
    const title = text(titleNode.replace(/<[^>]+>/g, ''));
    const hrefNode = (before.match(/<a href="([^"]+)"[^>]*class="product-return"/g) || []).pop() || '';
    const href = (hrefNode.match(/href="([^"]+)"/) || [])[1] || '';
    const imgNode = (before.match(/<img[^>]*src="(https:\/\/images\.csfour\.com[^"]+)"/g) || []).pop() || '';
    const img = (imgNode.match(/src="([^"]+)"/) || [])[1] || '';
    const price = Number(m[1]);
    // The struck-through price sits immediately above the price element, inside the
    // same card. The window stops before any other price element, so a card that
    // prints one price cannot inherit the previous card's struck number.
    const near = h.slice(Math.max(0, at - 700), at);
    // The struck number is split by its own span ("524," + "95 TL"), so the two
    // halves are read together rather than as one text run.
    const struck = !/itemprop="price"/.test(near) ? near.match(/priceLineThrough[^>]*>\s*([\d.]+),[\s\S]{0,120}?(\d{2})\s*TL/) : null;
    const oldPrice = struck ? Number(struck[1].replace(/\./g, '') + '.' + struck[2]) : null;
    const brand = (after.match(/data-item_brand="([^"]*)"/) || [])[1] || '';
    const category = (after.match(/data-item_category\s*=\s*"([^"]*)"/) || [])[1] || '';
    const unit = (title.match(/(\d+\s*(?:kg|gr|g|l|lt|ml|cl|adet|li|lu)\b.*)$/i) || [])[1] || '';
    if (!title || !Number.isFinite(price) || price <= 0) continue;
    items.push({
      id: productId,
      title,
      brand: text(brand),
      unit: text(unit),
      price,
      was: oldPrice && oldPrice > price ? oldPrice : null,
      category: text(category),
      image: img,
      url: href ? (href.startsWith('http') ? href : 'https://www.carrefoursa.com' + href) : '',
    });
  }
  return { items, cards: anchors.length };
}
