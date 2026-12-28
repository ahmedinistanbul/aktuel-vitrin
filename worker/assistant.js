// Rubi: product descriptions and open questions, both grounded in the snapshot.
import { MODEL, textOf } from './basket.js';
import { tokens, sameToken, hasToken, isStop, lexiconKeywords, LEX, norm } from './lexicon.js';

function extractJson(text) {
  if (!text) return null;
  const s = String(text).replace(/```json|```/g, '');
  const i = s.indexOf('{');
  const j = s.lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  try { return JSON.parse(s.slice(i, j + 1)); } catch { return null; }
}

// One plain line per product, in the three languages, generated once and cached.
export async function describeBatch(env, offers, size = 8) {
  const missing = offers.filter((o) => !o.desc || !o.desc.ar || !o.desc.en || !o.desc.tr);
  const todo = missing.slice(0, size);
  if (!todo.length) return { done: 0, remaining: 0 };
  const list = todo.map((o) => ({ id: o.id, name: o.title, brand: o.brand || '', size: o.unit || '' }));
  const sys = [
    'You describe Turkish supermarket products for a shopping site.',
    'For each item write one plain line in Arabic, English and Turkish saying what the product is and what it is for.',
    'Do not translate the brand, do not repeat the name, no prices. Max 12 words per language.',
    'Reply with JSON only: {"items":[{"id":"...","ar":"...","en":"...","tr":"..."}]}',
  ].join(' ');
  const r = await env.AI.run(MODEL, {
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: JSON.stringify(list) },
    ],
    max_tokens: 1400,
    temperature: 0.2,
  });
  const text = textOf(r);
  const out = extractJson(text);
  let done = 0;
  if (out && Array.isArray(out.items)) {
    for (const it of out.items) {
      const o = offers.find((x) => x.id === it.id);
      if (!o) continue;
      const ar = String(it.ar || '').trim().slice(0, 130);
      const en = String(it.en || '').trim().slice(0, 130);
      const tr = String(it.tr || '').trim().slice(0, 130);
      if (ar && en && tr) { o.desc = { ar, en, tr }; done++; }
    }
  }
  return { done, remaining: offers.filter((o) => !o.desc || !o.desc.ar || !o.desc.en || !o.desc.tr).length, text: text.slice(0, 600) };
}

// Every chain we read, named as data/chains.json names it. Six of them were here, so
// the other twenty-three reached the chat as their raw id ("cagri", "tarimkredi") and
// a shopper read a slug where a shop name belongs. A chain missing here still falls
// back to its id rather than to "undefined".
export const STORE_NAME = {
  a101: 'A101', bim: 'BİM', bizimtoptan: 'Bizim Toptan', cagri: 'Çağrı Market', carrefoursa: 'CarrefourSA',
  decathlon: 'Decathlon', flormar: 'Flormar', gratis: 'Gratis', gurmar: 'Gürmar', hakmar: 'Hakmar',
  hakmarexpress: 'Hakmar Express', happy: 'Happy Center', ikea: 'IKEA', karaca: 'Karaca', kimmarket: 'Kim Market',
  koctas: 'Koçtaş', macrocenter: 'Macrocenter', mediamarkt: 'MediaMarkt', metro: 'Metro', migros: 'Migros',
  mopas: 'Mopaş', onurmarket: 'Onur Market', rossmann: 'Rossmann', sok: 'Şok', tarimkredi: 'Tarım Kredi',
  teknosa: 'Teknosa', vatan: 'Vatan Bilgisayar', watsons: 'Watsons', yunus: 'Yunus Market',
};
// One shape for every item the chat hands back. The pages show the brand, the pack
// size, the discount, the end date and the per-unit price; the chat used to build its
// own object at eight places and dropped all five, so a brand that existed in the data
// arrived at the shopper as nothing. Any field the snapshot does not carry stays empty
// and renders as nothing, which is the harmless case.
const itemOf = (o) => ({
  id: o.id,
  title: o.title,
  store: o.store,
  store_name: STORE_NAME[o.store] || o.store,
  brand: o.brand || '',
  unit: o.unit || '',
  price: Math.round(o.price * 100) / 100,
  old_price: o.old_price || null,
  discount_pct: o.discount_pct == null ? null : o.discount_pct,
  unit_price: o.unit_price || null,
  valid: o.valid || null,
  image: o.image,
  url: o.url || '',
  desc: o.desc || null,
  category: o.category,
});

const LANGS = { ar: 'Arabic', en: 'English', tr: 'Turkish' };

// The same product reaches us more than once (BİM lists one product on several
// catalogue pages under different ids), so the same row must never be shown twice.
export const dedupe = (offers) => {
  const seen = new Map();
  for (const o of offers) {
    const key = o.store + '|' + tokens(o.title).join(' ');
    const had = seen.get(key);
    if (!had || (o.price || 0) < (had.price || 0)) seen.set(key, o);
  }
  return [...seen.values()];
};

// A model that fills its sentence with one word has stopped answering: "لدينا بيبي
// بيبي بيبي بيبي" is what a shopper screenshots, and the eight nappies behind it do not
// save it. Three of the same word in a row is not a sentence in any of the nine
// languages this answers in, so the answer is thrown away and the code-built one -
// which names the products and their prices - takes its place.
export const repeatsWord = (text) => {
  const words = String(text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  let run = 1;
  for (let i = 1; i < words.length; i += 1) {
    if (words[i] === words[i - 1]) {
      run += 1;
      if (run >= 3) return words[i];
    } else run = 1;
  }
  return '';
};

const NOT_COVERED = {
  ar: 'ما لقيت في عروض هذا الأسبوع حاجة مطابقة لسؤالك. أنا بجاوب من كتالوجات الأسبوع بس.',
  en: "I couldn't find a match in this week's offers. I answer only from this week's catalogues.",
  tr: 'Bu haftanın fırsatlarında sorunuza uyan bir ürün bulamadım. Yalnızca bu haftanın kataloglarından yanıt veriyorum.',

  de: 'In den Angeboten dieser Woche passt nichts zu Ihrer Frage. Ich antworte nur aus den Katalogen dieser Woche.',
  fr: 'Rien ne correspond à votre question dans les offres de cette semaine. Je réponds uniquement à partir des catalogues de cette semaine.',
  es: 'No hay nada que coincida con tu pregunta en las ofertas de esta semana. Solo respondo con los catálogos de esta semana.',
  fa: 'در پیشنهادهای این هفته چیزی مطابق پرسش شما نیست. من فقط از کاتالوگ‌های این هفته پاسخ می‌دهم.',
  ur: 'اس ہفتے کی پیشکشوں میں آپ کے سوال سے کچھ مطابق نہیں۔ میں صرف اسی ہفتے کے کیٹلاگ سے جواب دیتا ہوں۔',
  ru: 'В предложениях этой недели нет ничего похожего на ваш вопрос. Я отвечаю только по каталогам этой недели.',
};

// Asked for something the catalogue does not carry at all (chicken breast, when
// the week only has chicken nuggets). Say the match is not exact instead of
// presenting the nearest thing as the answer.
// One money format, the same as every card: Turkish grouping, comma decimals, ₺.
const tl = (v) => {
  try { return new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v) + ' \u20BA'; }
  catch (e) { return (Math.round(v * 100) / 100).toFixed(2).replace('.', ',') + ' \u20BA'; }
};

// The price a reader sees is written here, never by the model. A model asked in German
// answered "1.22 TRY" for a 122 TL product: a wrong price is worse than no answer, and
// the only way to be sure of a number is to print it from the catalogue ourselves.
// Decimals follow the language: comma in tr/de/es/fr/ru/fa/ur, dot in en, and a whole
// lira is printed without a decimal part at all.
export const moneyFor = (lang, v) => {
  const n = Math.round(Number(v) * 100) / 100;
  if (!Number.isFinite(n)) return '';
  const whole = Number.isInteger(n);
  const comma = ['tr', 'de', 'es', 'fr', 'ru', 'fa', 'ur', 'ar'].includes(lang);
  const body = whole ? String(n) : n.toFixed(2).replace('.', comma ? ',' : '.');
  return body + ' \u20BA';   // the same lira sign every card and every code-built answer prints
};
// One sentence per language: the product, its price and the chain it was read from.
export const PRICE_LINE = {
  ar: (t, p, st) => `${t} بسعر ${p}${st ? ` في ${st}` : ''}.`,
  en: (t, p, st) => `${t} costs ${p}${st ? ` at ${st}` : ''}.`,
  tr: (t, p, st) => `${t} ${p}${st ? `, ${st}` : ''}.`,
  ru: (t, p, st) => `${t} стоит ${p}${st ? ` в ${st}` : ''}.`,
  de: (t, p, st) => `${t} kostet ${p}${st ? ` bei ${st}` : ''}.`,
  fr: (t, p, st) => `${t} coûte ${p}${st ? ` chez ${st}` : ''}.`,
  es: (t, p, st) => `${t} cuesta ${p}${st ? ` en ${st}` : ''}.`,
  fa: (t, p, st) => `${t} ${p}${st ? ` در ${st}` : ''} است.`,
  ur: (t, p, st) => `${t} کی قیمت ${p}${st ? ` (${st})` : ''} ہے۔`,
};
// The sentence a model writes when it decides there is no match, per language. If the
// shortlist has the product, that sentence is wrong however it was produced.
const DENIAL = {
  ar: ['مفيش مطابقة', 'ما فيش مطابقة', 'لا يوجد عروض', 'ما لقيت'],
  en: ["don't have an exact match", 'no exact match', 'no matching'],
  tr: ['tam uyan', 'eşleşen ürün yok', 'yok'],
  de: ['keine genaue', 'keine Übereinstimmung'],
  fr: ['pas de correspondance', 'aucune correspondance'],
  es: ['no tengo una coincidencia', 'sin coincidencia'],
  fa: ['تطابق دقیقی ندارم', 'مطابقی نیست'],
  ur: ['بالکل مطابق نہیں', 'کوئی مطابق نہیں'],
  ru: ['точного совпадения', 'нет совпадений'],
};
// A script is not a language: English, Spanish and French are all Latin, so a model that
// answered a Spanish question in English passed the old check. The words that carry a
// language are its function words - the small ones a sentence cannot avoid - so each
// language is scored by how many of its own appear, and the answer has to score in the
// language that was asked and not lose to another one.
const FUNCTION_WORDS = {
  en: ['the', 'of', 'and', 'is', 'are', 'costs', 'cost', 'price', 'this', 'week', 'at', 'for', 'with', 'from', 'also', 'offer'],
  es: ['el', 'la', 'los', 'las', 'de', 'del', 'que', 'y', 'es', 'cuesta', 'precio', 'esta', 'semana', 'en', 'con', 'tambien', 'oferta'],
  fr: ['le', 'la', 'les', 'des', 'de', 'et', 'est', 'coute', 'coûte', 'prix', 'cette', 'semaine', 'pour', 'avec', 'aussi', 'offre'],
  de: ['der', 'die', 'das', 'und', 'ist', 'kostet', 'preis', 'diese', 'woche', 'fur', 'für', 'mit', 'bei', 'auch', 'angebot'],
  tr: ['ve', 'bir', 'icin', 'için', 'bu', 'hafta', 'fiyat', 'ile', 'en', 'ucuz', 'ayrica', 'ayrıca', 'teklif', 'tl'],
  ru: ['и', 'в', 'на', 'это', 'что', 'по', 'за', 'этой', 'недели', 'цена', 'стоит', 'ещё', 'еще', 'также', 'предложение'],
  ar: ['و', 'في', 'من', 'على', 'هذا', 'هذه', 'الأسبوع', 'سعر', 'بسعر', 'مع', 'كمان', 'عرض'],
  fa: ['و', 'در', 'از', 'این', 'است', 'قیمت', 'هفته', 'با', 'همچنین', 'پیشنهاد'],
  ur: ['اور', 'میں', 'کی', 'کا', 'ہے', 'قیمت', 'ہفتے', 'سے', 'نیز', 'پیشکش'],
};
export const langScore = (text, lang) => {
  const t = ' ' + String(text || '').toLowerCase().replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ') + ' ';
  return (FUNCTION_WORDS[lang] || []).reduce((n, w) => n + (t.includes(' ' + w + ' ') ? 1 : 0), 0);
};
export const looksLike = (lang, text) => {
  const mine = langScore(text, lang);
  const others = Object.keys(FUNCTION_WORDS).filter((l) => l !== lang).map((l) => langScore(text, l));
  const best = others.length ? Math.max(...others) : 0;
  // Another language scoring strictly higher is the case worth replacing: a Spanish
  // question answered in English.
  if (best > mine) return false;
  // Nothing scored anywhere - a bare "Isana Kürü 122 ₺, Rossmann." is Turkish and has no
  // function word to prove it. Keeping a sentence we cannot fault is better than
  // replacing a correct one; the check only speaks when it has evidence.
  if (mine === 0 && best === 0) return true;
  return mine >= best;
};

// Never deny a match and then list it: these say what the offers are, not that the
// question went unanswered.
const NO_EXACT = {
  ar: (list) => `ما فيش مطابقة بالظبط لسؤالك في عروض الأسبوع. أقرب اللي موجود: ${list}.`,
  en: (list) => `I don't have an exact match for that this week. The closest offers are: ${list}.`,
  tr: (list) => `Sorunuza tam uyan bir ürün bu hafta yok. En yakın fırsatlar: ${list}.`,
  // The five languages the chat took on 25 Dec. Without these the whole no-exact-match
  // answer fell through to English: a Persian "شیر دارید؟" listed süt offers under an
  // English sentence, which is the same defect the language whitelist had.
  de: (list) => `Dafür gibt es diese Woche keine genaue Übereinstimmung. Die nächsten Angebote sind: ${list}.`,
  fr: (list) => `Je n’ai pas de correspondance exacte cette semaine. Les offres les plus proches : ${list}.`,
  es: (list) => `No tengo una coincidencia exacta esta semana. Las ofertas más cercanas: ${list}.`,
  fa: (list) => `این هفته تطابق دقیقی ندارم. نزدیک‌ترین پیشنهادها: ${list}.`,
  ur: (list) => `اس ہفتے کوئی بالکل مطابق نہیں ملا۔ قریب ترین پیشکشیں: ${list}۔`,
  // Russian was the one language with no line here, so it fell through to the English
  // fallback: asked in Russian about a product we carry, the answer opened with
  // "I don't have an exact match". Measured 26 Dec on /api/ask.
  ru: (list) => `Точного совпадения на этой неделе нет. Ближайшие предложения: ${list}.`,
};

// The same sentence when a store was named: "Migros does not have that this week".
const STORE_MISS = {
  ar: (w, l) => `ما فيش ${w} في عروض هذا الأسبوع. أقرب اللي موجود: ${l}.`,
  en: (w, l) => `${w} does not have that this week. The closest offers are: ${l}.`,
  tr: (w, l) => `${w} bu hafta bunu getirmemiş. En yakın fırsatlar: ${l}.`,
  de: (w, l) => `${w} hat das diese Woche nicht. Die nächsten Angebote sind: ${l}.`,
  fr: (w, l) => `${w} ne l’a pas cette semaine. Les offres les plus proches : ${l}.`,
  es: (w, l) => `${w} no lo tiene esta semana. Las ofertas más cercanas: ${l}.`,
  fa: (w, l) => `${w} این هفته آن را ندارد. نزدیک‌ترین پیشنهادها: ${l}.`,
  ur: (w, l) => `${w} کے پاس یہ اس ہفتے نہیں ہے۔ قریب ترین پیشکشیں: ${l}۔`,
  ru: (w, l) => `В ${w} этого нет на этой неделе. Ближайшие предложения: ${l}.`,
};

// --- What the question is actually about ------------------------------------
//
// The catalogue is Turkish, so an Arabic or English question has to become
// Turkish product words (site/lexicon.js does that). A word is not enough on its
// own: "yağ" is in "Ayçiçek Yağı" (sunflower oil) and in "Yağ Sökücü Sprey"
// (grease remover), and "süt" is in "Süt" (milk) and in "Fön Sütü" (hair milk).
// So the words that name one product type are required together, and a food
// question never answers with a cleaning, pet or personal-care product.

// Words that name a compound product type: every token is required.
const COMPOUND = new Map([
  ['sunflower oil', [['aycicek', 'yag']]],
  ['oil', [['aycicek', 'yag']]],
  ['زيت', [['aycicek', 'yag']]],
  ['زيت عباد الشمس', [['aycicek', 'yag']]],
  ['زيت دوار الشمس', [['aycicek', 'yag']]],
  ['olive oil', [['zeytinyagi'], ['zeytin', 'yag']]],
  ['زيت زيتون', [['zeytinyagi'], ['zeytin', 'yag']]],
]);

// Entries that are not food. When one of these is what was asked for, the food
// filter below stays out of the way.
const NONFOOD_ASKED = new Set([
  'shampoo', 'شامبو', 'detergent', 'منظف', 'مسحوق غسيل', 'diapers', 'diaper', 'nappy', 'حفاضات', 'حفاض',
  'toilet paper', 'tissues', 'مناديل', 'مناديل ورقية', 'bleach', 'كلور', 'مبيض', 'deodorant', 'مزيل عرق',
  'razor', 'شفرات', 'ماكينة حلاقة', 'toothpaste', 'معجون اسنان', 'معجون أسنان', 'soap', 'صابون',
  'towel', 'منشفة', 'فوطة', 'baby', 'طفل', 'بيبي',
]);

// A food question must not be answered with these. Normalised tokens, so they
// match what tokens() produces ("Sökücü" -> "sokucu", "Fön" -> "fon").
const NONFOOD = new Set([
  'fon', 'sprey', 'sokucu', 'sampuan', 'deterjan', 'parfum', 'krem', 'losyon', 'yumusatici', 'temizleyici',
  'bulasik', 'camasir', 'sabun', 'tiras', 'jilet', 'islak', 'havlu', 'kagit', 'poset', 'pil', 'ampul',
  'kedi', 'kopek', 'kus', 'mama', 'pet', 'oyuncak', 'mutfak', 'tava', 'tencere', 'bardak', 'tabak',
  'saklama', 'oda', 'kokusu', 'deodorant', 'maske', 'gunes', 'nemlendirici', 'sac', 'boya', 'cila', 'kir',
  // sweets that borrow a staple's name ("Süpriz Yumurta" is a chocolate egg)
  'supriz', 'cikolata', 'gofret', 'jelibon', 'sakiz', 'draje', 'lokum', 'helva', 'kek', 'kurabiye', 'muffin', 'browni', 'waffle', 'cips',
]);
const SWEET_Q = /(chocolate|sweet|candy|cikolata|çikolata|حلويات|شوكولاتة|شكولاتة|حلو|tatlı|şeker|سكر|bonbon)/i;

// Things a shopper asks for that the catalogue may simply not have. If the
// question asks for one and nothing in the match carries it, say so instead of
// answering with the nearest product. Gluten matters: a wrong answer here is a
// health answer.
const ATTRIBUTES = [
  { q: /(gluten[-\s]?free|no gluten|بدون جلوتين|بدون غلوتين|خالي من الجلوتين|خالى من الجلوتين|جلوتين|glutensiz)/i, tr: 'glutensiz', label: { ar: 'خالي من الجلوتين', en: 'gluten-free', tr: 'glutensiz' } },
  { q: /(sugar[-\s]?free|no sugar|بدون سكر|خالي من السكر|sekersiz|şekersiz)/i, tr: 'sekersiz', label: { ar: 'بدون سكر', en: 'sugar-free', tr: 'şekersiz' } },
  { q: /(lactose[-\s]?free|no lactose|بدون لاكتوز|laktozsuz)/i, tr: 'laktozsuz', label: { ar: 'بدون لاكتوز', en: 'lactose-free', tr: 'laktozsuz' } },
  { q: /(\bvegan\b|نباتي)/i, tr: 'vegan', label: { ar: 'نباتي', en: 'vegan', tr: 'vegan' } },
];

const NO_ATTRIBUTE = {
  ar: (l) => `ما لقيت خيار ${l.ar} في عروض هذا الأسبوع.`,
  en: (l) => `There is no ${l.en} option in this week's offers.`,
  tr: (l) => `Bu haftanın fırsatlarında ${l.tr} bir ürün yok.`,
  de: (l) => `In den Angeboten dieser Woche gibt es keine Option ${l.de}.`,
  fr: (l) => `Il n’y a pas d’option ${l.fr} dans les offres de cette semaine.`,
  es: (l) => `No hay ninguna opción ${l.es} en las ofertas de esta semana.`,
  fa: (l) => `در پیشنهادهای این هفته گزینه‌ای ${l.fa} نیست.`,
  ur: (l) => `اس ہفتے کی پیشکشوں میں ${l.ur} کوئی آپشن نہیں ہے۔`,
  ru: (l) => `В предложениях этой недели нет варианта «${l.ru}».`,
};

// What shelf the asked product sits on. The catalogue's own categories are not
// reliable enough to filter on (a hair milk is filed as dairy), but they are a
// good tie-break: real milk over milk chocolate, chicken over chicken-shaped
// chocolate.
const CATEGORY_HINT = new Map([
  ['sunflower oil', 'pantry'], ['oil', 'pantry'], ['olive oil', 'pantry'], ['rice', 'pantry'],
  ['pasta', 'pantry'], ['flour', 'pantry'], ['sugar', 'pantry'], ['salt', 'pantry'], ['honey', 'pantry'],
  ['lentils', 'pantry'], ['chickpeas', 'pantry'], ['beans', 'pantry'], ['semolina', 'pantry'],
  ['mayonnaise', 'pantry'], ['ketchup', 'pantry'], ['tuna', 'pantry'], ['olives', 'pantry'],
  ['tea', 'drinks'], ['coffee', 'drinks'], ['juice', 'drinks'], ['cola', 'drinks'], ['water', 'drinks'],
  ['milk', 'dairy-breakfast'], ['cheese', 'dairy-breakfast'], ['yogurt', 'dairy-breakfast'],
  ['yoghurt', 'dairy-breakfast'], ['butter', 'dairy-breakfast'], ['egg', 'dairy-breakfast'], ['eggs', 'dairy-breakfast'],
  ['chicken', 'meat-deli'], ['meat', 'meat-deli'], ['beef', 'meat-deli'], ['lamb', 'meat-deli'], ['sausage', 'meat-deli'],
  ['bread', 'bakery'],
  ['chocolate', 'snacks'], ['biscuit', 'snacks'], ['cookies', 'snacks'], ['cereal', 'snacks'], ['nuts', 'snacks'], ['jam', 'snacks'],
  ['tomato', 'fruits-vegetables'], ['cucumber', 'fruits-vegetables'], ['potato', 'fruits-vegetables'],
  ['onion', 'fruits-vegetables'], ['banana', 'fruits-vegetables'], ['apple', 'fruits-vegetables'],
  ['orange', 'fruits-vegetables'], ['lemon', 'fruits-vegetables'],
  ['shampoo', 'personal-care'], ['soap', 'personal-care'], ['toothpaste', 'personal-care'],
  ['deodorant', 'personal-care'], ['razor', 'personal-care'],
  ['detergent', 'cleaning'], ['bleach', 'cleaning'], ['diapers', 'baby-kids'], ['diaper', 'baby-kids'],
  ['toilet paper', 'paper'], ['frozen', 'frozen'], ['ice cream', 'frozen'], ['towel', 'home-living'],
]);

// A store named in the question narrows the answer to that store.
const STORE_WORDS = [
  ['bim', /(\bbim\b|bİM|بيم)/i],
  ['sok', /(\bşok\b|\bsok\b|شوك)/i],
  ['bizimtoptan', /(bizim\s?toptan|بيزيم)/i],
  ['happy', /(happy\s?center|\bhappy\b|هابي)/i],
  ['migros', /(migros|ميجروس|ميغروس)/i],
  ['gratis', /(gratis|جراتيس|غراتيس)/i],
];

function phraseIn(hayTokens, phraseTokens) {
  for (let i = 0; i + phraseTokens.length <= hayTokens.length; i++) {
    let all = true;
    for (let k = 0; k < phraseTokens.length; k++) {
      if (!sameToken(phraseTokens[k], hayTokens[i + k])) { all = false; break; }
    }
    if (all) return true;
  }
  return false;
}

// One product word against one title word. A title word may carry a Turkish
// suffix (süt -> sütlü) but may not be a shorter, different word: "zeytin"
// (olive) must not satisfy "zeytinyağı" (olive oil).
function wordMatch(t, p) {
  if (t === p) return true;
  if (!sameToken(t, p)) return false;
  // sameToken also accepts a title word that is a truncation of the query word
  // ("zeytin" for "zeytinyağı"); a different product, so reject that unless the
  // two differ by a letter or two.
  if (p.startsWith(t) && p !== t) return p.length - t.length <= 2;
  return true;
}

// Every lexicon entry the question touches, with the Turkish phrases that would
// satisfy it. A compound type needs all of its words; a synonym list needs one.
// Arabic glues its conjunctions on: "وحليب" is "و" + "حليب". Match the bare word
// as well, or "أرخص زيت وحليب وبيض وخبز" only sees the first product.
// Generic tail words that describe the assortment, not the product: a title ending
// in one of these still names the product in the word before it.
//
// This list will grow. When a product goes missing from an answer, ask first
// whether its title ends in a generic word like these - "Yeşil Zeytin Çeşitleri"
// (63,00) was invisible for exactly that reason - and only then whether the
// matcher is broken.
const GENERIC_TAIL = new Set(['cesitleri', 'cesit', 'set', 'seti', 'paket', 'paketi', 'karisik', 'assorti', 'secme', 'secilmis', 'cesitler']);

const stripArPrefix = (t) => {
  if (t.length <= 3) return t;
  // "للحليب" is "ل"+"ال"+"حليب": the article and its preposition arrive together,
  // so a single-character strip leaves a word the dictionary does not know.
  if (/^(لل|بال|كال|فال|وال|ال)/.test(t)) {
    const rest = t.slice(2);
    // "للبن" strips two ways: "بن" (coffee) and "لبن" (milk), and both are words, so the
    // first strip won and a question about milk was answered with 137 coffee rows. When
    // both readings are known, the longer one is the word being asked about.
    const bare = /^[وفبكل]/.test(t) ? t.slice(1) : '';
    const restOk = inVocab(rest) || QTY_UNIT.has(rest) || FILLER.has(rest);
    const bareOk = bare.length > rest.length && (inVocab(bare) || QTY_UNIT.has(bare) || FILLER.has(bare));
    if (bareOk && (!restOk || bare.length > rest.length)) return bare;
    // A two-letter stub is almost never the word: "للبن" left "بن" (coffee) and answered
    // 137 coffee rows to a question about milk. The longer reading is taken when the stub
    // is that short, even when the dictionary does not list it - the index may.
    if (restOk && rest.length <= 2 && bare.length > rest.length) return bare;
    if (restOk) return rest;
  }
  if (!/^[وفبكل]/.test(t)) return t;
  const bare = t.slice(1);
  // "وحليب" is "و"+"حليب", but "كيلو" is not "ك"+"يلو": strip only when what is
  // left is a word the dictionary knows.
  return (inVocab(bare) || QTY_UNIT.has(bare) || FILLER.has(bare)) ? bare : t;
};

function matchEntries(text) {
  const qt = tokens(text);
  // A word the catalogue uses is not a typo, however close it looks to a dictionary
  // word: "koza" is a brand here and must not become "kola".
  const fixable = (w) => (TITLE_VOCAB && TITLE_VOCAB.has(w) ? w : (correctWord(w) || w));
  const variants = [qt, qt.map(stripArPrefix), qt.map(fixable)];
  const found = [];
  if (!qt.length) return found;
  for (const entry of LEX) {
    for (const q of entry.q) {
      const pt = tokens(q);
      if (pt.length && variants.some((v) => phraseIn(v, pt))) { found.push({ q, pt, entry }); break; }
    }
  }
  // A Turkish question ("süt", "tavuk") has no lexicon phrase of its own: the
  // question words are already the catalogue words, so match them against each
  // entry's Turkish list and give the entry the same treatment.
  for (const entry of LEX) {
    if (found.some((f) => f.entry === entry)) continue;
    const compoundTr = COMPOUND.get(norm(entry.q[0]));
    const alts = compoundTr || entry.tr.map((t) => tokens(t)).filter((a) => a.length);
    for (const pt of alts) {
      if (!pt.length) continue;
      if (pt.every((p) => variants.some((v) => v.some((w) => wordMatch(w, p))))) { found.push({ q: entry.q[0], pt, entry, turkish: true }); break; }
    }
  }
  // A bare Turkish head word on its own: "yağ" is the oil shelf, the same as
  // "ayçiçek yağı". The catalogue spells the shelf that way ("Ayçiçek Yağı"), so
  // the single word has to resolve too, or the Turkish question silently drops
  // the product the Arabic and English one keeps.
  for (const entry of LEX) {
    if (found.some((f) => f.entry === entry)) continue;
    for (const t of entry.tr) {
      const pt = tokens(t);
      if (pt.length !== 1) continue;
      const covered = found.some((f) => f.pt.some((x) => sameToken(x, pt[0])));
      if (covered) continue;
      if (variants.some((v) => v.some((w) => wordMatch(w, pt[0])))) {
        found.push({ q: entry.q[0], pt, entry, turkish: true, weak: true });
        break;
      }
    }
  }
  // "زيت زيتون" also contains "زيت", and "olive oil" contains "oil": keep the
  // longer phrase and drop the shorter one it swallows, or olive oil would
  // answer with sunflower oil.
  const kept = found.filter((a) => !found.some((b) => b !== a && b.pt.length > a.pt.length
    && a.pt.every((t) => b.pt.some((u) => sameToken(t, u)))));
  const mapped = kept.map((m) => {
    const compound = COMPOUND.get(norm(m.q));
    const phrases = compound || m.entry.tr.map((t) => tokens(t)).filter((a) => a.length);
    const hintKey = norm(m.turkish ? m.entry.q[0] : m.q);
    return { q: m.q, pt: m.pt, phrases, nonFood: NONFOOD_ASKED.has(m.q), hintKey, compound: Boolean(compound) };
  });
  // "olive oil" also matches the olives entry, because "zeytin" sits inside
  // "zeytinyağı". When a compound type matched, drop the entry whose words it
  // already contains, or one product would be counted as two.
  const compoundTokens = new Set();
  for (const k of mapped) if (k.compound) for (const ph of k.phrases) for (const t of ph) compoundTokens.add(t);
  return mapped.filter((k) => k.compound
    || !k.phrases.every((ph) => ph.every((t) => compoundTokens.has(t))));
}

// A word one or two letters off a dictionary word is a typo, not a product the
// catalogue lacks: "sunflour" is "sunflower", "زيتت" is "زيت".
const VOCAB = (() => {
  const out = new Set();
  for (const e of LEX) {
    for (const q of e.q) for (const t of tokens(q)) out.add(t);
    for (const t of e.tr) for (const x of tokens(t)) out.add(x);
  }
  return new Set(out);
})();

function editDistance(a, b, cap) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = cur[0];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > cap) return cap + 1;
    prev = cur;
  }
  return prev[b.length];
}

const inVocab = (w) => VOCAB.has(w);

function correctWord(w) {
  if (!w || w.length < 4) return null;
  const cap = w.length <= 6 ? 1 : 2;
  let best = null;
  let bd = cap + 1;
  for (const v of VOCAB) {
    if (Math.abs(v.length - w.length) > cap) continue;
    const d = editDistance(w, v, cap);
    if (d < bd) { bd = d; best = v; }
  }
  return bd <= cap ? best : null;
}

// Question scaffolding, not product words: "which store has the cheapest oil"
// must not report "store" as a product the catalogue lacks.
const FILLER = new Set([
  'store', 'stores', 'shop', 'shops', 'chain', 'chains', 'market', 'markets', 'supermarket', 'available',
  'sell', 'sells', 'selling', 'carry', 'carries', 'find', 'looking', 'look', 'list', 'all', 'any', 'whole',
  'متجر', 'متاجر', 'محل', 'سلسلة', 'فين', 'اين', 'أي', 'اي', 'افضل', 'عرضكم', 'عنده', 'عندها', 'عندهم', 'فيه', 'فيها',
  'hangi', 'market', 'magaza', 'zincir', 'nerede', 'satiliyor', 'bulunur', 'hepsi',
  // what people actually type, in dialect and in shorthand
  'بكام', 'كام', 'ايه', 'إيه', 'عاوز', 'عايزه', 'عاوزة', 'عاوزين', 'عايزين', 'منهم', 'منها', 'دول', 'دي', 'ده',
  'هؤلاء', 'هذولا', 'تاني', 'كمان', 'برضه', 'بس', 'يعني', 'طيب', 'لو', 'سمحت', 'بعد',
  'those', 'these', 'them', 'ones', 'that', 'same', 'again', 'also', 'too', 'please',
  'bunlar', 'şunlar', 'onlar', 'aynı', 'tekrar', 'tane', 'adetli',
  // A discount is not a product. "deterjan indirimi var mı" answered "Sorunuza tam uyan
  // bir ürün bu hafta yok" and then listed three detergents: a sentence that denies
  // what the next line does, which is the same fault as the cat food under "dana".
  'indirim', 'indirimi', 'indirimli', 'indirimde', 'kampanya', 'kampanyali', 'kampanyası',
  'discount', 'discounts', 'deal', 'deals', 'cheap', 'cheapest', 'price', 'prices',
  'خصم', 'خصومات', 'تخفيض', 'تخفيضات',
]);

// A number and a unit are a quantity, not a product name.
const NUM_Q = /^[0-9\u0660-\u0669\u06f0-\u06f9]+([.,][0-9\u0660-\u0669\u06f0-\u06f9]+)?$/;
const QTY_UNIT = new Set([
  'kilo', 'kilos', 'kilogram', 'kiloğram', 'kilogramı', 'kg', 'gram', 'grams', 'gr', 'g',
  'litre', 'liter', 'lt', 'l', 'ml', 'cl', 'pack', 'packs', 'packet', 'packets', 'box', 'boxes', 'bottle', 'bottles',
  'كيلو', 'كيلوجرام', 'كيلوغرام', 'جرام', 'غرام', 'جم', 'لتر', 'مل', 'علبة', 'علبه', 'كيس', 'باكيت', 'كرتونة', 'حبة',
  'kutu', 'paket', 'şişe', 'sise', 'koli', 'adet',
]);
const isQuantityWord = (w) => NUM_Q.test(w) || QTY_UNIT.has(w);

// "2 كيلو أرز" is a quantity, and a shopper wants the money for it, not the
// shelf price. Only arithmetic over the pack size the catalogue states.
const AR2LAT = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };
const lat = (x) => String(x == null ? '' : x).replace(/[٠-٩۰-۹]/g, (c) => AR2LAT[c] || c);
const QTY_RE = /(\d+(?:[.,]\d+)?)\s*(kg|kilos?|kilogram|kiloğram|gram|grams|gr|g|lt|litres?|liters?|l|ml|cl|كيلو|كيلوجرام|كيلوغرام|جرام|غرام|جم|لتر|مل)/i;

function toBase(n, u) {
  const x = Number(String(n).replace(',', '.'));
  if (!Number.isFinite(x)) return null;
  if (/^(kg|kilo|kilos|kilogram|kiloğram|كيلو|كيلوجرام|كيلوغرام)$/i.test(u)) return { dim: 'mass', base: x * 1000 };
  if (/^(g|gr|gram|grams|جرام|غرام|جم)$/i.test(u)) return { dim: 'mass', base: x };
  if (/^(lt|litre|litres|liter|liters|l|لتر)$/i.test(u)) return { dim: 'vol', base: x * 1000 };
  if (/^(ml|مل)$/i.test(u)) return { dim: 'vol', base: x };
  if (/^(cl)$/i.test(u)) return { dim: 'vol', base: x * 10 };
  return null;
}

function parseQty(text) {
  const m = lat(text).match(QTY_RE);
  if (!m) return null;
  const b = toBase(m[1], m[2]);
  return b ? { ...b, label: m[0] } : null;
}

function parseSize(unit) {
  const m = lat(unit || '').match(/(\d+(?:[.,]\d+)?)\s*(kg|g|gr|lt|l|ml|cl)/i);
  if (!m) return null;
  return toBase(m[1], m[2]);
}

function qtyLine(o, qty, lang) {
  if (!qty) return '';
  const size = parseSize(o.unit);
  if (!size || size.dim !== qty.dim || !size.base) return '';
  const packs = Math.max(1, Math.ceil(qty.base / size.base));
  const total = Math.round(packs * o.price * 100) / 100;
  const unit = o.unit ? ` (${o.unit})` : '';
  if (lang === 'ar') return ` لـ ${qty.label}: ${packs} × ${o.title}${unit} = ${tl(total)}.`;
  if (lang === 'tr') return ` ${qty.label} için: ${packs} × ${o.title}${unit} = ${tl(total)}.`;
  return ` For ${qty.label}: ${packs} × ${o.title}${unit} = ${tl(total)}.`;
}

const arMatches = (n) => {
  if (n === 1) return 'عرض مطابق';
  if (n === 2) return 'عرضين مطابقين';
  if (n >= 3 && n <= 10) return `${n} عروض مطابقة`;
  return `${n} عرض مطابق`;
};

let IDX_MEMO = null;
// Every word the catalogue's own titles use. A question word that appears here is
// not a typo: "Koza" is a brand in this week's offers, and correcting it to "kola"
// turned a pyjama question into a cola question.
let TITLE_VOCAB = null;
// The product words the catalogue actually uses as the head of a title. Only these
// can decide the type of a question; a word that merely appears in a title ("Milk"
// in a hair serum) must not.
let HEAD_VOCAB = null;

// The packed index is a cache of a catalogue, and it must never outlive the code
// that built it: a change to the tokenizer or to this layout against an unchanged
// catalogue would otherwise read back an index made by the old code. Bump the
// format version whenever either changes, and the old keys simply stop matching.
const IDX_FORMAT = 3;
const bucketOf = (w) => stripArPrefix(w).slice(0, 3);
export function indexKey(generated_at, count) {
  return 'idx:v' + IDX_FORMAT + ':' + String(generated_at || '') + '|' + count;
}

// Build and pack the index from an offers array. Exported so the publishing
// pipeline can write it once at publish time: the worker then only ever reads it,
// and no request - not even the first after a publish - pays the full build.
export function packedIndex(offers) {
  const t = new Map();
  const b = new Map();
  const c = new Map();
  for (const o of offers) {
    const words = new Set();
    for (const w of tokens(o.title || '')) words.add(w);
    for (const w of tokens(o.desc ? [o.desc.tr, o.desc.en, o.desc.ar].filter(Boolean).join(' ') : '')) words.add(w);
    for (const w of words) {
      const bk = bucketOf(w);
      let bs = b.get(bk); if (!bs) b.set(bk, bs = []); bs.push(o.id);
      let ex = t.get(w); if (!ex) t.set(w, ex = []); ex.push(o.id);
    }
    let cat = c.get(o.category); if (!cat) c.set(o.category, cat = []); cat.push(o.id);
  }
  // The five fields a result needs, per offer, in one table. Without this the worker
  // had to parse the 5.5MB snapshot before it could name a price, which is what
  // answered 503 (error 1102) to most questions on the free plan.
  const r = offers.map((o) => [o.id, o.title || '', o.brand || '', Math.round((o.price || 0) * 100) / 100,
    o.old_price || 0, o.discount_pct || 0, o.store, o.unit || '', o.category || 'other']);
  return { t: [...t], b: [...b], c: [...c], r };
}

// A packed index carries enough to answer without the snapshot. The pipeline writes
// one pointer key so a request reads two small keys instead of the whole catalogue.
export const IDX_POINTER = 'chat:idx:current';

export function offersFromPacked(packed, generated_at) {
  if (!packed || !Array.isArray(packed.r)) return null;
  const offers = packed.r.map(([id, title, brand, price, old_price, discount_pct, store, unit, category]) => ({
    id, title, brand, price, old_price: old_price || null, discount_pct: discount_pct || null,
    store, unit, category, valid: null, source: 'catalogue', image: null, url: '', desc: null,
  }));
  return { generated_at, offers };
}

// ---- shelves ---------------------------------------------------------------
// The build publishes /data/shelves.json: for each alias group, the names that open
// it, the categories those names agree on, and the offers on the shelf. It is the
// authority for which category a question may draw from, so a word in one language
// cannot pull offers out of an unrelated category - "عندك ميه؟" answered with an
// "Old Spice White Water" shower gel because the scorer matched the English word
// inside product titles across the whole catalogue.
//
// Read from KV first (the build writes shelves:v1 next to chat:meta:v1), then from
// the site's own path once per isolate. If neither answers, there is no shelf: the
// chat keeps its old word matching and says so in the log rather than inventing one.
let SHELVES_MEMO = null;
let SHELVES_MISSING_LOGGED = false;
// The ids a shelf opens are split across buckets: the whole shelf file is 1,549 KB and
// a KV value takes 1 MB, so one key never reached the chat at all. The keys that match a
// question stay in one 93 KB index; a bucket is read only when its shelf is the one the
// question landed on, and it is kept for the life of the isolate.
const SHELF_BUCKETS = new Map();
export async function loadShelves(env) {
  if (SHELVES_MEMO) return SHELVES_MEMO;
  let doc = null;
  try { doc = await env.DEALS.get('shelves:v2:index', 'json'); } catch (e) { doc = null; }
  if (!doc) {
    try { doc = await env.DEALS.get('shelves:v1', 'json'); } catch (e) { doc = null; }
  }
  if (!doc) {
    try {
      const r = await fetch('https://aktuel-vitrin.pages.dev/data/shelves.json');
      const t = r.ok ? await r.text() : '';
      if (t && t.trim().startsWith('{')) doc = JSON.parse(t);
    } catch (e) { doc = null; }
  }
  if (!doc || !Array.isArray(doc.groups) || !doc.groups.length) {
    if (!SHELVES_MISSING_LOGGED) {
      SHELVES_MISSING_LOGGED = true;
      console.log('shelves: no shelf file at runtime (kv shelves:v1 and /data/shelves.json both empty) - falling back to word matching');
    }
    return null;
  }
  SHELVES_MEMO = doc;
  return doc;
}

// The offers of one shelf, from the bucket the index points at. A doc that carries its
// ids inline (the site's own /data/shelves.json, and shelves:v1) needs none of this.
export async function loadShelfIds(env, shelf) {
  if (!shelf) return [];
  if (Array.isArray(shelf.ids)) return shelf.ids;
  if (!shelf.b) return [];
  let bucket = SHELF_BUCKETS.get(shelf.b);
  if (!bucket) {
    try { bucket = await env.DEALS.get(shelf.b, 'json'); } catch (e) { bucket = null; }
    if (bucket) SHELF_BUCKETS.set(shelf.b, bucket);
  }
  const ids = bucket && bucket.ids ? bucket.ids[String(shelf.i)] : null;
  shelf.ids = Array.isArray(ids) ? ids : [];
  return shelf.ids;
}

// The group whose keys name this question. A key matches when every one of its words
// is in the question, so "içme suyu" beats "su" and "ميه" opens the water shelf. The
// longest matching key wins; on a tie the shelf with more offers wins, because that
// is the one the question is more likely to be about.
export function shelfFor(doc, question, extraWords) {
  if (!doc || !Array.isArray(doc.groups)) return null;
  const words = new Set(tokens(String(question || '')).flatMap((w) => [w, stripArPrefix(w)]));
  // The Turkish name of what was asked, when the caller knows it: the shelf keys are
  // written in Arabic, English and Turkish, so a question in German or Spanish reached
  // no shelf at all and answered from the word index with a different count.
  for (const w of (Array.isArray(extraWords) ? extraWords : [])) {
    const t = norm(String(w || ''));
    if (!t) continue;
    words.add(t);
    words.add(stripArPrefix(t));
  }
  let best = null;
  for (const g of doc.groups) {
    for (const key of g.keys || []) {
      const kt = tokens(String(key || ''));
      if (!kt.length) continue;
      if (!kt.every((t) => words.has(t) || words.has(stripArPrefix(t)))) continue;
      const n = kt.length;
      if (!best || n > best.n) { best = { g, n }; continue; }
      if (n !== best.n) continue;
      // Same key length: the narrower shelf is the one being asked about. "بيبي" is a
      // key of the nappy group (1 category, 37 offers), of "bebek" (8 categories, 178,
      // toys included) and of "baby" (10 categories, 478). More offers used to win, so
      // the question came back with a fabric softener and a doll. Fewest categories
      // first, then fewest offers.
      // A shelf in the split index carries its offer count in n, not its ids: the ids
      // live in a bucket that is only read for the shelf the question landed on.
      const countOf = (x) => (Array.isArray(x.ids) ? x.ids.length : (x.n || 0));
      const a = (g.cats || []).length, b = (best.g.cats || []).length;
      if (a < b || (a === b && countOf(g) < countOf(best.g))) best = { g, n };
    }
  }
  return best ? best.g : null;
}

// The offers a shelf allows: exactly the shelf, and nothing else.
//
// It used to merge in every row of a shelf's categories whose title carried one of its
// Turkish names, to recover rows the build's own list cut short. That merge is what
// defeated the tie-break: the nappy shelf holds 37 offers in one category, "bebek" is in
// every doll title in that category, and a question that picked the nappy shelf answered
// 147 dolls. The answer line said 147 for a shelf that holds 37.
//
// The build's ids are the whole shelf (it intersects the categories its names agree on,
// then adds the rows of the other-language names inside those categories), so the pool is
// the ids. A wider meaning - the Arabic word for baby can mean nappies or dolls - is a
// second shelf with its own name, never a silent merge into the narrow one.
export function shelfPool(catalogue, shelf) {
  if (!shelf || !Array.isArray(catalogue)) return catalogue;
  const ids = new Set(shelf.ids || []);
  const cats = new Set(shelf.cats || []);
  if (!ids.size && !cats.size) return catalogue;
  if (ids.size) return catalogue.filter((o) => ids.has(o.id));
  return catalogue.filter((o) => cats.has(o.category));
}

export async function ask(env, snapshot, question, lang, history, prevIds, ctx) {
  const catalogue = dedupe(snapshot.offers || []);
  // The shelf is the authority for which categories this question may draw from, and
  // it is applied to the catalogue itself rather than to one pool further down: a
  // narrower pool still let the dictionary's own word matching reach a shower gel
  // called "White Water" for "عندك ميه؟". With the shelf applied here, every path
  // below - dictionary, ranked, fallback, comparison - can only see the shelf.
  const shelves = await loadShelves(env);
  const shelf = shelfFor(shelves, question);
  // One KV read for the shelf the question landed on, never for the other 698.
  if (shelf && !Array.isArray(shelf.ids)) await loadShelfIds(env, shelf);
  const offers = shelf ? shelfPool(catalogue, shelf) : catalogue;
  const turns = (history || [])
    .filter((m) => m && typeof m.content === 'string' && m.content.trim())
    .slice(-4)
    .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content).slice(0, 300) }));
  const recentUser = turns.filter((m) => m.role === 'user').map((m) => m.content).join(' ');
  const answered = (text) => ({ answer: text, items: [], model: false, modelError });

  if (!offers.length) return answered(NOT_COVERED[lang] || NOT_COVERED.en);

  // 1) the question -> Turkish search words, a category hint, and for a comparison
  //    the two things being compared
  const hintSys = 'You convert a shopper question about Turkish supermarket offers into JSON: {"keywords":["turkish words to search product titles"],"categories":["one of: fruits-vegetables, meat-deli, dairy-breakfast, bakery, frozen, pantry, snacks, drinks, personal-care, baby-kids, cleaning, paper, pets, clothing, home-living, supplements, ready-food, other"],"kind":"list|compare|recipe|cheapest|other","subjects":["turkish words for the first thing","turkish words for the second thing"]}. subjects is empty unless kind is compare. Use the earlier turns to understand the latest question. Reply with JSON only.';
  let hint = null;
  let model = false;
  let modelError = null;
  try {
    const r = await env.AI.run(MODEL, {
      messages: [
        { role: 'system', content: hintSys },
        ...turns,
        { role: 'user', content: `${question}\n(asked in ${LANGS[lang] || 'English'})` },
      ],
      max_tokens: 160,
      temperature: 0.1,
    });
    hint = extractJson(textOf(r));
    model = Boolean(hint);
  } catch (e) { hint = null; modelError = String((e && e.message) || e); }

  const kind = (hint && hint.kind) || 'list';
  const cats = new Set((hint && hint.categories) || []);
  const entries = matchEntries(`${question} ${recentUser}`).sort((a, b) => b.pt.length - a.pt.length);
  const keywords = [...new Set([...((hint && hint.keywords) || []).map((w) => String(w))].filter(Boolean))];
  const qWords = [...new Set(tokens(question).flatMap((w) => [w, stripArPrefix(w)]))].filter((w) => w.length > 2 && !isStop(w));
  // A fallback that only runs when the dictionary is silent is invisible to any
  // test that uses dictionary words: "kedi" answered, "Kedi Maması Tavuklu" did
  // not, because the flavour word made the dictionary non-silent. Two bugs tonight
  // (this one and the parfüm one) lived in the seam between the path and the
  // fallback, and neither was findable from inside either half.
  // Nothing in the dictionary matched the question. Fall back to the words the
  // catalogue itself uses: a question about something the dictionary has never
  // heard of ("pijama takımı") can still reach a title whose product word it
  // shares. Nothing is invented here - the words come from the question, and the
  // title has to contain one of them in its head or tail for anything to answer.
  if (!entries.length && qWords.length) {
    for (const w of qWords.slice(0, 4)) entries.push({ q: [w], phrases: [[w]], pt: [], nonFood: NONFOOD.has(w) });
  }
  const cheapAsked = /(cheapest|cheaper|cheap|أرخص|ارخص|الارخص|الأرخص|رخيص|ucuz|en ucuz)/.test(String(question).toLowerCase());
  // A non-food question is recognised by any word it uses, not only by a lexicon
  // entry: "Saç Spreyi" and "Avantaj Paketi" carried the answer past the NONFOOD
  // filter as if the shopper had asked for food, and every matching offer was
  // dropped by the rule that exists to keep food questions food-only.
  const asksNonFood = entries.some((e) => e.nonFood)
    || qWords.some((w) => [...NONFOOD].some((n) => sameToken(w, n)));
  const storeAsked = (STORE_WORDS.find(([, re]) => re.test(String(question))) || [null])[0];
  const storesAsked = STORE_WORDS.filter(([, re]) => re.test(String(question))).map(([id]) => id);
  // "and the cheapest of those?" has no product of its own: it points at the
  // previous answer. The page sends those ids back with the question.
  const pointsBack = /(those|these|them|ones|منهم|منها|دول|هؤلاء|بينهم|bunlar|onlar|şunlar)/i.test(String(question));
  const carried = Array.isArray(prevIds) ? offers.filter((o) => prevIds.includes(o.id)) : [];
  const pool = carried.length && (pointsBack || !entries.length)
    ? carried
    : storeAsked ? offers.filter((o) => o.store === storeAsked) : offers;

  const UNITS = new Set(['l', 'lt', 'ml', 'cl', 'kg', 'g', 'gr', 'adet', 'li', 'x', 'pk', 'paket', 'kutu', 'sise', 'teneke', 'koli', 'demet', 'top', 'rulo', 'm', 'cm', 'mm', 'gr', 'lt']);
  // Tokenising a title is the hot path: one question touches hundreds of offers,
  // and the Worker has a hard CPU ceiling. Cache both sides per request.
  const titleCache = new Map();
  const aboutCache = new Map();
  const titleOf = (o) => {
    let t = titleCache.get(o.id);
    if (!t) { t = tokens(o.title || ''); titleCache.set(o.id, t); }
    return t;
  };
  // The product type is the last real word of a Turkish title, past the size:
  // "Ülker Ayçiçek Yağı 1 L" ends in "yağı", not in "1 L".
  const headOf = (o) => {
    const t = titleOf(o).filter((w) => !UNITS.has(w) && !/^\d+([.,]\d+)?$/.test(w) && !/^%/.test(w));
    // A generic tail word is not the product type: "Yeşil Zeytin Çeşitleri" is
    // olives in varieties, not a different product, and treating "çeşitleri" as
    // the head word dropped the cheapest olives in the catalogue.
    let end = t.length;
    while (end > 0 && GENERIC_TAIL.has(t[end - 1])) end--;
    return t.slice(Math.max(0, end - 2), end);
  };
  const aboutOf = (o) => {
    let t = aboutCache.get(o.id);
    if (!t) { t = tokens(o.desc ? [o.desc.tr, o.desc.en, o.desc.ar].filter(Boolean).join(' ') : ''); aboutCache.set(o.id, t); }
    return t;
  };
  const phraseScore = (o, ph) => {
    const t = titleOf(o);
    if (ph.every((p) => t.some((w) => wordMatch(w, p)))) return ph.length >= 2 ? 4 : 2;
    const d = aboutOf(o);
    if (d.length && ph.every((p) => d.some((w) => wordMatch(w, p)))) return 1;
    return 0;
  };

  const hintCats = new Set(entries.map((e) => (e.hintKey ? CATEGORY_HINT.get(e.hintKey) : null)).filter(Boolean));
  const exactOf = (o, e) => {
    const t = titleOf(o);
    return e.phrases.reduce((n, ph) => n + (ph.every((p) => t.includes(p)) ? 1 : 0), 0);
  };
  // One index per request: bucket every title and description token, and keep the
  // offers per category. A question then looks up candidates instead of scoring
  // all 862 offers, which is what pushed a four-product question over the Worker
  // CPU limit. Matching itself is unchanged - the same wordMatch decides.
  const poolSet = new Set(pool);
  const poolIds = new Set(pool.map((o) => o.id));
  // The index depends only on the catalogue, never on the question. Build it once
  // per isolate (memo keyed by generated_at) and read a packed copy from KV when a
  // cold isolate has none. The publishing pipeline writes that copy at publish time,
  // so a cold isolate normally reads instead of tokenising 862 offers.
  // The packed index belongs to the catalogue, not to this question. `offers` is
  // already narrowed by the shelf here, so keying on its length asked KV for a
  // 157-row milk index while the pipeline had packed 18,508 rows under the catalogue
  // count - a permanent miss that also wrote a shelf-sized blob back under the wrong
  // key on every cold isolate. The key and the pack both come from the whole
  // catalogue; the shelf narrows the candidates afterwards, through poolIds.
  const idxKey = indexKey(snapshot.generated_at, catalogue.length);
  let tokIndex, exactIndex, byCat;
  if (IDX_MEMO && IDX_MEMO.key === idxKey) {
    ({ tokIndex, exactIndex, byCat } = IDX_MEMO);
  } else {
    const byId = new Map(catalogue.map((o) => [o.id, o]));
    let packed = null;
    try { if (env && env.DEALS) packed = await env.DEALS.get(idxKey, 'json'); } catch (e) { packed = null; }
    if (!packed || !Array.isArray(packed.t) || !Array.isArray(packed.b) || !Array.isArray(packed.c)) {
      packed = packedIndex(catalogue);
      try {
        if (env && env.DEALS) {
          const write = env.DEALS.put(idxKey, JSON.stringify(packed), { expirationTtl: 604800 });
          // waitUntil, not fire-and-forget: an unawaited promise can be cancelled when the
          // request ends, which would leave every cold isolate rebuilding the index while
          // the code looked correct. Without a ctx the write is awaited instead.
          if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(write); else await write;
        }
      } catch (e) {}
    }
    // Rehydrate against THIS request's offers, so membership checks that compare
    // objects still hold. Filtering by id was not enough once a memo was involved:
    // see the poolIds filter below.
    const pick = (ids) => new Set(ids.map((i) => byId.get(i)).filter(Boolean));
    tokIndex = new Map(); exactIndex = new Map(); byCat = new Map();
    for (const [w, ids] of packed.t) exactIndex.set(w, pick(ids));
    for (const [bk, ids] of packed.b) tokIndex.set(bk, pick(ids));
    for (const [cat, ids] of packed.c) byCat.set(cat, ids.map((i) => byId.get(i)).filter(Boolean));
    TITLE_VOCAB = new Set(packed.t.map(([w]) => w));
    HEAD_VOCAB = new Set(offers.map((o) => { const h = headOf(o); return h.length ? h[h.length - 1] : ''; }).filter(Boolean));
    IDX_MEMO = { key: idxKey, tokIndex, exactIndex, byCat };
  }
  const candidatesFor = (words) => {
    const out = new Set();
    for (const w of words) {
      const ex = exactIndex.get(w);
      if (ex) for (const o of ex) out.add(o);
      const bs = tokIndex.get(bucketOf(w));
      if (bs) for (const o of bs) out.add(o);
      // A word shorter than the bucket ("un", "et") can still be the stem of a
      // longer one, so sweep the buckets that start with it.
      if (w.length < 3) for (const [k, v] of tokIndex) if (k.startsWith(w)) for (const o of v) out.add(o);
    }
    return out;
  };

  const scoreOf = (o, kws, words) => {
    let s = 0;
    // A named product type is the strongest signal there is, and a compound one
    // ("ayçiçek yağı") beats a single shared word ("yağ").
    for (const e of entries) for (const ph of e.phrases) s = Math.max(s, phraseScore(o, ph));
    const t = titleOf(o);
    const d = aboutOf(o);
    for (const k of kws) {
      const kt = tokens(k);
      if (!kt.length) continue;
      if (kt.every((x) => t.some((w) => wordMatch(w, x)))) s += 2;
      else if (d.length && kt.every((x) => d.some((w) => wordMatch(w, x)))) s += 1;
    }
    for (const w of words) {
      if (t.some((x) => wordMatch(x, w))) s += 2;
      else if (d.some((x) => wordMatch(x, w))) s += 1;
    }
    if (cats.has(o.category)) s += 2;
    if (hintCats.has(o.category)) s += 3;
    // Turkish titles name the product type last ("Sancak Tulum Peyniri"), so a
    // match on the last word is the product itself, not a flavour of something
    // else ("Peynir Aromalı Mısır Çerezi").
    const tail = headOf(o);
    const lastWord = tail.length ? tail[tail.length - 1] : '';
    // The head word decides the product: "Yeşil Zeytin" is olives, "Zeytinyağı"
    // is oil that happens to start with the same letters.
    if (entries.some((e) => e.phrases.some((ph) => ph.some((p2) => lastWord && lastWord === p2)))) s += 3;
    else if (entries.some((e) => e.phrases.some((ph) => ph.some((p2) => lastWord && wordMatch(lastWord, p2))))) s += 1;
    else if (entries.some((e) => e.phrases.some((ph) => ph.some((p2) => tail.some((w) => wordMatch(w, p2)))))) s += 1;
    return s > 0 ? s + (o.discount_pct || 0) / 100 : 0;
  };

  const sweetsAsked = SWEET_Q.test(String(question));
  const allowed = (o) => {
    if (asksNonFood || sweetsAsked) return true;
    const t = titleOf(o);
    for (const w of t) for (const n of NONFOOD) if (sameToken(w, n)) return false;
    return true;
  };

  const titleHit = (o) => {
    const t = titleOf(o);
    return entries.some((e) => e.phrases.some((ph) => ph.every((p) => t.some((w) => wordMatch(w, p)))));
  };
  const ranked = (kws, words) => {
    const want = new Set();
    for (const e of entries) for (const ph of e.phrases) for (const t of ph) want.add(t);
    for (const k of kws) for (const t of tokens(k)) want.add(t);
    for (const w of words) want.add(w);
    let base = pool;
    if (want.size) {
      const cand = candidatesFor(want);
      // A shelf match scores on its own (the category hint), so those rows have
      // to be candidates even when no word of theirs matched.
      for (const cat of cats) for (const o of byCat.get(cat) || []) cand.add(o);
      for (const cat of hintCats) for (const o of byCat.get(cat) || []) cand.add(o);
      base = [...cand].filter((o) => poolIds.has(o.id));
    }
    return base
      .filter(allowed)
      .map((o) => ({ o, score: scoreOf(o, kws, words), exact: entries.reduce((n, e) => n + exactOf(o, e), 0), hit: titleHit(o) }))
      .filter((x) => x.score >= 2)
      .sort((a, b) => b.score - a.score || b.exact - a.exact || (b.o.discount_pct || 0) - (a.o.discount_pct || 0));
  };

  // Two chains named in one question: answer the comparison, with the difference
  // stated. "أرخص حليب شوك ولا بيم" is the question a shopper actually asks.
  const compareAll = /(which (chain|store|market|supermarket)|hangi market|أي متجر|أي محل|انهي متجر|فين الارخص|مين الارخص)/i.test(String(question));
  const cmpStores = storesAsked.length >= 2 ? storesAsked : (compareAll ? Object.keys(STORE_NAME) : []);
  if (cmpStores.length >= 2 && entries.length >= 1 && !pointsBack) {
    const e = entries[0];
    const per = cmpStores.map((id) => {
      let best = null;
      for (const o of offers) {
        if (o.store !== id || !(o.price > 0) || !allowed(o)) continue;
        const t = titleOf(o);
        const hit = e.phrases.some((ph) => ph.every((p) => t.some((w) => wordMatch(w, p))));
        if (hit && (!best || o.price < best.price)) best = o;
      }
      return { id, o: best };
    });
    const found = per.filter((x) => x.o).sort((a, b) => a.o.price - b.o.price);
    const name = (id) => STORE_NAME[id] || id;
    if (found.length >= 2) {
      const win = found[0];
      const second = found[1];
      const diff = Math.round((second.o.price - win.o.price) * 100) / 100;
      const money = tl;
      const answer = lang === 'ar'
        ? `${name(win.id)} ${tl(win.o.price)} مقابل ${name(second.id)} ${tl(second.o.price)} — ${name(win.id)} أرخص بـ${tl(diff)}.`
        : lang === 'tr'
          ? `${name(win.id)} ${tl(win.o.price)}, ${name(second.id)} ${tl(second.o.price)} — ${name(win.id)} ${tl(diff)} daha ucuz.`
          : `${name(win.id)} ${tl(win.o.price)} vs ${name(second.id)} ${tl(second.o.price)} - ${name(win.id)} is ${tl(diff)} cheaper.`;
      return {
        answer, model, modelError,
        items: found.map((x) => itemOf(x.o)),
      };
    }
    if (found.length === 1) {
      const has = found[0];
      const missing = per.filter((x) => !x.o).map((x) => name(x.id));
      const answer = lang === 'ar'
        ? `${missing.join(' و')} مش عندهم حاجة مطابقة الأسبوع ده؛ ${name(has.id)} عنده بـ${tl(has.o.price)}.`
        : lang === 'tr'
          ? `${missing.join(' ve ')} bu hafta eşleşen ürün getirmemiş; ${name(has.id)} ${tl(has.o.price)}.`
          : `${missing.join(' and ')} have no matching product this week; ${name(has.id)} has it at ${tl(has.o.price)}.`;
      return {
        answer, model, modelError,
        items: [{
          id: has.o.id, title: has.o.title, store: has.o.store, store_name: name(has.o.store),
          price: Math.round(has.o.price * 100) / 100, old_price: has.o.old_price || null,
          image: has.o.image, unit: has.o.unit || '', desc: has.o.desc || null, category: has.o.category,
        }],
      };
    }
  }

  // Several products in one question ("cheapest oil, milk, eggs and bread").
  // The model used to compose this; with the model gone it is one cheapest row
  // per product, computed in a single pass over the catalogue.
  const attrAsked = ATTRIBUTES.some((a) => a.q.test(String(question)));
  if (entries.length >= 2 && kind !== 'compare' && !attrAsked) {
    const want = entries.slice(0, 4);
    const per = want.map(() => ({ o: null, score: 0 }));
    for (const o of pool) {
      if (!(o.price > 0) || !allowed(o)) continue;
      const t = titleOf(o);
      const tail = headOf(o);
      const lastWord = tail.length ? tail[tail.length - 1] : '';
      want.forEach((e, i) => {
        const hit = e.phrases.some((ph) => ph.every((p) => t.some((w) => wordMatch(w, p))));
        if (!hit) return;
        // Same rule as a single-product question: the right shelf and the right
        // head word first, and only then the cheaper row.
        const exactHead = e.phrases.some((ph) => ph.some((p) => lastWord && lastWord === p));
        const head = e.phrases.some((ph) => ph.some((p) => lastWord && wordMatch(lastWord, p)));
        // Same type gate as a single-product question: the product word has to be
        // in the head or the tail, not merely somewhere in the title. Without it a
        // pyjama set matched "kola" and a milk question matched a hair serum.
        const tailHit = tail.some((w) => e.phrases.some((ph) => ph.some((p) => w === p || sameToken(w, p))));
        if (!exactHead && !head && !tailHit) return;
        const sc = 2 + (hintCats.has(o.category) ? 3 : 0) + (exactHead ? 3 : head ? 1 : 0);
        const cur = per[i];
        if (!cur.o || sc > cur.score || (sc === cur.score && o.price < cur.o.price)) per[i] = { o, score: sc };
      });
    }
    const found = per.map((x) => x.o).filter(Boolean);
    if (found.length >= 2) {
      const line = (o) => `${o.title} (${STORE_NAME[o.store] || o.store}) ${tl(o.price)}`;
      const head = cheapAsked
        ? (lang === 'ar' ? 'الأرخص لكل حاجة: ' : lang === 'tr' ? 'Her biri için en ucuz: ' : 'Cheapest for each: ')
        : (lang === 'ar' ? 'عروض مطابقة لكل حاجة: ' : lang === 'tr' ? 'Her biri için eşleşen fırsatlar: ' : 'Matching offers for each: ');
      const missing = want.length - found.length;
      const miss = missing
        ? (lang === 'ar' ? ` (و${missing} من اللي سألت عنه مش في عروض الأسبوع)` : lang === 'tr' ? ` (${missing} tanesi bu hafta yok)` : ` (${missing} of them are not in this week's offers)`)
        : '';
      return {
        answer: head + found.map(line).join(lang === 'ar' ? '، ' : '; ') + '.' + miss,
        model,
        modelError,
        items: found.map(itemOf),
      };
    }
  }

  let shortlist = [];
  if (kind === 'compare' && Array.isArray(hint && hint.subjects) && hint.subjects.length >= 2) {
    // A comparison needs both sides on the table: six rows per side, whatever
    // the score of the other side would have been.
    for (const subject of hint.subjects.slice(0, 2)) {
      const side = ranked([String(subject), ...lexiconKeywords(String(subject))], tokens(String(subject)).filter((w) => !isStop(w)));
      shortlist.push(...side.slice(0, 6).map((x) => x.o));
    }
    shortlist = [...new Set(shortlist)];
  }
  if (!shortlist.length) {
    const r = ranked(keywords, qWords);
    // Only the best tier answers the question: an offer that merely shares one
    // word with it is not a match, and must never be presented as one.
    const hitAny = r.some((x) => x.hit);
    const hinted = r.filter((x) => x.hit && hintCats.has(x.o.category));
    // A word that appears in the title exactly as asked outranks everything:
    // "zeytin" is olives even though the catalogue files olives under the wrong
    // shelf, and "yumurta" is eggs, not a chocolate egg.
    const exactAny = r.filter((x) => x.exact > 0);
    const base = exactAny.length && exactAny[0].score >= r[0].score - 1.5
      ? exactAny
      : hinted.length ? hinted : hitAny ? r.filter((x) => x.hit) : r;
    const top = base.length ? base[0].score : 0;
    // The same product type as the best match, or nothing: a cheaper row on the
    // same shelf is not an answer to "olive oil".
    const topHit = Boolean(base.length && base[0].hit);
    shortlist = base.filter((x) => x.score >= top - 1.5 && (!topHit || x.hit)).slice(0, 40).map((x) => x.o);
  }
  if (!shortlist.length && cats.size) {
    shortlist = pool.filter((o) => cats.has(o.category))
      .sort((a, b) => (b.discount_pct || 0) - (a.discount_pct || 0)).slice(0, 20);
  }
  // Nothing in the snapshot matches the question: say so, and show nothing. An
  // unrelated product under "we don't have that" is worse than an empty answer.
  if (!shortlist.length && carried.length) {
    const byPrice = carried.slice().sort((a, b) => a.price - b.price);
    const line = (o) => `${o.title} (${STORE_NAME[o.store] || o.store}) ${tl(o.price)}`;
    const top = cheapAsked ? byPrice[0] : byPrice[0];
    const answer = cheapAsked
      ? (lang === 'ar' ? `الأرخص من اللي فوق: ${line(top)}.` : lang === 'tr' ? `Yukarıdakilerin en ucuzu: ${line(top)}.` : `Cheapest of those: ${line(top)}.`)
      : (lang === 'ar' ? `اللي فوق: ${byPrice.slice(0, 3).map(line).join('، ')}.` : lang === 'tr' ? `Yukarıdakiler: ${byPrice.slice(0, 3).map(line).join(', ')}.` : `Those offers: ${byPrice.slice(0, 3).map(line).join(', ')}.`);
    return {
      answer, model, modelError,
      items: (cheapAsked ? [top] : byPrice.slice(0, 3)).map((o) => ({
        ...itemOf(o),
      })),
    };
  }
  // A product of the wrong type is never offered. A candidate has to share a
  // product type with what was asked: the same word family in its head, or a
  // shared content word inside the category the question points at. Without this
  // a pyjama question was answered with cola, because "Koza" and "Cola" shared a
  // token the matcher knew. "I don't have it" is honest; a wrong product is not.
  // The shopper's own last noun is the product type: "Cire Aseptine Papatya Krem"
  // is a cream, not chamomile tea, and "Felix Kedi Maması" is cat food, not a
  // flavour. When that word is one the catalogue itself uses, it decides the type
  // and a candidate has to carry it in its head or tail.
  const askedLast = qWords.length ? qWords[qWords.length - 1] : '';
  const lastIsType = Boolean(askedLast && HEAD_VOCAB
    && [...HEAD_VOCAB].some((h) => h === askedLast || wordMatch(h, askedLast)));
  const typeOk = (o, entrySet) => {
    const t = titleOf(o);
    const tail = headOf(o);
    const lastWord = tail.length ? tail[tail.length - 1] : '';
    const es = entrySet || entries;
    if (lastIsType) return tail.some((w) => w === askedLast || wordMatch(w, askedLast));
    const family = es.some((e) => e.phrases.some((ph) => ph.some((p) =>
      (lastWord && (lastWord === p || wordMatch(lastWord, p))) || tail.some((w) => w === p || sameToken(w, p)))));
    if (family) return true;
    // Same shelf, but the product word still has to be the head or the tail of the
    // title: a shared flavour or brand word ("papatya", "adam", "çiçek") is not a
    // product type, and accepting it offered chamomile tea to a shopper asking for
    // a hand cream.
    if (hintCats.size && hintCats.has(o.category)) {
      return es.some((e) => e.phrases.some((ph) => ph.some((p) => tail.some((w) => wordMatch(w, p) || sameToken(w, p)))));
    }
    return false;
  };
  shortlist = shortlist.filter((o) => typeOk(o));
  // A question about a whole category ("temizlik", "pyjamas") names no product word
  // that any single title carries, so the gate empties the list. That is not an
  // unknown product - the category the question points at is the answer, and the
  // earlier category fallback ran before the gate and was then thrown away by it.
  if (!shortlist.length && hintCats.size && !lastIsType) {
    shortlist = pool.filter((o) => hintCats.has(o.category) && allowed(o)).slice(0, 40);
  }

  // A question word is not a product word. "بكم Isana Saç Bakım Kürü?" asked in Arabic
  // about a title we carry answered "no exact match" because "بكم" appears in no title:
  // the same sentence then listed the very product it had just denied. The nine
  // languages' price and question words are stripped before the check, so the answer is
  // decided by the offers, not by the phrasing of the question.
  const QUESTION_WORDS = ['بكم', 'كم', 'بكام', 'سعر', 'السعر', 'how', 'much', 'is', 'the', 'price', 'cost',
    'ne', 'kadar', 'fiyat', 'fiyatı', 'kaç', 'сколько', 'стоит', 'цена', 'wie', 'viel', 'kostet', 'preis',
    'combien', 'coûte', 'prix', 'cuánto', 'cuesta', 'precio', 'قیمت', 'چقدر', 'چند', 'است', 'کتنی', 'کتنے', 'کی', 'ہے'];
  // "¿Cuánto cuesta?" carries an accent, and the table has it too, but the question's own
  // tokenizer may fold it: compare without diacritics so an accented question word is
  // never mistaken for a product word.
  // "¿Cuánto" reaches here with the Spanish opening mark attached, so it never matched
  // "cuánto" in the table and counted as a product word: every Spanish question ended in
  // "no exact match". The fold drops punctuation as well as accents.
  const fold = (x) => String(x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9]/g, '');
  const isQuestionWord = (w) => QUESTION_WORDS.some((q) => sameToken(q, w) || q === w || fold(q) === fold(w));
  // The size in a title is not a product word. "Isana Saç Bakım Kürü Argan Yağı 25 ml"
  // is a title we carry word for word, and asking for it answered "no exact match"
  // because "ml" and "25" are stripped from the title the matcher compares against -
  // the size lives in the unit field. A shopper who types the pack size is naming the
  // product, not asking for something we do not have.
  const SIZE_WORDS = ['ml', 'l', 'lt', 'cl', 'g', 'gr', 'kg', 'mg', 'adet', 'parca', 'parça', 'li', 'lı', 'lu', 'lü', 'x', 'cm', 'mm', 'mt', 'm2', 'lü'];
  const isSizeWord = (w) => SIZE_WORDS.includes(String(w).toLowerCase()) || /^\d+([.,]\d+)?$/.test(String(w));
  // What the shopper actually named, and whether an offer we are about to list carries it.
  // A Turkish title keeps its suffixes ("Kürü" against a lexicon entry "kür"), so a word
  // counts as carried when one is a prefix of the other; a question word, a pack size and
  // a bare number are not product words at all. This is the check that decides "we have
  // it" from the items themselves, instead of from whether one lexicon phrase matched.
  const contentWords = qWords.filter((w) => !isQuantityWord(w) && !correctWord(w)
    && !(QUESTION_WORDS.some((q) => sameToken(q, w) || q === w))
    && !(SIZE_WORDS.some((q) => q === String(w).toLowerCase()) || /^\d+([.,]\d+)?$/.test(String(w))));
  // The brand is stripped from the title the matcher compares against, so "Isana" in the
  // question was a word no title carries: every Spanish question about a branded product
  // ended in "no exact match" with the product listed under it. The row's own brand counts
  // as carried.
  const wordCarried = (o, w) => titleOf(o).concat(String(o.brand || '').toLowerCase().split(/[^a-z0-9çğıöşü]+/).filter(Boolean))
    .some((x) => x === w || wordMatch(x, w)
      || (w.length >= 4 && x.length >= 4 && (x.startsWith(w) || w.startsWith(x))));
  // "No exact match" has to mean the best row carries less than most of what was asked.
  // Requiring every word made one unstripped token deny a product the row plainly was,
  // and the sentence then listed that same product underneath.
  const covers = (o) => {
    if (!contentWords.length) return true;
    const held = contentWords.filter((w) => wordCarried(o, w)).length;
    return held >= Math.ceil(contentWords.length * 0.6);
  };
  if (!shortlist.length) return answered(NOT_COVERED[lang] || NOT_COVERED.en);

  // The thing actually asked for (the longest product phrase) has to be in the
  // answer. If the week's catalogue or that store simply does not carry it, say
  // so instead of listing what is on the same shelf.
  const primary = entries[0];
  const primaryHit = (o) => Boolean(primary && primary.phrases.some((ph) => ph.every((p) => titleOf(o).some((w) => wordMatch(w, p)))));
  if (primary && !shortlist.some(primaryHit) && !shortlist.some(covers)) {
    const line = (o) => `${o.title} (${STORE_NAME[o.store] || o.store}) ${tl(o.price)}`;
    const near = shortlist.slice().sort((a, b) => (primaryHit(b) ? 1 : 0) - (primaryHit(a) ? 1 : 0)).slice(0, 3);
    // The comma follows the language, not only Arabic: Persian and Urdu write it the
    // same way, and a German sentence with an Arabic comma reads as a bug.
    const list = near.map(line).join(lang === 'ar' || lang === 'fa' || lang === 'ur' ? '، ' : ', ');
    const where = storeAsked ? (STORE_NAME[storeAsked] || storeAsked) : '';
    const msg = storeAsked
      ? (STORE_MISS[lang] || STORE_MISS.en)(where, list)
      : (NO_EXACT[lang] || NO_EXACT.en)(list);
    return {
      answer: msg,
      model,
      modelError,
      items: near.map((o) => ({
        ...itemOf(o),
      })),
    };
  }

  // A stated requirement the catalogue cannot meet is a "no", not the nearest
  // product. Checked before "cheapest", so "cheapest gluten free bread" cannot
  // answer with wheat flour.
  for (const a of ATTRIBUTES) {
    if (!a.q.test(String(question))) continue;
    const has = shortlist.some((o) => {
      const t = tokens([o.title, o.desc ? o.desc.tr : ''].join(' '));
      return t.some((w) => wordMatch(w, a.tr));
    });
    if (!has) return answered((NO_ATTRIBUTE[lang] || NO_ATTRIBUTE.en)(a.label));
  }

  // A word the shopper used that names nothing in this week's catalogue
  // ("göğüs" in tavuk göğüs) means the match is close, not exact. Say that.
  const covered = new Set();
  for (const e of entries) { for (const t of e.pt) covered.add(t); for (const ph of e.phrases) for (const t of ph) covered.add(t); }
  for (const [, re] of STORE_WORDS) if (re.test(String(question))) covered.add('store');
  const inSet = (set, w) => [...set].some((x) => sameToken(x, w));
  const unmatched = qWords.filter((w) => !isQuantityWord(w) && !correctWord(w) && !isQuestionWord(w) && !isSizeWord(w)
    && !inSet(covered, w) && !inSet(FILLER, w)
    && !STORE_WORDS.some(([id, re]) => id && re.test(w))
    && !shortlist.some((o) => titleOf(o).some((x) => wordMatch(x, w))));
  // Only when the lexicon recognised nothing. A shopper asks in Spanish about "la leche"
  // and the titles are Turkish ("Süt"), so every word of the question is missing from
  // every title and the answer denied a match on every Spanish question - even one whose
  // offers were found and listed. When a lexicon entry matched, the shortlist is what the
  // question asked for, and a word the titles do not carry is the translation, not a gap.
  // And only in Turkish, the catalogue's own language. In any other language the words
  // the titles do not carry are the translation - "leche" against "Süt" - so the check
  // cannot tell a product we lack from a product we simply call something else. It was
  // denying the Spanish answer to a question whose offers it had already found.
  if (unmatched.length && !entries.length && lang === 'tr' && !shortlist.some(covers)) {
    const line = (o) => `${o.title} (${STORE_NAME[o.store] || o.store}) ${tl(o.price)}`;
    // The closest offers are the ones on the right shelf first: for "tavuk göğüs"
    // that is the chicken counter, not a chicken-shaped chocolate.
    const nearest = shortlist.slice().sort((a, b) => (hintCats.has(b.category) ? 1 : 0) - (hintCats.has(a.category) ? 1 : 0)).slice(0, 3);
    const list = nearest.map(line).join(lang === 'ar' ? '، ' : ', ');
    return {
      answer: (NO_EXACT[lang] || NO_EXACT.en)(list),
      model,
      modelError,
      items: nearest.map((o) => ({
        ...itemOf(o),
      })),
    };
  }

  // "Cheapest" is arithmetic, so the code answers it, not the model: sort by price
  // and let the sentence be a template over the computed row. This has to work with
  // the model switched off, which is also the fallback when a call fails.
  if (cheapAsked) {
    const byPrice = shortlist.slice().sort((a, b) => a.price - b.price || (b.discount_pct || 0) - (a.discount_pct || 0));
    const top = byPrice[0];
    // The sentence counts the offers it is about to show, not every match: it used to
    // say "40" above a list of three, which reads as three missing results.
    const n = Math.min(3, shortlist.length);
    const line = (o) => `${o.title} (${STORE_NAME[o.store] || o.store}) ${tl(o.price)}`;
    const answer = n === 1
      ? (lang === 'ar' ? `الأرخص: ${line(top)}.` : lang === 'tr' ? `En ucuz: ${line(top)}.` : `Cheapest: ${line(top)}.`)
      : lang === 'ar' ? `الأرخص من ${arMatches(n)}: ${line(top)}.`
      : lang === 'tr' ? `Eşleşen ${n} fırsatın en ucuzu: ${line(top)}.`
      : `Cheapest of ${n} matching offers: ${line(top)}.`;
    const q = parseQty(question);
    const withQty = q ? answer + qtyLine(top, q, lang) : answer;
    return { answer: withQty, model, modelError, items: byPrice.slice(0, 3).map((o) => ({
      ...itemOf(o),
    })) };
  }

  const facts = shortlist.map((o) => ({
    id: o.id, name: o.title, store: STORE_NAME[o.store] || o.store, price: o.price,
    was: o.old_price || null, unit: o.unit || '', cat: o.category, about: o.desc ? o.desc.en : '',
  }));

  // 2) answer only from that shortlist
  const compare = kind === 'compare';
  const sys = [
    `You are Rubi, a shopping assistant for Turkish supermarket offers. Answer in ${LANGS[lang] || 'English'} in at most ${compare ? 70 : 45} words.`,
    'Use only the products in the list; never invent a product, a price or a store.',
    compare ? 'Compare the two products the shopper asked about: which is the better deal and why.' : '',
    'If the list has nothing that answers the question, or the question is not about this week\'s supermarket offers at all, set covered to false and say in one sentence that this week\'s offers do not cover it, with no ids.',
    'Reply with JSON only: {"answer":"...","ids":["ids of the products you actually used, at most 8"],"covered":true}',
  ].filter(Boolean).join(' ');
  let answer = '';
  let ids = [];
  let coveredQ = true;
  try {
    const r = await env.AI.run(MODEL, {
      messages: [
        { role: 'system', content: sys },
        ...turns,
        { role: 'user', content: JSON.stringify({ question, offers: facts }) },
      ],
      max_tokens: 320,
      temperature: 0.3,
    });
    const out = extractJson(textOf(r));
    if (out) {
      answer = String(out.answer || '').slice(0, 400);
      ids = Array.isArray(out.ids) ? out.ids : [];
      if (out.covered === false) coveredQ = false;
      if (answer) model = true;
    }
  } catch (e) { modelError = String((e && e.message) || e); }

  // The model is the only thing here that can fail (quota, timeout, a bad JSON
  // reply). When it does, the answer is still true: the matching rows and their
  // prices come from the snapshot, not from the model.
  //
  // A price it prints must be a price in the data. It is told to use only the
  // offers it was given, but a rule it was told is not a check: every amount next
  // to a lira sign is matched against the shortlist's own prices, and an answer
  // carrying a number nobody offered is thrown away for the code-built one.
  if (answer) {
    const priceSet = new Set(shortlist.map((o) => (Math.round(o.price * 100) / 100).toFixed(2)));
    const money = [];
    // The model also writes the currency it prefers: asked in German it printed "1.22 €"
    // for a 122 TL product, and a check that only knew the lira never saw the number.
    const re = /(?:\u20ba|\u20ac|\$)\s*(\d[\d.,]*)|(?:(\d[\d.,]*)\s*(?:\u20ba|\u20ac|TL|tl|lira|EUR|euro))/g;
    let mm;
    while ((mm = re.exec(answer))) money.push(mm[1] || mm[2]);
    // "1.22" is not 122. The old parse stripped every dot as a thousands separator, so a
    // German "1.22 TRY" for a 122 TL product passed the check that exists to stop exactly
    // that. A token is accepted only when one of its two readings is a real price.
    const readings = (raw) => {
      const t = String(raw).trim();
      const out = new Set();
      // "1.22" is one lira twenty-two, not a hundred and twenty-two. Only a token whose
      // separators group three digits is read as thousands; anything else has a decimal
      // separator and exactly one reading.
      const grouped = /^\d{1,3}([.,]\d{3})+([.,]\d{1,2})?$/.test(t.replace(/\s/g, ''));
      const bare = t.replace(/\s/g, '');
      out.add(Number(grouped ? bare.replace(/[.,]/g, '') : bare.replace(',', '.')));
      if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(t) || /^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(t)) {
        const last = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
        out.add(Number(t.slice(0, last).replace(/[.,]/g, '') + '.' + t.slice(last + 1)));
      }
      return [...out].filter((x) => Number.isFinite(x) && x > 0);
    };
    const invented = money.filter((raw) => !readings(raw).some((n) => priceSet.has(n.toFixed(2))));
    if (invented.length) {
      modelError = 'answer quoted a price that is not in the data: ' + invented.join(', ');
      answer = '';
      model = false;
    }
    // A sentence that loops is the same kind of wrong as a price nobody offered: it is
    // not an answer, and the code can say something true instead.
    // A sentence in the wrong language is the same kind of wrong: asked in Russian, the
    // answer came back in English. The code can say the true thing in the right language.
    if (answer && !looksLike(lang, answer)) {
      modelError = 'answer was not in the asked language (' + lang + ')';
      answer = '';
      model = false;
    }
    // And a denial the items contradict is a denial the code will not print.
    if (answer && shortlist.length && (DENIAL[lang] || []).some((d) => String(answer).toLowerCase().includes(d.toLowerCase()))) {
      modelError = 'answer denied a match the shortlist holds';
      answer = '';
      model = false;
    }
    const loop = repeatsWord(answer);
    if (loop) {
      modelError = 'answer repeated the word "' + loop + '" until it filled the sentence';
      answer = '';
      model = false;
    }
  }

  if (!answer) {
    // The first sentence names the product and its price, in the asked language, printed
    // from the catalogue row: a shopper who asked "how much" gets the number itself.
    const best = shortlist[0];
    const head = best ? (PRICE_LINE[lang] || PRICE_LINE.en)(best.title, moneyFor(lang, best.price), STORE_NAME[best.store] || best.store) : '';
    const line = (o) => `${o.title} (${STORE_NAME[o.store] || o.store}) ${moneyFor(lang, o.price)}`;
    const rest = shortlist.slice(1, 3).map(line);
    const top = rest.join(lang === 'ar' || lang === 'fa' || lang === 'ur' ? '، ' : ', ');
    answer = head + (top ? ' ' + (lang === 'ar' ? `ومعاهم: ${top}.` : lang === 'tr' ? `Yanında: ${top}.` : lang === 'de' ? `Daneben: ${top}.` : lang === 'fr' ? `Aussi : ${top}.` : lang === 'es' ? `También: ${top}.` : lang === 'ru' ? `Ещё: ${top}.` : lang === 'fa' ? `همچنین: ${top}.` : lang === 'ur' ? `نیز: ${top}۔` : `Also: ${top}.`) : '');
    const q = parseQty(question);
    if (q) answer += qtyLine(shortlist[0], q, lang);
  }

  const pick = [];
  const seen = new Set();
  const add = (o) => {
    const k = o.store + '|' + tokens(o.title).join(' ');
    if (!o || seen.has(k)) return;
    seen.add(k);
    pick.push(o);
  };
  if (coveredQ) {
    for (const id of ids) add(shortlist.find((o) => o.id === id));
    // The group's own cheapest five are always in a list answer. The model names the
    // ids it wrote its sentence about, and asked «عندك خبز؟» it named four imported
    // loaves and left out the 20 ₺ ekmek: true, ordered right, and no use to a shopper
    // who asked whether there is bread. What it named, plus the cheapest three of the
    // same matched group, then one price order over the union. A comparison is not a
    // list: it keeps the two products the shopper asked about and nothing else.
    if (!compare) shortlist.slice().sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0)).slice(0, 5).forEach(add);
    // The model named no ids but did not deny the question: show the best real
    // matches it was given, never a discount-ordered filler.
    if (!pick.length) shortlist.slice(0, 3).forEach(add);
  }
  // A list is read cheapest first. The model names the ids in the order it wrote its
  // sentence, so asked "عندك خبز؟" the cards opened with a 111,97 ₺ imported loaf while a
  // 20 ₺ ekmek sat under it - three builds running. The search path already sorts by
  // price; an answer that lists products is the same list and takes the same order. A
  // comparison keeps its own order: it answers which of two, not which is cheapest.
  if (!compare) pick.sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0));
  // The sentence must describe the list under it. The model writes about the rows it
  // chose, and once the list is ordered by price the first card can be a product the
  // sentence never mentions: asked «عندك خبز؟» the cards opened at 15 ₺ under a sentence
  // naming a 111,97 ₺ loaf, and the shopper reads the sentence as the answer. A list
  // answer's sentence is now printed from the same rows, first card first, so the two
  // cannot disagree. A comparison keeps the model's sentence: it is weighing two
  // products, not listing what is cheapest.
  if (!compare && pick.length) {
    const best = pick[0];
    const line = (o) => `${o.title} (${STORE_NAME[o.store] || o.store}) ${moneyFor(lang, o.price)}`;
    const head = (PRICE_LINE[lang] || PRICE_LINE.en)(best.title, moneyFor(lang, best.price), STORE_NAME[best.store] || best.store);
    const rest = pick.slice(1, 3).map(line);
    const top = rest.join(lang === 'ar' || lang === 'fa' || lang === 'ur' ? '، ' : ', ');
    const joined = top ? ' ' + (lang === 'ar' ? `ومعاهم: ${top}.` : lang === 'tr' ? `Yanında: ${top}.` : lang === 'de' ? `Daneben: ${top}.` : lang === 'fr' ? `Aussi : ${top}.` : lang === 'es' ? `También: ${top}.` : lang === 'ru' ? `Ещё: ${top}.` : lang === 'fa' ? `همچنین: ${top}.` : lang === 'ur' ? `نیز: ${top}۔` : `Also: ${top}.`) : '';
    const q = parseQty(question);
    answer = head + joined + (q ? qtyLine(best, q, lang) : '');
  }
  return {
    answer,
    model,
    modelError,
    items: pick.slice(0, 8).map((o) => ({
      ...itemOf(o),
    })),
  };
}





