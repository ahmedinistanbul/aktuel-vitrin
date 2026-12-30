// Which description an offer page is allowed to show.
//
// The catalogue carries a `desc` object on 8,227 offers, and it is merchant feed copy with
// literal translations - the English field of "Kuşbaşı et kilo başına" reads "Kuşbaşı meat
// per kilogram", Turkish words in an English frame. Putting that on the page would put
// Turkish words on English pages, which is worse than the template sentence that is there
// now. So `desc` is never rendered, and this function does not read it.
//
// Only `descgen` reaches a reader: text written from the listing's own fields and passed
// through the gate in scripts/descgen.mjs. No gated description means the page keeps
// today's sentence, which is what every offer page shows now.
export const OFFER_DESC_LANGS = ['ar', 'en', 'tr'];

export function offerDescOf(o, lang) {
  const g = o && o.descgen;
  if (!g || typeof g !== 'object' || Array.isArray(g)) return '';
  if (!OFFER_DESC_LANGS.includes(lang)) return '';
  const v = typeof g[lang] === 'string' ? g[lang] : '';
  return v.trim();
}
