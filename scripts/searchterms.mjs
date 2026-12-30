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

// The words the catalogue index must not carry. Units, suffix fragments and the two
// conjunctions are not searches: nobody looks for "ml". They are the same words the term
// list drops, so they live here once rather than twice.
export const INDEX_STOP = STOP;

// Which words of an offer become index keys. The old rule was "three letters or more",
// which silently dropped every two-letter word - including su, et, un, ay, el, ev: water,
// meat, flour, oil, hand, house. On a grocery site "su" carries 290 offers and had no key
// at all, so the word a shopper is most likely to type was the one word the index could
// not answer. Two letters is now allowed, minus the units and fragments above and minus
// bare numbers, which are the other thing the old floor was really filtering.
export const MIN_KEY_LEN = 2;
// A number is a search when it names a model (5060, 1000) and noise when it is a pack size
// (50, 34), so the rule keeps the old floor for digits and the new one for letters.
export const indexWords = (folded) => String(folded || '').split(' ')
  .filter((w) => w.length >= MIN_KEY_LEN && !INDEX_STOP.has(w) && !(w.length < 3 && /^\d+$/.test(w)));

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
// catalogue's most useful word is "süt", and a four-letter floor threw it away.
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
