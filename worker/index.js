// Oferta refresh API.
// A cron every 5 minutes works through a queue of catalogue pages, one page per
// invocation, so each run stays inside the Workers CPU budget. When the queue
// empties it publishes a fresh offers:v1 snapshot that the static site reads.
import { foldWord, idxBucket, idxShard, indexRows, shelfIdsFor, shelfFirst } from './searchindex.js';
import { bimTabGroups, parseBimCatalog, parseSokList, sokProductLinks, parseTrDateLabel, parseBizimToptan } from '../pipeline/parse.mjs';
import { SOK_CATEGORY_IDS, classifyBim } from '../pipeline/taxonomy.mjs';
import { buildBasket, readIntent, writeSummary, fallbackSummary, parseIntentLocal, parsePeople, looksLikeBasket } from './basket.js';
import { describeBatch, ask, offersFromPacked, IDX_POINTER, STORE_NAME, loadShelves, loadShelfIds, shelfFor, shelfPool, PRICE_LINE, moneyFor } from './assistant.js';
import { LEX, norm, isStop, isShortProduct, isContentToken, tokens } from './lexicon.js';
import { MODEL as MODEL_FOR_DEBUG, textOf } from './basket.js';
// Price alerts: the store/confirm/stop/send routes and the outbox the pipeline fills.
import { handleAlerts, handleAdminAlerts, sendOutbox } from './alerts.js';
import { moneyTR } from '../pipeline/money.mjs';
// First-party traffic counting: the collector the Pages middleware posts to, the read
// the admin panel shows, and the retention sweep the cron runs.
import { collectTraffic, collectEvent, trafficSummary, pruneTraffic, Traffic } from './traffic.js';
// The Durable Object the counts live in, exported from the entry module as wrangler
// requires for a class declared in another file.
export { Traffic };

// The Istanbul wall clock, read from the parts rather than re-parsed from a localised
// string: a catalogue day is a Turkish calendar day on every runtime, not on UTC only.
const IST_PARTS = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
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

// The alert path and the page must answer the same shelf. This route matched the query
// as a substring of the title, so ?q=milk returned 63 rows - 25 snacks, 20 personal-care,
// a lipgloss first - and not one dairy product, because "Milk" sits inside product names
// like "Milk Therapy". The page resolves a word through the index the build writes; this
// reads that same index rather than inventing a second matcher.
// A question about a basket is answered by the basket builder, not by the catalogue.
const BASKET_WORDS = ['sepet', 'basket', 'سلة', 'سلت', 'корзин', 'bütçe', 'butce', 'budget', 'ميزانية', 'бюджет'];
const BASKET_ASK = {
  ar: 'ابعتلي ميزانيتك والمدة (يوم، أسبوع، شهر) وأنا أبنيلك السلة من عروض الأسبوع.',
  en: 'Tell me your budget and the period (day, week, month) and I will build the basket from this week\'s offers.',
  tr: 'Bütçeni ve süreyi yaz (gün, hafta, ay), sepeti bu haftanın fırsatlarından kurayım.',
  ru: 'Укажите бюджет и срок (день, неделя, месяц) — соберу корзину из акций этой недели.',

  de: 'Nennen Sie mir Ihr Budget und den Zeitraum (Tag, Woche, Monat) und ich baue den Korb aus den Angeboten dieser Woche.',
  fr: 'Donnez-moi votre budget et la période (jour, semaine, mois) et je construis le panier avec les offres de cette semaine.',
  es: 'Dime tu presupuesto y el periodo (día, semana, mes) y armo la cesta con las ofertas de esta semana.',
  fa: 'بودجه و بازه (روز، هفته، ماه) را بگویید تا سبد را از پیشنهادهای این هفته بسازم.',
  ur: 'اپنا بجٹ اور مدت بتائیں (دن، ہفتہ، مہینہ) اور میں اس ہفتے کی پیشکشوں سے ٹوکری بنا دوں گا۔',
};
const REFRESHING = {
  ar: 'الكتالوج بيتحدّث دلوقتي. جرّب تاني بعد دقيقة.',
  en: 'The catalogue is being refreshed. Try again in a minute.',
  tr: 'Katalog şu anda güncelleniyor. Bir dakika sonra tekrar deneyin.',
  ru: 'Каталог обновляется. Попробуйте через минуту.',

  de: 'Der Katalog wird gerade aktualisiert. Versuchen Sie es in einer Minute noch einmal.',
  fr: 'Le catalogue est en cours de mise à jour. Réessayez dans une minute.',
  es: 'El catálogo se está actualizando. Inténtalo de nuevo en un minuto.',
  fa: 'کاتالوگ در حال به‌روزرسانی است. یک دقیقه بعد دوباره امتحان کنید.',
  ur: 'کیٹلاگ اپ ڈیٹ ہو رہا ہے۔ ایک منٹ بعد دوبارہ کوشش کریں۔',
};
const FOUND = {
  ar: 'أرخص {n} عرض لـ«{w}»:',
  en: 'The {n} cheapest offers for “{w}”:',
  tr: '“{w}” için en ucuz {n} fırsat:',
  ru: 'Самые дешёвые предложения по «{w}» ({n}):',

  de: 'Die {n} günstigsten Angebote für „{w}“:',
  fr: 'Les {n} offres les moins chères pour « {w} » :',
  es: 'Las {n} ofertas más baratas de «{w}»:',
  fa: '{n} پیشنهاد ارزان‌تر برای «{w}»:',
  ur: '«{w}» کی {n} سب سے سستی پیشکشیں:',
};
// The number in the sentence has to be the number of cards under it: the reply said
// "the cheapest 62 offers" above five cards. When the index knows more than the reply
// can carry, it says how many of how many.
const FOUND_OF = {
  ar: 'أرخص {n} من {t} عرض لـ«{w}»:',
  en: '{n} of the {t} cheapest offers for “{w}”:',
  tr: '“{w}” için en ucuz {t} fırsattan {n} tanesi:',
  ru: '{n} из {t} самых дешёвых предложений по «{w}»:',

  de: '{n} von {t} günstigsten Angeboten für „{w}“:',
  fr: '{n} des {t} offres les moins chères pour « {w} » :',
  es: '{n} de las {t} ofertas más baratas de «{w}»:',
  fa: '{n} از {t} پیشنهاد ارزان‌تر «{w}»:',
  ur: '«{w}» کی {t} میں سے {n} سستی پیشکشیں:',
};
// The sentence above the cards. It said the cheapest product and its price, then the
// count, then the same product and its price again: "BADEM PINARI SU 0,5 LT بسعر 5,65 ₺
// في Yunus Market. أرخص 8 من 59 عرض لـ«ميه»: BADEM PINARI SU 0,5 LT بـ5,65 ₺." The price
// line answers "how much", the count line says what follows, and the first card is the
// product: three copies of one fact, in every language. The sentence is one line now.
export function listAnswerLine(lang, cheapest, totalN, shown, word) {
  const head = totalN > shown
    ? (FOUND_OF[lang] || FOUND_OF.en).replace('{n}', String(shown)).replace('{t}', String(totalN)).replace('{w}', word)
    : (FOUND[lang] || FOUND.en).replace('{n}', String(shown)).replace('{w}', word);
  const priceLine = cheapest && cheapest.price > 0
    ? (PRICE_LINE[lang] || PRICE_LINE.en)(cheapest.title, moneyFor(lang, cheapest.price), STORE_NAME[cheapest.store] || '')
    : '';
  return priceLine ? priceLine + ' ' + head : head;
}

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

  de: 'Der Index sortiert ab dem günstigsten. Das teuerste „{w}“, das ich habe, ist {p} ₺ — es kann teurere geben, die er nicht abdeckt.',
  fr: 'L’index commence par le moins cher. Le « {w} » le plus cher que j’aie est {p} ₺ — il peut y en avoir de plus chers qu’il ne couvre pas.',
  es: 'El índice va de más barato a más caro. El «{w}» más caro que tengo es {p} ₺; puede haber otros más caros que no cubre.',
  fa: 'فهرست از ارزان‌ترین شروع می‌شود. گران‌ترین «{w}» که دارم {p} ₺ است — ممکن است گران‌تر هم باشد که در فهرست نیست.',
  ur: 'فہرست سب سے سستے سے شروع ہوتی ہے۔ «{w}» میں سب سے مہنگا جو میرے پاس ہے {p} ₺ ہے — ممکن ہے اس سے مہنگے بھی ہوں جو فہرست میں نہ ہوں۔',
};
const ASK_WHAT = {
  ar: 'عايز أرخص إيه؟ اكتب اسم المنتج (زيت، أرز، حليب…) وأنا أجيبلك أرخص عروضه.',
  en: 'What should I find for you? Type the product (oil, rice, milk…) and I will list its cheapest offers.',
  tr: 'Ne aramamı istersin? Ürünü yaz (yağ, pirinç, süt…), en ucuz fırsatları listeleyeyim.',
  ru: 'Что найти? Напишите продукт (масло, рис, молоко…) — покажу самые дешёвые предложения.',

  de: 'Was soll ich suchen? Schreiben Sie das Produkt (Öl, Reis, Milch …) und ich zeige die günstigsten Angebote.',
  fr: 'Que dois-je chercher ? Écrivez le produit (huile, riz, lait…) et je montre les offres les moins chères.',
  es: '¿Qué busco? Escribe el producto (aceite, arroz, leche…) y te muestro las ofertas más baratas.',
  fa: 'چه چیزی را پیدا کنم؟ نام محصول را بنویسید (روغن، برنج، شیر…) تا ارزان‌ترین پیشنهادها را نشان دهم.',
  ur: 'کیا ڈھونڈوں؟ پروڈکٹ کا نام لکھیں (تیل، چاول، دودھ…) اور میں سب سے سستی پیشکشیں دکھاؤں گا۔',
};
const NOT_FOUND = {
  ar: 'مش لاقي «{w}» في عروض الأسبوع ده. جرّب اسم منتج تاني (زيت، أرز، حليب…) أو اسألني عن سعر حاجة معينة.',
  en: 'I could not find “{w}” in this week’s offers. Try another product name (oil, rice, milk…), or ask me the price of something.',
  tr: 'Bu hafta “{w}” bulamadım. Başka bir ürün adı dene (yağ, pirinç, süt…) ya da belirli bir şeyin fiyatını sor.',
  ru: 'На этой неделе я не нашёл «{w}». Попробуйте другое название (масло, рис, молоко…) или спросите цену конкретного товара.',

  de: 'Ich habe „{w}“ in den Angeboten dieser Woche nicht gefunden. Versuchen Sie einen anderen Produktnamen (Öl, Reis, Milch …) oder fragen Sie nach dem Preis von etwas Bestimmtem.',
  fr: 'Je n’ai pas trouvé « {w} » dans les offres de cette semaine. Essayez un autre nom de produit (huile, riz, lait…) ou demandez-moi le prix de quelque chose.',
  es: 'No he encontrado «{w}» en las ofertas de esta semana. Prueba otro nombre de producto (aceite, arroz, leche…) o pregúntame el precio de algo concreto.',
  fa: '«{w}» را در پیشنهادهای این هفته پیدا نکردم. نام محصول دیگری را امتحان کنید (روغن، برنج، شیر…) یا قیمت یک چیز مشخص را بپرسید.',
  ur: 'اس ہفتے کی پیشکشوں میں «{w}» نہیں ملا۔ کوئی دوسرا پروڈکٹ نام لکھیں (تیل، چاول، دودھ…) یا کسی خاص چیز کی قیمت پوچھیں۔',
};

// Rubi is a chat before it is a search box. A greeting is not a product, and answering
// "there are no offers called how-are-you" is a machine talking to itself. Three kinds
// of message get three answers: small talk, a question about the site, and a product.
// Only the third one searches the catalogue.
const HELLO = {
  ar: 'أهلاً! أنا روبي، بقارن عروض السوبر ماركت الأسبوع ده وأقولك أرخص سعر ومن أنهي متجر. عايز تعرف سعر إيه؟',
  en: 'Hi! I am Rubi. I compare this week’s supermarket offers and tell you the cheapest price and which store has it. What would you like the price of?',
  tr: 'Merhaba! Ben Rubi. Bu haftanın market fiyatlarını karşılaştırıp en ucuzunu ve hangi mağazada olduğunu söylüyorum. Neyin fiyatını merak ediyorsun?',
  ru: 'Здравствуйте! Я Руби. Сравниваю цены в супермаркетах на этой неделе и говорю, где дешевле. Что посмотреть?',

  de: 'Hallo! Ich bin Rubi. Ich vergleiche die Supermarktangebote dieser Woche und sage Ihnen den günstigsten Preis und in welchem Markt. Wovon möchten Sie den Preis wissen?',
  fr: 'Bonjour ! Je suis Rubi. Je compare les offres des supermarchés de cette semaine et je vous donne le prix le plus bas et le magasin. Le prix de quoi ?',
  es: '¡Hola! Soy Rubi. Comparo las ofertas de supermercado de esta semana y te digo el precio más bajo y en qué tienda. ¿De qué quieres saber el precio?',
  fa: 'سلام! من روبی هستم. پیشنهادهای سوپرمارکت‌ها را این هفته مقایسه می‌کنم و ارزان‌ترین قیمت و فروشگاه را می‌گویم. قیمت چه چیزی را می‌خواهید؟',
  ur: 'ہیلو! میں روبی ہوں۔ اس ہفتے سپر مارکیٹ کی پیشکشیں موازنہ کر کے سب سے کم قیمت اور دکان بتاتا ہوں۔ کس چیز کی قیمت چاہیے؟',
};
const THANKS = {
  ar: 'العفو! لو محتاج حاجة تانية، اكتب اسم منتج وأنا أدور عليه.',
  en: 'You are welcome. If you need anything else, type a product and I will look it up.',
  tr: 'Rica ederim. Başka bir şey istersen ürün adını yaz, bakayım.',
  ru: 'Пожалуйста. Если нужно что-то ещё, напишите название продукта.',

  de: 'Gern geschehen. Wenn Sie noch etwas brauchen, schreiben Sie ein Produkt und ich schaue nach.',
  fr: 'Avec plaisir. Si vous avez besoin d’autre chose, écrivez un produit et je regarde.',
  es: 'De nada. Si necesitas algo más, escribe un producto y lo busco.',
  fa: 'خواهش می‌کنم. اگر چیز دیگری لازم دارید، نام محصول را بنویسید تا نگاه کنم.',
  ur: 'کوئی بات نہیں۔ اگر کچھ اور چاہیے تو پروڈکٹ کا نام لکھیں، میں دیکھتا ہوں۔',
};
const BYE = {
  ar: 'سلام! لو رجعت، أنا هنا.',
  en: 'Bye for now. I will be here when you come back.',
  tr: 'Görüşürüz. Döndüğünde buradayım.',
  ru: 'До связи. Я здесь, когда вернётесь.',
  de: 'Bis bald. Ich bin hier, wenn Sie zurückkommen.',
  fr: 'À bientôt. Je serai là quand vous reviendrez.',
  es: 'Hasta pronto. Estaré aquí cuando vuelvas.',
  fa: 'فعلاً خداحافظ. هر وقت برگردید، من اینجا هستم.',
  ur: 'ابھی کے لیے خدا حافظ۔ جب آپ واپس آئیں، میں یہیں ہوں گا۔',
};
const ABOUT = {
  ar: 'أنا روبي، مساعد أوفيرتا. بجمع عروض السوبر ماركت في تركيا كل أسبوع وأقولك أرخص سعر لمنتج معين ومن أنهي متجر، وأقدر أجهزلك سلة بميزانية معينة. اكتب اسم منتج أو ميزانية.',
  en: 'I am Rubi, the Oferta assistant. I collect Turkey’s supermarket offers every week and tell you the cheapest price for a product and which store has it. I can also build a basket to a budget. Type a product or a budget.',
  tr: 'Ben Rubi, Oferta asistanı. Türkiye’deki market fiyatlarını her hafta toplayıp bir ürünün en ucuz fiyatını ve hangi mağazada olduğunu söylüyorum. Bütçeye göre sepet de kurabilirim. Ürün ya da bütçe yaz.',
  ru: 'Я Руби, помощник Oferta. Каждую неделю собираю предложения супермаркетов Турции и говорю самую низкую цену и где она. Могу собрать корзину под бюджет. Напишите продукт или бюджет.',
  de: 'Ich bin Rubi, der Oferta-Assistent. Ich sammle jede Woche die Supermarktangebote der Türkei und sage Ihnen den günstigsten Preis und in welchem Markt. Ich baue auch einen Korb nach Budget. Schreiben Sie ein Produkt oder ein Budget.',
  fr: 'Je suis Rubi, l’assistant Oferta. Je rassemble chaque semaine les offres des supermarchés de Turquie et je vous donne le prix le plus bas et le magasin. Je peux aussi composer un panier selon votre budget. Écrivez un produit ou un budget.',
  es: 'Soy Rubi, el asistente de Oferta. Cada semana reúno las ofertas de supermercados de Turquía y te digo el precio más bajo y en qué tienda. También armo una cesta según tu presupuesto. Escribe un producto o un presupuesto.',
  fa: 'من روبی هستم، دستیار اوفرتا. هر هفته پیشنهادهای سوپرمارکت‌های ترکیه را جمع می‌کنم و ارزان‌ترین قیمت و فروشگاه را می‌گویم. سبد را هم بر اساس بودجه می‌سازم. نام محصول یا بودجه را بنویسید.',
  ur: 'میں روبی ہوں، اوفرتا کا معاون۔ ہر ہفتے ترکی کی سپر مارکیٹ پیشکشیں جمع کر کے سب سے کم قیمت اور دکان بتاتا ہوں۔ بجٹ کے مطابق ٹوکری بھی بناتا ہوں۔ پروڈکٹ یا بجٹ لکھیں۔',
};
// The words of a greeting, a thank you and a goodbye, in the four languages the chat
// serves. A message is small talk only when every word in it is one of these: "hi, how
// much is milk" keeps its product word and goes to the catalogue.
const HELLO_W = new Set(['ازيك', 'ازيكم', 'ازيكو', 'عامل', 'عامله', 'عاملة', 'عاملين', 'اهلا', 'أهلا', 'هلا', 'مرحبا',
  'السلام', 'عليكم', 'سلام', 'صباح', 'مساء', 'الخير', 'النور', 'روبي', 'روبى', 'يا',
  'hi', 'hello', 'hey', 'hiya', 'yo', 'good', 'morning', 'evening', 'afternoon', 'there', 'rubi',
  'merhaba', 'selam', 'merhabalar', 'gunaydin', 'iyi', 'aksamlar', 'aksam', 'hoş', 'geldin',
  'привет', 'здравствуйте', 'добрый', 'день', 'вечер', 'руби',
  // The five languages the chat took on 25 Dec. Without these a German "hallo" was not
  // small talk at all: it went to the catalogue as a product and came back "I could not
  // find hallo".
  'hallo', 'guten', 'tag', 'morgen', 'abend', 'servus', 'moin', 'gruss',
  'bonjour', 'salut', 'bonsoir', 'coucou',
  'hola', 'buenos', 'buenas', 'dias', 'tardes', 'noches',
  'درود', 'سلام', 'ہیلو', 'علیکم', 'صبح', 'بخیر']);
const THANKS_W = new Set(['شكرا', 'شكراً', 'متشكر', 'متشكرة', 'متشكرين', 'ربنا', 'يكرمك', 'خير', 'جزاك', 'الله',
  'thanks', 'thank', 'you', 'thx', 'much', 'so', 'tesekkur', 'tesekkurler', 'sağol', 'sagol', 'eyvallah', 'cok', 'çok',
  'спасибо', 'благодарю', 'большое',
  'danke', 'dank', 'vielen', 'merci', 'gracias', 'مرسی', 'ممنون', 'متشکرم', 'شکریہ', 'تشکر']);
const BYE_W = new Set(['باي', 'سلام', 'مع', 'السلامة', 'بخاطرك', 'bye', 'goodbye', 'see', 'you', 'later', 'soon',
  'gorusuruz', 'hoşca', 'hosca', 'kal', 'пока', 'до', 'свидания', 'всего', 'доброго',
  'tschuss', 'wiedersehen', 'spater', 'revoir', 'adieu', 'adios', 'hasta', 'luego',
  'خداحافظ', 'حافظ', 'اللہ', 'ملتے', 'پھر']);
const SITE_Q = /(?:^|\s)(?:ايه الموقع|الموقع ده|موقعكم|بتعمل ايه|بتقدم ايه|انت مين|مين انت|what is this site|what is rubi|who are you|what can you do|how does (?:it|this|rubi) work|bu site|site ne|nasıl çalışıyor|nasil calisiyor|ne yapıyorsun|что это за сайт|кто ты|что ты умеешь)(?:\s|\?|$)/;
function smallTalk(question, lang) {
  const folded = FOLD_W(question).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!folded) return null;
  if (SITE_Q.test(folded)) return ABOUT[lang] || ABOUT.en;
  const words = folded.split(' ').filter(Boolean);
  // Politeness and question words may sit around a greeting ("ازيك يا روبي", "hi there");
  // they are not products, and the sets above already hold them.
  const every = (set) => words.every((w) => set.has(w) || STOP.has(w) || QUESTION_WORDS.has(w) || isStop(w));
  const any = (set) => words.some((w) => set.has(w));
  if (words.length <= 5 && every(THANKS_W) && any(THANKS_W)) return THANKS[lang] || THANKS.en;
  if (words.length <= 5 && every(BYE_W) && any(BYE_W) && !any(HELLO_W)) return BYE[lang] || BYE.en;
  if (words.length <= 5 && every(HELLO_W) && any(HELLO_W)) return HELLO[lang] || HELLO.en;
  return null;
}

// A question already names the slice of the catalogue it needs: the word index holds,
// per word, the five cheapest offers that carry it. So answering reads one small file
// per first letter instead of building 9,464 offer objects, which is over the free
// plan's 10ms on its own.
// The first content word of the question, for a message that has nothing to report.
const QUESTION_WORDS = new Set(['ايه', 'إيه', 'فين', 'كام', 'مين', 'هو', 'هي', 'يا', 'هل', 'ازاي', 'إزاي',
  'ليه', 'امتى', 'إمتى', 'انهي', 'أنهي', 'عايز', 'عاوز', 'عايزة', 'محتاج', 'محتاجة', 'ممكن', 'عندك', 'عندكم',
  'فيه', 'بقولك', 'لو', 'سمحت', 'what', 'which', 'where', 'how', 'much', 'many', 'the', 'any', 'have']);
// A two-letter product word ("su", "et") counts as a content word; isContentToken also
// tells "su" (water) from "şu" (this), which fold onto the same token. The raw word is
// what the lexicon is asked about, the folded one is what the answer has to contain.
const words0 = (q) => {
  for (const t of String(q || '').toLowerCase().split(/\s+/).filter(Boolean)) {
    const w = FOLD_W(t);
    // isContentToken already applies the lexicon's stopword list to the raw word, which
    // is the only way "su" (water) survives next to "şu" (this): both fold to "su", so a
    // second check on the folded token threw the water question away again.
    if (!isContentToken(t)) continue;
    if (STOP.has(w) || QUESTION_WORDS.has(w)) continue;
    return w;
  }
  return '';
};
// Four words or a question mark is a sentence, not a search word.
const looksLikeQuestion = (q) => /[?؟]/.test(q) || String(q).trim().split(/\s+/).length >= 4;

// Question words are not product words: "do you have coffee" answered on "you".

// The chat speaks nine languages, the catalogue is Turkish. A shopper in German, French,
// Spanish, Persian or Urdu typed a real question and got "I could not find 'haben'" -
// the endpoint fell back to English and the English rules took the first word of the
// question as the product. These are the product words in those five languages, mapped
// onto the Turkish word the catalogue uses, so the same path that answers "milk"
// answers "Milch", "lait", "leche", "شیر" and "دودھ".
const LANG_WORDS = {
  en: {
    // English already reaches the catalogue through the index, but a few words land on
    // the wrong thing: "charger" found a Lego Dodge Charger, "pen" an eyebrow pencil.
    charger: 'şarj aleti', 'phone charger': 'şarj aleti', headphones: 'kulaklık', cable: 'kablo',
    bulb: 'ampul', 'light bulb': 'ampul', pen: 'kalem', soap: 'sabun', 'dish soap': 'bulaşık deterjanı',
    'laundry detergent': 'deterjan', 'washing powder': 'deterjan', tissues: 'peçete',
    'garbage bags': 'çöp torbası', nappies: 'bebek bezi', 'phone case': 'telefon kılıfı',
  },
  de: {
    milch: 'süt', wasser: 'su', brot: 'ekmek', ei: 'yumurta', eier: 'yumurta', käse: 'peynir',
    joghurt: 'yoğurt', butter: 'tereyağı', zucker: 'şeker', salz: 'tuz', mehl: 'un',
    nudeln: 'makarna', reis: 'pirinç', tee: 'çay', kaffee: 'kahve',
    öl: 'ayçiçek', sonnenblumenöl: 'ayçiçek', olivenöl: 'zeytinyağı', honig: 'bal',
    marmelade: 'reçel', schokolade: 'çikolata', kekse: 'bisküvi', ketchup: 'ketçap',
    mayonnaise: 'mayonez', thunfisch: 'ton', wurst: 'sosis', fleisch: 'et', hähnchen: 'tavuk',
    lammfleisch: 'kuzu', tomate: 'domates', tomaten: 'domates', gurke: 'salatalık',
    kartoffel: 'patates', kartoffeln: 'patates', zwiebel: 'soğan', banane: 'muz',
    äpfel: 'elma', apfel: 'elma', orangen: 'portakal', orange: 'portakal', zitrone: 'limon',
    saft: 'meyve suyu', cola: 'cola', waschmittel: 'deterjan', spülmittel: 'bulaşık deterjanı',
    shampoo: 'şampuan', windeln: 'bebek bezi', toilettenpapier: 'tuvalet kağıdı',
    taschentücher: 'peçete', seife: 'sabun', zahnpasta: 'diş macunu', deo: 'deodorant',
    rasierer: 'jilet', eis: 'dondurma', tiefkühl: 'donuk', müsli: 'gevrek', bleichmittel: 'çamaşır suyu',
    linsen: 'mercimek', kichererbsen: 'nohut', bohnen: 'fasulye', nüsse: 'fındık',
    grieß: 'irmik', katzenfutter: 'kedi', hundefutter: 'köpek', tierfutter: 'mama',
    baby: 'bebek', fernseher: 'tv', ladegerät: 'şarj aleti', kabel: 'kablo', kopfhörer: 'kulaklık',
    glühbirne: 'ampul', spielzeug: 'oyuncak', kugelschreiber: 'kalem', telefon: 'telefon',
  },
  fr: {
    lait: 'süt', eau: 'su', pain: 'ekmek', oeuf: 'yumurta', oeufs: 'yumurta', fromage: 'peynir',
    yaourt: 'yoğurt', beurre: 'tereyağı', sucre: 'şeker', sel: 'tuz', farine: 'un',
    pâtes: 'makarna', pates: 'makarna', riz: 'pirinç', thé: 'çay', the: 'çay', café: 'kahve', cafe: 'kahve',
    huile: 'ayçiçek', "huile d'olive": 'zeytinyağı', miel: 'bal', confiture: 'reçel',
    chocolat: 'çikolata', biscuits: 'bisküvi', ketchup: 'ketçap', mayonnaise: 'mayonez',
    thon: 'ton', saucisse: 'sosis', viande: 'et', poulet: 'tavuk', agneau: 'kuzu',
    tomate: 'domates', concombre: 'salatalık', pomme: 'elma', pommes: 'elma',
    "pomme de terre": 'patates', oignon: 'soğan', banane: 'muz', orange: 'portakal',
    citron: 'limon', jus: 'meyve suyu', cola: 'cola', lessive: 'deterjan',
    "liquide vaisselle": 'bulaşık deterjanı', shampoing: 'şampuan', couches: 'bebek bezi',
    "papier toilette": 'tuvalet kağıdı', mouchoirs: 'peçete', savon: 'sabun',
    dentifrice: 'diş macunu', déodorant: 'deodorant', deodorant: 'deodorant', rasoir: 'jilet',
    glace: 'dondurma', surgelés: 'donuk', surgeles: 'donuk', céréales: 'gevrek', cereales: 'gevrek',
    javel: 'çamaşır suyu', lentilles: 'mercimek', "pois chiches": 'nohut', haricots: 'fasulye',
    noix: 'fındık', semoule: 'irmik', "nourriture pour chat": 'kedi', "nourriture pour chien": 'köpek',
    bébé: 'bebek', bebe: 'bebek', télévision: 'tv', television: 'tv', chargeur: 'şarj aleti',
    câble: 'kablo', cable: 'kablo', écouteurs: 'kulaklık', ecouteurs: 'kulaklık',
    ampoule: 'ampul', jouet: 'oyuncak', stylo: 'kalem', téléphone: 'telefon', telephone: 'telefon',
  },
  es: {
    leche: 'süt', agua: 'su', pan: 'ekmek', huevo: 'yumurta', huevos: 'yumurta', queso: 'peynir',
    yogur: 'yoğurt', mantequilla: 'tereyağı', azúcar: 'şeker', azucar: 'şeker', sal: 'tuz',
    harina: 'un', pasta: 'makarna', arroz: 'pirinç', té: 'çay', te: 'çay', café: 'kahve', cafe: 'kahve',
    aceite: 'ayçiçek', "aceite de oliva": 'zeytinyağı', miel: 'bal', mermelada: 'reçel',
    chocolate: 'çikolata', galletas: 'bisküvi', kétchup: 'ketçap', ketchup: 'ketçap',
    mayonesa: 'mayonez', atún: 'ton', atun: 'ton', salchicha: 'sosis', carne: 'et',
    pollo: 'tavuk', cordero: 'kuzu', tomate: 'domates', pepino: 'salatalık', patata: 'patates',
    patatas: 'patates', cebolla: 'soğan', plátano: 'muz', platano: 'muz', manzana: 'elma',
    naranja: 'portakal', limón: 'limon', limon: 'limon', zumo: 'meyve suyu', jugo: 'meyve suyu',
    cola: 'cola', detergente: 'deterjan', champú: 'şampuan', champu: 'şampuan',
    pañales: 'bebek bezi', panales: 'bebek bezi', "papel higiénico": 'tuvalet kağıdı',
    "papel higienico": 'tuvalet kağıdı', pañuelos: 'peçete', panuelos: 'peçete', jabón: 'sabun',
    jabon: 'sabun', "pasta de dientes": 'diş macunu', desodorante: 'deodorant',
    maquinilla: 'jilet', helado: 'dondurma', congelado: 'donuk', cereales: 'gevrek',
    lejía: 'çamaşır suyu', lejia: 'çamaşır suyu', lentejas: 'mercimek', garbanzos: 'nohut',
    judías: 'fasulye', judias: 'fasulye', "frutos secos": 'fındık', sémola: 'irmik',
    semola: 'irmik', "comida para gato": 'kedi', "comida para perro": 'köpek', bebé: 'bebek',
    bebe: 'bebek', televisión: 'tv', television: 'tv', cargador: 'şarj aleti', cable: 'kablo',
    auriculares: 'kulaklık', bombilla: 'ampul', juguete: 'oyuncak', bolígrafo: 'kalem',
    boligrafo: 'kalem', teléfono: 'telefon', telefono: 'telefon',
  },
  fa: {
    'شیر': 'süt', 'آب': 'su', 'نان': 'ekmek', 'تخم مرغ': 'yumurta', 'پنیر': 'peynir',
    'ماست': 'yoğurt', 'کره': 'tereyağı', 'شکر': 'şeker', 'نمک': 'tuz', 'آرد': 'un',
    'ماکارونی': 'makarna', 'برنج': 'pirinç', 'چای': 'çay', 'قهوه': 'kahve',
    'روغن': 'ayçiçek', 'روغن زیتون': 'zeytinyağı', 'عسل': 'bal', 'مربا': 'reçel',
    'شکلات': 'çikolata', 'بیسکویت': 'bisküvi', 'سس گوجه': 'ketçap', 'سس مایونز': 'mayonez',
    'تن ماهی': 'ton', 'سوسیس': 'sosis', 'گوشت': 'et', 'مرغ': 'tavuk', 'گوشت بره': 'kuzu',
    'گوجه فرنگی': 'domates', 'خیار': 'salatalık', 'سیب زمینی': 'patates', 'پیاز': 'soğan',
    'موز': 'muz', 'سیب': 'elma', 'پرتقال': 'portakal', 'لیمو': 'limon', 'آب میوه': 'meyve suyu',
    'کولا': 'cola', 'مواد شوینده': 'deterjan', 'شامپو': 'şampuan', 'پوشک': 'bebek bezi',
    'دستمال توالت': 'tuvalet kağıdı', 'دستمال کاغذی': 'peçete', 'صابون': 'sabun',
    'خمیر دندان': 'diş macunu', 'دئودورانت': 'deodorant', 'تیغ': 'jilet', 'بستنی': 'dondurma',
    'منجمد': 'donuk', 'غلات صبحانه': 'gevrek', 'سفید کننده': 'çamaşır suyu', 'عدس': 'mercimek',
    'نخود': 'nohut', 'لوبیا': 'fasulye', 'آجیل': 'fındık', 'سمولینا': 'irmik',
    'غذای گربه': 'kedi', 'غذای سگ': 'köpek', 'نوزاد': 'bebek', 'تلویزیون': 'tv',
    'شارژر': 'şarj aleti', 'کابل': 'kablo', 'هدفون': 'kulaklık', 'لامپ': 'ampul',
    'اسباب بازی': 'oyuncak', 'خودکار': 'kalem', 'تلفن': 'telefon',
  },
  ru: {
    'зарядка': 'şarj aleti', 'зарядное': 'şarj aleti', 'телефон': 'telefon',
    'наушники': 'kulaklık', 'кабель': 'kablo', 'лампочка': 'ampul',
    'игрушка': 'oyuncak', 'ручка': 'kalem', 'стиральный порошок': 'deterjan',
    'мыло': 'sabun', 'зубная паста': 'diş macunu', 'туалетная бумага': 'tuvalet kağıdı',
    'подгузники': 'bebek bezi', 'шампунь': 'şampuan', 'дезодорант': 'deodorant',
    'бритва': 'jilet', 'мороженое': 'dondurma', 'корм для кошек': 'kedi',
    'корм для собак': 'köpek', 'телевизор': 'tv',
  },
  ur: {
    'دودھ': 'süt', 'پانی': 'su', 'روٹی': 'ekmek', 'انڈا': 'yumurta', 'انڈے': 'yumurta',
    'پنیر': 'peynir', 'دہی': 'yoğurt', 'مکھن': 'tereyağı', 'چینی': 'şeker', 'نمک': 'tuz',
    'آٹا': 'un', 'پاستا': 'makarna', 'چاول': 'pirinç', 'چائے': 'çay', 'کافی': 'kahve',
    'تیل': 'ayçiçek', 'زیتون کا تیل': 'zeytinyağı', 'شہد': 'bal', 'جیم': 'reçel',
    'چاکلیٹ': 'çikolata', 'بسکٹ': 'bisküvi', 'کیچپ': 'ketçap', 'میونیز': 'mayonez',
    'ٹونا': 'ton', 'سوسیج': 'sosis', 'گوشت': 'et', 'مرغی': 'tavuk', 'بھیڑ کا گوشت': 'kuzu',
    'ٹماٹر': 'domates', 'کھیرا': 'salatalık', 'آلو': 'patates', 'پیاز': 'soğan',
    'کیلا': 'muz', 'سیب': 'elma', 'مالٹا': 'portakal', 'لیموں': 'limon', 'جوس': 'meyve suyu',
    'کولا': 'cola', 'صابن پاؤڈر': 'deterjan', 'شیمپو': 'şampuan', 'ڈائپر': 'bebek bezi',
    'ٹوائلٹ پیپر': 'tuvalet kağıdı', 'ٹشو': 'peçete', 'صابن': 'sabun',
    'ٹوتھ پیسٹ': 'diş macunu', 'ڈیوڈرنٹ': 'deodorant', 'ریزر': 'jilet', 'آئس کریم': 'dondurma',
    'منجمد': 'donuk', 'اناج': 'gevrek', 'بلیچ': 'çamaşır suyu', 'دال': 'mercimek',
    'چنے': 'nohut', 'پھلیاں': 'fasulye', 'خشک میوہ': 'fındık', 'سوجی': 'irmik',
    'بلی کی خوراک': 'kedi', 'کتے کی خوراک': 'köpek', 'بچہ': 'bebek', 'ٹی وی': 'tv',
    'چارجر': 'şarj aleti', 'کیبل': 'kablo', 'ہیڈ فون': 'kulaklık', 'بلب': 'ampul',
    'کھلونا': 'oyuncak', 'قلم': 'kalem', 'فون': 'telefon',
  },
};
// One lookup for every language: the word, folded the way the index folds it.
const LANG_WORD = (() => {
  const m = new Map();
  // A shopper types "Ladegerät" and the question is folded to "ladegerat": the key has
  // to be the same on both sides, so every form of the word is registered.
  const plain = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\u00df/g, 'ss');
  for (const table of Object.values(LANG_WORDS)) for (const [w, tr] of Object.entries(table)) {
    for (const k of [norm(w), plain(w)]) if (k && !m.has(k)) m.set(k, tr);
  }
  return m;
})();

// German, French, Spanish, Persian and Urdu question words. Without these the first
// word of the question became the product: "haben Sie Milch?" searched for "haben",
// "avez-vous du lait ?" for "avez", "tiene leche" for "tiene".
const STOP_LANG = ['у', 'вас', 'тебя', 'есть', 'мне', 'нужен', 'нужна', 'нужно', 'сколько', 'стоит',
  'цена', 'почём', 'почем', 'можно', 'дайте', 'пожалуйста', 'какой', 'какая', 'какие', 'это', 'на',
  'haben', 'habe', 'hast', 'sie', 'du', 'ein', 'eine', 'einen', 'gibt', 'es', 'was',
  'kostet', 'kosten', 'wie', 'viel', 'bitte', 'ich', 'brauche', 'möchte', 'der', 'die',
  'das', 'ist', 'sind', 'im', 'für', 'und', 'oder', 'mit', 'ohne', 'von', 'zu', 'dem', 'den',
  'avez', 'vous', 'tu', 'as', 'un', 'une', 'des', 'du', 'de', 'le', 'la', 'les', 'est', 'sont',
  'combien', 'coûte', 'coute', 'je', 'voudrais', 'pour', 'et', 'ou', 'avec', 'sans', 'il', 'y', 'a',
  'tiene', 'tienes', 'hay', 'una', 'unos', 'unas', 'el', 'los', 'las', 'del', 'cuánto', 'cuanto',
  'cuesta', 'quiero', 'para', 'con', 'sin', 'son', 'me', 'das', 'que',
  'آیا', 'دارید', 'داری', 'داره', 'هست', 'است', 'یک', 'از', 'برای', 'با', 'بدون', 'چه', 'چند',
  'قیمت', 'چقدر', 'میخواهم', 'و', 'یا', 'در', 'که', 'این', 'آن',
  'کیا', 'آپ', 'کے', 'پاس', 'ہے', 'ہیں', 'ایک', 'کی', 'کا', 'میں', 'اور', 'سے', 'قیمت', 'کتنے',
  'کتنا', 'چاہیے', 'دو', 'کوئی'];
const STOP = new Set(['the', 'you', 'have', 'any', 'for', 'and', 'are', 'there', 'what', 'which', 'with',
    'where', 'who', 'whom', 'when', 'why', 'whose', 'sells', 'sell',
    // Which shop, not which product: "أي متجر أرخص في الحليب" looked up "متجر حليب",
    // and "hangi markette" searched for the word "markette".
    'store', 'stores', 'shop', 'shops', 'chain', 'chains', 'markette', 'magaza', 'magazada', 'zincir',
    'zincirde', 'sube', 'subesi', 'متجر', 'متاجر', 'محل', 'ماركت',
    'هل', 'فيه', 'عندك', 'عندكم', 'ايه', 'إيه', 'من', 'في', 'على', 'عن', 'ولا', 'او', 'أو', 'كل',
    'var', 'mi', 'mı', 'mu', 'mü', 've', 'bir', 'icin', 'için', 'neler', 'hangi', 'fiyat', 'kac', 'kaç',
    'est', 'les', 'des', 'une', 'der', 'die', 'das', 'und', 'ist', 'gibt', 'es', 'v', 'na',
    'عايز', 'عاوز', 'عايزة', 'محتاج', 'محتاجة', 'بكام', 'كام', 'حاجة', 'ازاي', 'فين', 'ليه', 'مين',
    'عندكو', 'ممكن', 'بدي', 'اريد', 'أريد', 'سمحت', 'لو', 'بس', 'هو', 'هي', 'انا', 'أنا', 'مش',
    // "عنده/عندها" and the verbs of wanting are not products either.
    'عنده', 'عندها', 'عندهم', 'اشتري', 'أشتري', 'اشترى', 'أشترى', 'بتاع', 'بتاعة',
    // Sorting and quality words are orders, not products: "ارخص" alone is a question
    // about what to sort, and answering "no offers with ارخص" hides the catalogue.
    'ارخص', 'أرخص', 'اغلى', 'أغلى', 'اكبر', 'أكبر', 'اصغر', 'أصغر', 'احسن', 'أحسن', 'اجمد', 'أجمد',
    // A discount is not a product: "deterjan indirimi var mı" kept "indirimi" as the
    // word the answer had to contain, which dropped the cheapest detergent (119,95)
    // from the list because its title never says "indirim".
    // Politeness is not a product either: "ازيك يا فندم، عايز سعر الزيت" searched for
    // "فندم الزيت" and answered with a degreaser spray.
    'فندم', 'حضرتك', 'بشمهندس', 'استاذ', 'أستاذ', 'مدام', 'باشا', 'افندم', 'أفندم',
    'indirim', 'indirimi', 'indirimli', 'indirimde', 'kampanya', 'kampanyali',
    'discount', 'discounts', 'deal', 'deals', 'cheap', 'cheapest', 'price', 'prices',
    'خصم', 'خصومات']);
for (const w of STOP_LANG) STOP.add(norm(w));

const rowOf = (row) => ({ id: row[0], title: row[1], price: row[2], store: row[3], unit: row[4] || '',
  brand: '', category: '', old_price: null, discount_pct: null, valid: null,
  image: null, url: '', desc: null });

// The Turkish words a phrase means, from the same dictionary the site search and
// the index build read. "زيت زيتون" is one entry with two targets; the first is the
// product, the ones after it are what it is made of.
// The forms a written word can stand for, longest first: "البيض" is eggs, and "للبن" is
// ل + ال + لبن - the two-letter strip leaves "بن", which the dictionary knows as coffee,
// so a milk question was answered with 137 Nescafe rows. The single-letter strip is
// tried too, and the longest form the dictionary knows wins ("لحليب" is in no
// dictionary, "حليب" is).
function wordForms(want) {
  const out = [want];
  const two = want.replace(/^(وال|بال|كال|فال|لل|ال)/, '');
  const one = /^[وفبكل]/.test(want) ? want.slice(1) : want;
  for (const c of [two, one]) if (c !== want && c.length >= 2 && !out.includes(c)) out.push(c);
  const [head, ...rest] = out;
  rest.sort((a, b) => b.length - a.length);
  return [head, ...rest];
}

export function lexiconTargets(phrase) {
  const want = norm(phrase);
  const forms = wordForms(want);
  const out = [];
  for (const form of forms) {
    for (const e of LEX) {
      if (!(e.q || []).some((q) => norm(q) === form)) continue;
      for (const t of e.tr || []) for (const w of norm(t).split(' ')) if (w && !out.includes(w)) out.push(w);
    }
    if (out.length) return out;
    // German, French, Spanish, Persian and Urdu: the word maps straight onto the
    // Turkish product the catalogue uses (see LANG_WORDS).
    const via = LANG_WORD.get(form);
    if (via) return via.split(' ').filter(Boolean);
  }
  // The question may already be the catalogue's own word - "yumurta", "süt" - and the
  // dictionary knows it as a Turkish product even though no key is written in it.
  for (const e of LEX) if ((e.tr || []).some((t) => norm(t) === want)) return [want];
  return out;
}

// The Turkish name a phrase stands for, as one string: "diapers" is "bebek bezi", and
// the two words belong together, because the last one is the product and the first one
// is which kind. lexiconTargets splits the name into words for the shelf lookup, which
// is right there and wrong for a product name: "bebek" alone is a doll.
function lexiconName(phrase) {
  const want = norm(phrase);
  const forms = wordForms(want);
  for (const form of forms) {
    for (const e of LEX) {
      if (!(e.q || []).some((q) => norm(q) === form)) continue;
      const first = (e.tr || [])[0];
      if (first && norm(first)) return norm(first);
    }
    const via = LANG_WORD.get(form);
    if (via) return norm(via);
  }
  return '';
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
const SHELF_NOISE = new Set(['aromali', 'cesnili', 'soslu', 'kraker', 'cips', 'cerezi', 'biskuvi', 'corba', 'patlayan', 'sabun', 'sabunu', 'havlu', 'mendil', 'deterjan', 'sampuan', 'maskara', 'kolonya',
  // "Kendiniz Tatlandırın Tavuk Göğsü" is a seasoning mix, and it was the cheapest
  // chicken breast in the catalogue. "Kedi Maması Dana Etli" is the same fault.
  'tatlandirin', 'tatlandirici', 'mamasi', 'baharat']);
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

// Which row is the product the shopper asked for is a head-word question, not a
// keyword one: "Dana Etli Kedi Maması" carries "dana" and is cat food, and a list
// ordered by price put it first for a beef question. The product is the word a title
// ends on, so rows whose head is not the product go when the shelf has enough that
// are, and the rest keep the price order inside each group.
function orderShelfRows(rows, primary, noise, dearer, require) {
  const byPrice = (a, b) => (dearer ? b[2] - a[2] : a[2] - b[2]);
  // One word can stand for several ("زيت" is ayçiçek and yağ): the row that ends on the
  // first word wins, then the row that ends on the second, then the ones that only
  // carry it. This is the order the single-word shelf had before the list learned the
  // comparison's rules, and it is what the chatcompound test pins: the oil, then the
  // degreaser, then the hair mask.
  if (Array.isArray(primary)) {
    const wants = primary.map((w) => norm(w)).filter(Boolean);
    if (!wants.length) return rows.slice().sort(byPrice);
    const rankOf = (r) => {
      const head = cmpHead(r[1] || '');
      const t = tokens(r[1] || '');
      let rank = 9;
      wants.forEach((w, i) => {
        if (possSame(head, w)) rank = Math.min(rank, i * 2);
        else if (t.some((x) => possSame(x, w) || x === w)) rank = Math.min(rank, i * 2 + 1);
      });
      // A word that never belongs to this product (a chocolate under "egg") ranks
      // below everything that does, whatever its price.
      const noisy = t.some((w) => noise.has(w)) ? 1 : 0;
      return noisy * 10 + rank;
    };
    return rows.slice().sort((a, b) => rankOf(a) - rankOf(b) || byPrice(a, b));
  }
  if (!primary) return rows.slice().sort(byPrice);
  // The other half of a compound is not decoration: "bebek bezi" is a nappy and
  // "ağda bezi" is a waxing strip, and both end in "bezi". A row has to carry the
  // qualifier too, unless nothing on the shelf does.
  if (require && require.length) {
    const hit = rows.filter((r) => tokens(r[1] || '').some((w) => require.some((q) => possSame(w, q) || w === q)));
    if (hit.length) rows = hit;
  }
  const clean = rows.filter((r) => !tokens(r[1] || '').some((w) => noise.has(w)));
  const base = clean.length >= 3 ? clean : rows;
  const isHead = (r) => possSame(cmpHead(r[1] || ''), primary);
  const heads = base.filter(isHead);
  const use = heads.length >= 3 ? heads : base;
  return use.slice().sort((a, b) => (isHead(a) ? 0 : 1) - (isHead(b) ? 0 : 1) || byPrice(a, b));
}
// A two-word question is a compound and the head is the last word: "dana kıyma" is
// mince, not beef, and "tavuk göğüs" is breast, not chicken. When no phrase resolves,
// the word whose shelf actually ends in that word wins, and only then the first word.
async function pickTargetWord(perWord) {
  const scoreOf = (p) => {
    const targets = lexiconTargets(p.w);
    const primary = norm(targets.length ? targets[0] : p.w);
    if (!primary) return -1;
    return p.rows.filter((r) => possSame(cmpHead(r[1] || ''), primary)).length;
  };
  // A compound's head is its last word, so the last word that the catalogue actually
  // uses as a product wins: "tavuk göğüs" is breast, "dana kıyma" is mince.
  for (let i = perWord.length - 1; i >= 0; i--) if (scoreOf(perWord[i]) > 0) return perWord[i];
  let best = perWord[0];
  let bestScore = -1;
  for (const p of perWord) {
    const sc = scoreOf(p);
    if (sc > bestScore) { bestScore = sc; best = p; }
  }
  return best;
}
async function loadChatFor(env, question) {
  // Two stop lists existed: this file's and the shared one the site search reads
  // (site/lexicon.js). "ucuz" is in the shared list and not in this one, so
  // "en ucuz zeytinyağı" kept "ucuz" as a product word, the phrase never resolved
  // and the answer was the twelve cheapest rows carrying "zeytinyağı" - soap and
  // wipes. Both lists now apply.
  // A greeting word is never a product: "هاي، سعر الحليب كام" searched for "هاي الحليب"
  // and labelled the milk list with the hello. It is dropped here, after the small-talk
  // check has already answered a message that was only a greeting.
  const words = [...new Set(String(question || '').toLowerCase().split(/\s+/).filter(Boolean).filter((t) => {
    const w = FOLD_W(t);
    if (STOP.has(w) || HELLO_W.has(w) || QUESTION_WORDS.has(w)) return false;
    // "şu" is this and "su" is water, and they fold to the same token: the lexicon's
    // stopword list is applied to the raw word, never to the folded one.
    if (isStop(w) && !isContentToken(t)) return false;
    return w.length >= 3 || (w.length === 2 && (/[\u0600-\u06FF]/.test(w) || isShortProduct(w)));
  }).map((t) => FOLD_W(t)))].slice(0, 5);
  // Nothing but question words ("ازاي اشتري"): that is not a missing index, and the
  // caller must not answer "the catalogue is refreshing" for it.
  if (!words.length) {
    // Two-letter Turkish names - "su", "et", "un" - sit below the index's three-letter
    // floor, so "su ne kadar" was answered "what should I find for you" while 134 water
    // offers were live. The build already carries those names as shelf keys, so a
    // question made only of them is answered from the shelf rather than dropped.
    const shortShelf = shelfFor(await loadShelves(env), question);
    if (shortShelf && Array.isArray(shortShelf.ids) && shortShelf.ids.length) {
      const full = await loadChat(env);
      const ids = new Set(shortShelf.ids);
      const offers = full ? (full.offers || []).filter((o) => ids.has(o.id)) : [];
      if (offers.length) {
        const w = FOLD_W(question).split(' ').filter(Boolean)[0] || question;
        return { generated_at: (full && full.generated_at) || null, offers, words: [w], total: offers.length, indexSeen: true };
      }
    }
    return { generated_at: null, offers: [], words: [], total: 0, indexSeen: true, noWords: true };
  }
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
  const lookup = async (raw) => {
    const idx = await fileOf(bucketOf(raw));
    if (!idx) return null;
    // Arabic writes the article and the preposition onto the word: "للفطار" and
    // "الفطار" are "فطار". Without this the chat answered "no offers with عايز".
    // "للبن" is "ل" + "ال" + "بن" only on paper: the word behind it is "لبن", so the
    // two-letter strip leaves a two-letter stub and the question was answered "no milk"
    // while 66 milk offers sat in the index. The single-letter strip is tried too, and a
    // two-letter word is allowed when the index really has it.
    const strip2 = raw.replace(/^(وال|بال|كال|فال|لل|ال)/, '');
    const strip1 = /^[وفبكل]/.test(raw) ? raw.slice(1) : raw;
    // "للبن" is ل + ال + لبن, and the two-letter strip leaves "بن", which is coffee:
    // the question was answered with 137 Nescafe rows. When the two-letter strip
    // leaves a stub, the single-letter strip is the word, so the three-letter
    // candidates are tried first and a two-letter one only when nothing else hits.
    const cands = [...new Set([strip2, strip1])].filter((v) => v !== raw);
    const variants = [raw, ...cands.filter((v) => v.length >= 3), ...cands.filter((v) => v.length === 2)];
    const k = variants.find((v) => idx[v] && idx[v][1]);
    return k ? { key: k, n: Number(idx[k][0]) || 0, rows: idx[k][1] } : null;
  };
  // A German, French, Spanish, Persian or Urdu word has no key in the Turkish index:
  // it maps onto the Turkish product first (LANG_WORDS), and each word of that name is
  // tried. "Milch" is süt, "lait" is süt, "Ladegerät" is "şarj aleti" and "şarj" is the
  // key the index holds.
  const entryOf = async (raw) => {
    const via = LANG_WORD.get(raw);
    if (!via) return lookup(raw);
    for (const w of [via, ...via.split(' ')]) {
      const hit = await lookup(FOLD_W(w));
      // The reply names the word the shopper used, not the Turkish word it resolved to.
      if (hit) return { ...hit, label: raw };
    }
    return null;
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
    const label = e.label || e.key;
    if (!hitWords.includes(label)) hitWords.push(label);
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
    // A trailing word that is not part of the product must not swallow the phrase:
    // "أرخص زيت زيتون في الموقع" ("cheapest olive oil on the site") was looked up as
    // three words, found nothing, and fell back to the first word alone - which is
    // "زيت" (oil) - so it answered sunflower oil. The longest phrase the dictionary
    // knows wins, from the whole question down to two words.
    let phrase = words.join(' ');
    let shelf = null;
    let targets = [];
    for (let n = words.length; n >= 2; n--) {
      const candidate = words.slice(0, n).join(' ');
      shelf = await entryOf(candidate);
      if (shelf) { phrase = candidate; break; }
      const t = lexiconTargets(candidate);
      if (t.length) {
        const s2 = await shelfForTargets(entryOf, moreOf, t, true, noiseFor(t));
        if (s2 && s2.rows.length) { shelf = s2; targets = t; phrase = candidate; break; }
      }
    }
    if (!shelf) {
      // No phrase in the dictionary either: the offers that carry every word.
      const sets = perWord.map((p) => new Set(p.rows.map((r) => r[0])));
      let shared = sets[0];
      for (const s of sets.slice(1)) shared = new Set([...shared].filter((id) => s.has(id)));
      if (shared.size) shelf = { n: shared.size, rows: perWord.flatMap((p) => p.rows.filter((r) => shared.has(r[0]))) };
    }
    const fallback = !shelf;
    let usedWord = null;
    if (fallback) {
      // The phrase is not in this week's catalogue, but its name may still be known:
      // "bebek bezi" is one dictionary entry, and "baby diapers" only resolves through
      // its last word. Both are nappies, and neither is on the "bezi" shelf.
      let named = [];
      const nmFull = lexiconName(words.join(' '));
      if (nmFull) named = [nmFull];
      if (!named.length) {
        // One word of the pair may be the name of the product by itself: "diapers" is
        // "bebek bezi", and the pair "baby diapers" is in no dictionary.
        for (const w of [words[words.length - 1], words[0]]) {
          const nm = lexiconName(w);
          if (nm && nm.includes(' ')) { named = [nm]; break; }
        }
      }
      if (!named.length && words.length >= 2) {
        // Both words are products on their own and the pair is not in the dictionary:
        // the product name is the pair, and its head is the last word. "göğüs" alone
        // answered a chicken question with breast pads and a doll.
        targets = [words.join(' ')];
      } else {
        targets = named;
      }
      // A named product is only worth answering if the catalogue has rows for it; when
      // it has none, the head word's shelf is still the honest fallback ("deterjan
      // indirimi" is detergent, even though no row is called that).
      if (targets.length) {
        const full = await loadChat(env);
        const m = full && full.offers && full.offers.length ? matchProductRows(full, targets, []) : { rows: [], kind: 'head' };
        if (m.rows.length >= 2 || (m.kind !== 'head' && m.rows.length >= 1)) {
          m.rows.sort((a, b) => a.price - b.price);
          return { generated_at: full.generated_at, offers: m.rows.slice(0, 40), words: [words.join(' ')], total: m.rows.length, indexSeen: true };
        }
        targets = [];
      }
      if (!targets.length) {
        // The answer is one word's shelf, and that word is the one whose rows actually
        // end in it - the head of the compound - never a merge with another product.
        usedWord = await pickTargetWord(perWord);
        shelf = await shelfForTargets(entryOf, moreOf, lexiconTargets(usedWord.w), true, noiseFor(lexiconTargets(usedWord.w))) || { n: usedWord.n, rows: usedWord.rows };
        targets = lexiconTargets(usedWord.w);
        total = usedWord.n;
      }
    }
    rows.length = 0;
    seen.clear();
    const primary = targets.length ? norm(targets[0]) : norm(words[0]);
    // The words the compound is qualified by: everything the head is not.
    const qualifiers = [];
    const inTarget = (w) => norm(targets[0] || '').split(' ').some((t) => t === norm(w));
    for (const p of perWord) {
      if (usedWord && p.key === usedWord.key) continue;
      if (inTarget(p.w)) continue;
      for (const t of lexiconTargets(p.w)) { const q = norm(t); if (q && q !== primary && !qualifiers.includes(q)) qualifiers.push(q); }
      const q0 = norm(p.w);
      if (q0 && q0 !== primary && !qualifiers.includes(q0)) qualifiers.push(q0);
    }
    // The list is ranked by the same rules as the comparison, over the whole catalogue.
    // The letter files hold the twelve cheapest rows that carry "bezi" - wax strips and
    // cotton pads - while the nappies sit further down the same word, and the cheapest
    // row that carries "yumurta" is a chocolate toy egg. The comparison path already
    // learned both lessons (head word, confection, aisle, noise), so the list uses it.
    if (targets.length) {
      const full = await loadChat(env);
      if (full && full.offers && full.offers.length) {
        const m = matchProductRows(full, targets, qualifiers);
        const hits = bySize(m.rows, question);
        if (hits.length >= 2 || (m.kind !== 'head' && hits.length >= 1)) {
          hits.sort((a, b) => a.price - b.price);
          // The quoted word is the one the shopper wrote, not the sentence around it: a
          // French "avez-vous du lait ?" answered « avez vous lait » because the phrase
          // was quoted whenever a target resolved, and only the fallback path used the
          // matched word. One word names what the list is, a question does not.
          return { generated_at: full.generated_at, offers: hits.slice(0, 40), words: [usedWord ? (usedWord.w || usedWord.key) : phrase], total: hits.length, indexSeen: true };
        }
      }
    }
    for (const row of orderShelfRows((shelf && shelf.rows) || [], primary, noiseFor(targets), dearer, qualifiers)) {
      if (seen.has(row[0])) continue;
      seen.add(row[0]);
      rows.push(rowOf(row));
    }
    hitWords.length = 0;
    // The quoted word is the shopper's product word on this path too, not the sentence
    // around it. Only the fallback path used it: a French "avez-vous du lait ?" was
    // answered « avez vous lait » and a Spanish "¿tienen leche?" « tienen leche », while
    // the same question in German quoted « milch » - because the German word resolved a
    // target and the French and Spanish ones landed on the shelf. The word is the one
    // the catalogue's own rows use as the product, in the language it was asked in.
    // A phrase the dictionary knows as a product keeps its words: «زيت زيتون» is olive
    // oil, not any oil, and quoting «زيت» there answers a different question. A phrase
    // that is only a question quotes the one word that is the product.
    const phraseIsProduct = Boolean(lexiconName(words.join(' ')));
    const quoted = usedWord || (perWord.length ? await pickTargetWord(perWord) : null);
    // The word the shopper wrote, not the dictionary's key for it: the key is Turkish, so
    // a French «avez-vous du lait ?» quoted « sut ». w is the question's own word.
    hitWords.push(phraseIsProduct || !quoted ? phrase : (quoted.w || quoted.key));
    if (!fallback) total = Math.max(shelf.n, rows.length);
  }
  // One word is a product too, and the cheapest row on its shelf is often not the
  // product: "milk" answered with the 23 hair products that carry the word in their
  // brand, "أرز" with rice crackers, "زيت" with a degreaser spray. The word is read
  // through the dictionary the same way a phrase is, and the answer is ordered by
  // the product type at the end of the title - "pirinç", "süt", "peynir" - with the
  // price order kept inside each group.
  if (words.length === 1 && perWord.length) {
    // Two things at once: the dictionary's words for the shelf ("زيت" is ayçiçek and
    // yağ) and, when the dictionary names the product with two words, that name
    // ("diapers" is bebek bezi). The shelf is ordered by the words, the catalogue pass
    // by the name.
    const shelfT = lexiconTargets(perWord[0].w);
    const nmOne = lexiconName(perWord[0].w);
    const targets = nmOne && nmOne.includes(' ') ? [nmOne] : shelfT;
    if (targets.length) {
      const full = await loadChat(env);
      if (full && full.offers && full.offers.length) {
        const m = matchProductRows(full, targets, []);
        const hits = bySize(m.rows, question);
        // Two rows or none: one row is not a list, and the shelf that keeps the
        // neighbours in price order is the better answer for a bare word.
        if (hits.length >= 2) {
          hits.sort((a, b) => a.price - b.price);
          return { generated_at: full.generated_at, offers: hits.slice(0, 40), words: [perWord[0].w], total: hits.length, indexSeen: true };
        }
      }
      if (shelfT.length) {
        const own = perWord[0].rows;
        const noise = noiseFor(shelfT);
        const shelf = await shelfForTargets(entryOf, moreOf, shelfT, false, noise);
        // "milk" matched the 23 rows filed under the word "milk" and reported "8 of
        // the 24" while the Turkish word for milk holds 119: the count now comes from
        // the shelf the answer is ranked on.
        if (shelf && shelf.n) total = Math.max(total, shelf.n);
        const all = shelf && shelf.rows.length ? own.concat(shelf.rows) : own;
        rows.length = 0;
        seen.clear();
        for (const row of orderShelfRows(all, shelfT, noise, dearer)) {
          if (seen.has(row[0])) continue;
          seen.add(row[0]);
          rows.push(rowOf(row));
        }
        rankedShelf = true;
      }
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

// ---- store comparison -------------------------------------------------------
// A site that gathers twenty chains exists to answer "which store is cheaper".
// That question came back as a product list, because the list path has no store
// dimension: it ranks offers by price and the store is only a label on the row.
// The comparison is per chain: the cheapest matching offer each chain has, ordered,
// each row naming the item so the shopper sees what is being compared. A chain with
// nothing is said to have nothing; no comparison is invented for it.
// Two parts, and both are needed: a question about where to look, and a question
// about price. "compare milk and bread" names no shop, so it keeps the product list;
// "where is olive oil cheapest" names no chain but does ask where, so it compares.
const STORE_CUE = /(store|shop|chain|market|markette|magaza|zincir|sube|where|nerede|\u0645\u062a\u062c\u0631|\u0633\u0648\u0642|\u0645\u062d\u0644|\u0645\u0627\u0631\u0643\u062a|\u0641\u064a\u0646)/;
const CMP_VERB = /(cheap|compare|vs\.?\b|\u0627\u0631\u062e\u0635|\u0642\u0627\u0631\u0646|\u0645\u0642\u0627\u0631\u0646|ucuz|karsilastir|kiyasla|kiyaslama)/;
const isCompareQuestion = (q) => {
  const f = FOLD_W(q);
  const namesChain = storesNamed(f).length > 0;
  return (namesChain || STORE_CUE.test(f)) && CMP_VERB.test(f);
};
// A chain's name is not a product word: "is BİM cheaper than Şok for milk" searched
// for "bim sok milk" and answered hair masks.
const STORE_TOKEN = new Set(['bim', 'sok', 'a101', 'migros', 'bizim', 'toptan', 'happy', 'center', 'carrefour',
  'carrefoursa', 'tarim', 'kredi', 'macrocenter', 'gurmar', 'mopas', 'rossmann', 'gratis', 'watsons', 'kim',
  'yunus', 'hakmar', 'express', 'cagri', 'teknosa', 'vatan', 'ikea', 'metro', 'onur', 'onurmarket', 'flormar',
  'karaca', 'koctas', 'decathlon', 'mediamarkt', 'market', 'markette', 'magaza', 'magazada', 'zincir',
  'zincirde', 'sube', 'subesi', 'بيم', 'شوك', 'وشوك', 'وبيم', 'ميجروس', 'كارفور', 'هابي', 'قارن', 'قارني',
  'مقارنة', 'والفرق']);
// Longest alias first: "hakmar express" must not be read as "hakmar".
const STORE_ALIAS = [['hakmarexpress', /(hakmar\s?express)/], ['carrefoursa', /(carrefour|كارفور)/],
  ['bizimtoptan', /(bizim\s?toptan|بيزيم)/], ['macrocenter', /(macrocenter|ماكرو)/], ['kimmarket', /(kim\s?market)/],
  ['onurmarket', /(onur\s?market)/], ['bim', /(\bbim\b|بيم)/], ['sok', /(\bşok\b|\bsok\b|(^|\s)شوك(\s|$))/],
  ['a101', /(a101|a 101)/], ['migros', /(migros|ميجروس|ميغروس)/], ['happy', /(happy|هابي)/],
  ['tarimkredi', /(tar[ıi]m\s?kredi)/], ['gurmar', /(g[üu]rmar)/], ['mopas', /(mopa[şs])/],
  ['rossmann', /(rossmann)/], ['gratis', /(gratis|جراتيس|غراتيس)/], ['watsons', /(watsons)/],
  ['yunus', /(yunus)/], ['hakmar', /(hakmar)/], ['cagri', /(ça[ğg]r[ıi]|cagri)/], ['teknosa', /(teknosa)/],
  ['vatan', /(vatan)/], ['ikea', /(ikea|ايكيا)/], ['metro', /(\bmetro\b)/], ['flormar', /(flormar)/],
  ['karaca', /(karaca)/], ['koctas', /(ko[çc]ta[şs])/], ['decathlon', /(decathlon)/],
  ['mediamarkt', /(media\s?markt)/]];
// A Turkish suffix glued to a chain's name still names that chain. "bimde süt var mı"
// asked for BİM and was answered with a Mopaş list, which is worse than not answering:
// it is a confident claim about a shop the chain is not. The endings are the case
// suffixes people actually type, listed rather than a general -de/-da rule, so a word
// that merely starts with a chain's letters ("bimilyon") cannot become BİM.
const STORE_SUFFIX = new Set(['', 'de', 'da', 'te', 'ta', 'den', 'dan', 'ten', 'tan', 'e', 'a', 'ye', 'ya',
  'i', 'ı', 'u', 'ü', 'yi', 'yı', 'yu', 'yü', 'in', 'ın', 'un', 'ün', 'nin', 'nın', 'nun', 'nün',
  'deki', 'daki', 'teki', 'taki', 'ler', 'lar', 'leri', 'ları', 'deydi', 'daydı', 'deyim', 'dayım']);
const STORE_STEM = [['bim', 'bim'], ['sok', 'sok'], ['a101', 'a101'], ['migros', 'migros'], ['happy', 'happy'],
  ['gurmar', 'gurmar'], ['mopas', 'mopas'], ['rossmann', 'rossmann'], ['gratis', 'gratis'], ['watsons', 'watsons'],
  ['yunus', 'yunus'], ['hakmar', 'hakmar'], ['cagri', 'cagri'], ['teknosa', 'teknosa'], ['vatan', 'vatan'],
  ['ikea', 'ikea'], ['metro', 'metro'], ['flormar', 'flormar'], ['karaca', 'karaca'], ['koctas', 'koctas'],
  ['decathlon', 'decathlon'], ['carrefoursa', 'carrefoursa'], ['macrocenter', 'macrocenter'],
  ['bizimtoptan', 'bizimtoptan'], ['kimmarket', 'kimmarket'], ['onurmarket', 'onurmarket'],
  ['tarimkredi', 'tarimkredi']];
// A chain word is not a product word either, suffix or no suffix: "şokta ne var" must
// not search for "şokta".
function isStoreWord(w) {
  if (STORE_TOKEN.has(w)) return true;
  return STORE_STEM.some(([, stem]) => w.startsWith(stem) && STORE_SUFFIX.has(w.slice(stem.length)));
}
function storesNamed(q) {
  const f = FOLD_W(q);
  const ids = new Set(STORE_ALIAS.filter(([, re]) => re.test(f)).map(([id]) => id));
  for (const w of f.split(/[^a-z0-9]+/)) {
    if (!w) continue;
    for (const [id, stem] of STORE_STEM) {
      if (w.startsWith(stem) && STORE_SUFFIX.has(w.slice(stem.length))) ids.add(id);
    }
  }
  return [...ids];
}
// A confection shaped like a food is not that food, and a comparison names a winner:
// the cheapest "egg" was a Haribo jelly egg at 43.95 while real eggs sat at 49.95.
// These markers only apply when the product asked for is a fresh one, so a question
// about chocolate is not emptied by the word "çikolata" inside it.
const CONFECTION = new Set(['gofret', 'jelly', 'seker', 'sekeri', 'cikolata', 'cikolatali', 'draje', 'sakiz',
  'marshmallow', 'kraker', 'biskuvi', 'cips', 'cerezi', 'kek', 'kurabiye', 'dondurma', 'bar', 'tatli',
  'devam', 'bebek', 'mama', 'formul']);
// "Bebek bezi" is nappies. The same shelf carries washing cloths, wax strips and
// make-up pads, and the cheapest of them was the answer to a nappy question. These
// are the catalogue's own words for the other kinds of bez.
const CLOTH_NOISE = new Set(['yikama', 'temizlik', 'agda', 'mikrofiber', 'pamuk', 'mutfak', 'oto',
  'makyaj', 'islak', 'kurulama', 'toz', 'cam', 'bulasik']);
const FRESH_TARGET = new Set(['yumurta', 'sut', 'et', 'tavuk', 'peynir', 'yogurt', 'tereyagi', 'kasar', 'lor',
  'zeytinyagi', 'zeytin', 'meyve', 'sebze', 'domates', 'salatalik', 'patates', 'sogan', 'biber', 'elma', 'muz',
  'portakal', 'limon', 'cilek', 'uzum', 'karpuz', 'kavun', 'bal', 'tahin', 'pekmez', 'salca', 'un', 'tuz',
  'makarna', 'pirinc', 'bulgur', 'fasulye', 'nohut', 'mercimek', 'su']);
// The product of a title is the word it ends on, past the pack size: "TURE YUMURTA
// KAPAKLI 6LI" is eggs, and "Yumurta Kafalar" is a toy. Only a possessive suffix still
// names the same product ("peynir"/"peyniri", "sut"/"sutu"); the -li/-lu form makes an
// adjective instead ("sutlu" is milky), which is how a wafer became the cheapest milk.
const CMP_TAIL = new Set(['kapakli', 'adetli', 'adet', 'koli', 'kutu', 'paket', 'paketi', 'sise',
  'teneke', 'demet', 'top', 'rulo', 'boy', 'numara', 'no', 'li', 'lu', 'x', 'beden', 'bedenli',
  'yika', 'kuru', 'premium', 'care']);
const POSS = ['i', 'si', 'u', 'leri', 'lari', 'su'];
// Turkish drops the last vowel of some stems before the possessive: "göğüs" is
// "göğsü" on the shelf, and without this the shelf never met the word.
const possSame = (x, w) => !!x && !!w && (x === w || POSS.some((sfx) => x === w + sfx
  || (w.length > 4 && x === w.slice(0, -1) + sfx)));
function cmpHead(title) {
  const t = norm(title).split(' ').filter((w) => w && !SHELF_UNITS.has(w) && !/^\d+([.,]\d+)?$/.test(w)
    && !/^%/.test(w) && !/^\d+\S{0,3}$/.test(w) && !CMP_TAIL.has(w));
  return t.length ? t[t.length - 1] : '';
}
// Household and cosmetic words: "Elidor Hindistan Cevizi Fon Sutu" is a hair product
// and it was the only thing Sok had for milk.
// Aisles that never hold the food being compared. "other" is in here because a row the
// pipeline could not place is not evidence about a product either.
const NONFOOD_CAT = new Set(['personal-care', 'cleaning', 'paper', 'pets', 'clothing', 'home-living',
  'supplements', 'other']);
const COMPARE_NOISE = new Set([...FOOD_NOISE, 'fon', 'sac', 'losyon', 'parfum', 'deodorant', 'makyaj', 'ruj',
  'tiras', 'tras', 'yumusatici', 'islak', 'bez', 'ped', 'temizleyici',
  // Body lotion and shower gel are sold as "sutu" and "jel", and three of them were
  // sitting in the milk comparison under a chain that has no plain milk at all.
  'dus', 'jeli', 'jel', 'vucut', 'balsam', 'yuz', 'goz', 'dudak', 'peeling', 'maske',
  // "kremi" is a cream; "krem" on its own is not, because cream cheese is "krem peynir".
  'kremi', 'tirnak', 'cilt',
  // A hair dye named after its colour ("Elegan Kahve") is not coffee.
  'boya', 'boyasi',
  // Flavour words on a snack: "Doritos Parti Nacho Peynir" is filed under dairy in
  // the catalogue itself, so the aisle cannot be trusted to keep it out.
  'nacho', 'hotcorn', 'cipsi']);
// A pack's price is not its value: 180 ml at 19,45 is 108,06 lira a litre while 1 L at
// 32,50 is 32,50, so the cheapest pack is often the dearest milk. The catalogue
// publishes the pack as a plain string ("200 ml", "1 kg", "1 Adet"), which is enough
// for a weight or a volume and never enough for a count: a pack of pieces gets no unit
// price rather than a guessed one.
const UNIT_RE = /^\s*(\d+(?:[.,]\d+)?)\s*(kg|gr|g|lt|l|ml|cl)\b/i;
function perUnitOfRow(price, unit) {
  const m = UNIT_RE.exec(String(unit || ''));
  if (!m) return null;
  const q = Number(String(m[1]).replace(',', '.'));
  if (!(q > 0) || !(price > 0)) return null;
  const k = m[2].toLowerCase();
  if (k === 'kg') return { value: price / q, unit: 'kg' };
  if (k === 'gr' || k === 'g') return { value: (price * 1000) / q, unit: 'kg' };
  if (k === 'lt' || k === 'l') return { value: price / q, unit: 'L' };
  if (k === 'ml') return { value: (price * 1000) / q, unit: 'L' };
  if (k === 'cl') return { value: (price * 100) / q, unit: 'L' };
  return null;
}
// A pack sold by the piece has a size we can read and still no per-kilo price, so the
// note says what is missing (the unit price), not that the size is unknown.
const NO_UNIT = { ar: 'بدون سعر للوحدة', en: 'no unit price', tr: 'birim fiyatı yok' };
// "1 litre süt" is a pack size, not a product: the cheapest milk is a 180 ml carton, so
// a question that names a size is answered with the packs of that size when there are
// any. Before this, the size word was a stopword and the answer was the smallest pack.
const ASK_SIZE_RE = /(?:^|\s)(\d+(?:[.,]\d+)?)\s*(litre|lt|l|kg|kilo|gr|g|ml)(?:\s|$)/;
function sizeOf(q) {
  const m = FOLD_W(q).match(ASK_SIZE_RE);
  if (!m) return null;
  const n = Number(String(m[1]).replace(',', '.'));
  const u = m[2] === 'litre' || m[2] === 'lt' ? 'l' : m[2] === 'kilo' ? 'kg' : m[2] === 'gr' ? 'g' : m[2];
  return Number.isFinite(n) && n > 0 ? { n, u } : null;
}
function sameSize(unit, size) {
  const m = FOLD_W(unit || '').match(/^(\d+(?:[.,]\d+)?)\s*(l|lt|litre|ml|cl|kg|gr|g)\b/);
  if (!m) return false;
  const n = Number(String(m[1]).replace(',', '.'));
  const u = m[2] === 'lt' || m[2] === 'litre' ? 'l' : m[2] === 'gr' ? 'g' : m[2];
  return n === size.n && u === size.u;
}
function bySize(rows, question) {
  const size = sizeOf(question);
  if (!size || !rows.length) return rows;
  const same = rows.filter((o) => sameSize(o.unit, size));
  return same.length ? same : rows;
}
const CMP_T = {
  ar: {
    lead: (w, n, s, p, t) => `أرخص «${w}» حسب المتجر: ${s} بـ ${p} (${t}). قارنّا ${n} متجر.`,
    found1: (w, s, p, t) => `${s}: «${w}» بـ ${p} (${t}).`,
    one: (w, s, p, t) => `متجر واحد بس طلع ليه «${w}» الأسبوع ده: ${s} بـ ${p} (${t}).`,
    pair: (w, a, pa, b, pb, win) => win ? `«${w}»: ${a} بـ ${pa}، و${b} بـ ${pb}. الأرخص ${win}.` : `«${w}»: ${a} و${b} الاتنين بـ ${pa}.`,
    missing: (w, s) => `مفيش عرض مطابق لـ«${w}» عند ${s} الأسبوع ده.`,
    atStore: (w, s, n, p, t) => `${s} عنده ${n} عرض مطابق لـ«${w}» الأسبوع ده، أرخصها ${p} (${t}).`,
    unit: (s, v, s2, v2, kind) => `وبال${kind === 'kg' ? 'كيلو' : 'لتر'}، ${s} أرخص: ${v} مقابل ${v2} عند ${s2}.`,
  },
  en: {
    lead: (w, n, s, p, t) => `Cheapest “${w}” by chain: ${n} chains have it, ${s} leads at ${p} (${t}).`,
    found1: (w, s, p, t) => `${s}: “${w}” at ${p} (${t}).`,
    one: (w, s, p, t) => `Only one chain matched “${w}” this week: ${s} at ${p} (${t}).`,
    pair: (w, a, pa, b, pb, win) => win ? `“${w}”: ${a} at ${pa}, ${b} at ${pb}. ${win} is cheaper.` : `“${w}”: ${a} and ${b} both at ${pa}.`,
    missing: (w, s) => `I found no “${w}” offer at ${s} this week.`,
    atStore: (w, s, n, p, t) => `${s} has ${n} matching “${w}” offers this week, cheapest ${p} (${t}).`,
    unit: (s, v, s2, v2, kind) => `By ${kind === 'kg' ? 'kilo' : 'litre'}, ${s} is cheaper: ${v} against ${v2} at ${s2}.`,
  },
  tr: {
    lead: (w, n, s, p, t) => `Zincire göre en ucuz “${w}”: ${n} zincirde var, en ucuzu ${s} ${p} (${t}).`,
    found1: (w, s, p, t) => `${s}: “${w}” ${p} (${t}).`,
    one: (w, s, p, t) => `Bu hafta “${w}” için tek zincir eşleşti: ${s} ${p} (${t}).`,
    pair: (w, a, pa, b, pb, win) => win ? `“${w}”: ${a} ${pa}, ${b} ${pb}. En ucuzu ${win}.` : `“${w}”: ${a} ve ${b} ikisi de ${pa}.`,
    missing: (w, s) => `Bu hafta ${s} için eşleşen “${w}” bulamadım.`,
    atStore: (w, s, n, p, t) => `${s} bu hafta ${n} eşleşen “${w}” sunuyor, en ucuzu ${p} (${t}).`,
    unit: (s, v, s2, v2, kind) => `${kind === 'kg' ? 'Kilosu' : 'Litresi'} ${s} daha ucuz: ${v}, ${s2} ${v2}.`,
  },

  de: {
    lead: (w, n, s, p, t) => `Günstigstes „${w}“ nach Kette: ${n} Ketten haben es, ${s} führt mit ${p} (${t}).`,
    found1: (w, s, p, t) => `${s}: „${w}“ für ${p} (${t}).`,
    one: (w, s, p, t) => `Nur eine Kette hatte „${w}“ diese Woche: ${s} für ${p} (${t}).`,
    pair: (w, a, pa, b, pb, win) => win ? `„${w}“: ${a} für ${pa}, ${b} für ${pb}. ${win} ist günstiger.` : `„${w}“: ${a} und ${b} beide für ${pa}.`,
    missing: (w, s) => `Bei ${s} habe ich diese Woche kein „${w}“ gefunden.`,
    atStore: (w, s, n, p, t) => `${s} hat diese Woche ${n} passende „${w}“-Angebote, das günstigste ${p} (${t}).`,
    unit: (s, v, s2, v2, kind) => `Pro ${kind === 'kg' ? 'Kilo' : 'Liter'} ist ${s} günstiger: ${v} gegen ${v2} bei ${s2}.`,
  },
  fr: {
    lead: (w, n, s, p, t) => `« ${w} » le moins cher par enseigne : ${n} enseignes l’ont, ${s} mène à ${p} (${t}).`,
    found1: (w, s, p, t) => `${s} : « ${w} » à ${p} (${t}).`,
    one: (w, s, p, t) => `Une seule enseigne avait « ${w} » cette semaine : ${s} à ${p} (${t}).`,
    pair: (w, a, pa, b, pb, win) => win ? `« ${w} » : ${a} à ${pa}, ${b} à ${pb}. ${win} est moins cher.` : `« ${w} » : ${a} et ${b} au même prix, ${pa}.`,
    missing: (w, s) => `Je n’ai trouvé aucune offre « ${w} » chez ${s} cette semaine.`,
    atStore: (w, s, n, p, t) => `${s} a ${n} offres « ${w} » cette semaine, la moins chère ${p} (${t}).`,
    unit: (s, v, s2, v2, kind) => `Au ${kind === 'kg' ? 'kilo' : 'litre'}, ${s} est moins cher : ${v} contre ${v2} chez ${s2}.`,
  },
  es: {
    lead: (w, n, s, p, t) => `«${w}» más barato por cadena: lo tienen ${n} cadenas, ${s} lidera con ${p} (${t}).`,
    found1: (w, s, p, t) => `${s}: «${w}» a ${p} (${t}).`,
    one: (w, s, p, t) => `Solo una cadena tenía «${w}» esta semana: ${s} a ${p} (${t}).`,
    pair: (w, a, pa, b, pb, win) => win ? `«${w}»: ${a} a ${pa}, ${b} a ${pb}. ${win} es más barato.` : `«${w}»: ${a} y ${b} al mismo precio, ${pa}.`,
    missing: (w, s) => `No encontré ninguna oferta de «${w}» en ${s} esta semana.`,
    atStore: (w, s, n, p, t) => `${s} tiene ${n} ofertas de «${w}» esta semana, la más barata ${p} (${t}).`,
    unit: (s, v, s2, v2, kind) => `Por ${kind === 'kg' ? 'kilo' : 'litro'}, ${s} es más barato: ${v} frente a ${v2} en ${s2}.`,
  },
  fa: {
    lead: (w, n, s, p, t) => `ارزان‌ترین «${w}» به تفکیک فروشگاه: ${n} فروشگاه دارد، ${s} با ${p} جلوتر است (${t}).`,
    found1: (w, s, p, t) => `${s}: «${w}» با ${p} (${t}).`,
    one: (w, s, p, t) => `این هفته فقط یک فروشگاه «${w}» داشت: ${s} با ${p} (${t}).`,
    pair: (w, a, pa, b, pb, win) => win ? `«${w}»: ${a} با ${pa}، ${b} با ${pb}. ${win} ارزان‌تر است.` : `«${w}»: ${a} و ${b} هر دو ${pa}.`,
    missing: (w, s) => `این هفته در ${s} پیشنهادی برای «${w}» پیدا نکردم.`,
    atStore: (w, s, n, p, t) => `${s} این هفته ${n} پیشنهاد «${w}» دارد، ارزان‌ترین ${p} (${t}).`,
    unit: (s, v, s2, v2, kind) => `به ${kind === 'kg' ? 'کیلو' : 'لیتر'}، ${s} ارزان‌تر است: ${v} در برابر ${v2} در ${s2}.`,
  },
  ur: {
    lead: (w, n, s, p, t) => `«${w}» سب سے سستا کس سلسلے میں: ${n} سلسلوں کے پاس ہے، ${s} ${p} پر آگے ہے (${t})۔`,
    found1: (w, s, p, t) => `${s}: «${w}» ${p} پر (${t})۔`,
    one: (w, s, p, t) => `اس ہفتے صرف ایک سلسلے کے پاس «${w}» تھا: ${s} ${p} پر (${t})۔`,
    pair: (w, a, pa, b, pb, win) => win ? `«${w}»: ${a} ${pa} پر، ${b} ${pb} پر۔ ${win} سستا ہے۔` : `«${w}»: ${a} اور ${b} دونوں ${pa} پر۔`,
    missing: (w, s) => `اس ہفتے ${s} میں «${w}» کی کوئی پیشکش نہیں ملی۔`,
    atStore: (w, s, n, p, t) => `${s} کے پاس اس ہفتے «${w}» کی ${n} پیشکشیں ہیں، سب سے سستی ${p} (${t})۔`,
    unit: (s, v, s2, v2, kind) => `فی ${kind === 'kg' ? 'کلو' : 'لیٹر'}، ${s} سستا ہے: ${v} بمقابلہ ${v2} ${s2} پر۔`,
  },
};
// Every offer that really is the product asked for, across the whole catalogue. The
// product is the head of the title; the qualifier of a compound has to be there too,
// unless nothing carries it.
function matchProductRows(snap, targets, qualifiers) {
  // "bebek bezi" is nappies: a title has to carry both words, and the last one has to
  // be the word it ends on (or its possessive). One word alone stays the head rule,
  // because "süt" must not match "sütlü" or "vücut sütü".
  const t0 = norm(targets[0]);
  const tt = t0.split(' ').filter(Boolean);
  const headTok = tt[tt.length - 1] || t0;
  const mustTok = tt.slice(0, -1);
  const foodQ = targets.some((t) => { const n = norm(t); return FOOD_TARGETS.has(n) || FOOD_TARGETS.has(n.split(' ').pop()); });
  const noise = foodQ ? COMPARE_NOISE : new Set();
  if (headTok === 'bez' || headTok === 'bezi') for (const w of CLOTH_NOISE) noise.add(w);
  const fresh = FRESH_TARGET.has(headTok);
  const heads = [];
  for (const o of liveOffers(snap)) {
    if (!(o.price > 0)) continue;
    const cat = o.category || '';
    if (foodQ && NONFOOD_CAT.has(cat)) continue;
    if (fresh && cat === 'snacks') continue;
    const t = tokens(o.title || '');
    if (t.some((w) => noise.has(w))) continue;
    if (fresh && t.some((w) => CONFECTION.has(w))) continue;
    // Eggs are sold by the piece, never by weight: "Şölen Ozmo Yumurta 20 gr" is a
    // chocolate, and the catalogue files it under dairy-breakfast where the aisle
    // cannot catch it and its title carries no confection word.
    // A pack of eggs says how many, with their weight after it ("6’lı 53-63 g"); a
    // chocolate says only a weight ("20 g"). Only the second is not eggs.
    if (headTok === 'yumurta' && /^\s*\d+([.,]\d+)?\s*(kg|gr|g)\b/.test(FOLD_W(o.unit || ''))) continue;
    if (mustTok.length) {
      if (!mustTok.every((m) => t.some((w) => w === m || possSame(w, m)))) continue;
      if (!t.some((w) => w === headTok || possSame(w, headTok))) continue;
    } else if (!possSame(cmpHead(o.title || ''), headTok)) continue;
    heads.push({ o, t });
  }
  let use = heads;
  // A name of several words ("tavuk göğüs", "bebek bezi") is strong evidence on its own:
  // one row that carries every word is that product, while a bare head word needs more
  // than one row before it is worth answering with.
  let kind = mustTok.length ? 'named' : 'head';
  // "Tavuk Göğüs Füme" is chicken breast, smoked: the product word sits in the middle
  // of the title, so a compound whose words are all there still counts when nothing
  // ends on the head. One such row is a better answer than a shelf of breast pads.
  if (!use.length && mustTok.length) {
    for (const o of liveOffers(snap)) {
      if (!(o.price > 0)) continue;
      const cat = o.category || '';
      if (foodQ && NONFOOD_CAT.has(cat)) continue;
      if (fresh && cat === 'snacks') continue;
      const t = tokens(o.title || '');
      if (t.some((w) => noise.has(w))) continue;
      if (fresh && t.some((w) => CONFECTION.has(w))) continue;
      if (!mustTok.every((m) => t.some((w) => w === m || possSame(w, m)))) continue;
      if (!t.some((w) => w === headTok || possSame(w, headTok))) continue;
      use.push({ o, t });
    }
    kind = 'compound';
  }
  if (qualifiers && qualifiers.length) {
    const hit = use.filter((x) => x.t.some((w) => qualifiers.some((q) => w === q || possSame(w, q))));
    if (hit.length) return { rows: hit.map((x) => x.o), kind };
  }
  return { rows: use.map((x) => x.o), kind };
}

// "BİM'de süt var mı" answered with eight Çağrı rows is worse than a wrong product:
// the shopper named a shop and got a different one. A question that names a single
// chain is answered from that chain, and says plainly when it has nothing matching.
async function answerForStore(env, question, lang, storeId) {
  const bare = (w) => w.replace(/^(وال|بال|كال|فال|لل|ال)/, '');
  const words = [...new Set(FOLD_W(question).split(' ')
    .filter((w) => w.length >= 3 && !STOP.has(w) && !isStop(w) && !isStoreWord(w)))].slice(0, 5);
  if (!words.length) return null;
  let targets = [];
  for (let n = words.length; n >= 1; n--) {
    const phrase = words.slice(0, n).map(bare).join(' ');
    const t = lexiconTargets(phrase);
    if (t.length) { targets = t; break; }
  }
  if (!targets.length) targets = [bare(words[0])];
  const qualifiers = words.slice(1).map(bare).map(norm).filter((w) => w && w !== norm(targets[0]));
  const snap = await loadChat(env);
  if (!snap || !snap.offers || !snap.offers.length) return null;
  const hits = matchProductRows(snap, targets, qualifiers).rows.filter((o) => o.store === storeId);
  const name = STORE_NAME[storeId] || storeId;
  const t = CMP_T[lang] || CMP_T.en;
  const label = words.map(bare).join(' ');
  if (!hits.length) {
    // A word that appears in no title anywhere is a question we did not understand, not
    // a chain with an empty shelf: "bu hafta şokta neler var" must not answer "Şok has
    // no matching hafta offer this week".
    if (!matchProductRows(snap, targets, qualifiers).rows.length) return null;
    return { answer: t.missing(label, name), items: [], generated_at: snap.generated_at };
  }
  hits.sort((a, b) => a.price - b.price);
  const money = (v) => moneyTR(v);
  const item = (o) => {
    const u = perUnitOfRow(o.price, o.unit);
    return {
      id: o.id, title: o.title, price: Math.round(o.price * 100) / 100, store: o.store,
      store_name: STORE_NAME[o.store] || o.store, unit: o.unit || '',
      unit_line: u ? money(u.value) + '/' + u.unit : (NO_UNIT[lang] || NO_UNIT.en),
      url: '/offer/' + encodeURIComponent(o.id) + '/' + (lang === 'ar' ? '' : '?lang=' + lang),
    };
  };
  const answer = t.atStore(label, name, hits.length, money(hits[0].price), hits[0].title);
  return { answer, items: hits.slice(0, 8).map(item), generated_at: snap.generated_at };
}

async function compareByStore(env, question, lang) {
  const bare = (w) => w.replace(/^(وال|بال|كال|فال|لل|ال)/, '');
  const words = [...new Set(FOLD_W(question).split(' ')
    .filter((w) => w.length >= 3 && !STOP.has(w) && !isStop(w) && !isStoreWord(w)))].slice(0, 5);
  // No product named ("which store is cheapest"): the list path asks which product,
  // which is the honest answer, so this returns null and that path speaks.
  if (!words.length) return null;
  let targets = [];
  let label = words[0];
  for (let n = words.length; n >= 1; n--) {
    const phrase = words.slice(0, n).map(bare).join(' ');
    const t = lexiconTargets(phrase);
    if (t.length) { targets = t; label = phrase; break; }
  }
  if (!targets.length) { targets = [bare(words[0])]; label = bare(words[0]); }
  const snap = await loadChat(env);
  if (!snap || !snap.offers || !snap.offers.length) return null;
  const best = new Map();
  for (const o of matchProductRows(snap, targets).rows) {
    const cur = best.get(o.store);
    if (!cur || o.price < cur.price) best.set(o.store, o);
  }
  if (!best.size) return null;
  const t = CMP_T[lang] || CMP_T.en;
  const money = (v) => moneyTR(v);
  const item = (o) => ({
    id: o.id, title: o.title, price: Math.round(o.price * 100) / 100, store: o.store,
    store_name: STORE_NAME[o.store] || o.store, unit: o.unit || '',
    url: '/offer/' + encodeURIComponent(o.id) + '/' + (lang === 'ar' ? '' : '?lang=' + lang),
  });
  const folded = FOLD_W(question);
  const named = storesNamed(question);
  // A question that names two chains is about those two, not about the whole market.
  if (named.length) {
    const rows = named.map((id) => [id, best.get(id)]).filter(([, o]) => o);
    const gone = named.filter((id) => !best.get(id));
    const nameOf = (id) => STORE_NAME[id] || id;
    let answer = '';
    if (rows.length === 2) {
      const [[a, oa], [b, ob]] = rows;
      const win = oa.price === ob.price ? null : (oa.price < ob.price ? nameOf(a) : nameOf(b));
      answer = t.pair(label, nameOf(a), money(oa.price), nameOf(b), money(ob.price), win);
    } else if (rows.length === 1) {
      const [id, o] = rows[0];
      answer = t.found1(label, nameOf(id), money(o.price), o.title);
    }
    for (const id of gone) answer += ' ' + t.missing(label, nameOf(id));
    if (!answer) answer = t.missing(label, named.map(nameOf).join(' / '));
    const namedRows = rows.map(([, o]) => o).sort((a, b) => a.price - b.price);
    const namedUnit = (() => {
      const withU = namedRows.map((o) => ({ o, u: perUnitOfRow(o.price, o.unit) })).filter((x) => x.u);
      if (withU.length < 2) return '';
      const kinds = new Map();
      for (const x of withU) kinds.set(x.u.unit, (kinds.get(x.u.unit) || 0) + 1);
      const kind = [...kinds.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const same = withU.filter((x) => x.u.unit === kind).sort((a, b) => a.u.value - b.u.value);
      const packRow = same.find((x) => x.o.store === namedRows[0].store);
      if (!same.length || !packRow || same[0].o.store === namedRows[0].store) return '';
      return ' ' + t.unit(nameOf(same[0].o.store), money(same[0].u.value) + '/' + kind,
        nameOf(namedRows[0].store), money(packRow.u.value) + '/' + kind, kind);
    })();
    return {
      answer: (answer + namedUnit).trim(),
      items: namedRows.map((o) => ({ ...item(o), unit_line: (() => { const u = perUnitOfRow(o.price, o.unit); return u ? money(u.value) + '/' + u.unit : (NO_UNIT[lang] || NO_SIZE.en); })() })),
      generated_at: snap.generated_at,
    };
  }
  const rows = [...best.values()].sort((a, b) => a.price - b.price);
  // The row a shopper pays at the till is the cheapest pack; the number that says which
  // chain is actually cheaper is the unit price. When they name different chains, both
  // are said, and the per-pack order stays as it was.
  const nameOf = (id) => STORE_NAME[id] || id;
  const unitLine = (o) => {
    const u = perUnitOfRow(o.price, o.unit);
    return u ? money(u.value) + '/' + u.unit : (NO_UNIT[lang] || NO_SIZE.en);
  };
  const unitClause = () => {
    const withU = rows.map((o) => ({ o, u: perUnitOfRow(o.price, o.unit) })).filter((x) => x.u);
    if (withU.length < 2) return '';
    const kinds = new Map();
    for (const x of withU) kinds.set(x.u.unit, (kinds.get(x.u.unit) || 0) + 1);
    const kind = [...kinds.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const same = withU.filter((x) => x.u.unit === kind).sort((a, b) => a.u.value - b.u.value);
    const packRow = same.find((x) => x.o.store === rows[0].store);
    if (!same.length || !packRow || same[0].o.store === rows[0].store) return '';
    return ' ' + t.unit(nameOf(same[0].o.store), money(same[0].u.value) + '/' + kind,
      nameOf(rows[0].store), money(packRow.u.value) + '/' + kind, kind);
  };
  const withUnitLine = (o) => ({ ...item(o), unit_line: unitLine(o) });
  const answer = (rows.length === 1
    ? t.one(label, nameOf(rows[0].store), money(rows[0].price), rows[0].title)
    : t.lead(label, rows.length, nameOf(rows[0].store), money(rows[0].price), rows[0].title)) + unitClause();
  return { answer, items: rows.slice(0, 12).map(withUnitLine), generated_at: snap.generated_at };
}

let CHAT_MEMO = null;
// The published catalogue (KV offers:v1, the same file the site serves), kept per
// isolate so a page load does not parse it again. It is the authority for "what the site
// publishes": the chat pack beside it is a deduped view and must never answer for it.
let CATALOGUE_MEMO = null;
async function loadCatalogue(env) {
  try {
    const snap = await env.DEALS.get('offers:v1', 'json');
    if (!snap || !Array.isArray(snap.offers) || !snap.offers.length) return null;
    if (CATALOGUE_MEMO && CATALOGUE_MEMO.at === snap.generated_at && CATALOGUE_MEMO.n === snap.offers.length) return CATALOGUE_MEMO.snap;
    CATALOGUE_MEMO = { at: snap.generated_at, n: snap.offers.length, snap };
    return snap;
  } catch (e) { return null; }
}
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
  if (!out.people) out.people = parsePeople(message);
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
      'Oferta: the ' + String(s.h).padStart(2, '0') + ':' + String(s.m).padStart(2, '0') + ' run did not publish',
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
        'Oferta: no publish on record',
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
        'Oferta: prices are ' + Math.round(ageH) + ' hours old',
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
      try { await pruneTraffic(env); } catch (e) { /* retention is best effort */ }
      try { await flushRubi(env); } catch (e) { /* the buffer is best effort */ }
      try { await env.DEALS.put('heartbeat', JSON.stringify({ at: new Date().toISOString() })); } catch (e) { /* KV hiccup */ }
      try { await watchdog(env); } catch (e) { /* a watchdog must never break the cron */ }
      // Alerts the pipeline queued (scripts/alerts.mjs) go out here, on the same tick:
      // the worker holds the mail key and runs whether or not GitHub did.
      try { await sendOutbox(env); } catch (e) { /* a mail must never break the cron */ }
    })());
  },
  async fetch(req, env, ctx) {
    const rawUrl = new URL(req.url);
    // /search/süt/ and /search/s%C3%BCt/ are the same page. A URL object keeps the
    // encoded form in pathname, so both are decoded once here and matched decoded.
    const u = rawUrl;
    try { u.pathname = decodeURIComponent(rawUrl.pathname); } catch { /* a malformed escape answers as typed */ }
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    // Price alerts: /api/alerts, /api/alerts/confirm, /api/alerts/stop, /api/alerts/one.
    // Matched before everything else because they are the only routes that write to KV
    // on behalf of a visitor.
    // A page view, counted on the server. Answers 204 immediately and writes in the
    // background: see worker/traffic.js.
    if (u.pathname === '/api/collect') return collectTraffic(req, env, ctx);
    // A named event from the page itself - today only the discount chips. Same first-party
    // counter, same daily-salted hash, no cookie: see worker/traffic.js.
    if (u.pathname === '/api/event') return collectEvent(req, env, ctx);
    if (u.pathname === '/api/alerts' || u.pathname.startsWith('/api/alerts/')) return handleAlerts(req, env, u);
    // The admin's own view of them sits in front of the /admin catch-all below.
    if (u.pathname === '/admin/alerts') return handleAdminAlerts(req, env, u);
    if (u.pathname === '/api/offers.json' || u.pathname === '/data/offers.json') {
      // The published catalogue, not the chat's packed one. The pack is deduped for the
      // chat - two rows for the same product in the same store collapse - and this route
      // served that deduped array as if it were the catalogue: on 26 Dec the site
      // published 24,469 offers and this route answered 23,659, so 810 offers (ikea and
      // karaca among them) were on the site and invisible to the search box and to every
      // filter chip. A shopper looking for a product we publish must find it.
      const snap = (await loadCatalogue(env)) || (await loadChat(env));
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
      if (q) {
        // The index first, the old substring only when the index has no such word: an
        // alert that mails a shopper a lipgloss because "Milk" is in its name is worse
        // than an alert that finds nothing.
        const ids = await shelfIdsFor(env, q);
        rows = ids
          ? rows.filter((o) => ids.has(String(o.id)))
          : rows.filter((o) => (String(o.title || '') + ' ' + String(o.brand || '')).toLowerCase().includes(q));
        // The shelf first, when the key really is a shelf. Nothing is dropped: a row that
        // is not on the shelf keeps its place under it.
        if (ids) rows = shelfFirst(rows, foldWord(q));
      }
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
      const lang = ['ar', 'en', 'tr', 'ru', 'de', 'fr', 'es', 'fa', 'ur'].includes(body.lang) ? body.lang : 'en';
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
      // The form sends a budget, a period and a household size, and the local parser
      // defaults a period to "week" and a household to one. So an empty message - the
      // form's own path - let those defaults override the visitor's choices: a 2,000 TL
      // month for four people came back as the one-person week, byte for byte the same
      // basket. When there is no message the body is the only thing that was said, and it
      // wins; when there is a message, the words win and the body is the fallback.
      const fromForm = !message.trim();
      const period = (fromForm ? body.period : ((intent && intent.period) || body.period)) || 'week';
      const people = Math.min(12, Math.max(1, Math.round(Number(fromForm ? body.people : ((intent && intent.people) || body.people)) || 1)));
      const avoid = Array.isArray(intent && intent.avoid) ? intent.avoid : [];
      const cheaper = !!(intent && intent.cheaper);
      const only_store = (intent && intent.only_store) || null;
      const add_groups = Array.isArray(intent && intent.add_groups) ? intent.add_groups : [];
      const drop_groups = Array.isArray(intent && intent.drop_groups) ? intent.drop_groups : [];
      const prev_ids = Array.isArray(body.prev_ids) ? body.prev_ids : [];
      const basket = buildBasket(snap.offers, { budget, period, people, avoid, cheaper, only_store, add_groups, drop_groups, prev_ids });
      basket.generated_at = snap.generated_at;
      if (!basket.budget) return json({ ok: true, ai, basket, summary: '', need_budget: true });
      if (!basket.items.length) {
        const cheapest = snap.offers.reduce((m, o) => (o.price > 0 && o.price < m ? o.price : m), Infinity);
        basket.cheapest = Number.isFinite(cheapest) ? cheapest : null;
      }
      // The basket's sentence is written by the code, not the model. Measured on the
      // deployed worker: with a note typed, the model's sentence replaced the code one
      // and the "you save" line disappeared with it, and one run printed the raw facts
      // ("left_out: None cheaper_elsewhere: None"). Every number in the sentence is the
      // code's, so the sentence is the code's too.
      let summary = fallbackSummary(basket, lang);
      // Every price on the site is Turkish lira, and the model wrote the Arabic
      // summary in "ريال" (a riyal). The words for other currencies are corrected
      // rather than shown.
      summary = String(summary).replace(/(ريالات|ريالاً|ريال|دراهم|درهم|دنانير|دينار|دولار|جنيه|يورو|سنت)/g, 'ليرة');
      logRubi(env, { at: new Date().toISOString(), lang, q: ('basket: ' + (message || (budget + ' ' + period))).slice(0, 120), items: basket.items.length, model: ai, error: null, kind: 'basket' }, ctx);
      return json({ ok: true, ai, basket, summary });
    }
    if (u.pathname === '/admin' || u.pathname.startsWith('/admin/')) {
      const { handleAdmin } = await import('./admin.js');
      return handleAdmin(req, env, u, env.RUN_KEY);
    }
    // Visit statistics, private, read from Cloudflare Web Analytics. Served on the site's
    // own domain too: functions/_middleware.js forwards /istatistik here, so the owner
    // opens oferta.com.tr/istatistik and not a workers.dev address.
    if (u.pathname === '/istatistik' || u.pathname.startsWith('/istatistik/')) {
      const { handleStats } = await import('./stats.js');
      return handleStats(req, env, u);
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
      // Read the Istanbul parts instead of re-parsing a localised string: the old form
      // returned a day that depended on the runtime's own timezone.
      const ist = (d) => {
        try {
          const x = new Date(d);
          if (Number.isNaN(x.getTime())) return null;
          const p = IST_PARTS.formatToParts(x);
          const g = (k) => Number((p.find((q) => q.type === k) || {}).value);
          return new Date(Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')));
        } catch { return null; }
      };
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
          // The age in the chain's own terms, because "stale" alone is an argument and
          // "read 98 hours ago, expected every 168" is something a person can judge. A
          // chain is stale at the freshness gate's own limit, 1.5 times its schedule -
          // that rule lives in scripts/ingest/freshness.mjs and is not repeated here.
          // It used to be two missed cycles, which let a chain sit 46 hours old on a
          // daily schedule with every public indicator reading clean.
          cycle_hours: (c.days || []).length ? Math.round(168 / (c.days || []).length) : null,
          reading: (c.days || []).length && lastIso
            ? `read ${Math.round((now - new Date(c.last_ok_at)) / 36e5)} hours ago, expected every ${Math.round(168 / (c.days || []).length)}`
            : null,
          stored: { due_today: c.due_today, ran_today: c.ran_today, as_of: st.updated_at || null },
        };
      });
      const hb = await env.DEALS.get('heartbeat', 'json');
      const deploy = await env.DEALS.get('deploy:last', 'json');
      return json({
        ok: true, updated_at: st.updated_at, published_at: deploy ? deploy.at : null, deploy: deploy || null,
        // What `deploy` above is, said plainly: the last deploy that managed to write a
        // record, which is the published catalogue snapshot. It is not proof of what the
        // site serves right now - on 2 Jan it named a deploy from 30 Dec while the site
        // served 1d7152c, because the run that shipped 1d7152c died before writing it.
        snapshot_deploy: deploy ? deploy.id || null : null,
        snapshot_at: deploy ? deploy.at || null : null,
        // The deploy the pipeline recorded in this status: deploy id, the commit it
        // shipped, pages, offers and the catalogue's built_at. Named `live` because that
        // is what it is - written by the deploy step of the run that made it - while the
        // page's own data-commit remains the last word for anything that needs proof.
        live: st.live || null,
        // Was this deploy degraded, and which chains made it so. A boolean at the top
        // and the chains named under it: the old record carried a comma string in
        // deploy.degraded, and a reader had to parse a string to answer a yes/no.
        degraded: {
          any: deploy ? (deploy.degraded_any === true || Boolean(deploy.degraded)) : false,
          chains: deploy ? (Array.isArray(deploy.degraded_chains) ? deploy.degraded_chains : String(deploy.degraded || '').split(',').filter(Boolean)) : [],
          stale_reads: deploy && Array.isArray(deploy.stale_reads) ? deploy.stale_reads : [],
        },
        // What each part of the payload is, so nothing has to be guessed: the chain
        // rows are live, the snapshot they were built from is not.
        provenance: { chains: 'mixed', freshness: 'stored', runs: 'stored', heartbeat: 'live', deploy: 'stored (last deploy that wrote a record; see live)', live: 'stored (written by the deploy that shipped)', as_of: st.updated_at || null },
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
      // Nine languages on the site, four in the chat: a German or Persian question was
      // answered in English, by English rules that took the first word as the product.
      const lang = ['ar', 'en', 'tr', 'ru', 'de', 'fr', 'es', 'fa', 'ur'].includes(body.lang) ? body.lang : 'en';
      const question = q0.slice(0, 300);
      if (!question.trim()) return json({ ok: false, error: 'empty question' }, 400);
      // A greeting, a thank you or a question about the site is answered as talk, not
      // searched: "ازيك عاملة ايه" was answered "there are no offers called how-are-you".
      {
        const talk = smallTalk(question, lang);
        if (talk) return json({ ok: true, mode: 'chat', answer: talk, items: [], model: false, generated_at: null });
      }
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
      // A meal for a household is a basket too: the router knows the basket words, and
      // looksLikeBasket adds the meal words when the question also names the people or a
      // budget. "عايز أعمل فطار لعيلة ٤" used to be answered as a search for the phrase.
      if (looksLikeBasket(question, BASKET_WORDS, FOLD_W)) {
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
          budget, period, people: intent.people || parsePeople(question), avoid: intent.avoid, cheaper: intent.cheaper, only_store: intent.only_store,
          add_groups: intent.add_groups, drop_groups: intent.drop_groups,
          prev_ids: Array.isArray(body.prev_ids) ? body.prev_ids : [],
        });
        const basketItems = (basket.items || []).filter((o) => o && o.id && o.price).map((o) => ({
          id: o.id, title: o.title, price: o.price, store: o.store, unit: o.unit || '',
          url: '/offer/' + encodeURIComponent(o.id) + '/' + (lang === 'ar' ? '' : '?lang=' + lang),
        }));
        return json({ ok: true, mode: 'basket', answer: fallbackSummary(basket, lang), items: basketItems, budget: basket.budget, period: basket.period, total: basket.total, model: false, generated_at: null });
      }
      // Which chain is cheaper is answered by the comparison, not by the product
      // list: the list path has no store dimension, so it answered these questions
      // with the cheapest rows overall and named no winner.
      // One chain named, and not a comparison: answer from that chain.
      {
        const foldedQ = FOLD_W(question);
        const chainsNamed = storesNamed(question);
        // Two chains and no "cheaper": the question is still those two shops against each
        // other, and "BİM mi Şok mu süt" was answered with eight Çağrı rows.
        if (chainsNamed.length >= 2) {
          try {
            const cmp = await compareByStore(env, question, lang);
            if (cmp) {
              logRubi(env, { at: new Date().toISOString(), lang, q: question.slice(0, 120), items: cmp.items.length, model: false, error: null, kind: 'compare' }, ctx);
              return json({ ok: true, mode: 'compare', answer: cmp.answer, items: cmp.items, model: false, generated_at: cmp.generated_at });
            }
          } catch (e) { /* the list path below is the fallback */ }
        }
        if (chainsNamed.length === 1 && !isCompareQuestion(question)) {
          try {
            const one = await answerForStore(env, question, lang, chainsNamed[0]);
            if (one) {
              logRubi(env, { at: new Date().toISOString(), lang, q: question.slice(0, 120), items: one.items.length, model: false, error: null, kind: 'store' }, ctx);
              return json({ ok: true, mode: 'store', answer: one.answer, items: one.items, model: false, generated_at: one.generated_at });
            }
          } catch (e) { /* the list path below is the fallback */ }
        }
      }
      if (isCompareQuestion(question)) {
        try {
          const cmp = await compareByStore(env, question, lang);
          if (cmp) {
            logRubi(env, { at: new Date().toISOString(), lang, q: question.slice(0, 120), items: cmp.items.length, model: false, error: null, kind: 'compare' }, ctx);
            return json({ ok: true, mode: 'compare', answer: cmp.answer, items: cmp.items, model: false, generated_at: cmp.generated_at });
          }
        } catch (e) { /* the product list below is the fallback */ }
      }
      const snap = await loadChatFor(env, q0);
      // No index yet is not an error the visitor can act on, and it must not become a
      // 5.5MB load: answer that there is nothing to match against right now.
      if (!snap || !snap.offers || !snap.offers.length) {
        const asked = (snap && snap.words && snap.words[0]) || words0(question);
        // No content word at all ("ايه ارخص؟"): the honest answer is a question back,
        // not "there are no offers with ايه".
        // With a content word, the answer names it: "how much is caviar" used to get
        // "What should I find for you?" and the shopper was never told the caviar is
        // what was missing. The not-found line now says that and offers the next step.
        // A message that names a chain and no product ("şokta neler var") is asking about
        // the chain, which is a separate answer; naming "sokta" as a missing product is
        // the same machine-talking-to-itself fault in another place.
        const namesStore = (q) => FOLD_W(q).split(' ').some((w) => w.length >= 3 && [...STORE_TOKEN].some((s) => s.length >= 3 && w.startsWith(s)));
        if (!asked || namesStore(question)) {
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
      // The shelf decides which categories this question may draw from. The word index
      // resolved "ميه" to the word "water" and offered the seven products that carry
      // that English word in their titles - a shower gel, a kohl pencil, a lip balm -
      // while "مياه" answered 60 water offers. When the shelf and the word disagree, the
      // shelf wins: its own offers replace the word's, and the answer says the word the
      // shopper used.
      // The shelf's keys are written in the languages the build knew: "su", "water",
      // "ميه". A German "Wasser" or a Spanish "agua" found no shelf at all, so the count
      // above the cards came from the word index instead and said 65 where Arabic said
      // 59 for the same question. The Turkish product the question maps onto is the
      // shelf's own name, so it is offered to the lookup in every language.
      const shelfWords = [];
      for (const word of String(question || '').split(/\s+/)) {
        for (const t of lexiconTargets(word)) if (t && !shelfWords.includes(t)) shelfWords.push(t);
      }
      const shelfDoc = await loadShelves(env);
      // The question's own words first: a Turkish "su" or an Arabic "ميه" already names
      // the shelf, and adding its translations as well picked a wider shelf for
      // "water" (177 offers instead of 59). The translations are the fallback for the
      // languages the shelf keys were never written in.
      const shelf = shelfFor(shelfDoc, question) || shelfFor(shelfDoc, question, shelfWords);
      // The shelf's ids live in a bucket the index points at, and this path is the one
      // that answers a bare word: without this read the shelf arrived with no ids and
      // shelfPool fell back to the whole category - بيبي answered 437 baby offers.
      if (shelf && !Array.isArray(shelf.ids)) await loadShelfIds(env, shelf);
      if (shelf) {
        // The shelf decides which products this question may draw from. Its id list is
        // only the head of that shelf - the build cuts it at forty rows per name - so
        // the pool is those ids plus the rows in its categories that carry one of its
        // Turkish names (assistant.js shelfPool). "عيش" said "8 of 12" while the
        // catalogue held 28 breads; now it says 28, and every row is still bread.
        const full = await loadChat(env);
        const base = full && full.offers && full.offers.length ? full.offers : (snap.offers || []);
        const pool = shelfPool(base, shelf);
        // The count is how many offers are on the shelf, and the cards are shelf rows too.
        // The count used to be the shelf while the cards stayed the word's matches, so
        // بيبي opened the 37-offer nappy shelf and showed dolls with "8 of 147" over them.
        // The word's own ranking is kept for the rows the shelf agrees with - a plain
        // price sort over the pool put Ülker Çizi cheese crackers first for "جبنة" - and
        // when the shelf and the word share nothing, the shelf's rows are the answer.
        if (pool && pool.length) {
          const onShelf = new Set(pool.map((o) => o.id));
          const ranked = (snap.offers || []).filter((o) => onShelf.has(o.id));
          snap.offers = ranked.length ? ranked : pool.slice().sort((a, b) => a.price - b.price);
          snap.total = pool.length;
        }
      }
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
        // The list used to name the count and nothing else: a shopper who asked what
        // something costs got "the 2 cheapest offers for ..." with no number in it. The
        // first card's price is in the sentence now, printed from the row.
        // (the sentence itself is listAnswerLine, which owns both halves)
        // The price comes first, in the asked language, printed from the row; the list of
        // cheapest offers follows it as an addition. "2 of the 26 cheapest offers" is not
        // an answer to "how much", it is a table of contents.
        const cheapest = items[0];
        const answer = listAnswerLine(lang, cheapest, totalN, shown, w);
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
    return new Response('Oferta refresh API. See /api/meta.json', { headers: CORS });
  },
};





