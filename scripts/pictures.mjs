// What counts as a picture, in one place.
//
// The build has decided this since 24 Dec: a file that says "no picture" (a chain's own
// yok.png) is not a picture, and one URL carried by more than eight offers of the same
// chain is a campaign banner, not a product photo. Those offers render the neutral tile.
//
// The image-guard counted only an empty image field, so it reported 57 while 172 live
// offer pages showed no product picture at all - a gate measuring something the visitor
// never sees is worse than no gate. Both sides read this module now.
// Two chains' pictures cannot be fetched from this box, and that is not a picture defect.
//
// Measured 30 Dec 2026, every image the built pages actually request (5,165 sitemap
// pages, 22,020 distinct URLs): www.arcelik.com.tr answered 403 to 1,408 of them and
// cdn.vatanbilgisayar.com to 599, while the same pages rendered both in a real browser -
// arcelik at 1000x1000, vatan at 300x300 - with naturalWidth read from the loaded page.
// watsons answered 403 to 18 and serves a local thumb on its cards. So those 403s are
// this host being refused by those CDNs, not images a visitor sees broken: a check that
// counts them as defects will delete working pictures. Re-check them only in a browser.
//
// The pictures that are broken for a visitor are 404s: kozmetik.avon.com.tr answered 404
// to 119 URLs (all URL forms tried, none exists), and those failed in the browser too.
// A 404 at build time means the picture is gone, so the offer takes the neutral tile the
// way a placeholder does, rather than being hotlinked into a broken card.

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

// The publish line. A catalogue that lost its pictures is not a smaller catalogue, it is a
// broken site: the deploy of 3ba8460c shipped 9,358 pictureless offers and every product
// showed the placeholder.
//
// Counted the way the visitor sees it: an empty field, a chain's own placeholder file and a
// banner shared by a whole chain all render the neutral tile, so all three count.
//
// A floor of 400 keeps the rule absolute for a healthy catalogue, and 10% over the previous
// build lets a catalogue that already carries a few pictureless rows keep publishing while a
// jump to thousands stops here. The floor was 100 when the guard counted only an empty image
// field; counted the way the visitor sees it the same catalogue reads 194, so a floor of 100
// would have failed a healthy build - and on a fresh checkout with no previous catalogue in
// hand it would have failed every one.
export const PICTURELESS_FLOOR = 400;

// Returns the line the run prints, or throws. Both sides of the comparison are counts, and a
// count that is not a number stops the publish: this guard once passed while printing
// "undefined of 20222 ... limit NaN", because the list it counted has no .total and every
// comparison against NaN is false.
export function imageGuard(now, prev) {
  const noImage = pictureless(now || []).length;
  if (!Number.isFinite(noImage)) throw new Error('image-guard could not count the pictureless offers');
  const prevNoImage = pictureless(prev || []).length;
  if (!Number.isFinite(prevNoImage)) throw new Error('image-guard could not count the previous build');
  const limit = Math.max(PICTURELESS_FLOOR, Math.round(prevNoImage * 1.1));
  const total = (now || []).length;
  if (noImage > limit) throw new Error(`${noImage} of ${total} offers have no picture (limit ${limit}, previous build had ${prevNoImage}); refusing to publish a catalogue that lost its pictures`);
  const split = picturelessByStore(now || []).by;
  const worst = Object.entries(split).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${v}`).join(', ');
  return `${noImage} of ${total} offers have no picture (limit ${limit}, previous build ${prevNoImage})${worst ? ' | ' + worst : ''}`;
}

// Weight before visibility. The deployment holds copies of roughly 12,000 of ~29,000
// offers, so the order decides who gets one, and the order used to be search visibility
// alone. That is the wrong first key: an 8 MB picture on a product card is worse for the
// visitor than no picture at all, and this is a site browsed on phones. So the candidates
// are weighed before the list is cut (a HEAD for Content-Length, bounded in count and in
// time) and anything over `heavyBytes` goes to the front of its band, in the order the
// band already had. Pure on purpose: the probe lives in the build, the decision is here.
export const HEAVY_BYTES = 300 * 1024;
export function heavyFirst(items, weights, heavyBytes = HEAVY_BYTES) {
  const heavy = [];
  const rest = [];
  for (const it of items) {
    const n = Number(weights instanceof Map ? weights.get(it.id) : (weights || {})[it.id]);
    if (Number.isFinite(n) && n > heavyBytes) heavy.push({ it, n });
    else rest.push(it);
  }
  heavy.sort((a, b) => b.n - a.n);
  return heavy.map((h) => h.it).concat(rest);
}
