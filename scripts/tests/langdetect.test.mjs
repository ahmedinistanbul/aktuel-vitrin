// A script is not a language. English, Spanish and French share the Latin alphabet, so
// the chat answered a Spanish question in English and every script check passed it.
// The sentence is now scored on the small words a language cannot avoid.
globalThis.self = globalThis;   // the worker modules register themselves on `self`
const { looksLike, langScore } = await import('../../worker/assistant.js');

let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.error('FAIL ' + m); } };

const cases = [
  ['es', 'The price of Isana Kürü is 122.', false],
  ['es', 'Isana Kürü cuesta 122 ₺ en Rossmann.', true],
  ['en', 'Isana Kürü costs 122 ₺.', true],
  ['fr', 'Isana Kürü coûte 122 ₺ chez Rossmann.', true],
  ['de', 'Isana Kürü kostet 122 ₺ bei Rossmann.', true],
  ['ru', 'Isana Kürü стоит 122 ₺ в Rossmann.', true],
  ['ar', 'Isana Kürü بسعر 122 ₺ في Rossmann.', true],
  ['tr', 'Isana Kürü 122 ₺, Rossmann.', true],
  ['fa', 'Isana Kürü 122 ₺ در Rossmann است.', true],
  ['ur', 'Isana Kürü کی قیمت 122 ₺ ہے۔', true],
];
for (const [lang, text, want] of cases) ok(looksLike(lang, text) === want, `${lang}: ${want ? 'accepts' : 'rejects'} ${JSON.stringify(text.slice(0, 34))}`);
ok(langScore('Isana Kürü cuesta 122 ₺ en Rossmann.', 'es') >= 2, 'the Spanish sentence scores at least two function words');
ok(langScore('The price of Isana Kürü is 122.', 'es') === 0, 'and the English one scores none in Spanish');

if (failures) { console.error(`language detect: ${failures} failure(s)`); process.exit(1); }
console.log('language detect: 12 checks passed');
