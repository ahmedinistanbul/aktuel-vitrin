// A product's name, cleaned once, where every row and every page can read it.
//
// Two chains ship their own defects in the name they publish. Hakmar Express lists a
// product as a run of features separated by bullets and leaves the separator dangling at
// the end ("Saklama Kabı • Pratik Kapaklı • Tazelik,"), and some feeds carry HTML entities
// inside the name ("T&#252;rk") that reach the page as literal text. The build already
// decoded entities; the trailing separator stayed, and data-health reported the row as a
// malformed name on every run.
//
// The cleaning is deliberately narrow: decode the entity, collapse runs of whitespace,
// and drop separator characters left dangling at the end. Nothing else is touched. A name
// cut off by the source ("... Profil Ayaklı B") keeps its last word, because dropping a
// letter would be inventing a name we do not have; those rows are reported, not rewritten.
const decodeEntities = (v) => String(v == null ? '' : v)
  .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(Number(d)))
  .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

export function cleanTitle(v) {
  const decoded = decodeEntities(v).replace(/\s+/g, ' ').trim();
  // A separator at the very end is the chain's list punctuation, never part of a name.
  const stripped = decoded.replace(/[\s,;|/&\-]+$/, '');
  // An empty result would lose the product; the decoded name is the safer of the two.
  return stripped || decoded;
}

export { decodeEntities };
