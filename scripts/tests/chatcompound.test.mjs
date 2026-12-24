// A two-word product name keeps its second word.
//
// "جبنة رومي" and "زيت زيتون" were answered as "جبنة" and "زيت" alone: every word of
// the question was looked up on its own and the lists were merged by price, so the
// second word narrowed nothing - and "رومي" on its own means turkey, so a cheese
// question came back with turkey cold cuts. These tests pin the compound behaviour
// and pin that a single word still answers exactly as it did.
//
// The index files are built by build.mjs and are not in the repo, so this test serves
// its own tiny index through the same fetch the worker makes in production.
globalThis.self = globalThis;
globalThis.caches = { default: { match: async () => null, put: async () => {} } };

const FILES = {
  ar: {
    'زيت': [2, [
      ['o-spray', 'Doa Yağ Çözücü Sprey 750 ml', 69.95, 'cagri', '750 ml', ''],
      ['o-mask', 'Urban Care Argan Oil Keratin Saç Maskesi 50Ml', 55, 'macrocenter', '50Ml', ''],
    ]],
    'زيتون': [2, [
      ['o-soap', 'Dolive Sıvı Sabun Besleyici Zeytinyağı&Bergamot 400 ml', 59.95, 'cagri', '400 ml', ''],
      ['o-oil', 'Aivalos Sızart Sızma Zeytinyağı 500 Ml', 209.97, 'migros', '500 Ml', ''],
    ]],
    'جبنه': [2, [
      ['o-cizi', 'Ülker Çizi Çıtır Peynir Biftek 50 gr', 24.95, 'mopas', '50 gr', ''],
      ['o-soup', 'Knorr Çabuk Çorba Twist Cheese Kimchi 18 G', 15.71, 'migros', '18 G', ''],
    ]],
    'رومي': [1, [['o-salam', 'Beşler Bi Lokma Hindi Salam 55 gr', 27.95, 'cagri', '55 gr', '']]],
  },
  z: {
    'zeytinyagi': [1, [['o-oil', 'Aivalos Sızart Sızma Zeytinyağı 500 Ml', 209.97, 'migros', '500 Ml', '']]],
    'zeytin': [1, [['o-olive', 'Yeşil Zeytin Çeşitleri', 63, 'bim', '', '']]],
  },
  y: {
    'yagi': [1, [['o-sunoil', 'Ayçiçek Yağı 1 L', 89.9, 'a101', '1 L', '']]],
    'yumurta': [3, [
      ['o-toyegg', 'Sonic Joy Süpriz Yumurta 17.5 g', 19.95, 'sok', '17.5 g', ''],
      ['o-toyegg2', 'Toybox Max Yumurta Erkek 20 gr', 35, 'cagri', '20 gr', ''],
      ['o-egg', "Yıldırım Yumurta 6'lı", 49.95, 'cagri', '', ''],
    ]],
  },
  o: {
    'oyuncak': [2, [
      ['o-toy', 'Oyuncak Kamyon', 79.9, 'hakmarexpress', '', ''],
      ['o-toy2', 'Oyuncak Araba Mini', 99.9, 'hakmarexpress', '', ''],
    ]],
  },
  s: {
    'sut': [2, [
      ['o-milk', 'Tek Süt 200 ml Yarım Yağlı', 19.95, 'cagri', '200 ml', ''],
      ['o-milk2', 'Sütaş Süt Uht 200 ml', 21.95, 'cagri', '200 ml', ''],
    ]],
  },
  p: {
    'peynir': [2, [
      ['o-cizi', 'Ülker Çizi Çıtır Peynir Biftek 50 gr', 24.95, 'mopas', '50 gr', ''],
      ['o-soup', 'Knorr Çabuk Çorba Twist Cheese Kimchi 18 G', 15.71, 'migros', '18 G', ''],
    ]],
    'peyniri': [1, [['o-cheese', 'Tahsildaroğlu Torba Lor Peyniri 350 G', 85, 'migros', '350 G', '']]],
  },
  m: { 'milk': [1, [['o-hair', 'Morfose Milk Therapy Saç Maskesi 25 Ml', 29.9, 'sok', '25 Ml', '']]] },
};
// The rows past a word's twelfth, written per first letter of the word: the twelve
// cheapest rows carrying "zeytinyağı" are soap, and the oils start after them.
const MORE = {
  'z/z': { 'zeytinyagi': [1, [['o-oil2', 'Tariş Sızma Zeytinyağı 500 ml', 324.95, 'cagri', '500 ml', '']]] },
};

globalThis.fetch = async (url) => {
  const mo = String(url).match(/\/data\/idx\/more\/([^?]+)\.json/);
  if (mo) {
    const body = MORE[decodeURIComponent(mo[1])];
    return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response('not found', { status: 404 });
  }
  const m = String(url).match(/\/data\/idx\/w-([^.]+)\.json/);
  const body = m && FILES[decodeURIComponent(m[1])];
  if (!body) return new Response('not found', { status: 404 });
  return new Response(JSON.stringify(body), { status: 200 });
};

const worker = (await import('../../worker/index.js')).default;
const env = { DEALS: { get: async () => null, put: async () => {} }, AI: { run: async () => { throw new Error('model off'); } } };

let pass = 0;
const fail = [];
const check = (name, ok, detail) => { if (ok) pass++; else fail.push(name + (detail ? ': ' + detail : '')); };
const ask = async (message, lang = 'ar') => {
  const req = new Request('https://w/api/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message, lang }) });
  return (await worker.fetch(req, env, { waitUntil() {} })).json();
};
const ids = (r) => (r.items || []).map((o) => o.id);

// 1. The whole phrase answers, and the shelf is the oil, not the spray.
const oil = await ask('أرخص زيت زيتون');
check('olive oil: the phrase is the word in the sentence', /زيت زيتون/.test(oil.answer || ''), oil.answer);
check('olive oil: the oil is the first row', ids(oil)[0] === 'o-oil', ids(oil).join(','));
check('olive oil: the cleaning spray is not in the answer', !ids(oil).includes('o-spray'), ids(oil).join(','));
check('olive oil: black olives are not olive oil', !ids(oil).includes('o-olive'), ids(oil).join(','));
check('olive oil: the rows past the twelfth are read, not left as soap', ids(oil).includes('o-oil2'), ids(oil).join(','));

// 2. A phrase the catalogue does not carry falls back to the product word, and not
//    to the other word's shelf: no turkey cold cuts under a cheese question.
const cheese = await ask('عايز جبنة رومي');
check('cheese: the cheese is in the answer', ids(cheese).includes('o-cheese'), ids(cheese).join(','));
check('cheese: the cheese comes before the cracker', ids(cheese).indexOf('o-cheese') < ids(cheese).indexOf('o-cizi'), ids(cheese).join(','));
check('cheese: turkey cold cuts are not a cheese', !ids(cheese).includes('o-salam'), ids(cheese).join(','));

// 3. One word is a product too: the row whose title ends in the product type comes
//    first, and the rest of the shelf is still there, cheapest first inside its group.
const plain = await ask('زيت');
check('single word: the oil comes before the degreaser', ids(plain)[0] === 'o-sunoil', ids(plain).join(','));
check('single word: the rest of the shelf is not thrown away', ids(plain).includes('o-spray') && ids(plain).includes('o-mask'), ids(plain).join(','));
check('single word: the word is the word', /«زيت»/.test(plain.answer || ''), plain.answer);
const milk = await ask('milk', 'en');
check('single word, other language: milk is the milk', ids(milk)[0] === 'o-milk', ids(milk).join(','));
check('single word, other language: the brand rows stay in the answer', ids(milk).includes('o-hair'), ids(milk).join(','));

// 4. A toy is not the food it is shaped like, but only when the question asks for
//    food: the egg shelf is eggs, and "oyuncak" is still toys.
const eggs = await ask('yumurta', 'tr');
check('eggs: the egg comes before the toy egg', ids(eggs)[0] === 'o-egg', ids(eggs).join(','));
const toys = await ask('oyuncak', 'tr');
check('toys: a toy question still answers with toys', ids(toys)[0] === 'o-toy', ids(toys).join(','));
check('toys: the toy shelf is not emptied', ids(toys).length === 2, ids(toys).join(','));

// 5. A word the index does not hold still says so, and says nothing else.
// The wording changed on purpose: "No offers with zzzz" read like a catalogue talking to
// itself, so a miss now says it could not find it and offers the next step. What the test
// holds is the intent - the visitor is told it is missing, and no rows are invented.
const none = await ask('zzzz', 'en');
check('unknown word: not found, no rows', /could not find/i.test(none.answer || '') && ids(none).length === 0, none.answer);

if (fail.length) {
  console.log(`FAIL ${fail.length}`);
  for (const f of fail) console.log('  - ' + f);
  process.exit(1);
}
console.log(`ok ${pass}`);
