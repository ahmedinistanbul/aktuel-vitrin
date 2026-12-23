// One pass that gives every offer what the product-comparison page needs: a pack size,
// a unit price and a brand. It runs on the merged catalogue inside the pipeline, so a
// new chain gets the same treatment the week it is added.
//
// The rule that matters: NOTHING EXISTING IS OVERWRITTEN. A size the chain or the
// pipeline already wrote keeps its exact shape (pipeline/size.mjs and pipeline/match.mjs
// read {grams, litres, pieces}, and build.mjs drops any size without them), so this pass
// only fills a field that is missing and never replaces one that is there.
// Nothing is invented either: missing stays missing and the site prints "unknown".
import { readSize, unitPrice, sizeText, brandFromTitle } from './packsize.mjs';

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

const hasSize = (o) => {
  const s = o.size;
  if (!s || typeof s !== 'object') return false;
  return s.grams > 0 || s.litres > 0 || s.pieces > 0 || s.qty > 0;
};

/**
 * Fill size, unit price and brand in place and return the same array.
 * A field that already holds a value is left exactly as it is.
 */
export function enrichOffers(offers, { reviewedBrands = [] } = {}) {
  const vocab = brandVocabulary(offers, reviewedBrands);
  let sized = 0, priced = 0, branded = 0, kept = 0;
  for (const o of offers) {
    const size = readSize(o.title, o.unit);
    if (size) {
      if (hasSize(o)) {
        kept++;
      } else {
        // The pipeline's own shape, so build.mjs and match.mjs can read it.
        o.size = { grams: size.grams || null, litres: size.litres || null, pieces: size.pieces || null };
        sized++;
      }
      if (!o.unit) o.unit = sizeText(size);
      if (!o.unit_price) {
        const up = unitPrice(o.price, size);
        if (up) { o.unit_price = up; priced++; }
      }
    }
    // What the page prints as the size. When the title states a size, that is the size
    // the shopper reads on the card ("400 gr"), even if the chain's own unit field says
    // "1 Adet": 1509 rows disagree this way and the title is the one the shopper sees.
    // `unit` is left exactly as the chain wrote it.
    const fromTitle = readSize(o.title, '');
    // A bare weight unit ("kg" with no number) is how the chains mark goods sold by
    // weight: "Patates Taze Kg" at 62.45 is 62.45 for a kilo, so the size is known
    // (1 kg) and the unit price is the price itself. 45 rows, all loose produce/meat.
    const bare = String(o.unit || '').trim().toLowerCase();
    const bareSize = !fromTitle && /^(kg|kilo)$/.test(bare) ? '1 kg'
      : !fromTitle && /^(lt|l|litre)$/.test(bare) ? '1 L' : '';
    o.size_text = fromTitle ? sizeText(fromTitle) : (bareSize || o.unit || '');
    if (bareSize && !o.unit_price) {
      o.unit_price = { value: Math.round(o.price * 100) / 100, unit: bareSize === '1 kg' ? 'kg' : 'L' };
      priced++;
    }
    if (!o.brand) {
      const b = brandFromTitle(o.title, vocab);
      if (b) { o.brand = b; branded++; }
    }
  }
  return Object.assign(offers, { enrichStats: { sized, priced, branded, kept } });
}
