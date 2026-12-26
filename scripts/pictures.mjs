// What counts as a picture, in one place.
//
// The build has decided this since 24 Dec: a file that says "no picture" (a chain's own
// yok.png) is not a picture, and one URL carried by more than eight offers of the same
// chain is a campaign banner, not a product photo. Those offers render the neutral tile.
//
// The image-guard counted only an empty image field, so it reported 57 while 172 live
// offer pages showed no product picture at all - a gate measuring something the visitor
// never sees is worse than no gate. Both sides read this module now.
export const PH_PATTERN = /(?:^|\/)(?:yok|placeholder|no[-_]?image|no[-_]?photo|default[-_]?image|image[-_]?default|resim[-_]?yok|bos|empty|missing[-_]?image)\d*\.(?:png|jpe?g|webp|svg)(?:\?|$)/i;
export const isPlaceholderPic = (url) => PH_PATTERN.test(String(url || ''));
export const SHARED_MAX = 8;

// Every offer whose card cannot show a product picture, with the reason.
export function pictureless(offers) {
  const seen = new Map();
  for (const o of offers) {
    if (!o.image) continue;
    const key = String(o.store || '') + '|' + String(o.image || '');
    seen.set(key, (seen.get(key) || 0) + 1);
  }
  const out = [];
  for (const o of offers) {
    const key = String(o.store || '') + '|' + String(o.image || '');
    if (!o.image) out.push({ id: o.id, store: o.store, why: 'no image' });
    else if (isPlaceholderPic(o.image)) out.push({ id: o.id, store: o.store, why: 'placeholder' });
    else if ((seen.get(key) || 0) > SHARED_MAX) out.push({ id: o.id, store: o.store, why: `shared banner on ${seen.get(key)} offers` });
  }
  return out;
}

export function picturelessByStore(offers) {
  const rows = pictureless(offers);
  const by = {};
  for (const r of rows) by[r.store] = (by[r.store] || 0) + 1;
  return { total: rows.length, by, rows };
}
