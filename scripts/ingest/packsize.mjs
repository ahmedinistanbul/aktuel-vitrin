// Pack size, brand and unit price read out of a catalogue title.
//
// The chain catalogues write the pack size in a dozen ways ("500 G", "1 kg",
// "20'li", "6x200 ml", "1=5 Rulo", "kg."), and three of them leave the field empty.
// Nothing here guesses: a rule that does not find a real number and unit returns null,
// and a missing size stays missing so the site can print "unknown".
//
// Turkish letters are folded to ASCII on both sides so a title typed without them
// ("Sise 1 Lt") matches the same rules as "Şişe 1 Lt".

const FOLD = { 'İ': 'I', 'ı': 'i', 'Ş': 'S', 'ş': 's', 'Ğ': 'G', 'ğ': 'g', 'Ç': 'C', 'ç': 'c', 'Ö': 'O', 'ö': 'o', 'Ü': 'U', 'ü': 'u' };
const fold = (v) => String(v == null ? '' : v).replace(/[’‘`´]/g, "'").replace(/[İıŞşĞğÇçÖöÜü]/g, (c) => FOLD[c]).toLowerCase();

// "6x200 ml", "3*1,5 lt", "4 x 100 g" -> one pack holding that many base units.
const RE_MULTI = /\b(\d{1,2})\s*[x*]\s*(\d{1,4}(?:[.,]\d+)?)\s*(kg|gr|g|lt|l|ml|cl|cc|adet|ped)\b/;
// "500 G", "1,5 LT", "200ml", "10 Adet"
const RE_SINGLE = /\b(\d{1,4}(?:[.,]\d+)?)\s*(kg|kilo|gr|g|gram|lt|l|litre|ml|cl|cc|adet)\b/;
// "20'li", "6'Lİ", "10 lu" -> a pack of that many pieces
const RE_PIECES = /\b(\d{1,3})\s*'?\s*(li|lı|lu|lü)\b/;
// "1=5 Rulo", "1=3'lü" -> one pack sold as that many units
const RE_EQUALS = /\b1\s*=\s*(\d{1,2})\b/;
// a bare "kg." at the end of the title: the price is per kilo, so the size is one kilo
const RE_BARE_KG = /\bkg\.?\s*$/;

const TO_BASE = { g: 'g', gr: 'g', gram: 'g', kg: 'kg', kilo: 'kg', ml: 'ml', cl: 'ml', cc: 'ml', lt: 'l', l: 'l', litre: 'l', adet: 'adet', ped: 'adet' };

/** Base-unit quantity: grams for weight, millilitres for volume, pieces for counts. */
export function toBase(qty, unit) {
  const u = TO_BASE[unit] || unit;
  if (u === 'kg') return { qty: qty * 1000, unit: 'g' };
  if (u === 'l') return { qty: qty * 1000, unit: 'ml' };
  return { qty, unit: u };
}

/**
 * Read a pack size from the unit field first, then the title.
 * Returns { qty, unit, base, text } with base in g / ml / adet, or null when the
 * catalogue never states a size. `text` is the substring that was read, kept so a
 * page can show where the number came from.
 */
export function readSize(title, unitField) {
  const fromField = parseOne(fold(unitField));
  if (fromField) return fromField;
  return parseOne(fold(title));
}

function parseOne(t) {
  if (!t) return null;
  let m = RE_MULTI.exec(t);
  if (m) {
    const qty = Number(m[1]) * Number(String(m[2]).replace(',', '.'));
    const base = toBase(qty, m[3]);
    return { qty: base.qty, unit: base.unit, base: base.unit, text: m[0].trim() };
  }
  m = RE_SINGLE.exec(t);
  if (m) {
    const base = toBase(Number(String(m[1]).replace(',', '.')), m[2]);
    return { qty: base.qty, unit: base.unit, base: base.unit, text: m[0].trim() };
  }
  m = RE_PIECES.exec(t);
  if (m) return { qty: Number(m[1]), unit: 'adet', base: 'adet', text: m[0].trim() };
  m = RE_EQUALS.exec(t);
  if (m) return { qty: Number(m[1]), unit: 'adet', base: 'adet', text: m[0].trim() };
  if (RE_BARE_KG.test(t)) return { qty: 1000, unit: 'g', base: 'g', text: 'kg' };
  return null;
}

/**
 * Price per kilo / litre / piece, computed from the price and the size.
 * Returns null when the size is unknown: the site shows "unknown", never an estimate.
 */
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
 * when the word order or the marketing differs, so matching on this set is what makes
 * a cross-chain group possible without loosening to "similar words".
 */
export function productTokens(title) {
  const t = fold(title)
    .replace(RE_MULTI, ' ')
    .replace(RE_SINGLE, ' ')
    .replace(RE_PIECES, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return t.split(' ')
    .filter((w) => w && !FILLER.has(w) && !/^\d+([.,]\d+)?$/.test(w) && w.length > 1)
    .sort();
}

/**
 * A brand for a title that came without one. Only a name the catalogue itself records
 * as a brand somewhere counts (the vocabulary passed in), so this can never invent one.
 */
export function brandFromTitle(title, vocabulary) {
  if (!vocabulary || !vocabulary.size) return null;
  const toks = fold(title).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ');
  for (const n of [3, 2, 1]) {
    if (toks.length >= n) {
      const cand = toks.slice(0, n).join(' ');
      if (vocabulary.has(cand)) return cand;
    }
  }
  return null;
}
