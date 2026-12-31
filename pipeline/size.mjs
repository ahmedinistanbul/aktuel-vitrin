// Sizes and per-unit prices. The catalogues write the size in the title, in the
// unit field, or both, and the shopper's real question is the price per kilo or
// per litre. Everything here is arithmetic on strings the chain published - no
// size is ever guessed: when nothing parses, the answer is "size not stated".
const NUM = (s) => {
  const m = String(s || '').match(/(\d+(?:[.,]\d+)?)/);
  if (!m) return null;
  const v = parseFloat(m[1].replace(',', '.'));
  return Number.isFinite(v) && v > 0 ? v : null;
};

// Turkish writes a thousands separator with a dot, and a size written that way in a
// small unit is not a decimal: "2.520 ml" is 2,520 ml, "1.080 Ml" is 1,080 ml. Read as
// a decimal they became 2.52 ml and 1.08 ml, and the per-unit price came out 800x too
// high - measured 31 Dec 2026 on five rows (2 carrefoursa softeners at 158,316 TL per
// litre, 3 migros detergents at 0.001 L). The same dot in a LARGE unit stays decimal:
// "1.485 L" is one and a half litres, not 1,485 of them, so this reading is only ever
// applied to ml, cl, g and gr.
const NUM_SMALL = (s) => {
  const m = String(s || '').match(/(\d+(?:[.,]\d+)?)/);
  if (!m) return null;
  const raw = m[1].replace(',', '.');
  // A dot followed by exactly three digits after a one-to-three digit integer is a
  // thousands group. "0.500" keeps its decimal reading: a zero integer part is never a
  // thousands group.
  const v = /^[1-9]\d{0,2}\.\d{3}$/.test(raw) ? Number(raw.replace('.', '')) : parseFloat(raw);
  return Number.isFinite(v) && v > 0 ? v : null;
};

// "500 g", "1,5 kg", "2 lt", "330 ml", "1 L", "6 x 200 ml", "12'li", "36'lı"
// A chain's own unit field can echo a token from the title instead of stating a
// weight: vatan and teknosa write "5 g" for a 5G phone, and one vatan card writes
// "8 g" for an 8GB graphics card. Measured on the live catalog, 28 Dec 2026: 166
// rows carried a per-100g price built from that echo - a 41,999 TL phone at
// 839,980 TL per 100g, a 114,999 TL phone at 2,299,980. The unit field is still
// preferred when it states a real weight; it is ignored when its number is the
// network generation or the storage size the title already carries.
// The definition lives in functions/_shared/sizeecho.mjs and is imported by the edge
// renderer too, so the two cannot drift: this file re-exports it rather than keeping a
// second copy that looks the same today and stops matching in a month.
export { echoesTitle, statesSize, unitParts } from '../functions/_shared/sizeecho.mjs';
import { echoesTitle } from '../functions/_shared/sizeecho.mjs';

export function parseSize(title, unit) {
  // The merchant's own unit field wins over a guess from the title: it is the
  // field the chain fills in, and a title can carry two numbers ("36 g 36'lı").
  const fromUnit = parseText(unit);
  if ((fromUnit.grams || fromUnit.litres) && !echoesTitle(fromUnit.grams, title)) {
    const fromTitle = parseText(title);
    // ...unless the unit field is an order of magnitude smaller than the title says.
    // A field that turns a 2.52 L softener into "3 ml" is not a field to trust, and the
    // title is the thing the shopper can read. Measured 31 Dec 2026: two carrefoursa
    // rows carried "3 ml" for "2.520 ml", and the per-100ml price came out 158,316 TL.
    const unitL = fromUnit.litres || (fromUnit.grams ? fromUnit.grams / 1000 : null);
    const titleL = fromTitle.litres || (fromTitle.grams ? fromTitle.grams / 1000 : null);
    // Never on a multipack: "12 x 500 ml" states the size of one bottle, and the
    // total the pack rule computes is not the number to compare against it.
    // Only for the defect this guards: a dot-thousands size in the title ("2.520 ml",
    // "1.080 Ml"). A bare "3L" in a product name is not a volume and must not win.
    const thousandsSize = /\d{1,3}\.\d{3}\s*(?:ml|cl|gr|g)(?![a-zçğıöşü0-9])/i.test(String(title || ''));
    if (thousandsSize && unitL && unitL < 0.05 && titleL && titleL >= 0.1 && !fromTitle.pieces) {
      return { grams: fromTitle.grams, litres: fromTitle.litres, pieces: fromUnit.pieces || fromTitle.pieces };
    }
    return { grams: fromUnit.grams, litres: fromUnit.litres, pieces: fromUnit.pieces || fromTitle.pieces };
  }
  return parseText(title);
}

function parseText(raw) {
  const text = String(raw || '').toLowerCase().replace(/\u00a0/g, ' ');
  let grams = null;
  let litres = null;
  let pieces = null;

  // A multi-pack, written either way round: "6 x 200 ml" and "330 ml x 24".
  // Turkish suffixes follow the number with an apostrophe ("36'lı"), and \b does
  // not work after ş/ı/ğ, so the boundaries are explicit lookaheads.
  const END = '(?![a-zçğıöşü0-9])';
  const unitOf = (u) => ({ kg: ['g', 1000], gr: ['g', 1], g: ['g', 1], lt: ['l', 1000], l: ['l', 1000], ml: ['l', 1], cl: ['l', 10] }[u]);
  const packA = text.match(new RegExp('(\\d{1,3})\\s*[x×]\\s*(\\d+(?:[.,]\\d+)?)\\s*(kg|gr|g|lt|l|ml|cl)' + END));
  const packB = text.match(new RegExp('(\\d+(?:[.,]\\d+)?)\\s*(kg|gr|g|lt|l|ml|cl)\\s*[x×]\\s*(\\d{1,3})' + END));
  const pack = packA ? { n: NUM(packA[1]), each: NUM(packA[2]), u: packA[3] } : packB ? { n: NUM(packB[3]), each: NUM(packB[1]), u: packB[2] } : null;
  if (pack && pack.n && pack.each) {
    const [kind, scale] = unitOf(pack.u) || ['g', 1];
    const total = pack.n * pack.each * scale;
    if (kind === 'g') grams = total; else litres = total / 1000;
    pieces = pack.n;
  }

  if (grams == null && litres == null) {
    // The same echo in the title: "5G" is a network generation, not five grams,
    // and "256GB" is storage, not 256 grams. Those tokens are removed before the
    // weight rule reads the title, so a real weight in the same title still parses.
    // "8/256G" is the RAM/storage form, and a card model carries a suffix like
    // "RTX 3050 8G OC" that is not a weight either; both are removed only when the
    // title also states a storage capacity, so a genuine "500 g" is never touched.
    const hasStorage = /\b\d+\s?(gb|tb)\b/.test(text);
    const forWeight = text
      .replace(/\b[345]g\b/g, ' ')
      .replace(/\b\d+\s?(gb|tb)\b/g, ' ')
      .replace(/\d+\s?\/\s?\d+\s?g\b/g, ' ')
      .replace(hasStorage ? /\b\d{1,3}g\b/g : /$^/, ' ');
    const w = forWeight.match(/(\d+(?:[.,]\d+)?)\s*(kg|kilo|gr|g)\b/);
    if (w) {
      const big = w[2] === 'kg' || w[2] === 'kilo';
      grams = (big ? NUM(w[1]) : NUM_SMALL(w[1])) * (big ? 1000 : 1);
    }
    const v = text.match(/(\d+(?:[.,]\d+)?)\s*(lt|l|litre|cl|ml)\b/);
    if (v) {
      const u = v[2];
      const small = u === 'ml' || u === 'cl';
      const n = small ? NUM_SMALL(v[1]) : NUM(v[1]);
      litres = u === 'ml' ? n / 1000 : u === 'cl' ? n / 100 : n;
    }
  }

  // A multipack of pieces: "3x20'li" is 60 pieces, not 20. The weight rule above only
  // covers "6 x 200 ml", so "3x20'li" fell through to the single-count rule and the
  // parser read the 20. Measured 28 Dec on cagri: 16 rows whose per-piece price
  // disagreed with the feed only because the pack was counted as one of its parts.
  const packPieces = text.match(new RegExp('(\\d{1,3})\\s*[x×]\\s*(\\d{1,3})\\s*(?:\'|’)?\\s*(?:li|lı|lu|lü|adetli|adet)(?![a-zçğıöşü0-9])'));
  if (packPieces) {
    const n = NUM(packPieces[1]);
    const each = NUM(packPieces[2]);
    if (n && each) pieces = n * each;
  }

  // A count of pieces: "12'li", "6 lı", "10 adet", "32 parça". A "parça" count never
  // multiplies a weight the way "36 g 36'lı" does: the rules below fire only on the
  // li/lı/adet form, so a set sold as "24 parça" gains a per-piece price and keeps its size.
  const p = text.match(/(\d{1,3})\s*(?:'|’)?\s*(?:li|lı|lu|lü|adetli|adet|parça|parca)(?![a-zçğıöşü0-9])/);
  if (p) pieces = pieces || NUM(p[1]);

  // "36 g 36'lı" is 36 pieces of 36 g, not one 36 g bar: when a piece count follows
  // the weight, the pack total is the product of the two.
  if (pieces && pieces > 1 && grams && grams * pieces <= 50000) {
    const order = text.search(/\d+\s*(?:kg|gr|g)(?![a-zçğıöşü0-9])/);
    const porder = text.search(/\d+\s*(?:'|’)?\s*(?:li|lı|lu|lü|adet)(?![a-zçğıöşü0-9])/);
    if (order >= 0 && porder > order) grams = grams * pieces;
  }
  if (pieces && pieces > 1 && litres && litres * pieces <= 50) {
    const order = text.search(/\d+(?:[.,]\d+)?\s*(?:lt|l|ml|cl)(?![a-zçğıöşü0-9])/);
    const porder = text.search(/\d+\s*(?:'|’)?\s*(?:li|lı|lu|lü|adet)(?![a-zçğıöşü0-9])/);
    if (order >= 0 && porder > order) litres = litres * pieces;
  }

  return { grams, litres, pieces };
}

// Price per kilo or per litre, only when the size is known.
// The per-unit price, written the way a shopper compares: a kilo or a litre for a
// pack that size and up, per 100 g or 100 ml for anything smaller. Nobody weighs a
// 30 ml cream by the litre, and 1166.67 ₺/L on a hand cream reads as broken
// arithmetic even when the division is right.
export function unitPrice(price, size) {
  if (!Number.isFinite(price) || !size) return null;
  if (size.grams && size.grams > 0) {
    return size.grams >= 1000
      ? { value: price / (size.grams / 1000), unit: 'kg' }
      : { value: price / (size.grams / 100), unit: '100g' };
  }
  if (size.litres && size.litres > 0) {
    return size.litres >= 1
      ? { value: price / size.litres, unit: 'L' }
      : { value: price / (size.litres * 10), unit: '100ml' };
  }
  return null;
}
