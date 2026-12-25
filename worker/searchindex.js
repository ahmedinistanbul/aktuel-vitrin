// The word index the build writes, read the same way the search page reads it.
//
// This lived inside worker/index.js until it needed a test: the alert path mails a
// shopper, and a mail that says "milk" and attaches a lipgloss is worse than no mail.
// The functions are pure apart from the two fetches, so they move here and the route
// imports them - one implementation, testable without a Worker runtime.

const SITE_ORIGIN = 'https://aktuel-vitrin.pages.dev';

export const foldWord = (v) => String(v || '').toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '')
  .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
  .replace(/\u0629/g, '\u0647').replace(/\u0649/g, '\u064a')
  .replace(/[^a-z0-9\u0600-\u06FF\u0400-\u04FF]+/g, ' ').trim();
export const idxBucket = (w) => {
  const c = w[0] || '_';
  if (/[a-z0-9]/.test(c)) return c;
  const cp = c.codePointAt(0);
  if (cp >= 0x600 && cp <= 0x6ff) return 'ar';
  if (cp >= 0x400 && cp <= 0x4ff) return 'ru';
  return 'xx';
};
// The rows one word opens, from the same file the search page reads. Null means "this
// word is not in the index", which is different from "the shelf is empty".
export const idxShard = (w) => {
  const c = w[0] || '_';
  if (/[a-z0-9]/.test(c)) return c;
  const cp = c.codePointAt(0);
  if ((cp >= 0x600 && cp <= 0x6ff) || (cp >= 0x400 && cp <= 0x4ff)) return 'u' + cp.toString(16);
  return 'xx';
};
// Arabic glues its article and its prepositions onto the word: "للبن" is "ل"+"ال"+"لبن".
// The chat knows this through its lexicon; this path has no lexicon, so the index
// decides - every reading is tried, longest first, and the first one the index has is
// the word. "للبن" reads two ways, "بن" (coffee) and "لبن" (milk), and the longer one
// wins: a shopper asking for milk does not want coffee.
//
// The bug this fixes, measured on the deployed worker: /api/offers.json?q=للبن answered
// 0 rows while the chat answered 159 for the same word, because the index key is لبن.
export const articleCandidates = (word) => {
  const w = String(word || '');
  if (w.length <= 3) return [w];
  const out = [w];
  if (/^(ال|لل|بال|كال|فال|وال)/.test(w)) {
    out.push(w.slice(1));
    out.push(w.slice(2));
  } else if (/^[وفبكل]/.test(w)) {
    out.push(w.slice(1));
  }
  // Longest first, and the word itself keeps its place at the front: it is the reading
  // the shopper typed.
  return [out[0], ...out.slice(1).sort((a, b) => b.length - a.length)];
};

export async function indexRows(env, word) {
  for (const cand of articleCandidates(word)) {
    const rows = await readWord(env, cand);
    if (rows) return rows;
  }
  return null;
}

async function readWord(env, word) {
  const bucket = idxBucket(word);
  try {
    const r = await fetch(`${SITE_ORIGIN}/data/idx/w-${bucket}.json`, { cf: { cacheTtl: 3600 } });
    if (!r.ok) return null;
    const file = await r.json();
    const e = file && file[word];
    if (!e || !Array.isArray(e[1])) return null;
    // The word file carries the first twelve rows; the rest live in the shard, and an
    // alert that answers 12 of 136 is the same "first twelve is not the word" mistake
    // the search page already fixed.
    const n = Number(e[0]) || 0;
    if (n <= e[1].length) return e[1];
    const r2 = await fetch(`${SITE_ORIGIN}/data/idx/more/${bucket}/${idxShard(word)}.json`, { cf: { cacheTtl: 3600 } });
    if (!r2.ok) return e[1];
    const more = await r2.json();
    const e2 = more && more[word];
    return e2 && Array.isArray(e2[1]) ? e[1].concat(e2[1]) : e[1];
  } catch (e) { return null; }
}
// Every word resolved, intersected: the same rule the page uses for a phrase.
export async function shelfIdsFor(env, q) {
  const words = foldWord(q).split(' ').filter(Boolean);
  if (!words.length) return null;
  let ids = null;
  for (const w of words) {
    const rows = await indexRows(env, w);
    if (!rows) return null;
    const set = new Set(rows.map((r) => String(r[0])));
    ids = ids === null ? set : new Set([...ids].filter((id) => set.has(id)));
  }
  return ids;
}

// The answer's order, not its contents. A key whose dominant category holds at least
// 55% of its rows is a shelf, and the shelf comes first: /api/offers.json?q=milk opened
// on a Rossmann shower gel because the endpoint kept catalogue order. Below the gate the
// word is a modifier and the order is left exactly as it was - organik is 16% personal
// care, beyaz 20% snacks, toz 31% personal care, and promoting those is how a shopper
// looking for organic food meets deodorant first.
//
// Measured over the index: 4,490 of 5,815 keys with three or more rows clear 55%, and
// 3,413 clear 70%.
export const SHELF_MAJORITY = 0.55;

// Words that are not products: a unit of measure or a generic noun. Their "dominant
// category" is only where most rows happen to sit - adet is 75% personal care because
// that is the biggest aisle, parca is 82% stationery because most of it is Lego filed
// under the library category - so the shelf sort has nothing to say about them.
export const NOT_A_SHELF = new Set(['adet', 'parca', 'seti', 'takim', 'boy', 'li', 'gr', 'kg', 'ml', 'lt']);

export const shelfFirst = (rows, key = '', threshold = SHELF_MAJORITY) => {
  if (!Array.isArray(rows) || rows.length < 3) return rows;
  const words = String(key).split(' ').filter(Boolean);
  if (words.length && words.every((w) => NOT_A_SHELF.has(w))) return rows;
  const c = new Map();
  for (const r of rows) c.set(r.category, (c.get(r.category) || 0) + 1);
  let dom = null, n = -1;
  for (const [k, v] of c) if (v > n) { dom = k; n = v; }
  if (!dom || n / rows.length < threshold) return rows;
  const on = [], off = [];
  for (const r of rows) (r.category === dom ? on : off).push(r);
  return on.concat(off);
};
