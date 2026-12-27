// Unit price and the same-product match, kept out of build.mjs so both can be
// tested without building the site.
//
// Two jobs:
//   1. turn the pack a chain published into one comparable number: lira per kilo,
//      lira per litre. Pack sizes arrive in grams and litres, so a 100 g jar and a
//      1 kg bag land on the same scale. No size, no number.
//   2. decide when two chains are selling the same product, so their prices can be
//      put side by side. A title alone is not enough ("Süt 1 L" is a dozen
//      products) and a size alone is nothing, so the product words and the size
//      must agree exactly. No size on either side means no comparison.

// A pack with no size gets no unit price: a number worked out from a guessed pack
// is worse than no number, because it reads as fact and it is not.
export function perUnitOf(o) {
  const s = (o && o.size) || {};
  const p = Number(o && o.price);
  if (!(p > 0)) return null;
  const g = Number(s.grams), l = Number(s.litres);
  if (g > 0) return { value: (p * 1000) / g, unit: 'kg' };
  if (l > 0) return { value: p / l, unit: 'L' };
  return null;
}

const CROSS_STOP = new Set(['li', 'lu', 'adet', 'x', 'paket', 'tane', 'kg', 'gr', 'g', 'lt', 'l', 'ml', 'cl']);

const crossNorm = (v) => String(v || '').toLowerCase()
  .replace(/[\u0131\u0130]/g, 'i').replace(/[\u2019']/g, ' ')
  .replace(/[^a-z0-9\u011f\u00fc\u015f\u0131\u00f6\u00e7 ]/g, ' ')
  .replace(/\s+/g, ' ').trim();

// "1 kg", "1000 G", "20'li", "6x1 L": the pack as it is written in the title. The
// size itself comes from the parsed size, so the title only has to stop saying it.
const CROSS_SIZE_RE = /\b\d+(?:[.,]\d+)?\s*(?:kg|gr|g|lt|l|ml|cl|adet|li|lu)\b/g;

export function crossKey(o) {
  const z = (o && o.size) || {};
  const g = Number(z.grams), l = Number(z.litres), pc = Number(z.pieces);
  const sizeKey = g > 0 ? 'g' + g : l > 0 ? 'l' + l : pc > 0 ? 'p' + pc : '';
  if (!sizeKey) return '';
  const brand = crossNorm(o.brand).replace(/ /g, '');
  const core = crossNorm(o.title).replace(CROSS_SIZE_RE, ' ').split(' ')
    .filter((w) => w && !CROSS_STOP.has(w)).join(' ');
  if (core.replace(/ /g, '').length < 4) return '';
  return brand + '|' + core + '|' + sizeKey;
}

// The same product line, without the pack size: brand plus the title with the size words
// stripped. crossKey() answers "is this the same pack"; this answers "is this the same
// thing in another pack", which is what a cheaper alternative in the same store is. The
// normalisation is shared with crossKey so the two cannot drift apart.
export function sameLineKey(o) {
  const brand = crossNorm(o && o.brand).replace(/ /g, '');
  const core = crossNorm(o && o.title).replace(CROSS_SIZE_RE, ' ').split(' ')
    .filter((w) => w && !CROSS_STOP.has(w)).join(' ');
  if (core.replace(/ /g, '').length < 4) return '';
  return brand + '|' + core;
}

export function groupSameProduct(offers) {
  const m = new Map();
  for (const o of offers) {
    const k = crossKey(o);
    if (!k) continue;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(o);
  }
  return m;
}

// The index is built once per offer list. A card asks this question for every offer
// on the site, so rebuilding the map per card would turn one page into thousands of
// passes over the whole catalogue.
let IDX = null;
let IDX_FOR = null;
function indexOf(offers) {
  if (IDX_FOR === offers && IDX) return IDX;
  IDX = groupSameProduct(offers);
  IDX_FOR = offers;
  return IDX;
}

// Sorted by price, so the first row is the cheapest chain selling this exact pack.
// One row per chain: the same shop can list a product twice and a comparison that
// repeats a shop is not a comparison.
export function sameProductElsewhere(offers, o) {
  const k = crossKey(o);
  if (!k) return [];
  const seen = new Set([o.store]);
  return (indexOf(offers).get(k) || [])
    .filter((x) => x.id !== o.id && !seen.has(x.store) && seen.add(x.store))
    .sort((a, b) => Number(a.price) - Number(b.price));
}

// The list page compares a saved product against the same product at other chains,
// and it must use this rule, not a second copy of it. The file is served as a module
// and leaves the functions on the page.
if (typeof window !== 'undefined') {
  window.avUnit = { perUnitOf: perUnitOf, crossKey: crossKey, sameProductElsewhere: sameProductElsewhere };
}
