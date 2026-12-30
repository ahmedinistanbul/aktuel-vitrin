// Every offer has to be reachable by a word a shopper would type.
//
// The index keyed words of three letters or more, which quietly dropped every two-letter
// word - and on a grocery site the two-letter words are su, et, un, ay, el, ev: water,
// meat, flour, oil, hand, house. "su" carries 290 offers and had no key at all. The other
// thing the floor was filtering was units (ml, gr, kg, lt) and bare numbers, which are not
// searches, so those stay out by name rather than by length.
//
// This is the measurement, not a claim about it: it runs the index rule over the published
// catalogue and asks how many of a 60-offer sample have a word that reaches them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexWords, INDEX_STOP, MIN_KEY_LEN } from '../searchterms.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const ok = (name, v) => { assert.ok(v, name); pass++; };

// The same folding build.mjs uses for the index.
const FOLD = (x) => String(x || '').toLowerCase()
  .replace(/ı/g, 'i').replace(/İ/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
  .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/â/g, 'a')
  .normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '')
  .replace(/[^a-z0-9\u0600-\u06FF\u0400-\u04FF]+/g, ' ').trim();

check('two letters are enough for a key', MIN_KEY_LEN, 2);
check('water is a word', indexWords('su'), ['su']);
check('so are meat and flour', indexWords('et un'), ['et', 'un']);
check('units are not', indexWords('ml kg gr lt cl'), []);
check('a suffix fragment is not', indexWords('3 lu 2 li'), []);
check('a pack-size number is not', indexWords('50 34'), []);
check('a model number still is', indexWords('rtx 5060'), ['rtx', '5060']);
check('a model code still is', indexWords('rtx 5060 ti oc'), ['rtx', '5060', 'ti', 'oc']);
ok('the stop list is shared with the term list', INDEX_STOP.has('ml') && INDEX_STOP.has('ve'));

// The sample: every offer reachable by at least one of its own title words.
{
  const offers = JSON.parse(readFileSync('data/published.json', 'utf8')).offers;
  const keys = new Set();
  for (const o of offers) for (const w of indexWords(FOLD([o.title, o.brand, o.category].filter(Boolean).join(' ')))) keys.add(w);
  const step = Math.max(1, Math.floor(offers.length / 60));
  const sample = [];
  for (let i = 0; i < offers.length && sample.length < 60; i += step) sample.push(offers[i]);
  const unreachable = sample.filter((o) => !indexWords(FOLD(String(o.title || ''))).some((w) => keys.has(w)));
  check(`all ${sample.length} sampled offers are reachable by a title word`, unreachable.length, 0);
  ok('and water is one of the keys', keys.has('su'));
}

console.log(`${pass} passed, 0 failed`);
