// Merging a second page's rows into a chain's file.
//
// Vatan's listing is two pages, and only one of them carries a comparison price:
// /kampanya prints one price per card, /firsat-urunler prints the price each is reduced
// from. A capture that takes only the first publishes a chain of reference prices with no
// discount at all - on 29 Dec that is exactly what happened: 951 rows, 0 with an old
// price, and the chain's own gate blocked the read rather than publish it (see
// chains/vatan.mjs). The gate is right; the capture was short one page.
//
// The rules, and why each one is what it is:
//   - Rows are matched by url, never by title: the same product is named slightly
//     differently on the two pages, and a title match would pair two different products.
//   - A product on both pages keeps the lower of the two prices, because that is the price
//     a shopper pays today, and takes the old price that comes with it.
//   - An old price is kept only when it is higher than the price to pay. A "was" below the
//     price is not a discount and publishing it would be a made-up claim.
//   - A row's read_at is the moment it was last looked at: the merge is a look at every
//     row it touches, so matched rows move to the merge's read time.
//   - A row without a title or a positive price is dropped, not repaired.

export function normalizeUrl(u) {
  return String(u == null ? '' : u)
    .split('?')[0]
    .split('#')[0]
    .replace(/\/+$/, '')
    .toLowerCase();
}

export function mergeRows({ rows = [], into = [], readAt, sourceUrl = null }) {
  const byUrl = new Map();
  for (const row of into) {
    const k = normalizeUrl(row && row.url);
    if (k) byUrl.set(k, { ...row });
  }
  let added = 0;
  let matched = 0;
  let repriced = 0;
  let oldPrices = 0;
  const dropped = [];
  for (const r of rows) {
    const price = Number(r && r.price);
    const title = String((r && r.title) || '').trim();
    const key = normalizeUrl(r && r.url);
    if (!key || !title || !(price > 0)) { dropped.push(r); continue; }
    const was = Number(r.was) > price ? Number(r.was) : null;
    const prev = byUrl.get(key);
    if (!prev) {
      byUrl.set(key, {
        title,
        price,
        ...(was ? { was } : {}),
        url: r.url,
        ...(r.image ? { image: r.image } : {}),
        read_at: readAt,
      });
      added++;
      continue;
    }
    matched++;
    if (price < Number(prev.price)) {
      prev.price = price;
      if (was) prev.was = was; else delete prev.was;
      repriced++;
    } else if (was && was > Number(prev.price)) {
      prev.was = was;
    }
    if (!prev.title && title) prev.title = title;
    if (!prev.image && r.image) prev.image = r.image;
    prev.read_at = readAt;
  }
  const items = [...byUrl.values()];
  for (const row of items) if (Number(row.was) > Number(row.price)) oldPrices++;
  return {
    items,
    added,
    matched,
    repriced,
    oldPrices,
    dropped,
    sourceUrl,
    readAt,
  };
}
