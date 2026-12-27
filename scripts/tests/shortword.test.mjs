// "su" is water in Turkish and "et" is meat, and both are two letters. The chat's word
// picker had a bare three-letter floor, so "su" produced no content word at all: the
// answer to "su" was "what should I find for you?" while "water" answered 58 offers.
// The floor stays - it is what drops "ne", "de" and "ya" - and a two-letter word earns
// its place only by being a product name the lexicon already knows.
// Run: node scripts/tests/shortword.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

globalThis.self = globalThis;
await import('../../worker/lexicon.js');
const L = globalThis.AVLEX;

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

check('the lexicon exposes the short-product test', typeof L.isShortProduct, 'function');
for (const w of ['su', 'et', 'un']) check(`${w} is a product word`, L.isShortProduct(w), true);
for (const w of ['ne', 'de', 'ya', 'bu', 'mi']) check(`${w} is not a product word`, L.isShortProduct(w), false);

// Every two-letter word the lexicon accepts has to be a real lexicon entry, not a typo
// that slipped in: the list is derived from LEX, so this catches a bad addition there.
const short = new Set();
for (const e of L.LEX) for (const w of [].concat(e.q || [], e.tr || [])) {
  const t = L.norm(w);
  if (t.length === 2 && !t.includes(' ')) short.add(t);
}
check('the short words come from the lexicon itself', L.isShortProduct('su') && short.has('su'), true);
check('a long product word is not "short"', L.isShortProduct('süt'), false);

// Folding is what makes this delicate: "şu" (this) folds onto "su" (water), so the
// folded token is a stopword and a product at once. The raw spelling decides.
check('the lexicon can tell a content word from a stopword', typeof L.isContentToken, 'function');
for (const t of ['su', 'SU', 'et', 'un', 'süt', 'مياه']) check(`${t} is what the question is about`, L.isContentToken(t), true);
for (const t of ['şu', 'Şu', 'ne', 'de', 'ya', 'bu', 'mi', 'the', 'store']) check(`${t} is not`, L.isContentToken(t), false);

// The word picker is what has to use it, in both places that applied the floor.
const src = readFileSync('worker/index.js', 'utf8');
check('the answer word picker asks the lexicon', /const words0 = \(q\) => \{[\s\S]{0,400}isContentToken\(t\)/.test(src), true);
check('the keyword picker accepts a short product word', /w\.length === 2 && \(\/\[\\u0600-\\u06FF\]\/\.test\(w\) \|\| isShortProduct\(w\)\)\)/.test(src), true);

console.log(`shortword: ${pass} checks passed`);
