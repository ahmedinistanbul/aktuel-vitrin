// Turn Metro's /Guncel-Fiyatlar product tiles into offer rows.
//
// Written against the page's own markup (a 25 Sep 2026 capture is the fixture). What
// that page server-renders is the tile: a product id, a title, a pack size, an image
// and a link to guncelfiyatlar.metro-tr.com, Metro's own per-product price shop. What
// it does not render is a price - the price comes from that shop for the selected
// store, after the page's own script runs. So a tile is only a priced offer when the
// rendered page (or the tile's own text) carries a price; otherwise the row is
// returned with price: null and counted as unpriced, and the file source drops it and
// says how many it dropped. Nothing here invents a price to fill the gap.
const text = (s) => String(s || '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const numOf = (s) => { const m = String(s || '').match(/([\d.]+),(\d{2})/); return m ? Number(m[1].replace(/\./g, '') + '.' + m[2]) : null; };

export function parseMetro(html) {
  const h = String(html || '');
  const blocks = h.split(/<div class="product-teaser-container/).slice(1);
  const items = [];
  let unpriced = 0;
  for (const b of blocks) {
    const id = (b.match(/class="product-id"\s+value="([^"]+)"/) || [])[1] || '';
    const href = (b.match(/href="(https:\/\/guncelfiyatlar\.metro-tr\.com\/shop\/pv\/[^"]+)"/) || [])[1] || '';
    const title = text((b.match(/class="title-wrapper">[\s\S]*?<span class="h4">([^<]+)<\/span>/) || [])[1] || '');
    const pack = text((b.match(/class="field-pack-size">([^<]*)</) || [])[1] || '');
    const img = (b.match(/<img[^>]*src="([^"]+)"/) || [])[1] || '';
    const priceNode = b.match(/class="[^"]*(?:field-price|price-value|product-price)[^"]*"[^>]*>([\s\S]{0,120}?)</);
    const price = priceNode ? numOf(priceNode[1]) : numOf(text(b).slice(0, 1200));
    if (!title) continue;
    if (price === null) unpriced++;
    items.push({
      id: id || (href.match(/pv\/([^/]+)/) || [])[1] || '',
      title,
      brand: '',
      unit: pack,
      price,
      was: null,
      category: (b.match(/data-categories="([^"]*)"/) || [])[1] || '',
      image: img,
      url: href,
    });
  }
  return { items, cards: blocks.length, unpriced };
}
