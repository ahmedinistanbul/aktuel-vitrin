// The chat takes nine languages since 25 Dec. The first push widened the whitelist and
// added the five new languages to most strings, and three paths still answered English:
// the no-exact-match line, the named-store miss and the "no such option" line, plus the
// greeting, thank-you and goodbye word sets, which knew no German "hallo" and searched
// for it as a product. This test is the guard: any table that answers a shopper in
// Arabic, English and Turkish has to answer in the five new languages too, and a table
// that loses one fails here instead of in a shopper's chat.
// Run: node scripts/tests/chatlangs.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const NEW = ['de', 'fr', 'es', 'fa', 'ur'];
const FILES = ['worker/index.js', 'worker/assistant.js', 'worker/basket.js'];

// Every `const NAME = {` block whose keys include ar, en and tr: a shopper-facing table.
const holes = [];
let tables = 0;
for (const file of FILES) {
  const src = readFileSync(file, 'utf8');
  const re = /const ([A-Z_0-9]+) = \{/g;
  let m;
  while ((m = re.exec(src))) {
    const rest = src.slice(m.index);
    const end = rest.search(/\n\};/);
    if (end < 0) continue;
    const block = rest.slice(0, end);
    const has = (k) => new RegExp('^  ' + k + ':', 'm').test(block);
    if (!(has('ar') && has('en') && has('tr'))) continue;
    tables++;
    const missing = NEW.filter((l) => !has(l));
    if (missing.length) holes.push(`${file}: ${m[1]} has no ${missing.join(', ')}`);
  }
}
check('a shopper-facing table was found in every file', tables >= 10, true);
check('every table that answers in ar/en/tr answers in the five new languages too', holes, []);

// The whitelists are what let a language through at all. Both endpoints name all nine
// now: the basket form used to stop at the five new languages with no Russian, and when
// it was widened this expectation was left behind, so the test failed on main while the
// code was right. It is pinned to the intent - every whitelist the chat has names every
// language the site publishes - rather than to the number of lists that happened to
// exist on the day it was written.
{
  const index = readFileSync('worker/index.js', 'utf8');
  const lists = index.match(/\['ar', 'en', 'tr'[^\]]*\]/g) || [];
  check('both chat endpoints carry a language whitelist', lists.length, 2);
  check('every whitelist names all nine languages',
    lists.filter((l) => ['ru', ...NEW].every((x) => l.includes("'" + x + "'"))).length, lists.length);
  check('both of them name the five new languages',
    lists.filter((l) => NEW.every((x) => l.includes("'" + x + "'"))).length, 2);
}

// Small talk: a greeting in a new language is small talk, not a product search.
{
  const index = readFileSync('worker/index.js', 'utf8');
  const setOf = (name) => {
    const m = index.match(new RegExp('const ' + name + " = new Set\\(\\[([\\s\\S]*?)\\]\\)"));
    if (!m) throw new Error('worker/index.js no longer has ' + name);
    return new Set((m[1].match(/'[^']*'/g) || []).map((x) => x.slice(1, -1)));
  };
  const hello = setOf('HELLO_W');
  const thanks = setOf('THANKS_W');
  const bye = setOf('BYE_W');
  for (const w of ['hallo', 'bonjour', 'hola', 'ہیلو']) check(`a greeting is known: ${w}`, hello.has(w), true);
  for (const w of ['danke', 'merci', 'gracias', 'شکریہ']) check(`a thank you is known: ${w}`, thanks.has(w), true);
  for (const w of ['tschuss', 'revoir', 'adios', 'خداحافظ']) check(`a goodbye is known: ${w}`, bye.has(w), true);
}

console.log(`chatlangs: ${pass} checks passed`);
