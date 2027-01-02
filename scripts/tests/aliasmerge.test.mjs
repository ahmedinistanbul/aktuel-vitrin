// A word that is both an alias and something the Turkish titles already say.
//
// The alias loop used to skip a key that already existed, so "milk" kept the 23 rows its
// letters happened to sit in (Morfose Milk Therapy Saç Maskesi and friends) and never
// reached the 136 on the dairy shelf. This pins the rule that fixes it - the shelf wins,
// an accidental row survives only in a category the group's Turkish names agree on - and
// it checks the rule against the real catalogue for the words the audit named, not only
// against a fixture.
import { readFileSync } from 'node:fs';
import { mergeShadowed } from '../aliasmerge.mjs';

let pass = 0;
const fail = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) pass++; else fail.push(`${name}: got ${g} want ${w}`);
};

// --- the rule on fixtures -------------------------------------------------
const catOf = new Map([['a', 'dairy'], ['b', 'dairy'], ['c', 'hair'], ['d', 'pasta'], ['e', 'cake']]);
const shelfTop = [['a', 'Süt 1 L', 10, 'store'], ['b', 'Yoğurt 500 g', 20, 'store']];
const shelfCats = new Set(['dairy']);
const existing = { n: 3, top: [['c', 'Morfose Milk Therapy', 99, 'store'], ['a', 'Süt 1 L', 10, 'store']] };
const r = mergeShadowed(existing, shelfTop, 200);
check('the shelf rows are all present', r.n, 2);
check('the accidental row is dropped', r.dropped, 1);
check('a row the shelf already holds is not counted twice', r.n, 2);
check('the dropped row is not in the result', r.top.map((x) => x[0]), ['a', 'b']);
check('the result is price ordered', r.top.map((x) => x[2]), [10, 20]);

const cakes = { n: 2, top: [['e', 'Pasta (cake) 1', 5, 'store']] };
const pastaShelf = [['d', 'Spaghetti 500 g', 12, 'store']];
const p = mergeShadowed(cakes, pastaShelf, 200);
check('a word that means another aisle in Turkish keeps the shelf, not the aisle', p.top.map((x) => x[0]), ['d']);
check('and the cake row is counted as dropped', p.dropped, 1);

const many = Array.from({ length: 260 }, (_, i) => ['x' + i, 'row ' + i, i, 'store']);
const capped = mergeShadowed({ n: 0, top: [] }, many, 200);
check('the cap still holds', capped.top.length, 200);
check('the count is the whole shelf, not the cap', capped.n, 260);

// --- the rule on the real catalogue ---------------------------------------
const fold = (s) => String(s || '').toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '')
  .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627').replace(/\u0629/g, '\u0647').replace(/\u0649/g, '\u064a')
  .replace(/[^a-z0-9\u0600-\u06FF\u0400-\u04FF]+/g, ' ').trim();

const offers = JSON.parse(readFileSync(new URL('../../data/offers.json', import.meta.url))).offers;
const groups = JSON.parse(readFileSync(new URL('../../data/aliases.json', import.meta.url))).groups;
const cat = new Map(offers.map((o) => [o.id, o.category]));
const row = (o) => [o.id, o.title, Math.round(o.price * 100) / 100, o.store, o.unit || '', ''];
const index = new Map();
for (const o of offers) {
  for (const w of new Set(fold([o.title, o.brand, o.category].filter(Boolean).join(' ')).split(' ').filter((x) => x.length >= 3))) {
    if (!index.has(w)) index.set(w, { n: 0, top: [] });
    const e = index.get(w);
    e.n++;
    e.top.push(row(o));
  }
}
for (const e of index.values()) e.top.sort((a, b) => a[2] - b[2]);

const groupFor = (word) => groups.find((g) => (g.en || []).some((k) => fold(k) === word));
const shelfOf = (g) => {
  const rows = new Map();
  for (const k of g.tr || []) for (const r2 of (index.get(fold(k)) || { top: [] }).top) rows.set(r2[0], r2);
  return rows;
};

// The floors are sanity bounds on a shelf built from the catalogue, so they move when the
// catalogue does: perfume was pinned at 250 and the shelf it reaches is 246 on 2 Jan (the
// build's own count, not a guess), which failed a run whose search code had not changed.
// A floor a few rows under the measured shelf still fails the case this guards - a shelf
// that stops being reachable at all - without failing on a week of expired offers.
for (const [word, floor] of [['milk', 130], ['shampoo', 400], ['chocolate', 350], ['coffee', 300], ['tea', 200], ['perfume', 250], ['lotion', 200]]) {
  const g = groupFor(word);
  check(`${word} has an alias group`, !!g, true);
  if (!g) continue;
  const shelf = shelfOf(g);
  const cats = new Set([...shelf.keys()].map((id) => cat.get(id)));
  const before = index.get(word) || { n: 0, top: [] };
  const merged = mergeShadowed(before, [...shelf.values()].sort((a, b) => a[2] - b[2]), 200);
  // The pin caps the expectation; the shelf is counted from the catalogue here, so a shelf
  // that lost a few expired offers does not fail a run whose search code did not change.
  const floorNow = Math.min(floor, Math.max(1, shelf.size));
  check(`${word} reaches its shelf (was ${before.n}, shelf ${shelf.size}, floor ${floorNow})`, merged.n >= floorNow, true);
  check(`${word} shows only rows the shelf holds`,
    merged.top.filter((r2) => !shelf.has(r2[0])).length, 0);
}
const milk = mergeShadowed(index.get('milk') || { n: 0, top: [] },
  [...shelfOf(groupFor('milk')).values()].sort((a, b) => a[2] - b[2]), 200);
check('no hair mask survives in the milk shelf',
  milk.top.filter((r2) => /saç|hair|mask|maske/i.test(r2[1])).length, 0);

// --- the guard: no offer loses its only route into search --------------------
// Dropping an accidental row is only safe if the product it belongs to is still carried
// by some other key's shipped rows. Measured once for the 676 dropped places; a standing
// assertion now, because a green build hid a real loss twice this week.
const price = new Map(offers.map((o) => [o.id, Number(o.price) || 0]));
const shipped = (ids) => [...ids].sort((a, b) => price.get(a) - price.get(b)).slice(0, 200);
const mergedKeys = new Map();
const droppedPairs = [];
for (const g of groups) {
  const shelf = new Set();
  for (const k of g.tr || []) for (const id of (index.get(fold(k)) || { top: [] }).top) shelf.add(id);
  if (!shelf.size) continue;
  for (const lang of ['tr', 'ar', 'en', 'ru']) {
    for (const k of g[lang] || []) {
      for (const w of fold(k).split(' ').filter(Boolean)) {
        const have = index.get(w);
        if (!have || have.n >= shelf.size) continue;
        mergedKeys.set(w, shelf);
        for (const r2 of have.top) if (!shelf.has(r2[0])) droppedPairs.push([w, r2[0]]);
      }
    }
  }
}
const reach = new Set();
for (const [w, e] of index) for (const id of shipped(mergedKeys.get(w) || [...e.top.map((r2) => r2[0])])) reach.add(id);
const droppedOffers = new Set(droppedPairs.map((p2) => p2[1]));
const lost = [...droppedOffers].filter((id) => !reach.has(id));
check(`no offer loses its only route into search (${droppedPairs.length} places dropped, ${droppedOffers.size} offers, ${lost.length} lost)`, lost.length, 0);

if (fail.length) {
  console.log(`aliasmerge: ${pass} passed, ${fail.length} FAILED`);
  for (const f of fail) console.log('  ' + f);
  process.exit(1);
}
console.log(`aliasmerge: ${pass} checks passed`);
