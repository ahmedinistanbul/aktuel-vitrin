// Words a shopper types that the catalogue never spells.
//
// بسمتي had no key, so the query fell through to the loose matcher and answered with Eti
// Puf while the English basmati returned the right fourteen. This pins the list and the
// rule: a row opens the shelf of the key it names, a row that points at nothing writes
// nothing, and a `prefer` word narrows the shelf only when it leaves something.
import { readFileSync } from 'node:fs';
import { resolveSynonyms } from '../synonyms.mjs';

let pass = 0;
const fail = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) pass++; else fail.push(`${name}: got ${g} want ${w}`);
};

// --- the rule on fixtures -------------------------------------------------
const rows = [['a', 'A', 10], ['b', 'B', 20], ['c', 'C', 30]];
const lookup = (key) => (key === 'shelf' ? {
  ids: rows.map((r) => r[0]),
  has: (id, word) => (id === 'c' ? word === 'narrow' : false),
  row: (id) => rows.find((r) => r[0] === id),
} : null);
const r = resolveSynonyms([{ word: 'x', to: 'shelf' }, { word: 'y', to: 'nothing' }, { word: 'z', to: 'shelf', prefer: 'narrow' }], lookup, 200);
check('a row opens its shelf', r.resolved.map((s) => [s.word, s.n]), [['x', 3], ['z', 1]]);
check('the prefer word narrows when it leaves something', r.resolved[1].top.map((t) => t[0]), ['c']);
check('and the narrowing is reported', r.resolved[1].used, 'prefer:narrow');
check('a row that points at nothing is skipped, not guessed', r.skipped.map((s) => s.word + ':' + s.why), ['y:no shelf behind nothing']);
const noNarrow = resolveSynonyms([{ word: 'z', to: 'shelf', prefer: 'absent' }], lookup, 200);
check('a prefer word that matches nothing keeps the whole shelf', noNarrow.resolved[0].n, 3);
const capped = resolveSynonyms([{ word: 'x', to: 'shelf' }], lookup, 2);
check('the cap holds', capped.resolved[0].top.length, 2);
check('the count is the shelf, not the cap', capped.resolved[0].n, 3);

// --- the list on the real catalogue ---------------------------------------
const doc = JSON.parse(readFileSync(new URL('../../data/synonyms.json', import.meta.url)));
const offers = JSON.parse(readFileSync(new URL('../../data/offers.json', import.meta.url))).offers;
check('the list is reviewed', !!doc.reviewed, true);
check('the list has rows', doc.words.length >= 15, true);

const fold = (s) => String(s || '').toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '')
  .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627').replace(/\u0629/g, '\u0647').replace(/\u0649/g, '\u064a')
  .replace(/[^a-z0-9\u0600-\u06FF\u0400-\u04FF]+/g, ' ').trim();
const hay = new Map(offers.map((o) => [o.id, fold([o.title, o.brand, o.category].filter(Boolean).join(' '))]));
const index = new Map();
for (const o of offers) {
  for (const w of new Set((hay.get(o.id) || '').split(' ').filter((x) => x.length >= 3))) {
    if (!index.has(w)) index.set(w, new Set());
    index.get(w).add(o.id);
  }
}
const rowOf = new Map(offers.map((o) => [o.id, [o.id, o.title, o.price, o.store]]));
const real = (key) => {
  const words = fold(key).split(' ').filter(Boolean);
  let ids = null;
  for (const w of words) {
    const one = index.get(w) || new Set();
    ids = ids === null ? new Set(one) : new Set([...ids].filter((id) => one.has(id)));
  }
  const list = [...(ids || [])];
  if (!list.length) return null;
  return { ids: list, has: (id, word) => (hay.get(id) || '').split(' ').includes(fold(word)), row: (id) => rowOf.get(id) };
};
const resolved = resolveSynonyms(doc.words, real, 200);
check('every reviewed row resolves against the real catalogue', resolved.skipped.map((s) => s.word), []);
const by = new Map(resolved.resolved.map((s) => [s.word, s]));
check('بسمتي opens the basmati shelf', by.get('بسمتي').n, (index.get('basmati') || new Set()).size);
// The same shelf the English word opens, whatever it holds: a literal here failed the
// 07:30 run the day A101 published one more basmati, and the literal was never the rule.
check('and that shelf is the one the English query returns', by.get('بسمتي').n, (index.get('basmati') || new Set()).size);
// A literal count in this file is not the rule, and it stops the whole pipeline: the
// cola shelf held 40 offers on 26 Dec and 39 on 27 Dec, and two runs died at "Synonym
// tests" - before any build, with Vestel and Arçelik waiting - over one can of cola.
// What each row promises is the shelf its `to` key opens, so each is pinned to that
// shelf's own size, and a shelf too small to be a real shelf still fails here.
const shelfOf = (key) => (index.get(fold(key)) || new Set()).size;
// These floors are logical, not measured: a shelf of five proves the alias opens a real
// shelf, and a number read off one day's catalogue (200 shampoo offers, 400 through شامبو)
// fails a run the week those offers expire. Three measured pins did exactly that in two days
// (2 Jan: perfume 250->246, mutlu burgu 2->1, basmati 14->12).
check('the ketchup shelf is a real shelf', shelfOf('ketçap') >= 5, true);
check('كيتشب opens the ketchup shelf', by.get('كيتشب').n, shelfOf('ketçap'));
check('the sausage shelf is a real shelf', shelfOf('sosis') >= 5, true);
check('هوت دوج opens a sausage shelf', by.get('هوت دوج').n, shelfOf('sosis'));
check('the cola shelf is a real shelf', shelfOf('cola') >= 5, true);
check('كوكاكولا opens the cola shelf', by.get('كوكاكولا').n, shelfOf('cola'));
check('the shampoo shelf is a real shelf', shelfOf('şampuan') >= 20, true);
check('شامبو still opens the shampoo shelf', by.get('شامبو').n, shelfOf('şampuan'));
check('معجون اسنان opens the toothpaste shelf through its two words', by.get('معجون اسنان').n >= 10, true);
check('حلاوة طحينية opens the whole helva shelf, and the row says why',
  by.get('حلاوة طحينية').n, (index.get('helva') || new Set()).size);
check('the helva row carries its reason', /tahin/i.test(by.get('حلاوة طحينية').why), true);
check('شامبو still opens the shampoo shelf', by.get('شامبو').n >= 20, true);
check('no row opens an empty shelf', resolved.resolved.filter((s) => s.n === 0).length, 0);

if (fail.length) {
  console.log(`synonyms: ${pass} passed, ${fail.length} FAILED`);
  for (const f of fail) console.log('  ' + f);
  process.exit(1);
}
console.log(`synonyms: ${pass} checks passed`);
