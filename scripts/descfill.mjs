// Fill the description slot for offers that have none, and only those.
//
// The catalogue carries merchant feed copy in `desc` on 8,227 offers. That copy is not ours
// and its ar/en fields are literal translations, so the rule has two halves: never overwrite
// a `desc` that exists, and never render one either. What gets filled is `descgen`, which
// only ever holds text that came out of scripts/descgen.mjs and passed its gate.
//
// The filled field is built in memory during the build rather than committed: 29,518 offers
// times three languages would add about 18MB to a data file that is already the largest one
// in the repo, and a generated sentence should follow the generator, not a commit.
import { describe } from './descgen.mjs';

export const FILL_LANGS = ['ar', 'en', 'tr'];

export function fillDescriptions(offers, { catNamesFor, storeNameFor } = {}) {
  const counts = { filled: { ar: 0, en: 0, tr: 0 }, left: { ar: 0, en: 0, tr: 0 }, none: { ar: 0, en: 0, tr: 0 } };
  for (const o of offers) {
    if (!o || !o.id) continue;
    const ctx = {
      catNames: catNamesFor ? catNamesFor(o) : {},
      storeName: storeNameFor ? storeNameFor(o) : o.store,
    };
    for (const lang of FILL_LANGS) {
      const existing = o.desc && typeof o.desc === 'object' && typeof o.desc[lang] === 'string' ? o.desc[lang].trim() : '';
      const already = o.descgen && typeof o.descgen === 'object' && typeof o.descgen[lang] === 'string' ? o.descgen[lang].trim() : '';
      // Merchant copy, or a description an earlier pass already wrote: both are left alone,
      // so the counts mean "filled on this pass" and a second pass reports zero.
      if (existing || already) { counts.left[lang]++; continue; }
      const r = describe(o, ctx, lang);
      if (!r.text) { counts.none[lang]++; continue; }
      if (!o.descgen || typeof o.descgen !== 'object') o.descgen = {};
      o.descgen[lang] = r.text;
      counts.filled[lang]++;
    }
  }
  return counts;
}
