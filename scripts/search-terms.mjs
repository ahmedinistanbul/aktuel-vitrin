// The words worth a page of their own.
//
// A static site cannot render /search?q=anything on the server, so the queries that
// deserve to be indexed are decided here, from the catalogue itself: the words the
// chains actually print in their titles, counted. A word that appears on a handful
// of offers is not a search page, it is a coincidence.
//
// Titles are Turkish, so a term derived from them is Turkish; only the hand-written
// staples carry an Arabic and an English word, because those are translations, not
// something the catalogue can tell us.

const STOP = new Set([
  've', 'ile', 'veya', 'için', 'icin', 'adet', 'paket', 'tane', 'li', 'lu', 'lü', 'lı',
  'gr', 'gram', 'kg', 'kilo', 'lt', 'litre', 'ml', 'cl', 'x', 'siz', 'suz', 'süz', 'sız',
  'the', 'and', 'with', 'for', 'of',
]);

export const termSlug = (term) => String(term || '').toLowerCase()
  .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
  .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const words = (s) => String(s || '').toLowerCase()
  .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
  .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c')
  .split(/[^a-z0-9]+/).filter(Boolean);

// A term needs a real page behind it: at least `minOffers` offers carry the word, and
// the word has to be long enough to mean something. Three letters, not four: the
// catalogue's most useful word is "süt", and a four-letter floor threw it away. The count is per offer, not per
// mention, so one long title cannot carry a word into the list on its own.
export function topTerms(offers, opts = {}) {
  const limit = opts.limit || 40;
  const minOffers = opts.minOffers || 12;
  const minLen = opts.minLen || 3;
  const skip = new Set([...(opts.stop || []), ...STOP]);
  const counts = new Map();
  for (const o of offers) {
    const seen = new Set();
    for (const w of words(o.title)) {
      if (w.length < minLen || skip.has(w) || /^\d+$/.test(w) || seen.has(w)) continue;
      seen.add(w);
      counts.set(w, (counts.get(w) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([, n]) => n >= minOffers)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, limit)
    .map(([term, count]) => ({ term, count }));
}
