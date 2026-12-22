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
// One number system on the whole site, and it is the one the prices already use:
// 1.138,48 ₺ means dot for thousands and comma for decimals, in every language. A count
// written 2,309 beside a price written 1.138,48 uses the comma for two different jobs on
// one page, and a reader cannot tell 9,493 from nine point four. So counts follow the
// prices, not the page's locale: 9.493 everywhere. (The per-language attempt on 22
// December put a comma on the Arabic home page and a dot on the chat page, the same
// number in two shapes on one site.)
const CNF_BY_LANG = { ar: CNF, en: CNF, tr: CNF, ru: CNF };
let CN_LANG = 'tr';
export function setCountLang(lang) { if (CNF_BY_LANG[lang]) CN_LANG = lang; }

export function countTR(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  try { return (CNF_BY_LANG[CN_LANG] || CNF).format(v); } catch { return String(Math.round(v)); }
}
