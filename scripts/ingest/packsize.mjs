// A pack size, a unit price and a brand read out of a catalogue title.
//
// The size parser itself is the pipeline's own (pipeline/size.mjs): two parsers that
// disagree would give the site two answers for the same row, so this file does not
// carry a second one. What it adds is the shape the comparison page wants (one number
// plus one base unit), the unit price arithmetic, the brand lookup and the words that
// identify a product.
//
// Nothing here guesses. A size comes only from a number and a unit the catalogue wrote.
// A unit price comes only from price / size. A brand comes only from a name the
// catalogue itself records as a brand somewhere. Missing stays missing.
import { parseSize } from '../../pipeline/size.mjs';

/**
 * Read a pack size from the unit field first, then the title.
 * Returns { grams, litres, pieces, qty, base } — qty/base is one number in one base
 * unit (g, ml or adet) for display, the rest is what pipeline/size.mjs returned.
 * Returns null when the catalogue states no size.
 */
export function readSize(title, unitField) {
  const s = parseSize(title, unitField);
  if (!s) return null;
  if (s.grams > 0) return { ...s, qty: s.grams, base: 'g' };
  if (s.litres > 0) return { ...s, qty: Math.round(s.litres * 1000), base: 'ml' };
  if (s.pieces > 0) return { ...s, qty: s.pieces, base: 'adet' };
  return null;
}

/** A short display string for the size, e.g. "500 g", "1,5 L", "20 Adet". */
export function sizeText(size) {
  if (!size) return '';
  if (size.base === 'g') return size.qty >= 1000 ? `${+(size.qty / 1000).toFixed(2)} kg` : `${size.qty} g`;
  if (size.base === 'ml') return size.qty >= 1000 ? `${+(size.qty / 1000).toFixed(2)} L` : `${size.qty} ml`;
  if (size.base === 'adet') return `${size.qty} Adet`;
  return '';
}

/** Price per kilo, per litre or per piece. Null when the size is unknown. */
export function unitPrice(price, size) {
  const p = Number(price);
  if (!size || !(p > 0) || !(size.qty > 0)) return null;
  if (size.base === 'g') return { value: round(p / size.qty * 1000), unit: 'kg' };
  if (size.base === 'ml') return { value: round(p / size.qty * 1000), unit: 'L' };
  if (size.base === 'adet') return { value: round(p / size.qty), unit: 'adet' };
  return null;
}
const round = (v) => Math.round(v * 100) / 100;

// Words that say nothing about which product it is: pack wording, marketing, units.
const FILLER = new Set(['ve', 'ile', 'li', 'lı', 'lu', 'lü', 'adet', 'paket', 'koli', 'kutu', 'gr', 'g', 'kg', 'ml', 'lt', 'l', 'cl', 'cc', 'x',
  'yeni', 'firsat', 'kampanya', 'indirim', 'ekonomik', 'avantaj', 'boy', 'buyuk', 'kucuk', 'orta', 'cesitleri', 'cesit']);

/**
 * The words that identify the product, without the size, the filler or the shade code.
 * Two chains selling the same thing in the same size usually agree on these words even
 * when the word order or the marketing differs.
 */
export function productTokens(title) {
  const t = String(title == null ? '' : title)
    .replace(/[’‘`´]/g, "'")
    .replace(/[İıŞşĞğÇçÖöÜü]/g, (c) => ({ 'İ': 'i', 'ı': 'i', 'Ş': 's', 'ş': 's', 'Ğ': 'g', 'ğ': 'g', 'Ç': 'c', 'ç': 'c', 'Ö': 'o', 'ö': 'o', 'Ü': 'u', 'ü': 'u' }[c]))
    .toLowerCase()
    .replace(/\b\d+(?:[.,]\d+)?\s*(kg|kilo|gr|g|gram|lt|l|litre|ml|cl|cc|adet|li|lı|lu|lü)\b/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return t.split(' ').filter((w) => w && !FILLER.has(w) && !/^\d+([.,]\d+)?$/.test(w) && w.length > 1).sort();
}

/** A brand for a title that came without one, from names the catalogue already uses. */
export function brandFromTitle(title, vocabulary) {
  if (!vocabulary || !vocabulary.size) return null;
  const toks = String(title == null ? '' : title)
    .replace(/[İıŞşĞğÇçÖöÜü]/g, (c) => ({ 'İ': 'i', 'ı': 'i', 'Ş': 's', 'ş': 's', 'Ğ': 'g', 'ğ': 'g', 'Ç': 'c', 'ç': 'c', 'Ö': 'o', 'ö': 'o', 'Ü': 'u', 'ü': 'u' }[c]))
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ');
  for (const n of [3, 2, 1]) {
    if (toks.length >= n) {
      const cand = toks.slice(0, n).join(' ');
      if (vocabulary.has(cand)) return cand;
    }
  }
  return null;
}
