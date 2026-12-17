// The search acceptance list: the real staple has to be in the top three for every
// one of these, in all three languages, against the live catalogue data.
// Run: node scripts/tests/search.test.mjs
import { readFileSync } from 'node:fs';
import '../lexicon-shim.mjs';

const L = globalThis.AVLEX;
const data = JSON.parse(readFileSync(new URL('../../data/offers.json', import.meta.url)));
const offers = data.offers || [];

const STAPLES = [
  { tr: 'süt', en: 'milk', ar: 'حليب' },
  { tr: 'yumurta', en: 'eggs', ar: 'بيض' },
  { tr: 'yağ', en: 'oil', ar: 'زيت' },
  { tr: 'pirinç', en: 'rice', ar: 'أرز' },
  { tr: 'şeker', en: 'sugar', ar: 'سكر' },
  { tr: 'peynir', en: 'cheese', ar: 'جبن' },
  { tr: 'çay', en: 'tea', ar: 'شاي' },
  { tr: 'tavuk', en: 'chicken', ar: 'دجاج' },
  { tr: 'tereyağı', en: 'butter', ar: 'زبدة' },
  { tr: 'makarna', en: 'pasta', ar: 'معكرونة' },
];

const rank = (q) => offers
  .map((o) => ({ o, s: L.scoreOffer(q, o, o.category) }))
  .filter((x) => x.s > 0)
  .sort((a, b) => b.s - a.s)
  .slice(0, 3)
  .map((x) => x.o);

let pass = 0;
let fail = 0;
const fails = [];
for (const s of STAPLES) {
  for (const lang of ['tr', 'en', 'ar']) {
    const q = s[lang];
    const top = rank(q);
    // "chicken" reaches the catalogue as "piliç", so every Turkish variant the
    // dictionary gives for the word counts as the real staple.
    const variants = [s.tr].concat(L.lexiconKeywords(s.en), L.lexiconKeywords(s.ar))
      .map((w) => L.tokens(w)[0]).filter(Boolean);
    const hit = top.some((o) => L.tokens(o.title).some((t) => variants.some((v) => L.sameToken(t, v))));
    if (hit) pass++;
    else { fail++; fails.push(`${lang}:${q} -> ${top.map((o) => o.title).join(' / ') || '(nothing)'}`); }
  }
}
console.log(`${pass} passed, ${fail} failed (30 staple queries, top 3 must contain the real staple)`);
for (const f of fails) console.log('  MISS ' + f);
process.exit(fail ? 1 : 0);
