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
// A dot between thousands reads as a decimal point to an Arabic reader: the home page
// said "9.419 عرض" and a store tile "2.285". Counts follow the page's own language -
// Turkish keeps the dot, Arabic and English use a comma, Russian a space - and the
// digits stay Latin so a price and a count still look like one system.
const CNF_BY_LANG = {
  ar: new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 0, numberingSystem: 'latn', useGrouping: true }),
  en: new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0, numberingSystem: 'latn' }),
  tr: CNF,
  ru: new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0, numberingSystem: 'latn' }),
};
let CN_LANG = 'tr';
export function setCountLang(lang) { if (CNF_BY_LANG[lang]) CN_LANG = lang; }

export function countTR(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  try { return (CNF_BY_LANG[CN_LANG] || CNF).format(v); } catch { return String(Math.round(v)); }
}
