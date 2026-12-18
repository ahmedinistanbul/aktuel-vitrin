// Row rules for a catalogue offer: the small corrections that make a row readable,
// in one place so the parser and the build cannot disagree about what a row says.
//
// Nothing here deletes a row. Two rows that share a title, a price and a pack size
// are still two rows: they are two brands on the same shelf, and the card shows the
// brand so a shopper can tell them apart. The site used to collapse them, which
// quietly deleted Altınkılıç beside Yelken, Kelloggs beside Nesquik, Kızılay beside
// Sırma and Sarıkız - products a shopper chooses between.

const SIZE_RE = /^\s*\d+([.,]\d+)?\s*(g|gr|kg|ml|l|lt|cl|adet|ad|li|lu|x|\u00d7)\b/i;

// Some catalogue rows put the weight in the brand slot, and a few swap the two
// fields outright (BİM's sandwich row came through as brand "130 g", unit
// "Tommis"). A brand is never a size, so move it to the unit and keep the real
// brand, in the row itself rather than only at render time.
export function fixBrandUnit(o) {
  const b = String(o.brand || '').trim();
  const u = String(o.unit || '').trim();
  if (!b || !SIZE_RE.test(b)) return o;
  if (u && !SIZE_RE.test(u)) { o.brand = u; o.unit = b; }
  else { o.brand = ''; o.unit = u || b; }
  return o;
}

// The chain's own percentage can disagree with its own two prices: BİM listed 39 ₺
// down from 49 ₺ and printed 18%, which is 20%. One rule, applied wherever a row is
// rendered, so the badge and the two numbers beside it cannot contradict each other.
export function fixDiscount(o) {
  const p = Number(o.price);
  const was = Number(o.old_price);
  if (!(p > 0) || !(was > p)) return o;
  o.discount_pct = Math.round((1 - p / was) * 100);
  return o;
}

// A brand is one spelling per maker. The snapshot carries "Dr.Oetker" and
// "Dr. Oetker"; a card that names the same maker two ways reads as two makers.
export const brandKey = (s) => String(s || '')
  .toLocaleLowerCase('tr')
  .replace(/[^a-z0-9\u00e7\u011f\u0131\u00f6\u015f\u00fc]+/g, '');

// A brand is often only in the title ("Banvit Piliç Kokteyl Sosis 1 kg"). Şok's
// cards carry no brand node at all, so the title is the only place it can come
// from. Only a brand this snapshot already knows is taken, only from the front of
// the title, and never a size: a wrong brand is worse than a blank one.
export function brandFromTitle(o, keys) {
  if (String(o.brand || '').trim()) return o;
  const words = String(o.title || '').split(/\s+/).filter(Boolean);
  for (const n of [3, 2, 1]) {
    if (words.length < n) continue;
    const cand = words.slice(0, n).join(' ');
    const k = brandKey(cand);
    const hit = k.length >= 3 ? keys.get(k) : null;
    if (hit) { o.brand = hit; return o; }
  }
  return o;
}
