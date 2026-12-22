// One pass that gives every offer the three fields the product-comparison page needs:
// a pack size, a unit price, and a brand. It runs on the merged catalogue inside the
// pipeline, so a new chain gets the same treatment the week it is added and nobody has
// to correct today's data by hand.
//
// Nothing is invented. A size comes only from a number and a unit the catalogue wrote
// (the unit field first, then the title). A unit price comes only from price / size. A
// brand comes only from a name the catalogue itself records as a brand somewhere. When
// none of those exist the field stays empty and the site prints "unknown".
import { readSize, unitPrice, brandFromTitle } from './packsize.mjs';

const fold = (v) => String(v == null ? '' : v)
  .replace(/[’‘`´]/g, "'")
  .replace(/[İıŞşĞğÇçÖöÜü]/g, (c) => ({ 'İ': 'i', 'ı': 'i', 'Ş': 's', 'ş': 's', 'Ğ': 'g', 'ğ': 'g', 'Ç': 'c', 'ç': 'c', 'Ö': 'o', 'ö': 'o', 'Ü': 'u', 'ü': 'u' }[c]))
  .toLowerCase()
  .replace(/[^a-z0-9 ]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

/** Brand names the catalogue already uses, so a title can only be read as one of them. */
export function brandVocabulary(offers, reviewed = []) {
  const v = new Set();
  for (const b of reviewed) { const k = fold(b); if (k) v.add(k); }
  for (const o of offers) { const k = fold(o.brand); if (k) v.add(k); }
  return v;
}

/**
 * Fill size, unit price and brand in place and return the same array.
 * Existing values are never overwritten: a chain that states a unit keeps it.
 */
export function enrichOffers(offers, { reviewedBrands = [] } = {}) {
  const vocab = brandVocabulary(offers, reviewedBrands);
  let sized = 0, priced = 0, branded = 0;
  for (const o of offers) {
    const size = readSize(o.title, o.unit);
    if (size) {
      o.size = { qty: size.qty, unit: size.base };
      if (!o.unit) { o.unit = size.qty + ' ' + (size.base === 'adet' ? 'Adet' : size.base); sized++; }
      if (!o.unit_price) {
        const up = unitPrice(o.price, size);
        if (up) { o.unit_price = up; priced++; }
      }
    }
    if (!o.brand) {
      const b = brandFromTitle(o.title, vocab);
      if (b) { o.brand = b; branded++; }
    }
  }
  return Object.assign(offers, { enrichStats: { sized, priced, branded } });
}
