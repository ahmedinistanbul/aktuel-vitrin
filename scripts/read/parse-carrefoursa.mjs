// Turn the CarrefourSA campaign page into offer rows.
//
// Written against the page's own markup. The listing was rebuilt in December 2026:
// it is now a Next.js page that draws its cards itself, so the rows are read from the
// rendered document (an article per product, data-product-index) rather than from the
// server's HTML. The old markup's [itemprop=price] is gone.
//
// Two price shapes live on a card now, and they are not interchangeable:
//   <span class="... text-price-card-label">CarrefourSA Kart ile</span>
//   <span class="... text-price-old">249,90 TL</span>
//   <span class="... text-price-main">139,95 TL</span>
// The label says both numbers belong to a price that needs the chain's loyalty card.
// A shopper without that card pays neither, so a card carrying the label is skipped
// entirely (owner's rule, 24 Dec 2026: publish the unconditional price only, never the
// lower of the two). A card without the label prints one plain price, and that is the
// row we publish. A promo note beside it ("2. ürüne %70 indirim") is not a condition on
// this item's own price, so it does not block the row.
const text = (s) => String(s || '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/<[^>]+>/g, ' ')
  .replace(/\s+/g, ' ').trim();
const numOf = (s) => {
  const m = String(s || '').match(/([\d.]+),(\d{2})/);
  return m ? Number(m[1].replace(/\./g, '') + '.' + m[2]) : null;
};
const attr = (tag, name) => {
  const m = String(tag).match(new RegExp(name + '="([^"]*)"'));
  return m ? m[1] : '';
};

export function parseCarrefoursa(html) {
  const h = String(html || '');
  const items = [];
  const seen = new Set();
  let cardConditional = 0;
  let unpricedBadge = 0;
  const cards = [...h.matchAll(/<article[^>]*data-product-index="(\d+)"[\s\S]*?<\/article>/g)];
  for (const c of cards) {
    const block = c[0];
    const linkTag = (block.match(/<a[^>]*title="[^"]*"[^>]*>/) || [''])[0];
    const title = text(attr(linkTag, 'title'));
    const href = attr(linkTag, 'href');
    // A card can carry two pictures: a campaign banner whose alt is empty, and the
    // product's own photo whose alt is the product name. Taking the first <img> put the
    // same banner on 29 of the 678 cards (measured 27 Dec 2026); the build then dropped
    // it as a shared image and those rows showed no picture at all.
    const imgs = block.match(/<img[^>]*>/g) || [];
    const imgTag = imgs.find((t) => /productimage/.test(t))
      || imgs.find((t) => attr(t, 'alt').trim())
      || imgs[0] || '';
    const srcset = attr(imgTag, 'srcset').split(',')[0].trim().split(' ')[0];
    const image = srcset || attr(imgTag, 'src');
    const main = (block.match(/text-price-main[^>]*>([^<]*)</) || [])[1] || '';
    const old = (block.match(/text-price-old[^>]*>([^<]*)</) || [])[1] || '';
    // The badge pairs two numbers: the plain one (text-price-old) and the lower,
    // emphasised one (text-price-main) that needs the chain's card. Owner's decision,
    // 24 Dec 2026: publish the plain number as the price and carry the card number
    // beside it as card_price, labelled as a card price in the reader's language -
    // never as a saving and never as a discount percentage. A card that carries the
    // badge but no plain number has no price we can state, and is counted, not guessed.
    const badged = /text-price-card-label/.test(block);
    const plainNum = numOf(old);
    const cardNum = numOf(main);
    let price = badged ? plainNum : cardNum;
    let cardPrice = badged && plainNum && cardNum && cardNum < plainNum ? cardNum : null;
    if (badged) {
      if (Number.isFinite(price) && price > 0 && cardPrice) cardConditional++;
      else { unpricedBadge++; continue; }
    }
    if (!title || !Number.isFinite(price) || price <= 0) continue;
    const id = (href.match(/-(\d{5,})$/) || [])[1] || href;
    if (seen.has(id)) continue;
    seen.add(id);
    const oldPrice = numOf(old);
    const unit = (title.match(/(\d+\s*(?:kg|gr|g|l|lt|ml|cl|adet|li|lu)\b.*)$/i) || [])[1] || '';
    items.push({
      id,
      title,
      brand: '',
      unit: text(unit),
      price,
      was: !badged && oldPrice && oldPrice > price ? oldPrice : null,
      category: '',
      image,
      url: href ? new URL(href, 'https://www.carrefoursa.com').href : '',
      card_price: cardPrice,
    });
  }
  return { items, cards: cards.length, card_price_rows: cardConditional, unpriced: unpricedBadge };
}
