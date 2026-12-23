// Aktüel Vitrin refresh API.
// A cron every 5 minutes works through a queue of catalogue pages, one page per
// invocation, so each run stays inside the Workers CPU budget. When the queue
// empties it publishes a fresh offers:v1 snapshot that the static site reads.
import { bimTabGroups, parseBimCatalog, parseSokList, sokProductLinks, parseTrDateLabel, parseBizimToptan } from '../pipeline/parse.mjs';
import { SOK_CATEGORY_IDS, classifyBim } from '../pipeline/taxonomy.mjs';
import { buildBasket, readIntent, writeSummary, fallbackSummary, parseIntentLocal } from './basket.js';
import { describeBatch, ask, offersFromPacked, IDX_POINTER } from './assistant.js';
import { LEX, norm } from './lexicon.js';
import { MODEL as MODEL_FOR_DEBUG, textOf } from './basket.js';
import { moneyTR } from '../pipeline/money.mjs';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const BIM_URL = 'https://www.bim.com.tr/Categories/100/aktuel-urunler.aspx';
const SOK_URL = 'https://www.sokmarket.com.tr/indirimli-urunler-cms-pl1';
const STATE = 'state:v1';
const SNAPSHOT = 'offers:v1';

// Product descriptions live in their own keys. The snapshot has exactly one
// writer (the gated publisher); the description backfill used to rewrite the
// snapshot itself, which let a second writer exist. It now writes here, and the
// API merges these into the offers it serves.
//
// One key per description used to be the plan, but the read side needs every
// description at once and KV has no bulk read. So a backfill round writes ONE
// append-only key holding just the lines it produced, named by time and a random
// suffix: two rounds running at the same time can never overwrite each other, and
// nothing is read before writing. The publisher folds these into the snapshot and
// the descriptions key, then deletes them (scripts/pipeline.mjs, merge-descriptions).
const DESCRIPTIONS = 'descriptions:v1';
const DESC_DELTA_PREFIX = 'descdelta:v1:';
async function descMap(env) { return (await env.DEALS.get(DESCRIPTIONS, 'json')) || {}; }
function withDescs(snap, descs) {
  if (!snap || !snap.offers) return snap;
  for (const o of snap.offers) { const d = descs[o.id]; if (d) o.desc = d; }
  return snap;
}
// The chat and the basket answer from the packed index: a pointer key names the
// current one, and it carries the fields a result needs. Reading and parsing that is
// milliseconds; parsing the 5.5MB snapshot is what answered 503 (error 1102) to most
// questions on the free plan. There is deliberately no fallback to the snapshot here:
// a fallback that is over the CPU limit is not a fallback, it is the same 503 with
// extra steps. A missing index answers "nothing yet" instead.
// Building 9,424 offer objects costs more than the free plan's 10ms, so it is done
// once per isolate and reused: the isolate outlives the request, and the pointer only
// changes when a new catalogue is published. Without this every question rebuilt the
// whole array and answered 1102 (CPU limit) even though the read itself was small.
// The question itself says which slice of the catalogue it needs: each word's letter
// file already holds the five cheapest offers for that word. So a question reads one
// or two small files and scores a few dozen rows, instead of building 9,424 offer
// objects (which is over the free plan's 10ms on its own, before any matching).
// Arabic punctuation and diacritics sit inside the same block as the letters, so a
// class of "anything in 0600-06FF" kept them: "زيت؟" was searched for as "زيت؟", a word
// no index holds, and every question typed with an Arabic question mark answered "no
// offers with زيت؟". The marks are removed before the word split.
const FOLD_W = (x) => String(x || '').toLowerCase()
  .replace(/ı/g, 'i').replace(/İ/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
  .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/â/g, 'a')
  // Arabic marks go with the Latin ones: NFD splits "أ" into alef + U+0654, and a
  // query typed precomposed would never match an index key written that way.
  // NFD first: a precomposed "أ" is one codepoint and no mark strip touches it, which
  // is why "أرز" answered nothing while "ارز" found 44 offers.
  .normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '')
  .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627').replace(/\u0629/g, '\u0647').replace(/\u0649/g, '\u064a')
  .replace(/[\u060c\u061b\u061f\u0640]/g, ' ')
  // Cyrillic stays: the Russian basket words are part of the same list, and stripping
  // them folded 'корзин' to an empty string.
  .replace(/[^a-z0-9\u0400-\u04FF\u0600-\u06FF]+/g, ' ').trim();
const SITE_ORIGIN = 'https://aktuel-vitrin.pages.dev';

// A question about a basket is answered by the basket builder, not by the catalogue.
const BASKET_WORDS = ['sepet', 'basket', 'سلة', 'سلت', 'корзин', 'bütçe', 'butce', 'budget', 'ميزانية', 'бюджет'];
const BASKET_ASK = {
  ar: 'ابعتلي ميزانيتك والمدة (يوم، أسبوع، شهر) وأنا أبنيلك السلة من عروض الأسبوع.',
  en: 'Tell me your budget and the period (day, week, month) and I will build the basket from this week\'s offers.',
  tr: 'Bütçeni ve süreyi yaz (gün, hafta, ay), sepeti bu haftanın fırsatlarından kurayım.',
  ru: 'Укажите бюджет и срок (день, неделя, месяц) — соберу корзину из акций этой недели.',
};
const REFRESHING = {
  ar: 'الكتالوج بيتحدّث دلوقتي. جرّب تاني بعد دقيقة.',
  en: 'The catalogue is being refreshed. Try again in a minute.',
  tr: 'Katalog şu anda güncelleniyor. Bir dakika sonra tekrar deneyin.',
  ru: 'Каталог обновляется. Попробуйте через минуту.',
};
const FOUND = {
  ar: 'أرخص {n} عرض لـ«{w}»:',
  en: 'The {n} cheapest offers for “{w}”:',
  tr: '“{w}” için en ucuz {n} fırsat:',
  ru: 'Самые дешёвые предложения по «{w}» ({n}):',
};
// The number in the sentence has to be the number of cards under it: the reply said
// "the cheapest 62 offers" above five cards. When the index knows more than the reply
// can carry, it says how many of how many.
const FOUND_OF = {
  ar: 'أرخص {n} من {t} عرض لـ«{w}»:',
  en: '{n} of the {t} cheapest offers for “{w}”:',
  tr: '“{w}” için en ucuz {t} fırsattan {n} tanesi:',
  ru: '{n} из {t} самых дешёвых предложений по «{w}»:',
};
// The index is there and the word is simply not in it: that is not "the catalogue is
// being refreshed", which the chat said while the next question answered normally.
// The letter files hold the cheapest offers for a word, so the dearest one is not in
// them at all. Saying "the most expensive X is N" would be a lie; this says what it
// actually has and that it may not be the top of the market.
const DEARER = {
  ar: 'الفهرس بيرتّب من الأرخص. أغلى اللي عندي في «{w}» هو {p} ₺ — وممكن يكون فيه أغلى منه مش مفهرس.',
  en: 'The index runs cheapest first. The most expensive “{w}” I have is {p} ₺ — there may be dearer ones it does not cover.',
  tr: 'Dizin en ucuzdan başlar. “{w}” için elimdeki en pahalısı {p} ₺ — daha pahalıları dizinde olmayabilir.',
  ru: 'Индекс идёт от дешёвых. Самое дорогое «{w}» у меня — {p} ₺; возможно, есть дороже, чего в индексе нет.',
};
const ASK_WHAT = {
  ar: 'عايز أرخص إيه؟ اكتب اسم المنتج (زيت، أرز، حليب…) وأنا أجيبلك أرخص عروضه.',
  en: 'What should I find for you? Type the product (oil, rice, milk…) and I will list its cheapest offers.',
  tr: 'Ne aramamı istersin? Ürünü yaz (yağ, pirinç, süt…), en ucuz fırsatları listeleyeyim.',
  ru: 'Что найти? Напишите продукт (масло, рис, молоко…) — покажу самые дешёвые предложения.',
};
const NOT_FOUND = {
  ar: 'مفيش عروض فيها «{w}» الأسبوع ده.',
  en: 'No offers with “{w}” this week.',
  tr: 'Bu hafta “{w}” içeren fırsat yok.',
  ru: 'На этой неделе нет предложений с «{w}».',
};

// A question already names the slice of the catalogue it needs: the word index holds,
// per word, the five cheapest offers that carry it. So answering reads one small file
// per first letter instead of building 9,464 offer objects, which is over the free
// plan's 10ms on its own.
// The first content word of the question, for a message that has nothing to report.
const QUESTION_WORDS = new Set(['ايه', 'إيه', 'فين', 'كام', 'مين', 'هو', 'هي', 'يا', 'هل', 'ازاي', 'إزاي',
  'ليه', 'امتى', 'إمتى', 'انهي', 'أنهي', 'عايز', 'عاوز', 'عايزة', 'محتاج', 'محتاجة', 'ممكن', 'عندك', 'عندكم',
  'فيه', 'بقولك', 'لو', 'سمحت', 'what', 'which', 'where', 'how', 'much', 'many', 'the', 'any', 'have']);
const words0 = (q) => (FOLD_W(q).split(' ').find((w) => w.length >= 3 && !STOP.has(w) && !QUESTION_WORDS.has(w)) || '');
// Four words or a question mark is a sentence, not a search word.
const looksLikeQuestion = (q) => /[?؟]/.test(q) || String(q).trim().split(/\s+/).length >= 4;

// Question words are not product words: "do you have coffee" answered on "you".
const STOP = new Set(['the', 'you', 'have', 'any', 'for', 'and', 'are', 'there', 'what', 'which', 'with',
    'هل', 'فيه', 'عندك', 'عندكم', 'ايه', 'إيه', 'من', 'في', 'على', 'عن', 'ولا', 'او', 'أو', 'كل',
    'var', 'mi', 'mı', 'mu', 'mü', 've', 'bir', 'icin', 'için', 'neler', 'hangi', 'fiyat', 'kac', 'kaç',
    'est', 'les', 'des', 'une', 'der', 'die', 'das', 'und', 'ist', 'gibt', 'es', 'v', 'na',
    'عايز', 'عاوز', 'عايزة', 'محتاج', 'محتاجة', 'بكام', 'كام', 'حاجة', 'ازاي', 'فين', 'ليه', 'مين',
    'عندكو', 'ممكن', 'بدي', 'اريد', 'أريد', 'سمحت', 'لو', 'بس', 'هو', 'هي', 'انا', 'أنا', 'مش',
    // "عنده/عندها" and the verbs of wanting are not products either.
    'عنده', 'عندها', 'عندهم', 'اشتري', 'أشتري', 'اشترى', 'أشترى', 'بتاع', 'بتاعة',
    // Sorting and quality words are orders, not products: "ارخص" alone is a question
    // about what to sort, and answering "no offers with ارخص" hides the catalogue.
    'ارخص', 'أرخص', 'اغلى', 'أغلى', 'اكبر', 'أكبر', 'اصغر', 'أصغر', 'احسن', 'أحسن', 'اجمد', 'أجمد']);

const rowOf = (row) => ({ id: row[0], title: row[1], price: row[2], store: row[3], unit: row[4] || '',
  brand: '', category: '', old_price: null, discount_pct: null, valid: null,
  image: null, url: '', desc: null });

// The Turkish words a phrase means, from the same dictionary the site search and
// the index build read. "زيت زيتون" is one entry with two targets; the first is the
// product, the ones after it are what it is made of.
function lexiconTargets(phrase) {
  const want = norm(phrase);
  const out = [];
  for (const e of LEX) {
    if (!(e.q || []).some((q) => norm(q) === want)) continue;
    for (const t of e.tr || []) for (const w of norm(t).split(' ')) if (w && !out.includes(w)) out.push(w);
  }
  if (out.length) return out;
  // The question may already be the catalogue's own word - "yumurta", "süt" - and the
  // dictionary knows it as a Turkish product even though no key is written in it.
  for (const e of LEX) if ((e.tr || []).some((t) => norm(t) === want)) return [want];
  return out;
}

// Turkish names the same product with a possessive suffix - "peynir" on a shelf
// label, "peyniri" in a product name - and the index holds both as separate keys.
// A shelf that read only the first form answered a cheese question with the
// cheese-flavoured crackers that sit on the cheaper of the two keys.
async function shelfForTargets(entryOf, moreOf, targets, allowMore = true, noise = SHELF_NOISE) {
  const carries = (row, w) => {
    const t = norm(row[1]).split(' ');
    const head = shelfHead(row[1]);
    return sameShelf(head, w) || t.some((x) => sameShelf(x, w));
  };
  const primary = targets.length ? norm(targets[0]) : '';
  const clean = (row) => carries(row, primary) && !norm(row[1]).split(' ').some((w) => noise.has(w));
  const lists = [];
  let n = 0;
  for (const t of targets) {
    for (const k of [t, t + 'i']) {
      const s = await entryOf(k);
      if (!s) continue;
      if (!n) n = s.n;
      lists.push(s.rows);
    }
  }
  if (!lists.length) return null;
  // A phrase that names one product answers with that product. The words after the
  // first are what it is made of, so a row that carries only one of those is a
  // different product: "زيت زيتون" is olive oil, and black olives and stuffed green
  // olives are not oil. They stay out of the answer while the oil exists.
  const only = (rows) => {
    if (targets.length < 2) return rows;
    const kept = rows.filter((r) => carries(r, primary));
    return kept.length ? kept : rows;
  };
  let rows = only(lists.flat());
  // The letter file carries a word's twelve cheapest rows. When those are not
  // enough clean rows of the product - the twelve cheapest rows carrying
  // "zeytinyağı" are soap and wipes, and the oils start at row seven - the rest of
  // the word is one small file away, and without it the answer ran out of oil.
  if (allowMore && rows.filter(clean).length < 6) {
    const extra = [];
    for (const t of targets.slice(0, 1)) {
      for (const k of [t, t + 'i']) {
        const m = await moreOf(k);
        if (m && m[k] && m[k][1] && m[k][1].length) extra.push(...m[k][1]);
      }
    }
    if (extra.length) rows = only(rows.concat(extra));
  }
  return { n, rows };
}

const SHELF_UNITS = new Set(['l', 'lt', 'ml', 'cl', 'kg', 'g', 'gr', 'adet', 'li', 'x', 'pk', 'paket', 'kutu', 'sise', 'teneke', 'koli', 'demet', 'top', 'rulo', 'm', 'cm', 'mm']);
// A flavour or a format of the product is not the product: "Çizi Çıtır Peynir" is
// a cracker and "Sıvı Sabun Zeytinyağı" is soap, and both carry the word the
// question named.
const SHELF_NOISE = new Set(['aromali', 'cesnili', 'soslu', 'kraker', 'cips', 'cerezi', 'biskuvi', 'corba', 'patlayan', 'sabun', 'sabunu', 'havlu', 'mendil', 'deterjan', 'sampuan', 'maskara', 'kolonya']);
// A toy is not the food it is shaped like: "Süpriz Yumurta" is a plastic egg and
// "Oyuncaklı Sürpriz Yumurta" is a toy, and both end in the word the shopper typed.
// Demoted only when the question asks for something to eat - a shopper typing
// "oyuncak" wants the toys, and a gift question is not a food question either.
const TOY_NOISE = new Set(['supriz', 'surpriz', 'oyuncak', 'oyuncakli']);
// The Turkish targets that name food. A question whose product is one of these is a
// food question; anything else (a toy, a cleaner, a gift) keeps the toys in its answer.
const FOOD_TARGETS = new Set(['yumurta', 'sut', 'peynir', 'cay', 'pirinc', 'yag', 'zeytin', 'zeytinyagi', 'kahve', 'ekmek', 'et', 'tavuk', 'bal', 'seker', 'un', 'tuz', 'makarna', 'bulgur', 'fasulye', 'nohut', 'mercimek', 'cikolata', 'biskuvi', 'kek', 'dondurma', 'meyve', 'sebze', 'domates', 'salatalik', 'patates', 'sogan', 'biber', 'elma', 'muz', 'portakal', 'limon', 'cilek', 'uzum', 'karpuz', 'kavun', 'su', 'salam', 'sosis', 'yogurt', 'tereyagi', 'kasar', 'lor', 'zeytinyagli', 'salca', 'tahin', 'pekmez', 'cikolatali', 'biskuvili', 'krakerli']);
const FOOD_NOISE = new Set([...SHELF_NOISE, ...TOY_NOISE]);
const noiseFor = (targets) => (targets.some((t) => FOOD_TARGETS.has(norm(t))) ? FOOD_NOISE : SHELF_NOISE);
// A Turkish product name carries the suffix - "peynir" on the shelf, "peyniri" in the
// name - and the two still name the same product. Only a suffix counts: "zeytin"
// (olive) must not become a match for "zeytinyağı" (olive oil) merely because the
// longer word starts with it.
const TR_SUFFIX = ['i', 'si', 'u', 'ü', 'leri', 'lari', 'li', 'lu'];
const sameShelf = (x, w) => x === w || TR_SUFFIX.some((sfx) => x === w + sfx);
function shelfHead(title) {
  const t = norm(title).split(' ').filter((w) => w && !SHELF_UNITS.has(w) && !/^\d+([.,]\d+)?$/.test(w) && !/^%/.test(w));
  return t.length ? t[t.length - 1] : '';
}
// A compound answer is ordered by the product the phrase names, not by price: the
// cheapest row on a shelf can be a soap or a cracker that happens to carry the
// word. Ties fall back to the cheapest, which is what the shelf was before.
function rankShelf(rows, targets, dearer, noise = SHELF_NOISE) {
  const byPrice = (a, b) => (dearer ? b[2] - a[2] : a[2] - b[2]);
  if (!targets.length) return rows.slice().sort(byPrice);
  const want = targets.map((t) => norm(t));
  const rankOf = (row) => {
    const t = norm(row[1]).split(' ');
    const head = shelfHead(row[1]);
    const noisy = t.some((w) => noise.has(w)) ? 1 : 0;
    let rank = 9;
    want.forEach((w, i) => {
      // A Turkish product name carries the suffix: "peynir" on the shelf and
      // "peyniri" in the name still name the same product, and the index holds
      // them as two keys with different rows behind them.
      const is = (x) => sameShelf(x, w);
      if (is(head)) rank = Math.min(rank, i * 2);
      else if (t.some(is)) rank = Math.min(rank, i * 2 + 1);
    });
    return noisy * 10 + rank;
  };
  return rows.slice().sort((a, b) => rankOf(a) - rankOf(b) || byPrice(a, b));
}

async function loadChatFor(env, question) {
  const words = [...new Set(FOLD_W(question).split(' ').filter((w) => !STOP.has(w) && (w.length >= 3 || (w.length === 2 && /[\u0600-\u06FF]/.test(w)))))].slice(0, 5);
  // Nothing but question words ("ازاي اشتري"): that is not a missing index, and the
  // caller must not answer "the catalogue is refreshing" for it.
  if (!words.length) return { generated_at: null, offers: [], words: [], total: 0, indexSeen: true, noWords: true };
  // Same bucketing as the build: latin letters stand alone, Arabic and Cyrillic share
  // one file each.
  const bucketOf = (w) => {
    const c = w[0];
    if (/[a-z0-9]/.test(c)) return c;
    const cp = c.codePointAt(0);
    if (cp >= 0x600 && cp <= 0x6ff) return 'ar';
    if (cp >= 0x400 && cp <= 0x4ff) return 'ru';
    return 'xx';
  };
  let sawIndex = false;
  // One read per letter file, however many words ask for it.
  const files = new Map();
  const fileOf = async (l) => {
    if (files.has(l)) return files.get(l);
    let idx = null;
    try {
      const r = await fetch(SITE_ORIGIN + '/data/idx/w-' + encodeURIComponent(l) + '.json', { cf: { cacheTtl: 600 } });
      if (r.ok) { idx = await r.json(); sawIndex = true; }
    } catch (e) { idx = null; }
    files.set(l, idx);
    return idx;
  };
  const entryOf = async (raw) => {
    const idx = await fileOf(bucketOf(raw));
    if (!idx) return null;
    // Arabic writes the article and the preposition onto the word: "للفطار" and
    // "الفطار" are "فطار". Without this the chat answered "no offers with عايز".
    const bare = raw.replace(/^(وال|بال|كال|فال|لل|ال)/, '');
    const variants = bare !== raw && bare.length >= 3 ? [raw, bare] : [raw];
    const k = variants.find((v) => idx[v] && idx[v][1]);
    return k ? { key: k, n: Number(idx[k][0]) || 0, rows: idx[k][1] } : null;
  };
  // The rest of a word's shelf: the letter file stops at twelve, and the build
  // writes the rows past that per first letter of the word (scripts/build.mjs).
  const moreFiles = new Map();
  const moreOf = async (raw) => {
    const c = raw[0] || '_';
    let shard = c;
    if (!/[a-z0-9]/.test(c)) {
      const cp = c.codePointAt(0);
      shard = (cp >= 0x600 && cp <= 0x6ff) || (cp >= 0x400 && cp <= 0x4ff) ? 'u' + cp.toString(16) : 'xx';
    }
    const key = bucketOf(raw) + '/' + shard;
    if (moreFiles.has(key)) return moreFiles.get(key);
    let body = null;
    try {
      const r = await fetch(SITE_ORIGIN + '/data/idx/more/' + key + '.json', { cf: { cacheTtl: 600 } });
      if (r.ok) body = await r.json();
    } catch (e) { body = null; }
    moreFiles.set(key, body);
    return body;
  };
  const rows = [];
  const seen = new Set();
  const hitWords = [];
  let total = 0;
  const perWord = [];
  for (const w of words) {
    const e = await entryOf(w);
    if (!e) continue;
    if (!hitWords.includes(e.key)) hitWords.push(e.key);
    total += e.n;
    perWord.push({ w, key: e.key, n: e.n, rows: e.rows });
    for (const row of e.rows) { if (seen.has(row[0])) continue; seen.add(row[0]); rows.push(rowOf(row)); }
  }
  // "أغلى/أغلي" asks for the other end of the same list; the default is cheapest first.
  const dearer = /(اغلى|أغلى|اغلي|أغلي|dearest|expensive)/.test(FOLD_W(question));
  // A two-word product name must not lose its second word. Every word used to be
  // looked up on its own and the lists merged by price, so "جبنة رومي" answered with
  // the cheese shelf and "زيت زيتون" with the oil shelf, both of them mixed with the
  // other word's shelf: "رومي" alone means turkey, so a cheese question came back
  // with turkey cold cuts. A question of two words is a product name, so it is
  // resolved as a phrase first, and only when the catalogue carries nothing for the
  // whole phrase does the answer fall back to the first word alone - which is the
  // single-word answer.
  let rankedShelf = false;
  if (words.length >= 2 && perWord.length) {
    rankedShelf = true;
    const phrase = words.join(' ');
    let shelf = await entryOf(phrase);
    let targets = [];
    if (!shelf) {
      targets = lexiconTargets(phrase);
      if (targets.length) shelf = await shelfForTargets(entryOf, moreOf, targets, true, noiseFor(targets));
    }
    if (!shelf) {
      // No phrase in the dictionary either: the offers that carry every word.
      const sets = perWord.map((p) => new Set(p.rows.map((r) => r[0])));
      let shared = sets[0];
      for (const s of sets.slice(1)) shared = new Set([...shared].filter((id) => s.has(id)));
      if (shared.size) shelf = { n: shared.size, rows: perWord.flatMap((p) => p.rows.filter((r) => shared.has(r[0]))) };
    }
    const fallback = !shelf;
    if (fallback) {
      // The phrase is not in this week's catalogue. The answer is the first word's
      // shelf, ranked the same way, and never a merge with a shelf that is a
      // different product.
      const first = perWord[0];
      shelf = await shelfForTargets(entryOf, moreOf, lexiconTargets(first.w), true, noiseFor(lexiconTargets(first.w))) || { n: first.n, rows: first.rows };
      targets = lexiconTargets(first.w);
      total = first.n;
    }
    rows.length = 0;
    seen.clear();
    for (const row of rankShelf(shelf.rows, targets, dearer, noiseFor(targets))) {
      if (seen.has(row[0])) continue;
      seen.add(row[0]);
      rows.push(rowOf(row));
    }
    hitWords.length = 0;
    hitWords.push(fallback ? perWord[0].key : phrase);
    if (!fallback) total = Math.max(shelf.n, rows.length);
  }
  // One word is a product too, and the cheapest row on its shelf is often not the
  // product: "milk" answered with the 23 hair products that carry the word in their
  // brand, "أرز" with rice crackers, "زيت" with a degreaser spray. The word is read
  // through the dictionary the same way a phrase is, and the answer is ordered by
  // the product type at the end of the title - "pirinç", "süt", "peynir" - with the
  // price order kept inside each group.
  if (words.length === 1 && perWord.length) {
    const targets = lexiconTargets(perWord[0].w);
    if (targets.length) {
      const own = perWord[0].rows;
      const noise = noiseFor(targets);
      const shelf = await shelfForTargets(entryOf, moreOf, targets, false, noise);
      const all = shelf && shelf.rows.length ? own.concat(shelf.rows) : own;
      rows.length = 0;
      seen.clear();
      for (const row of rankShelf(all, targets, dearer, noise)) {
        if (seen.has(row[0])) continue;
        seen.add(row[0]);
        rows.push(rowOf(row));
      }
      rankedShelf = true;
    }
  }
  // An empty answer has two causes and they are not the same message: the index could
  // not be read at all (refreshing), or it was read and this word is not in it (not
  // found). The caller used to see null for both and said "refreshing" every time.
  if (!rows.length) return { generated_at: null, offers: [], words: hitWords, total: 0, indexSeen: sawIndex };
  // A compound shelf is ordered by the product the phrase names, and a price sort
  // here would put the cheapest soap back on top of the oil. A single word keeps
  // the plain price order it always had.
  if (!rankedShelf) rows.sort((a, b) => (dearer ? b.price - a.price : a.price - b.price));
  return { generated_at: null, offers: rows.slice(0, 40), words: hitWords, total: Math.max(total, rows.length), indexSeen: true };
}

let CHAT_MEMO = null;
async function loadChat(env) {
  try {
    const key = await env.DEALS.get(IDX_POINTER, 'text');
    if (!key) return null;
    if (CHAT_MEMO && CHAT_MEMO.key === key) return CHAT_MEMO.snap;
    const packed = await env.DEALS.get(key, 'json');
    const at = String(key).split(':')[2] || '';
    const snap = offersFromPacked(packed, at);
    if (snap && snap.offers.length) CHAT_MEMO = { key, snap };
    return snap;
  } catch (e) { return null; }
}

async function loadSnap(env) {
  const [snap, descs] = await Promise.all([env.DEALS.get(SNAPSHOT, 'json'), descMap(env)]);
  return snap ? withDescs(snap, descs) : snap;
}
async function saveDescs(env, offers) {
  const fresh = {};
  for (const o of offers) {
    if (!o.desc || !o.desc.ar || !o.desc.en || !o.desc.tr) continue;
    fresh[o.id] = { ar: o.desc.ar, en: o.desc.en, tr: o.desc.tr };
  }
  const n = Object.keys(fresh).length;
  if (!n) return 0;
  const key = DESC_DELTA_PREFIX + Date.now() + ':' + crypto.randomUUID().slice(0, 8);
  // Fourteen days: long enough for several publishes to fold it in, short enough
  // that a delta nobody merged cannot sit in the namespace forever.
  await env.DEALS.put(key, JSON.stringify(fresh), { expirationTtl: 14 * 86400 });
  return n;
}
const SOK_LIST_PAGES = 12;

const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => iso(new Date(new Date(d + 'T00:00:00Z').getTime() + n * 864e5));

async function getText(url, tries = 2) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      return await getOnce(url);
    } catch (e) {
      last = e;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw last;
}

// Every URL this worker fetches is a shop page it already knows. The allowlist is
// explicit rather than derived, so adding a chain means adding its host here on
// purpose. A URL from a request body, a redirect or a saved value that is not on
// this list never leaves the edge.
const ALLOW_HOSTS = new Set([
  'www.bim.com.tr', 'www.sokmarket.com.tr', 'www.bizimtoptan.com.tr',
  'www.a101.com.tr', 'www.migros.com.tr', 'www.carrefoursa.com', 'www.rossmann.com.tr',
  'www.gratis.com', 'www.watsons.com.tr', 'www.teknosa.com', 'www.vatanbilgisayar.com',
  'www.ikea.com.tr', 'www.macrocenter.com.tr', 'www.mopas.com.tr', 'www.hakmarexpress.com.tr',
  'www.tarimkredi.com.tr', 'www.yunusonline.com', 'www.happycenter.com.tr', 'www.kimmak.com',
  'aktuel-vitrin.pages.dev',
]);
const MAX_BODY = 6e6;
const FETCH_TIMEOUT_MS = 15000;

function assertFetchable(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new Error('refused url'); }
  if (u.protocol !== 'https:') throw new Error('refused non-https url');
  if (!ALLOW_HOSTS.has(u.hostname)) throw new Error('refused host ' + u.hostname);
  return u;
}

async function getOnce(url) {
  assertFetchable(url);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, {
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'tr,en;q=0.8',
        'Cache-Control': 'no-cache',
        Referer: 'https://www.bizimtoptan.com.tr/',
      },
      redirect: 'follow',
      signal: ctl.signal,
    });
  } finally { clearTimeout(timer); }
  // A redirect is a second hop, and it gets checked too: a shop URL that bounces
  // to another host is refused rather than followed.
  if (res.url && res.url !== url) assertFetchable(res.url);
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + url);
  const text = await res.text();
  if (text.length > MAX_BODY) throw new Error('response too large: ' + text.length + ' bytes');
  return text;
}

function weekLabel(d) {
  const dt = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = (dt.getUTCDay() + 6) % 7;
  const mon = new Date(dt.getTime() - day * 864e5);
  const sun = new Date(mon.getTime() + 6 * 864e5);
  const mo = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const f = (x) => `${x.getUTCDate()} ${mo[x.getUTCMonth()]}`;
  const range = mon.getUTCMonth() === sun.getUTCMonth() ? `${mon.getUTCDate()}–${f(sun)}` : `${f(mon)} – ${f(sun)}`;
  return `${range} ${sun.getUTCFullYear()}`;
}

async function buildQueue() {
  const today = iso(new Date());
  const home = await getText(BIM_URL);
  const tabs = bimTabGroups(home).map((t) => ({ ...t, win: parseTrDateLabel(t.label, today) })).filter((t) => t.win);
  const aktuel = tabs
    .filter((t) => t.group === 'aktuel' && t.win.start <= addDays(today, 2))
    .sort((a, b) => (a.win.start < b.win.start ? 1 : -1));
  const current = aktuel.filter((t) => t.win.start <= today)[0];
  const upcoming = aktuel.filter((t) => t.win.start > today).slice(0, 1);
  const ranges = tabs.filter((t) => t.group === 'indirim' && t.win.start <= today && t.win.end >= today);
  const eve = tabs.filter((t) => t.group === 'eveteslim' && t.win.start <= today && t.win.end >= today);
  const queue = [];
  queue.push({ kind: 'bizim', url: 'https://www.bizimtoptan.com.tr/gorulmemis-firsatlar' });
  queue.push({ kind: 'bizim', url: 'https://www.bizimtoptan.com.tr/gida-disi/firsat-urunleri' });
  for (const t of [current, ...upcoming, ...ranges, ...eve].filter(Boolean)) {
    queue.push({ kind: 'bim', url: `${BIM_URL}?top=1&Bim_AktuelTarihKey=${t.key}`, label: t.label, group: t.group, valid: t.win });
  }
  for (const [id, slug] of Object.entries(SOK_CATEGORY_IDS)) queue.push({ kind: 'sokcat', url: `${SOK_URL}?kategori=${id}&page=1`, slug });
  for (let p = 1; p <= SOK_LIST_PAGES; p++) queue.push({ kind: 'soklist', url: `${SOK_URL}?page=${p}`, page: p });
  queue.push({ kind: 'bizim', url: 'https://www.bizimtoptan.com.tr/gorulmemis-firsatlar' });
  queue.push({ kind: 'bizim', url: 'https://www.bizimtoptan.com.tr/gida-disi/firsat-urunleri' });
  return {
    id: 'run-' + Date.now(),
    started: new Date().toISOString(),
    queue,
    idx: 0,
    offers: [],
    catmap: {},
    sources: { bim: 0, sok: 0 },
    errors: [],
  };
}

async function tick(env, maxSteps = 1) {
  // Disabled on purpose: offers:v1 has exactly one writer, scripts/publish.sh, and
  // it publishes only after validation, completeness and a comparison against the
  // last good snapshot. The Worker scrape used to write the same key and could
  // replace a newer publication with an older, unvalidated one.
  return { disabled: 'offers:v1 is written only by the gated publisher (scripts/publish.sh)' };
}

// Description backfill: six model calls of eight products per cron tick, snapshot
// written after every round so a wall-clock cut-off never loses finished lines.
async function describeTick(env, rounds = 6, size = 8) {
  const snap = await loadSnap(env);
  if (!snap || !snap.offers || !snap.offers.length) return { done: 0, remaining: 0 };
  const missingOf = () => snap.offers.filter((o) => !o.desc || !o.desc.ar || !o.desc.en || !o.desc.tr).length;
  if (!missingOf()) return { done: 0, remaining: 0 };
  let done = 0;
  for (let i = 0; i < rounds; i++) {
    let r;
    try { r = await describeBatch(env, snap.offers, size); } catch (e) { break; }
    done += r.done;
    if (!r.done || !r.remaining) break;
  }
  // One delta per tick, not one per round: the publisher reads every delta key with
  // a separate CLI call, so six keys a tick would cost it minutes across a backfill.
  if (done) await saveDescs(env, snap.offers);
  return { done, remaining: missingOf() };
}

function reinforce(intent, message) {
  const out = { ...(intent || {}) };
  const t = String(message || '').toLowerCase();
  out.avoid = Array.isArray(out.avoid) ? out.avoid.slice() : [];
  out.add_groups = Array.isArray(out.add_groups) ? out.add_groups.slice() : [];
  out.drop_groups = Array.isArray(out.drop_groups) ? out.drop_groups.slice() : [];
  if (/\bşok\b|\bsok\b|شوك/.test(t)) out.only_store = 'sok';
  else if (/\bbim\b|بيم/.test(t)) out.only_store = 'bim';
  if (/daha ucuz|ucuz|cheaper|cheap|أرخص|ارخص/.test(t)) out.cheaper = true;
  if (/içecek|icecek|drink|مشروب/.test(t)) { if (!out.drop_groups.includes('drinks')) out.drop_groups.push('drinks'); }
  if (/atıştırma|atistirma|snack|سناك/.test(t)) { if (!out.drop_groups.includes('snacks')) out.drop_groups.push('snacks'); }
  if (/kahvaltı|kahvalti|breakfast|فطار|إفطار/.test(t)) { if (!out.add_groups.includes('dairy')) out.add_groups.push('dairy'); }
  if (/etsiz|et yok|no meat|بدون لحوم|بدون لحم/.test(t)) { if (!out.avoid.includes('meat-deli')) out.avoid.push('meat-deli'); }
  return out;
}

const SIZE_RE = /^\s*\d+([.,]\d+)?\s*(g|gr|kg|ml|l|lt|cl|adet|ad|li|lu|x|\u00d7)\b/i;
function fixBrandUnit(o) {
  const b = String(o.brand || '').trim();
  const u = String(o.unit || '').trim();
  if (!b || !SIZE_RE.test(b)) return o;
  if (u && !SIZE_RE.test(u)) { o.brand = u; o.unit = b; }
  else { o.brand = ''; o.unit = u || b; }
  return o;
}

// The site's days are Istanbul days: a UTC slice would keep yesterday's expired
// offers live until 03:00 Istanbul.
const istDayStr = (d = new Date()) => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const g = (k) => (p.find((x) => x.type === k) || {}).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
};

// Offers whose own validity window has passed never reach a visitor.
function liveOffers(snap) {
  const today = istDayStr();
  return (snap.offers || []).filter((o) => !(o.valid && o.valid.end && o.valid.end < today));
}

const RATE = new Map();
function rateOk(ip, limit = 40, windowMs = 60000) {
  const now = Date.now();
  const rec = RATE.get(ip) || { n: 0, t: now };
  if (now - rec.t > windowMs) { rec.n = 0; rec.t = now; }
  rec.n++;
  RATE.set(ip, rec);
  if (RATE.size > 5000) RATE.clear();
  return rec.n <= limit;
}

// KV-backed limiter for the expensive path (the model), since isolate memory is not shared.
let RATE_FAILS = 0;
// Rate limiting lives in the colo cache, not in KV, and that is deliberate.
// Trade-off: the limit is per-colo rather than global, so a distributed attacker
// gets more headroom than a shared counter would give. KV writes cost quota on a
// free account, and a refused write used to take the whole chat down with a 500 -
// this is abuse damping, not security, and Cloudflare's edge sits underneath it.
// Do not "fix" this back to KV to make the limit global.
async function cacheRate(req, limit, windowSec, bucket) {
  try {
    const ip = req.headers.get('cf-connecting-ip') || 'unknown';
    const win = Math.floor(Date.now() / (windowSec * 1000));
    const url = new URL('https://rate.internal/' + bucket + '/' + win + '/' + encodeURIComponent(ip));
    const hit = await caches.default.match(url);
    const n = hit ? Number(await hit.text()) || 0 : 0;
    if (n >= limit) return false;
    await caches.default.put(url, new Response(String(n + 1), { headers: { 'cache-control': 'max-age=' + windowSec } }));
    return true;
  } catch (e) {
    // A limiter is a courtesy against abuse, never the product: if the counter
    // cannot be read or written, allow the request and record it.
    RATE_FAILS++;
    if (RATE_FAILS <= 3 || RATE_FAILS % 100 === 0) console.warn('rate limiter unavailable, allowing request:', (e && e.message) || e);
    return true;
  }
}

async function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout:' + label)), ms); });
  try { return await Promise.race([promise, timeout]); } finally { clearTimeout(timer); }
}

// What Rubi was asked and whether the model answered. The admin panel reads this,
// so "0 questions" means nobody asked, not "nothing records them".
// Buffered per isolate: one KV write per flush instead of one per question, and the
// flush rides ctx.waitUntil on the request that trips it, so it is delivered after
// the response is sent. A timer is not used on purpose - a Worker has no reliable
// background flush, and a cancelled timer would leave holes in the panel's log.
const RUBI_BUF = [];
const RUBI_FLUSH_EVERY = 10;
const RUBI_MAX_AGE_MS = 5 * 60 * 1000;
async function flushRubi(env) {
  const batch = RUBI_BUF.splice(0);
  if (!batch.length) return;
  try {
    const cur = (await env.DEALS.get('rubi:log', 'json')) || { total: 0, answered_with_products: 0, modelled: 0, last: [] };
    for (const entry of batch) {
      cur.total = (cur.total || 0) + 1;
      if (entry.items > 0) cur.answered_with_products = (cur.answered_with_products || 0) + 1;
      if (entry.model) cur.modelled = (cur.modelled || 0) + 1;
      if (entry.error) { cur.last_error = { at: entry.at, message: String(entry.error).slice(0, 200) }; cur.model_errors = (cur.model_errors || 0) + 1; }
    }
    cur.last = (cur.last || []).concat(batch).slice(-50);
    cur.updated_at = batch[batch.length - 1].at;
    await env.DEALS.put('rubi:log', JSON.stringify(cur));
  } catch (e) { /* a log write must never fail a question */ }
}
function logRubi(env, entry, ctx) {
  RUBI_BUF.push(entry);
  const old = RUBI_BUF.length && (Date.now() - new Date(RUBI_BUF[0].at).getTime() > RUBI_MAX_AGE_MS);
  if (RUBI_BUF.length < RUBI_FLUSH_EVERY && !old) return null;
  const write = flushRubi(env);
  if (ctx && typeof ctx.waitUntil === 'function') { ctx.waitUntil(write); return null; }
  return write;
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'content-type',
};

// The scheduled pipeline is a GitHub cron, and GitHub dropped it twice in one day
// (07:30 and 18:30 on 21 December) while the site kept serving yesterday's prices and
// nobody was told. This watchdog runs on the worker's own cron instead, so it does not
// depend on the thing that failed: it reads the same status the API serves and mails an
// alert when a slot has passed with no publish, or when the newest data is over 12
// hours old. It never writes prices and never publishes anything.
const SLOTS = [{ h: 7, m: 30 }, { h: 18, m: 30 }];   // Istanbul wall clock
const SLOT_GRACE_MIN = 45;
const STALE_HOURS = 12;

const istParts = (d) => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d);
  const g = (t) => (p.find((x) => x.type === t) || {}).value;
  return { day: g('day') + '-' + g('month') + '-' + g('year'), h: Number(g('hour')), m: Number(g('minute')) };
};

async function mailAlert(env, subject, text) {
  const key = env.RESEND_API_KEY, to = env.ALERT_TO || 'alerts@lekaa.app', from = env.ALERT_FROM;
  if (!key || !to || !from) return 'no-mail-config';
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
    return r.ok ? 'sent' : 'resend ' + r.status;
  } catch (e) { return 'mail failed'; }
}

async function watchdog(env) {
  const st = await env.DEALS.get('ingest:status', 'json').catch(() => null);
  if (!st) return;
  const now = new Date();
  const t = istParts(now);
  const mins = t.h * 60 + t.m;
  const published = st.published_at ? new Date(st.published_at) : null;
  const ageH = published ? (now - published) / 3600000 : Infinity;
  const publishedToday = published ? istParts(published).day === t.day : false;

  // A publish is only missing when one was actually due. A paused chain, or a chain
  // whose own days do not include today, is not a run anybody asked for: an alert that
  // fires on those days is an alert people learn to ignore, and then they ignore the
  // real one. "alert:mute" in KV silences slot mail by hand while a pause is planned.
  const chains = Array.isArray(st.chains) ? st.chains : [];
  const dueToday = chains.filter((c) => c && c.paused !== true && c.due_today === true);
  const required = st.paused !== true && (chains.length === 0 || dueToday.length > 0);
  const muted = Boolean(await env.DEALS.get('alert:mute').catch(() => null));

  // 1) a slot that passed with no publish today
  for (const s of SLOTS) {
    const due = s.h * 60 + s.m + SLOT_GRACE_MIN;
    if (muted || !required || mins < due || publishedToday) continue;
    const k = 'alert:slot:' + t.day + ':' + s.h + s.m;
    if (await env.DEALS.get(k).catch(() => null)) continue;
    const res = await mailAlert(env,
      'Aktüel Vitrin: the ' + String(s.h).padStart(2, '0') + ':' + String(s.m).padStart(2, '0') + ' run did not publish',
      'No publish since ' + (st.published_at || 'never') + '. Now ' + t.day + ' ' + t.h + ':' + String(t.m).padStart(2, '0') + ' Istanbul.\n'
      + 'Last deploy: ' + ((st.deploy && st.deploy.at) || 'unknown') + '\n'
      + 'Chains with missed cycles: ' + ((st.freshness || []).filter((f) => f.missed_cycles > 0).map((f) => f.chain + '(' + f.missed_cycles + ')').join(', ') || 'none'));
    await env.DEALS.put(k, res, { expirationTtl: 86400 }).catch(() => {});
  }

  // 2) the site is serving data older than twelve hours
  // A missing published_at made ageH Infinity and mailed "prices are Infinity hours old".
  // A watchdog that sends that line is a watchdog people stop reading, so the case is
  // named: no publish on record at all.
  if (!published) {
    const k = 'alert:never:' + t.day;
    if (!(await env.DEALS.get(k).catch(() => null))) {
      const res = await mailAlert(env,
        'Aktüel Vitrin: no publish on record',
        'The status has no published_at at all, so the site is serving whatever the last deploy left.\n'
        + 'Now ' + t.day + ' ' + t.h + ':' + String(t.m).padStart(2, '0') + ' Istanbul.\n'
        + 'Last deploy: ' + ((st.deploy && st.deploy.at) || 'unknown'));
      await env.DEALS.put(k, res, { expirationTtl: 86400 }).catch(() => {});
    }
    return;
  }
  if (ageH > STALE_HOURS) {
    const bucket = Math.floor(now.getTime() / (6 * 3600000));
    const k = 'alert:stale:' + bucket;
    if (!(await env.DEALS.get(k).catch(() => null))) {
      const res = await mailAlert(env,
        'Aktüel Vitrin: prices are ' + Math.round(ageH) + ' hours old',
        'The newest publish is from ' + (st.published_at || 'never') + ', which is ' + Math.round(ageH) + ' hours ago.\n'
        + 'The site is still serving them; this is the notice that nobody else sends.');
      await env.DEALS.put(k, res, { expirationTtl: 86400 }).catch(() => {});
    }
  }
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      try { await tick(env, 1); } catch (e) { /* refresh errors must not stop the backfill */ }
      try { await describeTick(env, 6, 8); } catch (e) { /* backfill is best effort */ }
      // A heartbeat every tick, so "nothing happened" can be told apart from
      // "the cron stopped running".
      try { await flushRubi(env); } catch (e) { /* the buffer is best effort */ }
      try { await env.DEALS.put('heartbeat', JSON.stringify({ at: new Date().toISOString() })); } catch (e) { /* KV hiccup */ }
      try { await watchdog(env); } catch (e) { /* a watchdog must never break the cron */ }
    })());
  },
  async fetch(req, env, ctx) {
    const rawUrl = new URL(req.url);
    // /search/süt/ and /search/s%C3%BCt/ are the same page. A URL object keeps the
    // encoded form in pathname, so both are decoded once here and matched decoded.
    const u = rawUrl;
    try { u.pathname = decodeURIComponent(rawUrl.pathname); } catch { /* a malformed escape answers as typed */ }
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (u.pathname === '/api/offers.json' || u.pathname === '/data/offers.json') {
      // The same packed catalogue the chat reads: this route answered 503 to every
      // request because it parsed the whole snapshot first.
      const snap = await loadChat(env);
      const headers = { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' };
      const qp = u.searchParams;
      const asked = ['page', 'per_page', 'store', 'cat', 'q'].some((k) => qp.has(k));
      // A request with no parameters gets exactly what it always got: the site's own
      // filter code reads the whole array and would break on a page-shaped answer.
      if (!asked) return new Response(JSON.stringify(snap || { offers: [] }), { headers });
      // An app on a phone should not have to pull 2.9 MB to show twenty offers.
      const store = (qp.get('store') || '').trim();
      const cat = (qp.get('cat') || '').trim();
      const q = (qp.get('q') || '').trim().toLowerCase();
      const all = (snap && snap.offers) || [];
      let rows = all;
      if (store) rows = rows.filter((o) => o.store === store);
      if (cat) rows = rows.filter((o) => o.category === cat);
      if (q) rows = rows.filter((o) => (String(o.title || '') + ' ' + String(o.brand || '')).toLowerCase().includes(q));
      const perPage = Math.min(200, Math.max(1, parseInt(qp.get('per_page') || '50', 10) || 50));
      const pages = Math.max(1, Math.ceil(rows.length / perPage));
      const page = Math.min(pages, Math.max(1, parseInt(qp.get('page') || '1', 10) || 1));
      return new Response(JSON.stringify({
        generated_at: snap && snap.generated_at,
        week_label: snap && snap.week_label,
        total: rows.length,
        page,
        per_page: perPage,
        pages,
        filters: { store: store || null, cat: cat || null, q: q || null },
        offers: rows.slice((page - 1) * perPage, page * perPage),
      }), { headers });
    }
    if (u.pathname === '/api/meta.json') {
      // The build writes chat:meta:v1 already counted (a kilobyte), so this route no
      // longer parses the whole catalogue: on the free plan that parse alone was over
      // the 10ms CPU budget and answered 503 (error 1102).
      const pre = await env.DEALS.get('chat:meta:v1', 'json');
      const snap = pre ? null : await env.DEALS.get(SNAPSHOT, 'json');
      const st = await env.DEALS.get(STATE, 'json');
      // counts by chain, from the offers themselves: the snapshot's own counts
      // object has been known to list two chains out of four, which reads as if
      // the other two had published nothing.
      const byChain = pre ? (pre.stores || {}) : {};
      if (!pre) for (const o of (snap && snap.offers) || []) byChain[o.store] = (byChain[o.store] || 0) + 1;
      return new Response(
        JSON.stringify({
          generated_at: pre ? pre.generated_at : snap && snap.generated_at,
          counts: { total: pre ? pre.offers : (snap && snap.offers && snap.offers.length) || 0, ...byChain },
          week_label: snap && snap.week_label,
          run: st ? { progress: st.idx + '/' + st.queue.length, started: st.started, errors: st.errors.slice(0, 5) } : null,
        }),
        { headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } }
      );
    }
    if (u.pathname === '/api/basket' && req.method === 'POST') {
      const ip = req.headers.get('cf-connecting-ip') || 'unknown';
      if (!rateOk(ip)) return json({ ok: false, error: 'too many requests' }, 429);
      let body;
      try { body = await req.json(); } catch { return json({ ok: false, error: 'bad json' }, 400); }
      const snap = await loadChat(env);
      if (!snap || !snap.offers || !snap.offers.length) return json({ ok: false, error: 'catalogue refreshing, try again in a minute' }, 503);
      snap.offers = liveOffers(snap);
      const lang = ['ar', 'en', 'tr'].includes(body.lang) ? body.lang : 'en';
      const message = String(body.message || '').slice(0, 400);
      // The structured form never needs the model: budget and period are given.
      const deterministic = body.deterministic === true || (!message.trim() && Number(body.budget) > 0);
      let intent = null;
      let ai = false;
      if (!deterministic) {
        if (!(await cacheRate(req, 6, 60, 'rl'))) return json({ ok: false, error: 'too many requests, try again in a minute' }, 429);
        try {
          intent = await withTimeout(readIntent(env, message, lang, body.history), 12000, 'intent');
          ai = !!intent;
        } catch (e) { intent = null; }
      }
      if (!intent) intent = parseIntentLocal(message);
      // reinforce with plain words, so a follow-up works whatever the model returns
      intent = reinforce(intent, message);
      const budget = Number((intent && intent.budget) || body.budget) || 0;
      const period = (intent && intent.period) || body.period || 'week';
      const avoid = Array.isArray(intent && intent.avoid) ? intent.avoid : [];
      const cheaper = !!(intent && intent.cheaper);
      const only_store = (intent && intent.only_store) || null;
      const add_groups = Array.isArray(intent && intent.add_groups) ? intent.add_groups : [];
      const drop_groups = Array.isArray(intent && intent.drop_groups) ? intent.drop_groups : [];
      const prev_ids = Array.isArray(body.prev_ids) ? body.prev_ids : [];
      const basket = buildBasket(snap.offers, { budget, period, avoid, cheaper, only_store, add_groups, drop_groups, prev_ids });
      basket.generated_at = snap.generated_at;
      if (!basket.budget) return json({ ok: true, ai, basket, summary: '', need_budget: true });
      if (!basket.items.length) {
        const cheapest = snap.offers.reduce((m, o) => (o.price > 0 && o.price < m ? o.price : m), Infinity);
        basket.cheapest = Number.isFinite(cheapest) ? cheapest : null;
      }
      let summary = '';
      if (ai) { try { summary = await withTimeout(writeSummary(env, basket, lang, message), 12000, 'summary'); } catch (e) { summary = ''; } }
      if (!summary) summary = fallbackSummary(basket, lang);
      logRubi(env, { at: new Date().toISOString(), lang, q: ('basket: ' + (message || (budget + ' ' + period))).slice(0, 120), items: basket.items.length, model: ai, error: null, kind: 'basket' }, ctx);
      return json({ ok: true, ai, basket, summary });
    }
    if (u.pathname === '/admin' || u.pathname.startsWith('/admin/')) {
      const { handleAdmin } = await import('./admin.js');
      return handleAdmin(req, env, u, env.RUN_KEY);
    }
    if (u.pathname === '/api/ai-check') {
      // The model never answers through /api/ask and the dashboard will not render its
      // bindings page, so the worker asks its own binding and reports what it says.
      try {
        const r = await env.AI.run(MODEL_FOR_DEBUG, { messages: [{ role: 'user', content: 'reply with the word ok' }], max_tokens: 8 });
        return json({ ok: true, model: MODEL_FOR_DEBUG, out: textOf(r).slice(0, 120) });
      } catch (e) {
        return json({ ok: false, model: MODEL_FOR_DEBUG, name: String((e && e.name) || ''), error: String((e && e.message) || e).slice(0, 300) });
      }
    }
    if (u.pathname === '/api/ingest-status.json') {
      const st = await env.DEALS.get('ingest:status', 'json');
      if (!st) return json({ ok: false, error: 'no runs recorded yet' }, 404);
      // Overdue: a chain whose publication day has passed with no successful run that day.
      // A catalogue day is a Turkish calendar day: judging it in UTC marks a run
      // that happened at 02:42 Istanbul as yesterday's and calls the chain overdue.
      // A last_ok_at that will not parse used to throw here and take the whole
      // endpoint down with it. One unreadable timestamp degrades one row instead.
      const ist = (d) => { try { const x = new Date(d); return Number.isNaN(x.getTime()) ? null : new Date(x.toLocaleString('en-US', { timeZone: 'Europe/Istanbul' })); } catch { return null; } };
      const now = new Date();
      const dow = ist(now).getUTCDay();
      const today = ist(now).toISOString().slice(0, 10);
      // The pipeline writes each chain's read age against its own cadence. A chain
      // that missed two cycles, or was never read at all, is overdue whether or not
      // today happens to be one of its days; the same-day check stays as a second
      // signal for a chain that is due right now and has not run yet.
      const fresh = new Map(((st.freshness || [])).map((f) => [f.chain, f]));
      const chains = (st.chains || []).map((c) => {
        const dueToday = (c.days || []).includes(dow);
        const lastIso = c.last_ok_at ? ist(c.last_ok_at) : null;
        const ranToday = Boolean(lastIso && lastIso.toISOString().slice(0, 10) === today);
        const f = fresh.get(c.chain) || {};
        const stale = f.stale === true;
        const missed = typeof f.missed_cycles === 'number' ? f.missed_cycles : null;
        return {
          ...c,
          // The row used to mix the two without saying so: due_today and ran_today
          // came from the stored row (written by the last run) while overdue was
          // recomputed here, so a row could read "due_today: false" next to
          // "overdue: true" and look like it contradicted itself. These two are now
          // computed in Istanbul days like overdue, and the stored pair is kept
          // under `stored` with the snapshot's own timestamp. The rest of the row
          // (count, catalogue id, last_ok_at) still comes from the snapshot.
          due_today: dueToday,
          ran_today: Boolean(ranToday),
          stale, missed_cycles: missed, never_read: f.never_read === true,
          expected_read_date: f.expected_read_date || null,
          overdue: stale || (missed !== null && missed >= 1) || Boolean(dueToday && !ranToday),
          stale_hours: lastIso ? Math.round((now - new Date(c.last_ok_at)) / 36e5) : null,
          stored: { due_today: c.due_today, ran_today: c.ran_today, as_of: st.updated_at || null },
        };
      });
      const hb = await env.DEALS.get('heartbeat', 'json');
      const deploy = await env.DEALS.get('deploy:last', 'json');
      return json({
        ok: true, updated_at: st.updated_at, published_at: deploy ? deploy.at : null, deploy: deploy || null,
        // What each part of the payload is, so nothing has to be guessed: the chain
        // rows are live, the snapshot they were built from is not.
        provenance: { chains: 'mixed', freshness: 'stored', runs: 'stored', heartbeat: 'live', deploy: 'stored', as_of: st.updated_at || null },
        heartbeat: hb ? hb.at : null,
        chains, freshness: st.freshness || [],
        overdue: chains.filter((c) => c.overdue).map((c) => c.chain),
        stale: chains.filter((c) => c.stale).map((c) => c.chain),
        runs: (st.runs || []).slice(-20),
      });
    }
    if (u.pathname === '/api/ask' && req.method === 'POST') {
      // Every question can reach the model, so it is limited like the basket is:
      // a cheap per-isolate counter first, then a shared KV counter.
      const ip = req.headers.get('cf-connecting-ip') || 'unknown';
      if (!rateOk(ip)) return json({ ok: false, error: 'too many requests' }, 429);
      // 12 a minute was low enough that one shopper asking about the basket, the milk
      // and the tea hit it; 20 still bounds a runaway client, and the body now carries
      // the wait so the page can say it instead of a bare error.
      if (!(await cacheRate(req, 20, 60, 'rla'))) return json({ ok: false, error: 'too many requests', retry_after: 60 }, 429);
      let body;
      try { body = await req.json(); } catch { return json({ ok: false, error: 'bad json' }, 400); }
      // The question decides the slice: a few dozen rows from the letter files, never
      // the whole catalogue. This is the path that has to fit inside 10ms.
      const q0 = String(body.message || '');
      const lang = ['ar', 'en', 'tr', 'ru'].includes(body.lang) ? body.lang : 'en';
      const question = q0.slice(0, 300);
      if (!question.trim()) return json({ ok: false, error: 'empty question' }, 400);
      // "build me a breakfast basket for 200 lira" used to be answered as a product
      // search, and "sepet" found a toy called Basket. A basket question is a basket
      // question: it goes to the builder, which needs the budget, not the catalogue.
      // Both sides folded: the question is folded before this test, so a list holding the
      // unfolded "سلة" never matched "سله" - and "عايز سلة فطور بـ300 ليرة" was answered
      // as a search for the word "سله" instead of as a basket to build.
      // A folded word can come out empty, and ''.includes('') is true for every
      // question: 'корзин' and 'бюджет' folded to nothing, so this test matched
      // everything and the chat answered "send me your budget" to every product
      // question. An empty or one-letter fold never counts as a match.
      if (BASKET_WORDS.some((w) => { const f = FOLD_W(w); return f.length >= 2 && FOLD_W(question).includes(f); })) {
        // A basket question that already carries a budget is a basket to build, not a
        // request to repeat the budget: "breakfast basket for 300 lira" answered "send
        // me your budget" while the payload held both fields.
        const intent = parseIntentLocal(question);
        const budget = Number(body.budget) || Number(intent.budget) || 0;
        const period = body.period || intent.period || 'week';
        if (!budget) {
          return json({ ok: true, mode: 'basket', answer: BASKET_ASK[lang] || BASKET_ASK.en, items: [], model: false, generated_at: null, need_budget: true });
        }
        const full = await loadChat(env);
        if (!full || !full.offers || !full.offers.length) {
          return json({ ok: true, mode: 'basket', answer: REFRESHING[lang] || REFRESHING.en, items: [], model: false, generated_at: null });
        }
        const basket = buildBasket(liveOffers(full), {
          budget, period, avoid: intent.avoid, cheaper: intent.cheaper, only_store: intent.only_store,
          add_groups: intent.add_groups, drop_groups: intent.drop_groups,
          prev_ids: Array.isArray(body.prev_ids) ? body.prev_ids : [],
        });
        const basketItems = (basket.items || []).filter((o) => o && o.id && o.price).map((o) => ({
          id: o.id, title: o.title, price: o.price, store: o.store, unit: o.unit || '',
          url: '/offer/' + encodeURIComponent(o.id) + '/' + (lang === 'ar' ? '' : '?lang=' + lang),
        }));
        return json({ ok: true, mode: 'basket', answer: fallbackSummary(basket, lang), items: basketItems, budget: basket.budget, period: basket.period, total: basket.total, model: false, generated_at: null });
      }
      const snap = await loadChatFor(env, q0);
      // No index yet is not an error the visitor can act on, and it must not become a
      // 5.5MB load: answer that there is nothing to match against right now.
      if (!snap || !snap.offers || !snap.offers.length) {
        const asked = (snap && snap.words && snap.words[0]) || words0(question);
        // No content word at all ("ايه ارخص؟"): the honest answer is a question back,
        // not "there are no offers with ايه".
        // A sentence that matched nothing is a question we did not understand, and
        // "no offers with X" for a word the shopper never meant as a product reads as
        // "the shop has nothing". Ask for the product instead. A short bare word keeps
        // the honest not-found: there really is no offer with it.
        if (!asked || looksLikeQuestion(question)) {
          const t = ASK_WHAT[lang] || ASK_WHAT.en;
          return json({ ok: true, mode: 'answer', answer: t, items: [], model: false, generated_at: null });
        }
        const text = snap && snap.indexSeen
          ? (NOT_FOUND[lang] || NOT_FOUND.en).replace('{w}', asked)
          : (REFRESHING[lang] || REFRESHING.en);
        return json({ ok: true, mode: 'answer', answer: text, items: [], model: false, generated_at: null });
      }
      snap.offers = liveOffers(snap);
      // The rows already are the answer to the word that was asked: they are the
      // cheapest offers that carry it, in whatever language the question used. Asking
      // ask() to match them again against their Turkish titles is what turned "milk"
      // (15 offers in the index) into "nothing found".
      if (snap.words && snap.words.length) {
        const items = snap.offers.slice(0, 8).map((o) => ({
          id: o.id, title: o.title, price: o.price, store: o.store, unit: o.unit || '',
          url: '/offer/' + encodeURIComponent(o.id) + '/' + (lang === 'ar' ? '' : '?lang=' + lang),
        }));
        const w = snap.words[0];
        const dearer = /(اغلى|أغلى|اغلي|أغلي|dearest|most expensive)/.test(FOLD_W(question));
        const shown = items.length;
        if (dearer) {
          const top = items[0] ? items[0].price : null;
          const line = (DEARER[lang] || DEARER.en).replace('{w}', w).replace('{p}', top == null ? '—' : moneyTR(top));
          return json({ ok: true, mode: 'list', answer: line, items, model: false, generated_at: null, dearer: true });
        }
        const totalN = Math.max(Number(snap.total) || shown, shown);
        const answer = totalN > shown
          ? (FOUND_OF[lang] || FOUND_OF.en).replace('{n}', String(shown)).replace('{t}', String(totalN)).replace('{w}', w)
          : (FOUND[lang] || FOUND.en).replace('{n}', String(shown)).replace('{w}', w);
        // A sentence is a question, and a question deserves an answer written for it:
        // every reply used to be this template, so the model was never called at all.
        // A bare word stays on the index path, which is the fast one.
        if (looksLikeQuestion(question)) {
          try {
            const res = await ask(env, snap, question, lang, body.history, Array.isArray(body.prev_ids) ? body.prev_ids.slice(0, 12) : [], ctx);
            // Only a model-written answer replaces the index answer. ask() falls back to
            // a heuristic when the model call fails, and that fallback said "nothing
            // matched your question" while returning seven coffee offers.
            if (res && res.model && res.answer) {
              logRubi(env, { at: new Date().toISOString(), lang, q: question.slice(0, 120), items: (res.items || []).length, model: Boolean(res.model), error: res.modelError || null }, ctx);
              return json({ ok: true, mode: 'answer', answer: res.answer, items: (res.items && res.items.length) ? res.items : items, model: Boolean(res.model), generated_at: snap.generated_at });
            }
          } catch (e) {
            // The index answer is already correct; a model that is down must not turn
            // a working search into an error.
          }
        }
        return json({ ok: true, mode: 'list', answer, items, model: false, generated_at: null });
      }
      try {
        const res = await ask(env, snap, question, lang, body.history, Array.isArray(body.prev_ids) ? body.prev_ids.slice(0, 12) : [], ctx);
        logRubi(env, { at: new Date().toISOString(), lang, q: question.slice(0, 120), items: res.items.length, model: Boolean(res.model), error: res.modelError || null }, ctx);
        return json({ ok: true, mode: 'answer', answer: res.answer, items: res.items, model: Boolean(res.model), generated_at: snap.generated_at });
      } catch (e) {
        return json({ ok: false, error: String((e && e.message) || e) }, 500);
      }
    }
    // An API path must never answer 200 with HTML or prose: a monitor reading it
    // would call a missing endpoint healthy.
    if (u.pathname.startsWith('/api/')) {
      return json({ ok: false, error: 'unknown endpoint', path: u.pathname }, 404);
    }
    return new Response('Aktüel Vitrin refresh API. See /api/meta.json', { headers: CORS });
  },
};





