// A shelf is one aisle's worth of offers, not every offer whose name carries the word.
//
// Measured on the deployed index: "su" reaches 164 rows and 96 of them are drinks. The
// rest were ten toys (a toy water pump), ten supplements (mineral water with vitamin),
// six glasses and six shampoos - so a shopper who asked for water was shown a water
// pistol, and the count said 164 as if they were all water. "kahve" is worse: 346 rows
// and 59 of them are hair dye in the colour coffee.
//
// The rule is the group's own dominant category, plus a second category only where a
// reviewed row in data/shelf-exceptions.json names it and says why. Every row that
// leaves is recorded, so the decision can be read instead of guessed at.

export const dominantCategory = (rows, catOf) => {
  const c = new Map();
  for (const r of rows) {
    const k = catOf.get(r[0]);
    c.set(k, (c.get(k) || 0) + 1);
  }
  let best = '', n = -1;
  for (const [k, v] of c) if (v > n) { best = k; n = v; }
  return { category: best, count: n < 0 ? 0 : n, spread: c };
};

// rows: [[id, title, price, store, unit, thumb], ...]
// exceptions: Map(folded key -> { extra: [category, ...], reason })
// leaving: array the dropped rows are appended to, so the build can publish them.
export const narrowShelf = (key, rows, { catOf, exceptions = new Map(), leaving = null } = {}) => {
  // One row is not a shelf: with a single row the "dominant" category is whatever that
  // row happens to be, and narrowing it away would empty the word instead of sharpening
  // it.
  if (!Array.isArray(rows) || rows.length < 2) return rows;
  const { category: dom, spread } = dominantCategory(rows, catOf);
  const exc = exceptions.get(key);
  const allow = new Set([dom, ...(exc ? exc.extra : [])]);
  const keep = [];
  const drop = new Map();
  const sample = new Map();
  for (const r of rows) {
    const k = catOf.get(r[0]);
    if (allow.has(k)) { keep.push(r); continue; }
    drop.set(k, (drop.get(k) || 0) + 1);
    if (!sample.has(k)) sample.set(k, r[1]);
  }
  if (leaving && drop.size) {
    for (const [k, v] of drop) {
      leaving.push({
        key,
        kept: keep.length,
        was: rows.length,
        category: k,
        count: v,
        sample: sample.get(k) || '',
      });
    }
  }
  return keep;
};
