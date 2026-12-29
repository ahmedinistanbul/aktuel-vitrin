// Does the title already state the size this offer carries?
//
// One definition, imported by both sides: the edge renderer (functions/_proto.js) and the
// pipeline (pipeline/size.mjs). They used to carry two copies of a much narrower rule that
// only caught the network/storage echo ("5 g" for a 5G phone), so every other duplicate got
// through: on 29 Dec 2026, 8,060 of 18,518 rows in three shards had a title that already
// ended in the size and a unit field repeating it, and the edge page printed
// "… Fındık Kreması Kase 400 g (400 g) من Ülker …" four times per page.
//
// The rule is exact, because "close enough" is how a size gets hidden from a shopper:
//   - the number has to be the same number: 400 g never matches 4000 g or 40 g;
//   - the unit is matched after normalising it, in its own base and across bases:
//     g / gr / gram / grams, kg / kilo, ml / cl, l / lt / litre / liter, and 1,5 kg is the
//     same size as 1500 g;
//   - a decimal may be written with a comma or a dot;
//   - the match has to stand on its own: the characters either side may not be a digit, a
//     decimal separator or a letter, so "400 g" is not found inside "400 gb" or "1400 g";
//   - the network/storage echo is part of the same rule: a unit of "5 g" on a 5G phone is
//     not a weight.
// When the title states a different size ("400 g" against a unit of "1 kg"), this returns
// false on purpose: that is a contradiction, and the page shows both rather than hiding one.

const BASE = {
  g: 'g', gr: 'g', gram: 'g', grams: 'g',
  kg: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg',
  mg: 'mg',
  ml: 'ml', cl: 'cl',
  l: 'l', lt: 'l', litre: 'l', liter: 'l', litres: 'l', liters: 'l',
  adet: 'piece', piece: 'piece', pieces: 'piece',
};

const norm = (v) => String(v == null ? '' : v).toLowerCase().replace(/\u00a0/g, ' ').trim();

// "400 g", "1,5 kg", "2 lt", "330 ml", "1 L", "500 GR" -> { qty, base }
export function unitParts(unit) {
  const s = norm(unit);
  if (!s) return null;
  const m = s.match(/^(\d+(?:[.,]\d+)?)\s*([a-zçğıöşü]+)?\.?$/);
  if (!m) return null;
  const qty = parseFloat(m[1].replace(',', '.'));
  if (!Number.isFinite(qty) || qty <= 0) return null;
  const base = m[2] ? (BASE[m[2]] || null) : null;
  if (!base) return null;
  return { qty, base };
}

const inGrams = (p) => (p.base === 'kg' ? p.qty * 1000 : p.base === 'g' ? p.qty : null);
const inMillis = (p) => (p.base === 'l' ? p.qty * 1000 : p.base === 'ml' ? p.qty : null);

// A unit field whose number is the network generation or the storage size the title
// already carries: "5 g" on a 5G phone, "8 g" on an 8GB card.
export function echoesTitle(grams, title) {
  if (grams == null) return false;
  const t = norm(title);
  const net = t.match(/\b([345])g\b/);
  if (net && Number(net[1]) === Number(grams)) return true;
  const stor = t.match(/\b(\d+)\s?(gb|tb)\b/);
  if (stor && Number(stor[1]) === Number(grams)) return true;
  return false;
}

const escape = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function numberForms(qty) {
  const out = new Set();
  const plain = String(qty);
  out.add(plain);
  if (plain.includes('.')) out.add(plain.replace('.', ','));
  if (Number.isInteger(qty)) out.add(String(qty));
  return [...out];
}

function statesToken(title, qty, base) {
  const t = ' ' + norm(title) + ' ';
  for (const n of numberForms(qty)) {
    for (const [alias, b] of Object.entries(BASE)) {
      if (b !== base) continue;
      const re = new RegExp(`(?<![0-9a-z.,])${escape(n)}\\s*${escape(alias)}(?![0-9a-z])`, 'i');
      if (re.test(t)) return true;
    }
  }
  return false;
}

// True when the title already states this unit's size, so printing it again adds nothing.
export function statesSize(unit, title) {
  const p = unitParts(unit);
  if (!p) return false;
  if (statesToken(title, p.qty, p.base)) return true;
  // The same size in another base, both ways: 1,5 kg is 1500 g, and 1000 g is 1 kg.
  const g = inGrams(p);
  if (g != null) {
    if (g !== p.qty && statesToken(title, g, 'g')) return true;
    if (g % 1000 === 0 && g / 1000 !== p.qty && statesToken(title, g / 1000, 'kg')) return true;
  }
  const ml = inMillis(p);
  if (ml != null) {
    if (ml !== p.qty && statesToken(title, ml, 'ml')) return true;
    if (ml % 1000 === 0 && ml / 1000 !== p.qty && statesToken(title, ml / 1000, 'l')) return true;
  }
  if (p.base === 'g' && echoesTitle(p.qty, title)) return true;
  return false;
}
