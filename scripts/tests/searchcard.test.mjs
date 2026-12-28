// A discounted row and a full-price row drew the same card on the search page:
// /search/milk/ rendered 108 cards, 29 of the rows behind them carried the store's old
// price, and not one of the 29 said so. The card could not say it - the search row was
// six fields and the old price was not one of them.
//
// Run: node scripts/tests/searchcard.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const build = readFileSync('build.mjs', 'utf8');
const search = readFileSync('site/search.js', 'utf8');

check('the word index row carries the old price as a seventh field',
  /e\.top\.push\(\[o\.id, o\.title, [^\]]*thumbFileOf\(o\) \|\| '',\s*\n?\s*o\.old_price && Number\(o\.old_price\) > Number\(o\.price\)/.test(build), true);
check('the card reads it', /var was = Number\(row\[6\]\) \|\| 0;/.test(search), true);
check('the percentage is the one the pipeline computes',
  /Math\.round\(\(1 - price \/ was\) \* 100\)/.test(search), true);
check('a row with no old price draws no badge', /\(off \? '<span class="disc">/.test(search), true);
check('the struck price is drawn beside the price', /\(off \? '<span class="old">/.test(search), true);
check('the card did not stop drawing the price it already drew',
  /<span class="num">' \+ esc\(money\(price\)\)/.test(search), true);

console.log(`searchcard: ${pass} checks passed`);
