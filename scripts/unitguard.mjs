// A per-unit price that cannot mean anything is not printed.
//
// Three conditions, in this order, and one counter. The first is the one that matters:
// nobody buys a phone or an oven by the kilo, so a per-kilo figure on an electronic is not
// an implausible number, it is a meaningless comparison. Measured on the live catalogue
// 28 Dec 2026: 488 rows in electronics, toys, clothing and stationery carry a weight or
// volume unit price at all, and every one of the 165 rows that printed 19,999,800 TL/kg on
// a 99,999 TL phone is inside that set.
//
//   1. category is electronics, toys, clothing or stationery, and the basis is weight or
//      volume -> suppress. Home-living is deliberately NOT in this list: it holds detergent
//      and cleaning products genuinely sold by weight, and the ceiling below catches the
//      absurd rows there without throwing away a real price.
//   2. weight or volume above PER_100_CAP per 100 g/ml -> suppress. Justified by the
//      distribution: median 84.95, p90 733, p99 434,475, and the highest plausible grocery
//      figure is saffron at about 15,000 per 100 g.
//   3. per-piece basis above UNIT_ABSURD times the item's price -> suppress, as a safety
//      net only. It catches nothing today: the largest ratio anywhere, once every figure is
//      normalised to one basis, is exactly 1000x (an eyeliner at 29,999 per 100 ml on a
//      299.99 price), and a phone at 99,999 for the piece is a real price that must stay.
//
// Counts on the live catalogue: rule 1 alone 488, rule 2 alone 242, their overlap 147,
// rule 3 zero, the union 583 of the 17,518 rows that carry a unit price.
export const UNIT_ABSURD = 1000;
export const PER_100_CAP = 20000;
export const NO_WEIGHT_CATS = new Set(['electronics', 'toys', 'clothing', 'stationery']);

const basisOf = (unit) => {
  const u = String(unit || '').toLowerCase();
  if (u === 'kg' || u === 'g' || u === '100g' || u === '100 g' || u === '100gr') return 'weight';
  if (u === 'l' || u === 'lt' || u === 'litre' || u === 'ml' || u === '100ml' || u === '100 ml') return 'volume';
  return 'piece';
};

const per100 = (value, unit) => {
  const u = String(unit || '').toLowerCase();
  if (u === 'kg' || u === 'l' || u === 'lt' || u === 'litre') return value / 10;
  if (u === '100g' || u === '100ml' || u === '100 g' || u === '100 ml') return value;
  if (u === 'g' || u === 'ml') return value / 100;
  return null;
};

// Which rule suppressed a row: 1 (a weight on a category nobody sells by weight), 2 (over
// the per-100g/ml cap), 3 (the 1000x safety net), 0 (nothing did). The count alone could
// not be read: on 30 Dec the deploy record said 466 suppressed and the only way to say
// what it was made of was to read this file. A number nobody can decompose gets reported
// as the wrong thing - and was: 1,000 (the multiplier) was read as a thousand rows.
export const absurdRule = (unitPrice, price, category) => {
  const v = Number(unitPrice && unitPrice.value) || 0;
  const p = Number(price) || 0;
  if (!(v > 0)) return 0;
  const basis = basisOf(unitPrice && unitPrice.unit);
  if (basis !== 'piece') {
    if (NO_WEIGHT_CATS.has(String(category || ''))) return 1;
    const w = per100(v, unitPrice && unitPrice.unit);
    return w !== null && w > PER_100_CAP ? 2 : 0;
  }
  return p > 0 && v > p * UNIT_ABSURD ? 3 : 0;
};

export const absurdUnitPrice = (unitPrice, price, category) => absurdRule(unitPrice, price, category) > 0;
