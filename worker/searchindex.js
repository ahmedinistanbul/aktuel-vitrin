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
export async function indexRows(env, word) {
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

