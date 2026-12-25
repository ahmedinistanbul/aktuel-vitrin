// A generated sentence that loops is not an answer. "عندك بيبي؟" came back as
// "لدينا بيبي بيبي بيبي بيبي بيبي بيبي" - the eight nappies behind it were right and the
// sentence was not, which is the kind of thing a shopper screenshots.
import assert from 'node:assert/strict';
globalThis.self = globalThis;
const { repeatsWord } = await import('../../worker/assistant.js');

let checks = 0;
const eq = (a, b, m) => { checks++; assert.equal(a, b, m); };

// The failure that started this: one word until the sentence fills.
eq(repeatsWord('لدينا بيبي بيبي بيبي بيبي بيبي.'), 'بيبي', 'a looped Arabic sentence is caught');
eq(repeatsWord('مولفكس مولفكس مولفكس'), 'مولفكس', 'three in a row is enough');
eq(repeatsWord('Milk milk milk milk'), 'milk', 'the fold does not hide it in Latin either');

// Real answers must survive: this guard throwing away a good sentence is its own bug.
eq(repeatsWord('نعم، لدينا منتجات بيبي مثل مولفكس وبيم نيتشرال.'), '', 'a real Arabic answer passes');
eq(repeatsWord('Bu haftanın eşleşen fırsatları: Molfix 5 Numara, Bebem Natural.'), '', 'a real Turkish answer passes');
eq(repeatsWord('أرخص 8 من 37 عرض لـ«بيبي»:'), '', 'a list line passes');
eq(repeatsWord(''), '', 'an empty answer is not a loop');
eq(repeatsWord('Molfix Molfix bebek bezi'), '', 'two in a row is a name repeated, not a loop');
eq(repeatsWord('2 2 2 2 lira'), '2', 'a run of digits counts too');

console.log(`rubisentence: ${checks} checks passed`);
