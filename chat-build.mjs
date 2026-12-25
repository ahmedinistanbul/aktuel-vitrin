// Builds the basket-chat pages (3 languages) into dist/. Run: node chat-build.mjs
import { countTR } from './pipeline/money.mjs';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { CATEGORIES } from './pipeline/taxonomy.mjs';

// The origin the canonical, the hreflang alternates and the structured data name.
// build.mjs decides this by asking the domain whether it answers and keeps pages.dev
// until it does; chat-build ran with no SITE and kept the pages.dev default, so /chat/
// was the one page on the site whose canonical named the old host as itself.
const SITE_PAGES = 'https://aktuel-vitrin.pages.dev';
const SITE_PREFERRED = 'https://oferta.com.tr';
async function siteAnswers(origin) {
  try {
    const r = await fetch(origin + '/?cb=' + Date.now(), { method: 'HEAD', signal: AbortSignal.timeout(8000), redirect: 'manual' });
    return r.status > 0 && r.status < 500;
  } catch (e) { return false; }
}
// An explicit SITE is the operator's decision and is used as given; otherwise ask the
// domain. A probe of a host someone typed into the environment is not a better answer
// than the host they typed.
const SITE = process.env.SITE
  ? String(process.env.SITE).replace(/\/+$/, '')
  : (await siteAnswers(SITE_PREFERRED)) ? SITE_PREFERRED : SITE_PAGES;
console.log(SITE === SITE_PREFERRED ? `SITE: ${SITE}` : `SITE: ${SITE_PREFERRED} does not answer yet, canonical stays ${SITE_PAGES} for this build`);
const data = JSON.parse(readFileSync('data/offers.json', 'utf8'));
// The count on the chat page is the number of offers the site actually published,
// not the number of rows the pipeline read: those two disagreed by seven on 18 Dec
// and the page said 924 while every listing said 917.
const PUBLISHED = (() => { try { return JSON.parse(readFileSync('data/published.json', 'utf8')); } catch { return null; } })();
const OFFER_COUNT = PUBLISHED && Array.isArray(PUBLISHED.offers) ? PUBLISHED.offers.length : data.offers.length;
const API = 'https://aktuel-vitrin-api.ahmedinistanbul.workers.dev';
// The same brand string the rest of the site reads, in the reader's script: the
// Arabic page was showing the Latin "Oferta" in its own header.
const ASSET_V = (() => {
  // The same file list build.mjs hashes. A shorter list gave the chat pages a
  // different version string from every other page (28351c7c against 41c4efee), so
  // the chat looked like it was served from another deploy.
  return createHash('sha1').update(['site/app.css', 'site/vitrin.css', 'site/app.js', 'site/lexicon.js', 'site/sheets.js', 'site/list.js', 'site/search.js', 'site/consent.js', 'scripts/unitprice.mjs', 'site/chat.css', 'site/sw.js',
   'site/fonts/manrope-latin.woff2', 'site/fonts/manrope-latin-ext.woff2', 'site/fonts/noto-arabic-400.woff2', 'site/fonts/noto-arabic-700.woff2']
    .map((f) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } }).join('\n')).digest('hex').slice(0, 8);
})();
const asset = (f) => `/assets/${f}?v=${ASSET_V}`;
// The chat script is served under a static filename, so the page has to name the
// version it wants: a browser that never revalidates would otherwise keep an old
// chat.js for as long as its cache says. Same mechanism the CSS links use.
const CHAT_V = (() => {
  try { return createHash('sha256').update(readFileSync('site/chat.js')).digest('hex').slice(0, 8); } catch { return ''; }
})();
const CHAT_SRC = '/assets/chat.js' + (CHAT_V ? '?v=' + CHAT_V : '');
// The chat page carried only Home and Chat, so a visitor who landed on it could not
// reach a store, a category or the deals at all. It now carries the same store and
// summary links as every other page.
// The nav listed four chains by hand while the catalogue carries twenty, so A101,
// Migros, CarrefourSA and Tarım Kredi were unreachable from this page. The chain table
// is the site's own order and its own names; this takes the first eight chains that
// actually have offers today.
const CHAINS = (() => { try { return JSON.parse(readFileSync('data/chains.json', 'utf8')); } catch { return {}; } })();
// The order the rest of the site's header uses, and the names it prints. Ranking by
// size alone pushed A101 (163 offers) and CarrefourSA (30) off the end, and Tarım
// Kredi is not in chains.json at all, so it never appeared however the list was sorted.
const STORE_ORDER = ['bim', 'sok', 'bizimtoptan', 'a101', 'migros', 'carrefoursa', 'tarimkredi', 'yunus', 'hakmar', 'happy'];
const STORE_NAMES = { tarimkredi: 'Tarım Kredi', hakmar: 'Hakmar', a101: 'A101', yunus: 'Yunus Market' };
const STORES = (() => {
  const have = new Set(data.offers.map((o) => o.store));
  return STORE_ORDER.filter((id) => have.has(id))
    .map((id) => [id, (CHAINS[id] && CHAINS[id].name) || STORE_NAMES[id] || id]);
})();
// The chat draws each chain's badge from a table of its own, and a chain that table
// did not know printed its raw id ("cagri") under the result. The page now carries the
// names from data/chains.json, which is where every chain is declared, so a chain added
// there is named in the chat without another edit.
const STORE_MAP_JSON = JSON.stringify(Object.fromEntries(
  Object.entries(CHAINS).filter(([, c]) => c && c.name).map(([id, c]) => [id, c.name])));
const NAV_WORDS = {
  de: { best: 'Beste', monthly: 'Monatspreise' },
  fr: { best: 'Meilleur', monthly: 'Prix du mois' },
  es: { best: 'Mejor', monthly: 'Precios del mes' },
  fa: { best: 'بهترین', monthly: 'قیمت‌های ماه' },
  ur: { best: 'بہترین', monthly: 'ماہانہ قیمتیں' },

  ar: { best: 'أقوى الخصومات', monthly: 'مؤشر الأسعار' },
  en: { best: 'Biggest discounts', monthly: 'Price index' },
  tr: { best: 'En iyi indirimler', monthly: 'Fiyat endeksi' },
  ru: { best: 'Самые большие скидки', monthly: 'Индекс цен' },
};
const BRAND = (() => { try { return JSON.parse(readFileSync('data/brand.json', 'utf8')); } catch { return { ar: 'أوفيرتا', en: 'Oferta', tr: 'Oferta' }; } })();

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const LANGS = ['ar', 'en', 'tr', 'ru', 'de', 'fr', 'es', 'fa', 'ur'];

// The chat page carries the same legal row as every other page. Same manifest, same
// rule: no manifest entry, no link, and nothing pointing at a page that was not built.
const LEGAL = (() => { try { return JSON.parse(readFileSync('data/legal.json', 'utf8')); } catch { return { pages: [] }; } })();
const LEGAL_PAGES = Array.isArray(LEGAL.pages) ? LEGAL.pages.filter((x) => x && x.slug) : [];
const legalRow = (lang) => (LEGAL_PAGES.length
  ? `<div class="legal-links"><h2>${esc(LEGAL.heading ? (LEGAL.heading[lang] || LEGAL.heading.en) : '')}</h2><ul>${LEGAL_PAGES.map((x) => `<li><a href="${esc((lang === 'ar' ? '/' : '/' + lang + '/') + x.slug + '/')}">${esc((x.nav && (x.nav[lang] || x.nav.en)) || x.slug)}</a></li>`).join('')}</ul></div>`
  : '');
const MONTHS = {
  ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  tr: ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'],
};

const T = {
  ar: {
    htmlLang: 'ar', dir: 'rtl', name: 'العربية',
    title: `ابنِ سلتك بميزانيتك — ${BRAND.ar}`,
    h1: 'قل ميزانيتك، ونبني لك سلة من عروض هذا الأسبوع',
    lead: 'اكتب ميزانيتك والمدة (يوم، أسبوع، شهر) وسنجمع لك سلة من العروض الحقيقية في الموقع، بأسعارها وروابطها. لا نضيف منتجاً غير موجود ولا سعراً غير منشور.',
    budget: 'الميزانية (₺)', period: 'المدة', day: 'يوم', week: 'أسبوع', month: 'شهر',
    people: 'عدد الأشخاص',
    placeholder: 'مثال: ٥٠٠ ليرة لأسبوع، بدون لحوم', send: 'ابنِ السلة', thinking: 'أبني السلة…',
    total: 'الإجمالي', budgetWord: 'الميزانية', left: 'باقي', items: 'منتج', leftOut: 'لم يتسع له',
    empty: 'لا توجد منتجات بهذه الميزانية.', needBudget: 'اكتب الميزانية أولاً.',
    suggestions: ['سلة أسبوع بـ 500 ليرة', 'أرخص سلة بـ 200 ليرة ليوم واحد', 'شهر بـ 2000 ليرة بدون ألبان'],
    openOffer: 'تفاصيل العرض', err: 'حدث خطأ، جرّب مرة أخرى.', cheaperAt: 'أرخص في', alsoAt: 'أيضاً في', alternatives: 'بدائل أرخص', fits: 'يدخل في الميزانية', stillOver: 'ما زال فوق الميزانية', restored: 'هذه سلتك السابقة، تابع منها.', askPh: 'اسأل روبي…', askSend: 'اسأل', askThink: 'أفكر…', askErr: 'مش قادر أرد دلوقتي، جرّب تاني.',
    home: 'الرئيسية', stores: 'المتاجر', chat: 'السلة',
  },
  en: {
    htmlLang: 'en', dir: 'ltr', name: 'English',
    title: `Build a basket to your budget — ${BRAND.en}`,
    h1: 'Tell me your budget, and I build a basket from this week’s offers',
    lead: 'Give a budget and a period (a day, a week, a month) and you get a basket of real offers from this site, with their prices and links. Nothing is added that is not in the catalogue, and no price is invented.',
    budget: 'Budget (₺)', period: 'Period', day: 'Day', week: 'Week', month: 'Month',
    people: 'People',
    placeholder: 'e.g. 500 lira for a week, no meat', send: 'Build the basket', thinking: 'Building…',
    total: 'Total', budgetWord: 'Budget', left: 'Left', items: 'items', leftOut: 'Did not fit',
    empty: 'Nothing fits that budget.', needBudget: 'Enter a budget first.',
    suggestions: ['A week for 500 lira', 'Cheapest day basket for 200 lira', 'A month for 2000 lira, no dairy'],
    openOffer: 'Offer details', err: 'Something went wrong, try again.', cheaperAt: 'Cheaper at', alsoAt: 'Also at', alternatives: 'Cheaper alternatives', fits: 'fits the budget', stillOver: 'still over budget', restored: 'This is your last basket, carry on from it.', askPh: 'Ask Rubi…', askSend: 'Ask', askThink: 'Thinking…', askErr: 'I could not answer just now, try again.',
    home: 'Home', stores: 'Stores', chat: 'Basket',
  },
  tr: {
    htmlLang: 'tr', dir: 'ltr', name: 'Türkçe',
    title: `Bütçene göre sepet kur — ${BRAND.tr}`,
    h1: 'Bütçeni söyle, bu haftanın fırsatlarından sepet kuralım',
    lead: 'Bütçeni ve süreyi (gün, hafta, ay) yaz; sitede yayınlanan gerçek fırsatlardan, fiyatları ve bağlantılarıyla bir sepet kuruyoruz. Katalogda olmayan ürün eklenmez, fiyat uydurulmaz.',
    budget: 'Bütçe (₺)', period: 'Süre', day: 'Gün', week: 'Hafta', month: 'Ay',
    people: 'Kişi',
    placeholder: 'örn. bir hafta için 500 lira, etsiz', send: 'Sepeti kur', thinking: 'Kuruyorum…',
    total: 'Toplam', budgetWord: 'Bütçe', left: 'Kalan', items: 'ürün', leftOut: 'Sığmayanlar',
    empty: 'Bu bütçeye ürün yok.', needBudget: 'Önce bütçeyi yaz.',
    suggestions: ['500 liralık haftalık sepet', '200 liraya en ucuz günlük sepet', '2000 liralık aylık, sütsüz'],
    openOffer: 'Fırsat detayı', err: 'Bir hata oldu, tekrar dene.', cheaperAt: 'Daha ucuz:', alsoAt: 'Ayrıca', alternatives: 'Daha ucuz alternatifler', fits: 'bütçeye giriyor', stillOver: 'hâlâ bütçe üstü', restored: 'Bu son sepetin, buradan devam et.', askPh: 'Rubi’ye sor…', askSend: 'Sor', askThink: 'Düşünüyorum…', askErr: 'Şu an cevap veremedim, tekrar dene.',
    home: 'Ana sayfa', stores: 'Marketler', chat: 'Sepet',
  },
  ru: {
    htmlLang: 'ru', dir: 'ltr', name: 'Русский',
    title: `Соберите корзину под свой бюджет — ${BRAND.ru || 'Oferta'}`,
    h1: 'Назовите бюджет — соберём корзину из скидок этой недели',
    lead: 'Укажите бюджет и срок (день, неделя, месяц), и мы соберём корзину из реальных акций сайта, с ценами и ссылками. Продукт, которого нет в каталоге, не добавляем, цену не придумываем.',
    budget: 'Бюджет (₺)', period: 'Срок', day: 'День', week: 'Неделя', month: 'Месяц',
    people: 'Человек',
    placeholder: 'например: 500 лир на неделю, без мяса', send: 'Собрать корзину', thinking: 'Собираю…',
    total: 'Итого', budgetWord: 'Бюджет', left: 'Остаток', items: 'товаров', leftOut: 'Не поместилось',
    empty: 'Под этот бюджет товаров нет.', needBudget: 'Сначала укажите бюджет.',
    suggestions: ['Корзина на неделю за 500 лир', 'Самая дешёвая корзина на день за 200 лир', 'На месяц за 2000 лир, без молочного'],
    openOffer: 'Подробнее об акции', err: 'Что-то пошло не так, попробуйте ещё раз.', cheaperAt: 'Дешевле в', alsoAt: 'Также в', alternatives: 'Что дешевле', fits: 'входит в бюджет', stillOver: 'всё ещё дороже бюджета', restored: 'Это ваша прошлая корзина, продолжайте с неё.', askPh: 'Спросите Руби…', askSend: 'Спросить', askThink: 'Думаю…', askErr: 'Сейчас не могу ответить, попробуйте ещё раз.',
    home: 'Главная', stores: 'Магазины', chat: 'Корзина',
  },
  de: {
    htmlLang: 'de', dir: 'ltr', name: 'Deutsch',
    title: `Einen Korb nach Ihrem Budget bauen — ${BRAND.de}`,
    h1: 'Sagen Sie Ihr Budget, und wir bauen einen Korb aus den Angeboten dieser Woche',
    lead: 'Geben Sie ein Budget und einen Zeitraum an (ein Tag, eine Woche, ein Monat) und Sie bekommen einen Korb aus echten Angeboten dieser Seite, mit Preisen und Links. Nichts wird hinzugefügt, was nicht im Katalog steht, und kein Preis wird erfunden.',
    budget: 'Budget (₺)', period: 'Zeitraum', day: 'Tag', week: 'Woche', month: 'Monat',
    people: 'Personen',
    placeholder: 'z. B. 500 Lira für eine Woche, ohne Fleisch', send: 'Korb bauen', thinking: 'Wird gebaut…',
    total: 'Summe', budgetWord: 'Budget', left: 'Übrig', items: 'Artikel', leftOut: 'Passte nicht',
    empty: 'Für dieses Budget passt nichts.', needBudget: 'Geben Sie zuerst ein Budget ein.',
    suggestions: ['Eine Woche für 500 Lira', 'Günstigster Tageskorb für 200 Lira', 'Ein Monat für 2000 Lira, ohne Milchprodukte'],
    openOffer: 'Angebot ansehen', err: 'Etwas ist schiefgelaufen, versuchen Sie es erneut.', cheaperAt: 'Günstiger bei', alsoAt: 'Auch bei', alternatives: 'Günstigere Alternativen', fits: 'passt ins Budget', stillOver: 'weiterhin über dem Budget', restored: 'Das ist Ihr letzter Korb, machen Sie dort weiter.', askPh: 'Rubi fragen…', askSend: 'Fragen', askThink: 'Denke nach…', askErr: 'Ich konnte gerade nicht antworten, versuchen Sie es erneut.',
    home: 'Start', stores: 'Märkte', chat: 'Korb',
  },
  fr: {
    htmlLang: 'fr', dir: 'ltr', name: 'Français',
    title: `Construire un panier selon votre budget — ${BRAND.fr}`,
    h1: 'Donnez votre budget, nous construisons un panier avec les offres de la semaine',
    lead: 'Indiquez un budget et une période (un jour, une semaine, un mois) et vous obtenez un panier d’offres réelles de ce site, avec leurs prix et leurs liens. Rien n’est ajouté qui ne figure au catalogue, et aucun prix n’est inventé.',
    budget: 'Budget (₺)', period: 'Période', day: 'Jour', week: 'Semaine', month: 'Mois',
    people: 'Personnes',
    placeholder: 'ex. 500 lires pour une semaine, sans viande', send: 'Construire le panier', thinking: 'Construction…',
    total: 'Total', budgetWord: 'Budget', left: 'Reste', items: 'articles', leftOut: 'N’est pas entré',
    empty: 'Rien ne rentre dans ce budget.', needBudget: 'Indiquez d’abord un budget.',
    suggestions: ['Une semaine pour 500 lires', 'Panier du jour le moins cher pour 200 lires', 'Un mois pour 2000 lires, sans laitages'],
    openOffer: 'Voir l’offre', err: 'Une erreur est survenue, réessayez.', cheaperAt: 'Moins cher à', alsoAt: 'Aussi à', alternatives: 'Alternatives moins chères', fits: 'tient dans le budget', stillOver: 'toujours au-dessus du budget', restored: 'Voici votre dernier panier, reprenez-le.', askPh: 'Demander à Rubi…', askSend: 'Demander', askThink: 'Je réfléchis…', askErr: 'Je n’ai pas pu répondre, réessayez.',
    home: 'Accueil', stores: 'Magasins', chat: 'Panier',
  },
  es: {
    htmlLang: 'es', dir: 'ltr', name: 'Español',
    title: `Arme una cesta según su presupuesto — ${BRAND.es}`,
    h1: 'Diga su presupuesto y armamos una cesta con las ofertas de esta semana',
    lead: 'Indique un presupuesto y un periodo (un día, una semana, un mes) y recibe una cesta de ofertas reales de este sitio, con sus precios y enlaces. No se añade nada que no esté en el catálogo ni se inventa ningún precio.',
    budget: 'Presupuesto (₺)', period: 'Periodo', day: 'Día', week: 'Semana', month: 'Mes',
    people: 'Personas',
    placeholder: 'p. ej. 500 liras para una semana, sin carne', send: 'Armar la cesta', thinking: 'Armando…',
    total: 'Total', budgetWord: 'Presupuesto', left: 'Queda', items: 'artículos', leftOut: 'No entró',
    empty: 'Nada entra en ese presupuesto.', needBudget: 'Escriba primero un presupuesto.',
    suggestions: ['Una semana por 500 liras', 'La cesta del día más barata por 200 liras', 'Un mes por 2000 liras, sin lácteos'],
    openOffer: 'Ver la oferta', err: 'Algo salió mal, inténtelo otra vez.', cheaperAt: 'Más barato en', alsoAt: 'También en', alternatives: 'Alternativas más baratas', fits: 'entra en el presupuesto', stillOver: 'sigue por encima del presupuesto', restored: 'Esta es su última cesta, siga desde ahí.', askPh: 'Preguntar a Rubi…', askSend: 'Preguntar', askThink: 'Pensando…', askErr: 'No pude responder ahora, inténtelo otra vez.',
    home: 'Inicio', stores: 'Tiendas', chat: 'Cesta',
  },
  fa: {
    htmlLang: 'fa', dir: 'rtl', name: 'فارسی',
    title: `سبدی به اندازه بودجه شما — ${BRAND.fa}`,
    h1: 'بودجه‌تان را بگویید، از پیشنهادهای همین هفته سبد می‌بندیم',
    lead: 'بودجه و بازه را بنویسید (یک روز، یک هفته، یک ماه) تا از پیشنهادهای واقعی همین سایت، با قیمت‌ها و پیوندهایشان، سبدی برایتان ببندیم. چیزی که در کاتالوگ نیست اضافه نمی‌شود و هیچ قیمتی ساخته نمی‌شود.',
    budget: 'بودجه (₺)', period: 'بازه', day: 'روز', week: 'هفته', month: 'ماه',
    people: 'نفر',
    placeholder: 'مثلاً ۵۰۰ لیر برای یک هفته، بدون گوشت', send: 'بساز سبد را', thinking: 'در حال ساختن…',
    total: 'جمع', budgetWord: 'بودجه', left: 'باقی', items: 'کالا', leftOut: 'جا نشد',
    empty: 'با این بودجه چیزی جا نمی‌شود.', needBudget: 'اول بودجه را بنویسید.',
    suggestions: ['یک هفته با ۵۰۰ لیر', 'ارزان‌ترین سبد یک‌روزه با ۲۰۰ لیر', 'یک ماه با ۲۰۰۰ لیر، بدون لبنیات'],
    openOffer: 'جزئیات پیشنهاد', err: 'خطایی رخ داد، دوباره تلاش کنید.', cheaperAt: 'ارزان‌تر در', alsoAt: 'همچنین در', alternatives: 'جایگزین‌های ارزان‌تر', fits: 'در بودجه جا می‌شود', stillOver: 'هنوز بیش از بودجه', restored: 'این سبد قبلی شماست، از همان ادامه دهید.', askPh: 'از روبی بپرسید…', askSend: 'بپرس', askThink: 'فکر می‌کنم…', askErr: 'الان نتوانستم پاسخ دهم، دوباره تلاش کنید.',
    home: 'خانه', stores: 'فروشگاه‌ها', chat: 'سبد',
  },
  ur: {
    htmlLang: 'ur', dir: 'rtl', name: 'اردو',
    title: `اپنے بجٹ کے مطابق ٹوکری بنائیں — ${BRAND.ur}`,
    h1: 'اپنا بجٹ بتائیں، اسی ہفتے کی پیشکشوں سے ٹوکری بناتے ہیں',
    lead: 'بجٹ اور مدت لکھیں (ایک دن، ایک ہفتہ، ایک مہینہ) اور اسی سائٹ کی اصل پیشکشوں سے، اُن کی قیمتوں اور لنکس کے ساتھ، ٹوکری ملے گی۔ جو کیٹلاگ میں نہیں وہ شامل نہیں ہوتا اور کوئی قیمت بنائی نہیں جاتی۔',
    budget: 'بجٹ (₺)', period: 'مدت', day: 'دن', week: 'ہفتہ', month: 'مہینہ',
    people: 'افراد',
    placeholder: 'مثلاً 500 لیرا ایک ہفتے کے لیے، گوشت کے بغیر', send: 'ٹوکری بنائیں', thinking: 'بن رہی ہے…',
    total: 'کل', budgetWord: 'بجٹ', left: 'باقی', items: 'اشیاء', leftOut: 'جگہ نہ ملی',
    empty: 'اس بجٹ میں کچھ نہیں آتا۔', needBudget: 'پہلے بجٹ لکھیں۔',
    suggestions: ['ایک ہفتہ 500 لیرا میں', 'ایک دن کی سب سے سستی ٹوکری 200 لیرا میں', 'ایک مہینہ 2000 لیرا میں، ڈیری کے بغیر'],
    openOffer: 'پیشکش کی تفصیل', err: 'کچھ غلط ہو گیا، دوبارہ کوشش کریں۔', cheaperAt: 'سستا یہاں', alsoAt: 'یہاں بھی', alternatives: 'سستے متبادل', fits: 'بجٹ میں آتا ہے', stillOver: 'اب بھی بجٹ سے زیادہ', restored: 'یہ آپ کی پچھلی ٹوکری ہے، اسی سے آگے بڑھیں۔', askPh: 'روبی سے پوچھیں…', askSend: 'پوچھیں', askThink: 'سوچ رہا ہوں…', askErr: 'ابھی جواب نہیں دے سکا، دوبارہ کوشش کریں۔',
    home: 'ہوم', stores: 'دکانیں', chat: 'ٹوکری',
  }
};

const pathFor = (lang, kind) => {
  const base = lang === 'ar' ? '/' : `/${lang}/`;
  return kind === 'chat' ? `${base}chat/` : base;
};
// The date was written in English on all four pages: inside an Arabic sentence the
// bidi algorithm then put the month before the day ("9466 منتج · Dec 2026 21"). Each
// page gets the date in its own language, in Latin digits so the number stays readable.
const updatedFor = (lang) => new Date(data.generated_at).toLocaleDateString(
  lang === 'ar' ? 'ar' : lang === 'tr' ? 'tr-TR' : lang === 'ru' ? 'ru-RU' : 'en-GB',
  { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', year: 'numeric', numberingSystem: 'latn' });

for (const lang of LANGS) {
  const t = T[lang];
  const langLinks = LANGS.map((l) => `<a href="${pathFor(l, 'chat')}" data-lang-link="1" hreflang="${l}" lang="${l}" ${l === lang ? 'aria-current="true"' : ''}>${T[l].name}</a>`).join('');
  const html = `<!doctype html>
<html lang="${t.htmlLang}" dir="${t.dir}" data-lang="${lang}" data-build="${ASSET_V}" data-generated="${data.generated_at}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t.title}</title>
<meta name="description" content="${t.lead.slice(0, 155)}">
<link rel="canonical" href="${SITE}${pathFor(lang, 'chat')}">
${LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${SITE}${pathFor(l, 'chat')}">`).join('\n')}
<meta name="theme-color" content="#FAF6F0">
<link rel="preload" as="font" type="font/woff2" href="/assets/fonts/manrope-latin.woff2" crossorigin>
<link rel="stylesheet" href="${asset('app.css')}">
<link rel="stylesheet" href="${asset('chat.css')}">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage","name":"Rubi","inLanguage":"${t.htmlLang}","isPartOf":{"@type":"WebSite","name":"${esc(BRAND[lang])}","url":"${SITE}"}}</script>
</head>
<body data-api="${API}" data-lang="${lang}" data-stores='${esc(STORE_MAP_JSON)}'>
<header class="site-head"><div class="wrap head-in">
  <a class="brand" href="${pathFor(lang, 'home')}"><span class="dot">₺</span>${esc(BRAND[lang] || BRAND.tr)}</a>
  <nav class="head-nav">${STORES.map(([id, name]) => `<a href="${lang === 'ar' ? '' : '/' + lang}/store/${id}/">${name}</a>`).join('')}<a href="${lang === 'ar' ? '' : '/' + lang}/best/">${NAV_WORDS[lang].best}</a><a href="${lang === 'ar' ? '' : '/' + lang}/prices/">${NAV_WORDS[lang].monthly}</a><a href="${pathFor(lang, 'home')}">${t.home}</a><a href="${pathFor(lang, 'home')}baskets/">${t.chat}</a></nav>
  <div class="lang">${langLinks}</div>
</div></header>
<main class="wrap chat-main">
  <h1>${t.h1}</h1>
  <p class="lead">${t.lead}</p>
  <form class="builder" id="builder">
    <div class="builder-row">
      <label class="field"><span>${t.budget}</span><input id="budget" type="number" min="50" step="10" inputmode="numeric" placeholder="500"></label>
      <div class="field"><span>${t.period}</span><div class="chips period" id="period">
        <button type="button" class="chip" data-period="day">${t.day}</button>
        <button type="button" class="chip" data-period="week" aria-pressed="true">${t.week}</button>
        <button type="button" class="chip" data-period="month">${t.month}</button>
      </div></div>
      <div class="field"><span>${t.people}</span><div class="chips period" id="people" role="group" aria-label="${t.people}">
        ${[1, 2, 3, 4, 5, 6].map((n) => `<button type="button" class="chip" data-people="${n}"${n === 1 ? ' aria-pressed="true"' : ''}>${n === 6 ? '6+' : n}</button>`).join('')}
      </div></div>
    </div>
    <div class="sayrow">
      <input id="msg" type="text" placeholder="${t.placeholder}" autocomplete="off">
      <button class="sendbtn" type="submit" id="send">${t.send}</button>
    </div>
    <div class="chips suggest" id="suggest">${t.suggestions.map((s) => `<button type="button" class="chip">${s}</button>`).join('')}</div>
  </form>
  <section id="log" class="log" aria-live="polite"></section>
  <form class="askrow" id="askform" autocomplete="off">
    <input id="ask-in" type="text" placeholder="${esc(t.askPh)}" aria-label="${esc(t.askPh)}">
    <button class="askbtn" type="submit" id="ask-send">${esc(t.askSend)}</button>
  </form>
  <p class="small chat-note"><bdi dir="${t.dir}"><span class="num">${countTR(OFFER_COUNT)}</span> ${t.items}</bdi> · <bdi dir="ltr">${updatedFor(lang)}</bdi></p>
</main>
<footer class="site-foot"><div class="wrap foot-in"><div><h2>Oferta</h2><p class="small">${STORES.map(([, n]) => esc(n)).join(' · ')}</p></div>${legalRow(lang)}</div></footer>
<script id="ui" type="application/json">${JSON.stringify({ t, cats: Object.fromEntries(CATEGORIES.map((c) => [c.slug, c[lang]])), months: MONTHS[lang] })}</script>
<script src="${CHAT_SRC}" defer></script>
</body></html>`;
  const dir = 'dist' + pathFor(lang, 'chat');
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + 'index.html', html);
}
console.log('chat pages built:', LANGS.map((l) => pathFor(l, 'chat')).join(' '));


