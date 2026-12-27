// A page per shelf question, built from the catalogue and rebuilt with every build.
//
// The Search Console queries that reach the site are the chain's name and product
// questions ("yunus market su fiyatları", "yunus market yumurta fiyatları"), and a
// catalogue holds the answer to the second kind on every run. One page per shelf, the
// cheapest matching products with their store and price, rebuilt from data/qa-pages.json
// and the same offers the rest of the site is built from.
//
// The matching is the part that has to be right: a shelf keyword on its own puts a
// chocolate egg at the head of "cheapest eggs" and Haribo at the head of "cheapest
// sugar". data/qa-pages.json carries must/not word lists per page, and both are matched
// against a folded title - lower-cased the Turkish way (İ -> i), then stripped of the
// Turkish diacritics - because "Çikolata" has to answer to "cikolata" and "Şeker" to
// "seker" for a list written without them to work.

// Lower-case the Turkish way, then fold the Turkish letters to ASCII. The order matters:
// toLocaleLowerCase('tr-TR') turns İ into i and I into ı, and the ı then folds to i.
export const foldTitle = (v) => String(v == null ? '' : v)
  .toLocaleLowerCase('tr-TR')
  .replace(/ı/g, 'i')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A must entry is a word or a phrase ("toz seker", "aycicek yag"), and a word has to be a
// word: matching "sut" as a substring put a Sutlu Gofret at the head of the milk page,
// which is the same defect the taxonomy had when "kola" filed 267 chocolate bars under
// drinks. An entry that carries regex syntax is used as written - the water page needs
// its own boundary group - and every other entry is folded and matched on word edges.
const REGEX_SYNTAX = /[\\^$.*+?()[\]{}|]/;

export function matchesPage(page, offer) {
  const match = (page && page.match) || {};
  const t = ' ' + foldTitle(offer && offer.title) + ' ';
  // The must list is a set of alternatives, not a checklist: a row is bread when its
  // title says ekmek OR pide OR simit OR lavas. Reading it as "all of them" matched
  // nothing at all on six of the ten pages.
  const must = (match.must || []).map((entry) => String(entry || ''));
  if (must.length) {
    const any = must.some((raw) => {
      try {
        return REGEX_SYNTAX.test(raw)
          ? new RegExp(raw).test(t)
          : new RegExp('(^|\\s)' + escapeRe(foldTitle(raw)) + '(\\s|$)').test(t);
      } catch (e) { return false; }
    });
    if (!any) return false;
  }
  // The not list is a list of stems, matched inside a word: the catalogue writes
  // "Bulaşık Süngeri" and "Kremalı Tavuk", so a boundary match on "sunger" or "krem"
  // misses the very products the list exists to take out. The must list stays on word
  // edges, because that is the defect that started this: "sut" inside "sutlu".
  for (const w of (match.not || [])) {
    const folded = foldTitle(w).replace(/ /g, '');
    if (!folded) continue;
    if (t.replace(/ /g, '').includes(folded)) return false;
  }
  return true;
}

// The chat's shelf line a page stands on. The page's English key names it, and the shelf
// table in worker/basket.js is the same rule the basket uses, so a page cannot name a
// product the chat would refuse. A page whose key has no line falls back to its own
// must/not lists.
export const SHELF_KEY = {
  water: 'water', milk: 'milk', eggs: 'egg', bread: 'bread', oil: 'oil',
  sugar: 'sugar', rice: 'rice', pasta: 'pasta', chicken: 'chicken', detergent: 'clean',
};
export const shelfLineFor = (page, lines) => {
  const key = SHELF_KEY[page && page.key] || null;
  return (lines || []).find((l) => l.key === key) || null;
};

// A row answers the page when the shelf line takes it. The line carries the aisle it
// lives in, the words that name it, the words that take it out and the smallest size a
// household buys - the same four things the basket judges.
export function onShelf(line, offer) {
  if (!line) return false;
  if (!(Number(offer && offer.price) > 0)) return false;
  if (line.cats && line.cats.length && !line.cats.includes(offer.category)) return false;
  try { return line.test(offer) === true; } catch (e) { return false; }
}

// The rule the chat uses, and the one the pages must use with it: the pool is the shelf,
// and inside the shelf a title answers when one of the must patterns matches the folded
// title and none of the not patterns does. Both lists are regexes tested against the
// folded title as written - the water page carries its own word boundaries, the rest are
// stems - which is why this is not the word-edge matching above: inside a shelf the
// question is already answered, and a stem is what takes a "Sütlü Gofret" out.
export function matchesShelf(page, offer) {
  const match = (page && page.match) || {};
  const t = foldTitle(offer && offer.title);
  const test = (list) => (list || []).some((re) => {
    try { return new RegExp(re).test(t); } catch (e) { return false; }
  });
  if ((match.must || []).length && !test(match.must)) return false;
  if (test(match.not)) return false;
  return true;
}

// The cheapest rows that answer the page, one row per product id, cheapest first. A row
// with no usable price cannot be "the cheapest" of anything.
export function pickCheapest(offers, page, n = 20, line = null, match = null) {
  const seen = new Set();
  const out = [];
  for (const o of offers || []) {
    const price = Number(o.price);
    if (!(price > 0)) continue;
    const answers = match ? match(o) : (line ? onShelf(line, o) : matchesPage(page, o));
    if (!answers) continue;
    if (seen.has(o.id)) continue;
    seen.add(o.id);
    out.push(o);
  }
  out.sort((a, b) => Number(a.price) - Number(b.price) || String(a.title).localeCompare(String(b.title)));
  return out.slice(0, n);
}

// How many rows answer the page. The page says the number, so it is counted here rather
// than written into a sentence by hand.
export function shelfCounts(offers, page, line = null, match = null) {
  let matching = 0;
  for (const o of offers || []) {
    if (!(Number(o.price) > 0)) continue;
    const answers = match ? match(o) : (line ? onShelf(line, o) : matchesPage(page, o));
    if (answers) matching++;
  }
  return { matching };
}
