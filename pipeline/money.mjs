// One price format for the whole product.
//
// The site prints Turkish lira with two decimals everywhere (7,50 / 500,00), so the
// worker must print the same: it used to answer "the dearest is 500 ₺" from a bare
// String(number), which is a different format from every card and offer page.
// Two decimals always, Turkish separators, Latin digits.
const NF = new Intl.NumberFormat('tr-TR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  numberingSystem: 'latn',
});

export function moneyTR(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  try { return NF.format(n) + ' ₺'; } catch { return n.toFixed(2).replace('.', ',') + ' ₺'; }
}

// The same number without the currency, for markup that draws ₺ in its own span.
export function moneyTRNum(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  try { return NF.format(n); } catch { return n.toFixed(2).replace('.', ','); }
}

// Counters read as "9.466" in the same Turkish style the prices use, so a card that
// says "1.660,00 ₺/kg" next to "9466 عرض" stops looking like two different systems.
// Whole numbers only: a count is never fractional.
const CNF = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0, numberingSystem: 'latn' });

export function countTR(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  try { return CNF.format(v); } catch { return String(Math.round(v)); }
}
