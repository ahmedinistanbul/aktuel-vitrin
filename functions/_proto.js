// A prototype offer page rendered from data at the edge, not built as a file.
//
// The site writes one HTML file per offer (9,598 of them on 23 Dec 2026) and Cloudflare
// Pages refuses a deployment above 20,000 files: the build is at 19,052, so a chain with
// a 5,000-product catalogue cannot be published as pages. This route reads a shard of the
// catalogue and renders the page instead.
//
// Measured before writing it, 22 Dec 2026: JSON.parse of the whole catalogue
// (/data/page.json, 3.1 MB) costs 10.2 ms of CPU per request - the entire free-plan
// budget - while a 116 KB shard costs 0.32 ms. That is why the data is sharded by size
// (scripts/shards.mjs) and a request reads exactly one shard.
//
// PARITY WITH THE BUILT PAGE. A generated page replaces a built one, so every field the
// built page carries has to be here, byte for byte. The contract, settled 23 Dec 2026:
//   1. canonical is the language-free /offer/<id>/ , exactly like the built files.
//   2. four hreflang alternates plus x-default, the same set the middleware emits.
//   3. title = product + brand + store NAME + price | site name (never the store id).
//   4. description = the category's opening line, the unit and the store, as
//      offerSentence() writes it in build.mjs.
//   5. JSON-LD = Product (name, brand, image, category, offers, mainEntityOfPage) and a
//      BreadcrumbList of home -> store -> category -> product.
//   6. the full og: and twitter: set.
// Names and opening lines are read from /data/offer-ui.json, which the build writes from
// the same tables it uses for the built pages: one source, so the two cannot disagree.
// The card-price sentence arrives as data from /data/offer-ui.json, which the build
// writes from the one table in site/cardprice.js. It cannot be imported: the Pages
// Functions bundle carries only functions/, so a relative import out of it fails at
// deploy time with "Could not resolve ../site/cardprice.js" - which is exactly how the
// first version of this page failed (run 51694885388). Data, like every other string
// the generated page needs.

const LANGS = ['ar', 'en', 'tr', 'ru', 'fa', 'de', 'fr', 'es', 'ur'];
// The languages the offer-text generator has a pack for (pipeline/offertext.mjs). This is
// a copy and not an import: the Functions bundle carries only functions/, so a relative
// import out of it fails at deploy time. scripts/tests/offertext.test.mjs fails when the
// two lists drift apart.
const TEXT_LANGS = ['ar', 'tr', 'en', 'ru', 'de', 'fr', 'es', 'fa', 'ur'];
// The five codes the offer page carries on top of the four the site is built in.
// They have no static pages yet, so their header links point at the English page.
// The unit a price is quoted against, in the reader's language. A copy, not an import:
// the Functions bundle carries only functions/, so a relative import out of it fails at
// deploy time (the same reason TEXT_LANGS is copied here). scripts/tests/sitepages.test.mjs
// and the unit check in scripts/tests/offertext.test.mjs fail when the copies drift apart.
const UNIT_NAME = {
  ar: { 'kg': 'كيلو', 'L': 'لتر', '100g': '100 جرام', '100ml': '100 مل', 'adet': 'قطعة' },
  en: { 'kg': 'kg', 'L': 'L', '100g': '100 g', '100ml': '100 ml', 'adet': 'piece' },
  tr: { 'kg': 'kg', 'L': 'lt', '100g': '100 g', '100ml': '100 ml', 'adet': 'adet' },
  ru: { 'kg': 'кг', 'L': 'л', '100g': '100 г', '100ml': '100 мл', 'adet': 'шт.' },
  de: { 'kg': 'kg', 'L': 'l', '100g': '100 g', '100ml': '100 ml', 'adet': 'Stück' },
  fr: { 'kg': 'kg', 'L': 'l', '100g': '100 g', '100ml': '100 ml', 'adet': 'pièce' },
  es: { 'kg': 'kg', 'L': 'l', '100g': '100 g', '100ml': '100 ml', 'adet': 'unidad' },
  fa: { 'kg': 'کیلوگرم', 'L': 'لیتر', '100g': '100 گرم', '100ml': '100 میلی‌لیتر', 'adet': 'عدد' },
  ur: { 'kg': 'کلوگرام', 'L': 'لیٹر', '100g': '100 گرام', '100ml': '100 ملی لیٹر', 'adet': 'عدد' },
};
// The pack size as the chain prints it ("40 Adet"), in the reader's language: the number
// stays exactly as published and only the word changes. A copy in the edge function for the
// same reason as the unit table above - the Functions bundle carries only functions/ - and
// scripts/tests/offertext.test.mjs fails when the two copies drift apart.
const SIZE_WORD = {
  ar: { adet: 'قطعة', paket: 'باكو', kutu: 'علبة', kg: 'كيلو', gr: 'جرام', lt: 'لتر', ml: 'مل', l: 'لتر' },
  en: { adet: 'pcs', paket: 'pack', kutu: 'box', kg: 'kg', gr: 'g', lt: 'L', ml: 'ml', l: 'L' },
  tr: { adet: 'Adet', paket: 'Paket', kutu: 'Kutu', kg: 'Kg', gr: 'Gr', lt: 'Lt', ml: 'ml', l: 'Lt' },
  ru: { adet: 'шт.', paket: 'уп.', kutu: 'кор.', kg: 'кг', gr: 'г', lt: 'л', ml: 'мл', l: 'л' },
  de: { adet: 'St.', paket: 'Pck.', kutu: 'Karton', kg: 'kg', gr: 'g', lt: 'l', ml: 'ml', l: 'l' },
  fr: { adet: 'pcs', paket: 'pack', kutu: 'boîte', kg: 'kg', gr: 'g', lt: 'l', ml: 'ml', l: 'l' },
  es: { adet: 'uds', paket: 'pack', kutu: 'caja', kg: 'kg', gr: 'g', lt: 'l', ml: 'ml', l: 'l' },
  fa: { adet: 'عدد', paket: 'بسته', kutu: 'جعبه', kg: 'کیلوگرم', gr: 'گرم', lt: 'لیتر', ml: 'میلی‌لیتر', l: 'لیتر' },
  ur: { adet: 'عدد', paket: 'پیک', kutu: 'ڈبہ', kg: 'کلوگرام', gr: 'گرام', lt: 'لیٹر', ml: 'ملی لیٹر', l: 'لیٹر' },
};
const sizeLabel = (lang, text) => {
  const t = String(text == null ? '' : text).trim();
  if (!t) return '';
  const table = SIZE_WORD[lang] || SIZE_WORD.en;
  return t.replace(/[A-Za-zÇĞİÖŞÜçğıöşü]+/g, (w) => table[w.toLowerCase()] || w);
};

// The chain's unit field sometimes echoes a token from the title instead of stating a
// weight: vatan writes "5 g" for a 5G phone and "8 g" for an 8GB card. The pipeline
// stopped writing that echo into size_text on 28 Dec, but this page rebuilt the text
// from `unit` when size_text was empty - so the fix reached the data and not the page,
// and vatan-156552 still read "... 12/512 Gb (5 g)" in its description and its facts.
// The rule is not written here: functions/_shared/sizeecho.mjs holds it and the pipeline
// imports the same file, so a change lands on both sides or on neither. This bundle used to
// carry its own narrow copy that only caught the 5G/8GB echo, and every other duplicate
// reached the page: 8,060 rows measured on 29 Dec 2026.
import { echoesTitle as echoRule, statesSize } from './_shared/sizeecho.mjs';
const echoesTitle = (unit, title) => {
  const m = String(unit == null ? '' : unit).match(/^(\d+(?:[.,]\d+)?)\s*g$/i);
  return m ? echoRule(Number(m[1].replace(',', '.')), title) : false;
};
export const unitEchoesTitle = echoesTitle;
export { statesSize };

const unitLabel = (lang, unit) => {
  const u = String(unit == null ? '' : unit).trim();
  if (!u) return '';
  const table = UNIT_NAME[lang] || UNIT_NAME.en;
  return table[u] || table[u.toLowerCase()] || u;
};
const DIR = { ar: 'rtl', tr: 'ltr', en: 'ltr', ru: 'ltr' };
DIR.fa = 'rtl'; DIR.ur = 'rtl'; DIR.de = 'ltr'; DIR.fr = 'ltr'; DIR.es = 'ltr';
const HTML_LANG = { ar: 'ar', tr: 'tr', en: 'en', ru: 'ru' };
HTML_LANG.fa = 'fa'; HTML_LANG.ur = 'ur'; HTML_LANG.de = 'de'; HTML_LANG.fr = 'fr'; HTML_LANG.es = 'es';
// The origin this page declares as itself comes from the build, not from the host the
// request arrived on: a preview URL or a second host serving the same page must not
// become its own canonical. Read once per isolate from /data/site.json.
let SITE = 'https://aktuel-vitrin.pages.dev';
let SITE_AT = 0;
async function siteOrigin(env, origin) {
  if (SITE_AT && Date.now() - SITE_AT < 300000) return SITE;
  try {
    const j = await jsonFrom(env, origin, '/data/site.json');
    if (j && j.origin) { SITE = String(j.origin).replace(/\/+$/, ''); SITE_AT = Date.now(); }
  } catch (e) { /* keep the last good origin */ }
  return SITE;
}

// Dates the way the built pages write them: fmtDate/rangeLabel from build.mjs, with the
// same month names. The BIM catalogue-week clause is part of the indexed description, so
// the generated page has to write it in the same words.
const MONTHS = {
  ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  tr: ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'],
  ru: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
};
MONTHS.fa = ['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن', 'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر'];
MONTHS.de = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
MONTHS.fr = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
MONTHS.es = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
MONTHS.ur = ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'];
// The labels the built offer page printed beside its values. Kept here in the page's own
// words rather than read from a data file, because a label is not data: it changes when
// the design changes, and the four languages have to change together. They are the same
// strings build.mjs's T carries (addToList, shareWhats, brand, unitPrice, source, ...).
const LABELS = {
  ar: { add: '\u0623\u0636\u0641 \u0625\u0644\u0649 \u0627\u0644\u0642\u0627\u0626\u0645\u0629', share: '\u0634\u0627\u0631\u0643 \u0639\u0644\u0649 \u0648\u0627\u062a\u0633\u0627\u0628', brand: '\u0627\u0644\u0645\u0627\u0631\u0643\u0629', pack: '\u0627\u0644\u0639\u0628\u0648\u0629', unit: '\u0633\u0639\u0631 \u0627\u0644\u0648\u062d\u062f\u0629', store: '\u0627\u0644\u0645\u062a\u062c\u0631', source: '\u0635\u0641\u062d\u0629 \u0627\u0644\u0645\u0635\u062f\u0631', cat: '\u0627\u0644\u0642\u0633\u0645', catalog: '\u0627\u0644\u0643\u062a\u0627\u0644\u0648\u062c', note: '\u064a\u0641\u062a\u062d \u0645\u0648\u0642\u0639 \u0627\u0644\u0645\u062a\u062c\u0631 \u0627\u0644\u0631\u0633\u0645\u064a \u0641\u064a \u0646\u0627\u0641\u0630\u0629 \u062c\u062f\u064a\u062f\u0629. \u0627\u0644\u0633\u0639\u0631 \u0627\u0644\u0646\u0647\u0627\u0626\u064a \u0639\u0646\u062f \u0627\u0644\u0643\u0627\u0634\u064a\u0631.' },
  en: { add: 'Add to list', share: 'Share on WhatsApp', brand: 'Brand', pack: 'Pack', unit: 'Unit price', store: 'Store', source: 'Source page', cat: 'Category', catalog: 'Catalogue', note: 'Opens the store\u2019s own site in a new tab. The price at the till is final.' },
  tr: { add: 'Listeye ekle', share: 'WhatsApp\u2019ta payla\u015f', brand: 'Marka', pack: 'Ambalaj', unit: 'Birim fiyat', store: 'Ma\u011faza', source: 'Kaynak sayfa', cat: 'Kategori', catalog: 'Katalog', note: 'Ma\u011fazan\u0131n kendi sitesini yeni sekmede a\u00e7ar. Kasada ge\u00e7erli fiyat esast\u0131r.' },
  ru: { add: '\u0412 \u0441\u043f\u0438\u0441\u043e\u043a', share: '\u041f\u043e\u0434\u0435\u043b\u0438\u0442\u044c\u0441\u044f \u0432 WhatsApp', brand: '\u0411\u0440\u0435\u043d\u0434', pack: '\u0423\u043f\u0430\u043a\u043e\u0432\u043a\u0430', unit: '\u0426\u0435\u043d\u0430 \u0437\u0430 \u0435\u0434\u0438\u043d\u0438\u0446\u0443', store: '\u041c\u0430\u0433\u0430\u0437\u0438\u043d', source: '\u0421\u0442\u0440\u0430\u043d\u0438\u0446\u0430 \u0438\u0441\u0442\u043e\u0447\u043d\u0438\u043a\u0430', cat: '\u041a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u044f', catalog: '\u041a\u0430\u0442\u0430\u043b\u043e\u0433', note: '\u041e\u0442\u043a\u0440\u044b\u0432\u0430\u0435\u0442 \u0441\u0430\u0439\u0442 \u043c\u0430\u0433\u0430\u0437\u0438\u043d\u0430 \u0432 \u043d\u043e\u0432\u043e\u0439 \u0432\u043a\u043b\u0430\u0434\u043a\u0435. \u0426\u0435\u043d\u0430 \u043d\u0430 \u043a\u0430\u0441\u0441\u0435 \u043e\u043a\u043e\u043d\u0447\u0430\u0442\u0435\u043b\u044c\u043d\u0430.' },
};
LABELS.fa = { add: 'افزودن به فهرست', share: 'اشتراک در واتساپ', brand: 'برند', pack: 'بسته', unit: 'قیمت واحد', store: 'فروشگاه', source: 'صفحه منبع', cat: 'دسته', catalog: 'کاتالوگ', note: 'سایت فروشگاه را در تب جدید باز می‌کند. قیمت نهایی هنگام پرداخت است.' };
LABELS.de = { add: 'Zur Liste', share: 'Auf WhatsApp teilen', brand: 'Marke', pack: 'Packung', unit: 'Grundpreis', store: 'Markt', source: 'Quellseite', cat: 'Kategorie', catalog: 'Katalog', note: 'Öffnet die Seite des Markts in einem neuen Tab. Der Preis an der Kasse gilt.' };
LABELS.fr = { add: 'Ajouter à la liste', share: 'Partager sur WhatsApp', brand: 'Marque', pack: 'Format', unit: 'Prix au kilo ou au litre', store: 'Magasin', source: 'Page source', cat: 'Catégorie', catalog: 'Catalogue', note: 'Ouvre le site du magasin dans un nouvel onglet. Le prix en caisse fait foi.' };
LABELS.es = { add: 'Añadir a la lista', share: 'Compartir en WhatsApp', brand: 'Marca', pack: 'Formato', unit: 'Precio por unidad', store: 'Tienda', source: 'Página de origen', cat: 'Categoría', catalog: 'Catálogo', note: 'Abre la web de la tienda en una pestaña nueva. El precio en caja es el definitivo.' };
LABELS.ur = { add: 'فہرست میں شامل کریں', share: 'واٹس ایپ پر شیئر کریں', brand: 'برانڈ', pack: 'پیک', unit: 'فی اکائی قیمت', store: 'اسٹور', source: 'ماخذ صفحہ', cat: 'زمرہ', catalog: 'کیٹلاگ', note: 'اسٹور کی سائٹ نئی ٹیب میں کھلتی ہے۔ کاؤنٹر پر قیمت حتمی ہے۔' };

// What the shopper keeps, in the page's own words and the page's own money format:
// the old price struck through, the price paid, then the saving and its percentage
// side by side. A percentage alone does not say whether it is worth the trip.
const SAVE_T = { ar: 'توفير', tr: 'Tasarruf', en: 'Save', ru: 'Экономия', de: 'Ersparnis', fr: 'Économie', es: 'Ahorro', fa: 'صرفه‌جویی', ur: 'بچت' };
// The card price. CarrefourSA and Rossmann print a price that needs their own loyalty
// card, and the owner's instruction was to publish it and make it clear (24 Dec). It is
// a sentence on this page, not a badge: this is the page someone checks before driving
// to the shop, and it must say what the price needs in order to be paid.
// The card price, in a full sentence, on the page someone checks before driving to the
// shop. It is not a saving and never a badge: the sentence says what it is and the amount
// follows it.
const cardNote = (o, lang, ui) => {
  const card = Number(o && o.card_price);
  if (!(card > 0) || !(card < Number(o.price || 0))) return '';
  const sentence = ((ui && ui.cardNote) || {})[lang] || ((ui && ui.cardNote) || {}).en;
  if (!sentence) return '';
  return `<p class="cardprice-note">${esc(sentence)} <b>${esc(money(card))}</b></p>`;
};

// A manufacturer sells its own products at its own list price: there is no catalogue
// discount behind that number, and a page that draws it like a saving is telling the
// reader something the shop never said. One line, in the page's language, from
// /data/offer-ui.json - the bundle carries only functions/, so the sentence and the
// chain list travel as data like every other string this page needs.
export const makerNote = (o, lang, ui) => {
  const lp = ui && ui.listPrice;
  if (!lp || !Array.isArray(lp.stores) || !lp.stores.includes(String(o && o.store))) return '';
  const text = (lp.text && (lp.text[lang] || lp.text.en)) || '';
  return text ? `<p class="makernote">${esc(text)}</p>` : '';
};

const fmtDate = (iso, lang) => {
  const d = new Date(iso + 'T12:00:00Z');
  return `${d.getUTCDate()} ${MONTHS[lang][d.getUTCMonth()]}`;
};
const rangeLabel = (v, lang) => {
  if (!v || !v.start || !v.end) return '';
  const a2 = new Date(v.start + 'T12:00:00Z'), b2 = new Date(v.end + 'T12:00:00Z');
  const core = v.start === v.end
    ? fmtDate(v.start, lang)
    : (a2.getUTCMonth() === b2.getUTCMonth() ? `${a2.getUTCDate()}–${fmtDate(v.end, lang)}` : `${fmtDate(v.start, lang)} – ${fmtDate(v.end, lang)}`);
  return '\u2066' + core + '\u2069';
};
const HOME = { ar: 'الرئيسية', tr: 'Ana sayfa', en: 'Home', ru: 'Главная' };
HOME.fa = 'خانه'; HOME.de = 'Startseite'; HOME.fr = 'Accueil'; HOME.es = 'Inicio'; HOME.ur = 'ہوم';
// The blocks the static page had and the function lost: what the price did, what the
// same aisle offers cheaper, and the pack. Same wording the static page used, so the
// page does not change voice when it changes renderer.
const H = {
  ar: { history: 'تاريخ السعر', today: 'اليوم', same: 'السعر ثابت', up: 'ارتفع', down: 'انخفض', low: 'أدنى سعر سجّلناه', since: 'منذ {d}', none: 'أول مرة نسجّل سعر هذا المنتج.', altSame: 'أرخص عند {store}: {price}', altCat: 'أرخص في نفس القسم عند {store}: {price}', altUnit: 'لنفس الوحدة', pack: 'الحجم', packNone: 'الحجم غير مذكور', fromStore: 'الحجم من المتجر', perKg: 'سعر الكيلو' },
  en: { history: 'Price history', today: 'Today', same: 'Price unchanged', up: 'Up', down: 'Down', low: 'lowest we have seen', since: 'since {d}', none: 'First time we record this product.', altSame: 'Cheaper at {store}: {price}', altCat: 'Cheaper in the same aisle at {store}: {price}', altUnit: 'for the same unit', pack: 'Size', packNone: 'Size not stated', fromStore: 'size from the store', perKg: 'Price per kilo' },
  tr: { history: 'Fiyat geçmişi', today: 'Bugün', same: 'Fiyatı değişmedi', up: 'zamlandı', down: 'ucuzladı', low: 'en düşük', since: '{d} tarihinden beri', none: 'Bu ürünün fiyatını ilk kez kaydediyoruz.', altSame: '{store} daha ucuz: {price}', altCat: 'Aynı reyonda daha ucuz, {store}: {price}', altUnit: 'aynı birim için', pack: 'Boyut', packNone: 'Boyut belirtilmemiş', fromStore: 'boyut mağazadan', perKg: 'Kilo fiyatı' },
  ru: { history: 'История цены', today: 'Сегодня', same: 'Цена не изменилась', up: 'выросла', down: 'снизилась', low: 'минимум, что мы видели', since: 'с {d}', none: 'Первая запись цены этого товара.', altSame: 'Дешевле в {store}: {price}', altCat: 'Дешевле в той же категории в {store}: {price}', altUnit: 'за ту же единицу', pack: 'Размер', packNone: 'Размер не указан', fromStore: 'размер от магазина', perKg: 'Цена за кило' },
};
H.fa = { history: 'تاریخچه قیمت', today: 'امروز', same: 'قیمت تغییر نکرده', up: 'افزایش', down: 'کاهش', low: 'کمترین قیمت ثبت‌شده', since: 'از {d}', none: 'نخستین ثبت قیمت این محصول.', altSame: 'ارزان‌تر در {store}: {price}', altCat: 'ارزان‌تر در همین دسته در {store}: {price}', altUnit: 'برای همان واحد', pack: 'اندازه', packNone: 'اندازه ذکر نشده', fromStore: 'اندازه از فروشگاه', perKg: 'قیمت هر کیلو' };
H.de = { history: 'Preisverlauf', today: 'Heute', same: 'Preis unverändert', up: 'gestiegen', down: 'gesunken', low: 'niedrigster bisher', since: 'seit {d}', none: 'Erste Aufzeichnung dieses Preises.', altSame: 'Günstiger bei {store}: {price}', altCat: 'Günstiger im selben Regal bei {store}: {price}', altUnit: 'für dieselbe Einheit', pack: 'Größe', packNone: 'Größe nicht angegeben', fromStore: 'Größe vom Markt', perKg: 'Preis pro Kilo' };
H.fr = { history: 'Historique du prix', today: "Aujourd'hui", same: 'Prix inchangé', up: 'en hausse', down: 'en baisse', low: 'le plus bas relevé', since: 'depuis le {d}', none: 'Premier relevé de ce produit.', altSame: 'Moins cher chez {store} : {price}', altCat: 'Moins cher dans le même rayon chez {store} : {price}', altUnit: 'pour la même unité', pack: 'Format', packNone: 'Format non indiqué', fromStore: 'format du magasin', perKg: 'Prix au kilo' };
H.es = { history: 'Historial de precio', today: 'Hoy', same: 'Precio sin cambios', up: 'subió', down: 'bajó', low: 'el más bajo registrado', since: 'desde el {d}', none: 'Primera vez que registramos este producto.', altSame: 'Más barato en {store}: {price}', altCat: 'Más barato en la misma sección en {store}: {price}', altUnit: 'por la misma unidad', pack: 'Tamaño', packNone: 'Tamaño no indicado', fromStore: 'tamaño de la tienda', perKg: 'Precio por kilo' };
H.ur = { history: 'قیمت کی تاریخ', today: 'آج', same: 'قیمت میں تبدیلی نہیں', up: 'بڑھی', down: 'گھٹی', low: 'سب سے کم ریکارڈ شدہ', since: '{d} سے', none: 'اس مصنوعات کی پہلی ریکارڈنگ۔', altSame: '{store} پر سستا: {price}', altCat: 'اسی زمرے میں {store} پر سستا: {price}', altUnit: 'اسی اکائی کے لیے', pack: 'سائز', packNone: 'سائز درج نہیں', fromStore: 'سائز اسٹور سے', perKg: 'فی کلو قیمت' };

const T = {
  ar: { offers: 'عروض', price: 'السعر', was: 'كان', at: 'عند', related: 'عروض مشابهة', home: 'الرئيسية' , similar: 'منتجات مشابهة', samekind: 'عروض أخرى من النوع نفسه' },
  en: { offers: 'offers', price: 'Price', was: 'Was', at: 'at', related: 'Related offers', home: 'Home' , similar: 'Similar products', samekind: 'Other offers of the same kind' },
  tr: { offers: 'fırsat', price: 'Fiyat', was: 'Eski fiyat', at: 'satıcı', related: 'Benzer fırsatlar', home: 'Ana sayfa',
        similar: 'Benzer ürünler', samekind: 'Aynı türden diğer fırsatlar' },
  ru: { offers: 'акций', price: 'Цена', was: 'Было', at: 'в', related: 'Похожие акции', home: 'Главная' , similar: 'Похожие товары', samekind: 'Другие акции того же типа' },
};
T.fa = { offers: 'پیشنهاد', price: 'قیمت', was: 'قبلاً', at: 'در', related: 'پیشنهادهای مشابه', home: 'خانه',
        similar: 'محصولات مشابه', samekind: 'پیشنهادهای دیگر از همان نوع' };
T.de = { offers: 'Angebote', price: 'Preis', was: 'Vorher', at: 'bei', related: 'Ähnliche Angebote', home: 'Startseite',
        similar: 'Ähnliche Produkte', samekind: 'Weitere Angebote derselben Art' };
T.fr = { offers: 'offres', price: 'Prix', was: 'Avant', at: 'chez', related: 'Offres similaires', home: 'Accueil',
        similar: 'Produits similaires', samekind: 'Autres offres du même type' };
T.es = { offers: 'ofertas', price: 'Precio', was: 'Antes', at: 'en', related: 'Ofertas similares', home: 'Inicio',
        similar: 'Productos similares', samekind: 'Otras ofertas del mismo tipo' };
T.ur = { offers: 'پیشکش', price: 'قیمت', was: 'پہلے', at: 'پر', related: 'ملتی جلتی پیشکشیں', home: 'ہوم',
        similar: 'ملتی جلتی مصنوعات', samekind: 'اسی قسم کی دیگر پیشکشیں' };

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// One price format on the whole site: Turkish separators, two decimals, Latin digits.
const NF = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2, numberingSystem: 'latn' });
const money = (n) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return '';
  try { return NF.format(v) + ' ₺'; } catch { return v.toFixed(2).replace('.', ',') + ' ₺'; }
};

// The same paths the build writes, so a breadcrumb points at a page that exists.
const pathFor = (route, lang) => {
  const base = lang === 'ar' ? '/' : `/${lang}/`;
  if (route.kind === 'home') return base;
  if (route.kind === 'store') return `${base}store/${route.store}/`;
  if (route.kind === 'cat') return `${base}category/${route.slug}/`;
  return base;
};
const offerPath = (id) => '/offer/' + encodeURIComponent(id) + '/';

// One fetch per isolate: the map is ~9,600 ids and never changes inside a deployment.
let THUMBS_JSON = {};
let THUMBS_AT = 0;
async function thumbsMap(env, origin) {
  if (THUMBS_AT) return THUMBS_JSON;
  const j = await jsonFrom(env, origin, '/data/thumbs.json');
  THUMBS_JSON = j || {};
  THUMBS_AT = Date.now();
  return THUMBS_JSON;
}

// The shell the built pages carry: header, store menu, language switcher labels and
// the build stamp, written by build.mjs into /data/shell.json. Read from the same
// deployment as the shard, so a generated page cannot wear last week's header. Held
// for five minutes per isolate: long enough to skip the read on a busy minute, short
// enough that a new deployment's shell shows up without waiting for an eviction.
let SHELL = null;
let SHELL_AT = 0;
async function shellFor(env, origin) {
  if (SHELL_AT && Date.now() - SHELL_AT < 300000) return SHELL;
  try {
    const j = await jsonFrom(env, origin, '/data/shell.json');
    if (j && j.heads) { SHELL = j; SHELL_AT = Date.now(); }
  } catch (e) { /* keep the last good shell */ }
  return SHELL;
}

// The offer's own comparison, from the index the build publishes. One fetch per
// isolate, kept for five minutes: it is the same ~90 KB for every request.
let COMPARE_OF = null;
let COMPARE_OF_AT = 0;
async function compareIndexOf(env, origin) {
  const now = Date.now();
  if (COMPARE_OF && now - COMPARE_OF_AT < 300000) return COMPARE_OF;
  const j = await jsonFrom(env, origin, '/data/compare-of.json');
  if (j && typeof j === 'object') { COMPARE_OF = j; COMPARE_OF_AT = now; }
  return COMPARE_OF || {};
}
// The four languages the compare pages are built in; anything else reads the English
// one rather than linking to a page that does not exist.
const CMP_TITLE = { ar: '\u0645\u0642\u0627\u0631\u0646\u0629 \u0628\u064a\u0646 \u0627\u0644\u0645\u062a\u0627\u062c\u0631', en: 'Compare the shops', tr: 'Marketleri kar\u015f\u0131la\u015ft\u0131r', ru: '\u0421\u0440\u0430\u0432\u043d\u0438\u0442\u044c \u043c\u0430\u0433\u0430\u0437\u0438\u043d\u044b' };
const cmpPath = (slug, lang) => (lang === 'ar' ? '/compare/' : '/' + (CMP_TITLE[lang] ? lang : 'en') + '/compare/') + slug + '/';

async function jsonFrom(env, origin, path) {
  const res = await env.ASSETS.fetch(new Request(new URL(path, origin).toString()));
  if (!res.ok) return null;
  return res.json();
}

// offerSentence() from build.mjs, in the same words. The one difference: the built page
// adds a BIM catalogue-week clause ("in the 22-28 December catalogue") and this does not,
// because the shard's date is a range the built page formats with rangeLabel(). Anything
// else here is the built sentence.
function sentence(o, lang, storeName, catLine, catName) {
  const when = o.store === 'bim' && o.valid ? (lang === 'ar' ? ` في كتالوج ${rangeLabel(o.valid, lang)}`
    : lang === 'tr' ? `, ${rangeLabel(o.valid, lang)} kataloğunda`
      : lang === 'ru' ? ` в каталоге ${rangeLabel(o.valid, lang)}`
        : lang === 'de' ? `, im Katalog ${rangeLabel(o.valid, lang)}`
          : lang === 'fr' ? `, dans le catalogue ${rangeLabel(o.valid, lang)}`
            : lang === 'es' ? `, en el catálogo ${rangeLabel(o.valid, lang)}`
              : lang === 'fa' ? `، در کاتالوگ ${rangeLabel(o.valid, lang)}`
                : lang === 'ur' ? `، ${rangeLabel(o.valid, lang)} کیٹلاگ میں`
                  : `, in the ${rangeLabel(o.valid, lang)} catalogue`) : '';
  // English before Arabic: a name missing in one language used to make a German page
  // open its description with an Arabic phrase. English is the honest second choice.
  const cat = (catLine && catLine[lang]) || (catName && catName[lang]) || (catLine && catLine.en) || (catName && catName.en) || (catLine && catLine.ar) || '';
  const brand = o.brand ? (lang === 'tr' ? `${o.brand} ` : lang === 'ar' ? `من ${o.brand} ` : lang === 'ru' ? `от ${o.brand} ` : lang === 'de' ? `von ${o.brand} ` : lang === 'fr' ? `de ${o.brand} ` : lang === 'es' ? `de ${o.brand} ` : lang === 'ur' ? `${o.brand} کی طرف سے ` : lang === 'fa' ? `از ${o.brand} ` : `by ${o.brand} `) : '';
  const unit = o.unit && !statesSize(o.unit, o.title) ? ` (${sizeLabel(lang, o.unit)})` : '';
  const price = money(o.price);
  const was = o.old_price ? (lang === 'ar' ? ` بدل ${money(o.old_price)}` : lang === 'tr' ? `, eski fiyat ${money(o.old_price)}` : lang === 'ru' ? ` вместо ${money(o.old_price)}` : lang === 'de' ? `, statt ${money(o.old_price)}` : lang === 'fr' ? `, au lieu de ${money(o.old_price)}` : lang === 'es' ? `, antes ${money(o.old_price)}` : lang === 'ur' ? `، پہلے ${money(o.old_price)}` : lang === 'fa' ? ` به‌جای ${money(o.old_price)}` : `, down from ${money(o.old_price)}`) : '';
  if (lang === 'ar') return `${cat}: ${o.title}${unit} ${brand}معروض في ${storeName} بسعر ${price}${was}${when}.`;
  if (lang === 'tr') return `${cat}: ${brand}${o.title}${unit}, ${storeName} marketlerinde ${price}${was}${when}.`;
  if (lang === 'ru') return `${cat}: ${brand}${o.title}${unit} в ${storeName} по цене ${price}${was}${when}.`;
  if (lang === 'de') return `${cat}: ${brand}${o.title}${unit} bei ${storeName} für ${price}${was}${when}.`;
  if (lang === 'fr') return `${cat} : ${brand}${o.title}${unit} chez ${storeName} à ${price}${was}${when}.`;
  if (lang === 'es') return `${cat}: ${brand}${o.title}${unit} en ${storeName} por ${price}${was}${when}.`;
  if (lang === 'fa') return `${cat}: ${brand}${o.title}${unit} در ${storeName} با ${price}${was}${when}.`;
  if (lang === 'ur') return `${cat}: ${brand}${o.title}${unit} ${storeName} پر ${price}${was}${when}۔`;
  return `${cat}: ${brand}${o.title}${unit} at ${storeName} for ${price}${was}${when}.`;
}

// An offer that is no longer in the catalogue is not a broken link: it is a product the
// chain stopped selling, and 411 of them left their chains between 22 and 23 Dec 2026
// when the week's catalogue turned over. A 404 on a URL that was indexed last week is
// what damages a domain; the store page answers the same question ("what does this chain
// have now") and keeps the visitor. The chain is the id's own prefix - every id is
// <store>-<number> - so the redirect needs no list to keep in step.
// Anything that does not name a known chain falls through to the site's own 404, which
// is what an id that never existed should get.
let ID_MAP = null;
let ID_MAP_AT = 0;
async function idRedirectMap(env, origin) {
  if (ID_MAP && Date.now() - ID_MAP_AT < 300000) return ID_MAP;
  try {
    const m = await jsonFrom(env, origin, '/data/id-redirects.json');
    if (m && typeof m === 'object') { ID_MAP = m; ID_MAP_AT = Date.now(); }
  } catch (e) { /* no map: the store page below is still the answer */ }
  return ID_MAP || {};
}

// The addresses the build has declared gone: an offer that ended more than the grace period
// ago. Written by the build into data/gone-offers.json, read here on a miss, cached for five
// minutes the way the id map is.
let GONE_MAP = null;
let GONE_MAP_AT = 0;
async function goneOffers(env, origin) {
  if (GONE_MAP && Date.now() - GONE_MAP_AT < 300000) return GONE_MAP;
  try {
    const m = await jsonFrom(env, origin, '/data/gone-offers.json');
    if (m && typeof m === 'object') { GONE_MAP = m; GONE_MAP_AT = Date.now(); }
  } catch (e) { /* no map: every miss takes the store bridge below, which is the old answer */ }
  return GONE_MAP || {};
}

async function goneToStore(env, origin, id, lang) {
  const prefix = String(id).split('-')[0];
  // Gone, not moved. An offer that ended more than the grace period ago was a real product
  // and is not coming back under this id: 410 says exactly that, where a 301 to the store
  // page says the product page still exists somewhere and is what a soft 404 is made of.
  // The body is the site's own 404 document - a search box and a way back - served with a
  // 410 status; nothing here writes a sentence of its own.
  const gone = await goneOffers(env, origin);
  if (gone[String(id)]) {
    let body = '';
    try {
      const r = await env.ASSETS.fetch(new Request(new URL('/en/404', origin).toString()));
      if (r.ok) body = await r.text();
    } catch (e) { /* a 410 with no body is still a 410 */ }
    return new Response(body, {
      status: 410,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=86400', 'x-proto-gone': '410' },
    });
  }
  // Republished under a new id: the visitor keeps the product they came for, in the
  // language they asked in. These pairs used to be five rules each in _redirects - the
  // plain path and four languages - which is how that file reached 6,435 rules and stopped
  // being applied at all. Answered here, only for an id the catalogue no longer holds.
  // Follow the map to where it ends, in this one response: a pair can point at an id that
  // moved again, and a 301 chain that ends at a store page is fine while a chain that ends
  // at a 404 - or loops - is worse than the store fallback it replaced. A cycle is not
  // followed at all: the store page is the answer then, which is what this path gave
  // before the map existed.
  const map = await idRedirectMap(env, origin);
  let moved = String(id);
  const seen = new Set([moved]);
  for (let hop = 0; hop < 4 && map[moved]; hop++) {
    const next = String(map[moved]);
    if (next === moved || seen.has(next)) { moved = null; break; }
    seen.add(next);
    moved = next;
  }
  if (moved && moved !== String(id)) {
    const to = lang === 'ar' ? '/offer/' + encodeURIComponent(moved) + '/' : '/' + lang + '/offer/' + encodeURIComponent(moved) + '/';
    return new Response(null, {
      status: 301,
      headers: { location: SITE + to, 'cache-control': 'public, max-age=3600', 'x-proto-moved': '1' },
    });
  }
  const ui = (await jsonFrom(env, origin, '/data/offer-ui.json')) || {};
  const stores = ui.stores || {};
  if (!prefix || !stores[prefix]) return null;
  return new Response(null, {
    status: 301,
    headers: {
      location: SITE + pathFor({ kind: 'store', store: prefix }, lang),
      'cache-control': 'public, max-age=3600',
      'x-proto-gone': prefix,
    },
  });
}

// The middleware's entry point. It answers two shapes:
//   /<lang>/offer/<id>/  the language URLs the sitemap lists and the middleware rewrites
//   /offer/<id>/         the plain path, which every card and every internal link uses
//                        and which has no built file any more. It serves the default
//                        language, exactly what the built document did before.
// Anything else returns null and the request falls through to the static site.
// A category page, rendered from the chunked index the build writes.
//
// One page shows 40 offers and one chunk holds 500, so a page view reads exactly one
// file of at most 75 KB - the same size a search shard is, and for the same reason: a
// 5,135-offer category is 719 KB in one file, which is the whole free-plan CPU budget.
// Page 12 of a category and page 13 read the same chunk once each; the chunk is cached
// per isolate for five minutes, so a run of pages costs one read, not one per page.
// 80, not 40: the built page 1 has always shown 80 offers, and the edge pages took 40,
// so page 2 started at offer 41 - forty rows appeared on two pages, and the catalogue
// was 672 pages deep for a site Google indexes slowly. 80 makes page 2 start where page
// 1 stops and halves the depth. A phone loads the first screen and the rest is lazy.
const CAT_PAGE = 80;
const CAT_CHUNK = 500;
let CATS_JSON = null;
let CATS_AT = 0;
async function catsCounts(env, origin) {
  if (CATS_AT && Date.now() - CATS_AT < 300000) return CATS_JSON;
  CATS_JSON = (await jsonFrom(env, origin, '/data/idx/cats.json')) || {};
  CATS_AT = Date.now();
  return CATS_JSON;
}
const CHUNK_CACHE = new Map();
async function catChunk(env, origin, slug, i) {
  const key = slug + '-' + i;
  const hit = CHUNK_CACHE.get(key);
  if (hit && Date.now() - hit.at < 300000) return hit.rows;
  const rows = await jsonFrom(env, origin, `/data/idx/cat-${slug}-${i}.json`);
  if (!Array.isArray(rows)) return null;
  CHUNK_CACHE.set(key, { rows, at: Date.now() });
  return rows;
}

// The same two readers for a store. The rows are written by the build in the order the
// store page sorts them, so a slice is the page: no sorting happens here, which is what
// keeps page 7 of a store showing the products it showed yesterday.
let STORES_JSON = null;
let STORES_AT = 0;
async function storesCounts(env, origin) {
  if (STORES_AT && Date.now() - STORES_AT < 300000) return STORES_JSON;
  STORES_JSON = (await jsonFrom(env, origin, '/data/idx/stores.json')) || {};
  STORES_AT = Date.now();
  return STORES_JSON;
}
async function storeChunk(env, origin, id, i) {
  const key = 'store-' + id + '-' + i;
  const hit = CHUNK_CACHE.get(key);
  if (hit && Date.now() - hit.at < 300000) return hit.rows;
  const rows = await jsonFrom(env, origin, `/data/idx/store-${id}-${i}.json`);
  if (!Array.isArray(rows)) return null;
  CHUNK_CACHE.set(key, { rows, at: Date.now() });
  return rows;
}

export async function protoCategory(request, env, slug, lang, pageNo, plain) {
  const started = Date.now();
  try {
    const origin = new URL(request.url).origin;
    await siteOrigin(env, origin);
    const counts = await catsCounts(env, origin);
    const total = Number(counts[slug] || 0);
    if (!total) return null;
    const pages = Math.max(1, Math.ceil(total / CAT_PAGE));
    // A page number past the end and page 0 are different addresses. A number that was
    // valid when it was linked and is not any more keeps its link: 301 to the last page,
    // so a page that existed yesterday does not become a dead end today. Page 0 is not an
    // address anyone linked to, so it falls through to the site's own 404. A path whose
    // page is not a number never reaches this function: the router matches digits only.
    const asked = pageNo == null || pageNo === '' ? 1 : Number(pageNo);
    if (!Number.isInteger(asked) || asked < 1) return null;
    const page = Math.min(asked, pages);
    if (asked > pages) {
      const u = new URL(request.url);
      u.pathname = u.pathname.replace(/\/(\d+)\/?$/, '/' + pages + '/');
      return Response.redirect(u.toString(), 301);
    }
    const start = (page - 1) * CAT_PAGE;
    const chunkNo = Math.floor(start / CAT_CHUNK);
    const offset = start % CAT_CHUNK;
    const first = await catChunk(env, origin, slug, chunkNo);
    if (!first) return null;
    let rows = first.slice(offset, offset + CAT_PAGE);
    if (rows.length < CAT_PAGE) {
      const next = await catChunk(env, origin, slug, chunkNo + 1);
      if (Array.isArray(next)) rows = rows.concat(next.slice(0, CAT_PAGE - rows.length));
    }

    const ui = (await jsonFrom(env, origin, '/data/offer-ui.json')) || { brand: {}, stores: {}, cats: {}, catLines: {} };
    await thumbsMap(env, origin);
    const shell = await shellFor(env, origin);
    const t = T[lang] || T.ar;
    const catName = (ui.cats && ui.cats[slug]) || { ar: slug, en: slug, tr: slug };
    const name = catName[lang] || catName.en || slug;
    const storeName = (id) => (ui.stores && ui.stores[id]) || id;
    const dir = DIR[lang] || 'ltr';
    const path = (p) => (lang === 'ar' ? (p === 1 ? '/category/' + slug + '/' : `/category/${slug}/page/${p}/`)
      : (p === 1 ? `/${lang}/category/${slug}/` : `/${lang}/category/${slug}/page/${p}/`));

    const langLinks = LANGS.map((l) => {
      const href = l === 'ar' ? '/category/' + slug + '/' : `/${l}/category/${slug}/`;
      const label = (shell && shell.switchNames && shell.switchNames[l]) || l.toUpperCase();
      return `<a href="${esc(href)}" data-lang-link="1" lang="${l}"${l === lang ? ' aria-current="true"' : ''}><span class="lg-f">${esc(label)}</span><span class="lg-s">${l.toUpperCase()}</span></a>`;
    }).join('');
    const head = shell && shell.heads && shell.heads[lang]
      ? shell.heads[lang].replace('__LANGS__', langLinks)
      : `<header class="site-head"><div class="wrap site-head__in"><a class="brand" href="${esc(pathFor({ kind: 'home' }, lang))}"><span class="brand__mark">\u20ba</span>${esc((ui.brand && ui.brand[lang]) || 'Akt\u00fcel Vitrin')}</a><div class="head-end"><div class="langs">${langLinks}</div></div></div></header>`;
    const cssHref = (shell && shell.css) || '/assets/vitrin.css';
    const buildId = (shell && shell.build) || '';
    // Canonical is this page, not page 1. A numbered page is noindex,follow now, and
    // Google ignores a canonical on a noindex page: the two signals contradict each
    // other, so a page that says "do not index me" must not also say "index page 1
    // instead". Category and brand pages pointed at page 1 while store and home pages
    // canonicalised to themselves - one rule for four families, measured 28 Dec.
    const canonical = SITE + path(page);
    // The Arabic page is the x-default: it is the one the root serves. Its address is the
    // plain path, and the plain page declares the same nine alternates as its siblings
    // instead of none, so the cluster is complete from the canonical side too.
    const catAlt = (l) => SITE + '/' + (l === 'ar' ? '' : l + '/') + 'category/' + slug + '/' + (page > 1 ? 'page/' + page + '/' : '');
    const alts = LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${catAlt(l)}">`).join('\n')
      + `\n<link rel="alternate" hreflang="x-default" href="${catAlt('ar')}">`;

    const cards = rows.map((o) => {
      // The chunk row carries its picture, so a category page needs no second lookup.
      // The manifest stays as the fallback for a chunk written before the field existed.
      const thumb = o.th || THUMBS_JSON[String(o.id)] || '';
      // A row whose picture the build never copied carries the catalogue's own image URL
      // and shows it, the way the built page 1 does. Measured on 26 Dec: 17,017 of 24,469
      // rows have no local copy, and page 2 of a store was rendering 40 cards with no
      // picture at all while page 1 of the same store had all 40. A row with neither a
      // local copy nor an image gets the neutral tile, never an empty box.
      const img = thumb ? '/assets/thumbs/' + thumb : (o.i || '/assets/ph.svg');
      const href = lang === 'ar' ? offerPath(o.id) : `/${lang}/offer/${encodeURIComponent(o.id)}/`;
      const was = o.w != null && Number(o.w) > Number(o.p) ? `<s>${esc(money(o.w))}</s>` : '';
      const off = o.d ? `<span class="pv-off">%${String(o.d).replace('.', ',')}</span>` : '';
      return `<li class="pv-card"><a href="${esc(href)}">${img ? `<img src="${esc(img)}" alt="${esc(o.t)}" loading="lazy" width="420" height="420" onerror="this.onerror=null;this.style.display='none'">` : ''}<b>${esc(o.t)}</b><span class="pv-price">${esc(money(o.p))} ${was} ${off}</span><span class="pv-store">${esc(storeName(o.s))}</span></a></li>`;
    }).join('');

    const nav = [];
    if (page > 1) nav.push(`<a rel="prev" href="${esc(path(page - 1))}">\u2039</a>`);
    for (let i = 1; i <= pages; i += 1) {
      if (i === 1 || i === pages || Math.abs(i - page) <= 2) nav.push(i === page ? `<b aria-current="page">${i}</b>` : `<a href="${esc(path(i))}">${i}</a>`);
      else if (Math.abs(i - page) === 3) nav.push('<span>\u2026</span>');
    }
    if (page < pages) nav.push(`<a rel="next" href="${esc(path(page + 1))}">\u203a</a>`);

    const ld = JSON.stringify({
      '@context': 'https://schema.org', '@type': 'CollectionPage',
      name, inLanguage: lang, url: canonical,
      mainEntity: { '@type': 'ItemList', numberOfItems: total, itemListElement: rows.slice(0, 10).map((o, i) => ({ '@type': 'ListItem', position: start + i + 1, name: o.t, url: SITE + (lang === 'ar' ? offerPath(o.id) : `/${lang}/offer/${encodeURIComponent(o.id)}/`) })) },
    });

    const html = `<!doctype html>
<html lang="${HTML_LANG[lang] || lang}" dir="${dir}" data-lang="${lang}" data-build="${esc(buildId)}" data-design="v2" data-cat="${esc(slug)}" data-page="${page}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(name)} \u2014 ${esc((ui.brand && ui.brand[lang]) || 'Akt\u00fcel Vitrin')}</title>
<meta name="description" content="${esc(name)} \u00b7 ${total} ${esc(t.offers)}">
<meta name="robots" content="${page > 1 ? 'noindex,follow' : 'index,follow'}">
<link rel="canonical" href="${esc(canonical)}">
${alts}
<link rel="stylesheet" href="${esc(cssHref)}">
<script type="application/ld+json">${ld}</script>
</head>
<body data-lang="${lang}">
${head}
<main class="wrap shell" id="main">
  <div class="page-head"><div>
    <div class="kicker">${esc(name)}</div>
    <h1 class="h1">${esc(name)}</h1>
    <div class="meta"><span><b class="num">${total}</b> ${esc(t.offers)}</span></div>
  </div></div>
  <ul class="pv-grid">${cards}</ul>
  <nav class="pv-pages">${nav.join('')}</nav>
</main>
<script src="/assets/langpick.js?v=${esc(buildId)}" defer></script>
${shell && shell.foots && shell.foots[lang] ? shell.foots[lang] : ''}
</body>
</html>`;
    return new Response(html, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=300',
        'x-proto-ms': String(Date.now() - started),
        'x-frame-options': 'DENY',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch (e) {
    return null;
  }
}

export async function protoList(request, env, lang, pageNo, plain) {
  const started = Date.now();
  try {
    const origin = new URL(request.url).origin;
    await siteOrigin(env, origin);
    const counts = await listCount(env, origin);
    const total = Number(counts.total || 0);
    if (!total) return null;
    const pages = Math.max(1, Math.ceil(total / CAT_PAGE));
    // A page number past the end and page 0 are different addresses. A number that was
    // valid when it was linked and is not any more keeps its link: 301 to the last page,
    // so a page that existed yesterday does not become a dead end today. Page 0 is not an
    // address anyone linked to, so it falls through to the site's own 404. A path whose
    // page is not a number never reaches this function: the router matches digits only.
    const asked = pageNo == null || pageNo === '' ? 1 : Number(pageNo);
    if (!Number.isInteger(asked) || asked < 1) return null;
    const page = Math.min(asked, pages);
    if (asked > pages) {
      const u = new URL(request.url);
      u.pathname = u.pathname.replace(/\/(\d+)\/?$/, '/' + pages + '/');
      return Response.redirect(u.toString(), 301);
    }
    const start = (page - 1) * CAT_PAGE;
    const chunkNo = Math.floor(start / CAT_CHUNK);
    const offset = start % CAT_CHUNK;
    const first = await listChunk(env, origin, chunkNo);
    if (!first) return null;
    let rows = first.slice(offset, offset + CAT_PAGE);
    if (rows.length < CAT_PAGE) {
      const next = await listChunk(env, origin, chunkNo + 1);
      if (Array.isArray(next)) rows = rows.concat(next.slice(0, CAT_PAGE - rows.length));
    }

    const ui = (await jsonFrom(env, origin, '/data/offer-ui.json')) || { brand: {}, stores: {}, cats: {}, catLines: {} };
    // The store's display name, the way protoStore builds it. Without this line the
    // first card threw a ReferenceError, protoList caught it and returned null, and every
    // /page/N/ on the site answered 404 - including the home page's own next-page link.
    const storeName = (id) => (ui.stores && ui.stores[id]) || id;
    await thumbsMap(env, origin);
    const shell = await shellFor(env, origin);
    const t = T[lang] || T.ar;
    const name = ALL_T[lang] || ALL_T.ar;
    const dir = DIR[lang] || 'ltr';
    const path = (p) => (lang === 'ar' ? (p === 1 ? '/' : `/page/${p}/`)
      : (p === 1 ? `/${lang}/` : `/${lang}/page/${p}/`));

    const langLinks = LANGS.map((l) => {
      const href = l === 'ar' ? '/' : `/${l}/`;
      const label = (shell && shell.switchNames && shell.switchNames[l]) || l.toUpperCase();
      return `<a href="${esc(href)}" data-lang-link="1" lang="${l}"${l === lang ? ' aria-current="true"' : ''}><span class="lg-f">${esc(label)}</span><span class="lg-s">${l.toUpperCase()}</span></a>`;
    }).join('');
    const head = shell && shell.heads && shell.heads[lang]
      ? shell.heads[lang].replace('__LANGS__', langLinks)
      : `<header class="site-head"><div class="wrap site-head__in"><a class="brand" href="${esc(pathFor({ kind: 'home' }, lang))}"><span class="brand__mark">\u20ba</span>${esc((ui.brand && ui.brand[lang]) || 'Akt\u00fcel Vitrin')}</a><div class="head-end"><div class="langs">${langLinks}</div></div></div></header>`;
    const cssHref = (shell && shell.css) || '/assets/vitrin.css';
    const buildId = (shell && shell.build) || '';
    // path(page) is already the language-free address when lang is ar, so a page-2 URL
    // canonicalises to itself rather than to page 1.
    const canonical = SITE + path(page);
    const listAlt = (l) => SITE + '/' + (l === 'ar' ? '' : l + '/') + (page > 1 ? 'page/' + page + '/' : '');
    const alts = LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${listAlt(l)}">`).join('\n')
      + `\n<link rel="alternate" hreflang="x-default" href="${listAlt('ar')}">`;

    const cards = rows.map((o) => {
      // The chunk row carries its picture, so a store page needs no second lookup.
      // The manifest stays as the fallback for a chunk written before the field existed.
      const thumb = o.th || THUMBS_JSON[String(o.id)] || '';
      // A row whose picture the build never copied carries the catalogue's own image URL
      // and shows it, the way the built page 1 does. Measured on 26 Dec: 17,017 of 24,469
      // rows have no local copy, and page 2 of a store was rendering 40 cards with no
      // picture at all while page 1 of the same store had all 40. A row with neither a
      // local copy nor an image gets the neutral tile, never an empty box.
      const img = thumb ? '/assets/thumbs/' + thumb : (o.i || '/assets/ph.svg');
      const href = lang === 'ar' ? offerPath(o.id) : `/${lang}/offer/${encodeURIComponent(o.id)}/`;
      const was = o.w != null && Number(o.w) > Number(o.p) ? `<s>${esc(money(o.w))}</s>` : '';
      const off = o.d ? `<span class="pv-off">%${String(o.d).replace('.', ',')}</span>` : '';
      return `<li class="pv-card"><a href="${esc(href)}">${img ? `<img src="${esc(img)}" alt="${esc(o.t)}" loading="lazy" width="420" height="420" onerror="this.onerror=null;this.style.display='none'">` : ''}<b>${esc(o.t)}</b><span class="pv-price">${esc(money(o.p))} ${was} ${off}</span><span class="pv-store">${esc(storeName(o.s))}</span></a></li>`;
    }).join('');

    const nav = [];
    if (page > 1) nav.push(`<a rel="prev" href="${esc(path(page - 1))}">\u2039</a>`);
    for (let i = 1; i <= pages; i += 1) {
      if (i === 1 || i === pages || Math.abs(i - page) <= 2) nav.push(i === page ? `<b aria-current="page">${i}</b>` : `<a href="${esc(path(i))}">${i}</a>`);
      else if (Math.abs(i - page) === 3) nav.push('<span>\u2026</span>');
    }
    if (page < pages) nav.push(`<a rel="next" href="${esc(path(page + 1))}">\u203a</a>`);

    const ld = JSON.stringify({
      '@context': 'https://schema.org', '@type': 'CollectionPage',
      name, inLanguage: lang, url: canonical,
      mainEntity: { '@type': 'ItemList', numberOfItems: total, itemListElement: rows.slice(0, 10).map((o, i) => ({ '@type': 'ListItem', position: start + i + 1, name: o.t, url: SITE + (lang === 'ar' ? offerPath(o.id) : `/${lang}/offer/${encodeURIComponent(o.id)}/`) })) },
    });

    const html = `<!doctype html>
<html lang="${HTML_LANG[lang] || lang}" dir="${dir}" data-lang="${lang}" data-build="${esc(buildId)}" data-list="1" data-page="${page}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(name)} \u2014 ${esc((ui.brand && ui.brand[lang]) || 'Akt\u00fcel Vitrin')}</title>
<meta name="description" content="${esc(name)} \u00b7 ${total} ${esc(t.offers)}">
<meta name="robots" content="${page > 1 ? 'noindex,follow' : 'index,follow'}">
<link rel="canonical" href="${esc(canonical)}">
${alts}
<link rel="stylesheet" href="${esc(cssHref)}">
<script type="application/ld+json">${ld}</script>
</head>
<body data-lang="${lang}">
${head}
<main class="wrap shell" id="main">
  <div class="page-head"><div>
    <div class="kicker">${esc(name)}</div>
    <h1 class="h1">${esc(name)}</h1>
    <div class="meta"><span><b class="num">${total}</b> ${esc(t.offers)}</span></div>
  </div></div>
  <ul class="pv-grid">${cards}</ul>
  <nav class="pv-pages">${nav.join('')}</nav>
</main>
<script src="/assets/langpick.js?v=${esc(buildId)}" defer></script>
${shell && shell.foots && shell.foots[lang] ? shell.foots[lang] : ''}
</body>
</html>`;
    return new Response(html, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=300',
        'x-proto-ms': String(Date.now() - started),
        'x-frame-options': 'DENY',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch (e) {
    return null;
  }
}

// The global list, sliced the same way: one index written by the build in its own sort
// order, and /page/N/ is rows (N-1)*40 .. N*40 of it.
let LIST_JSON = null;
let LIST_AT = 0;
async function listCount(env, origin) {
  if (LIST_AT && Date.now() - LIST_AT < 300000) return LIST_JSON;
  LIST_JSON = (await jsonFrom(env, origin, '/data/idx/list.json')) || {};
  LIST_AT = Date.now();
  return LIST_JSON;
}
async function listChunk(env, origin, i) {
  const key = 'all-' + i;
  const hit = CHUNK_CACHE.get(key);
  if (hit && Date.now() - hit.at < 300000) return hit.rows;
  const rows = await jsonFrom(env, origin, `/data/idx/all-${i}.json`);
  if (!Array.isArray(rows)) return null;
  CHUNK_CACHE.set(key, { rows, at: Date.now() });
  return rows;
}
// The heading the built page carried, in the page's own language.
const ALL_T = {
  ar: '\u0643\u0644 \u0627\u0644\u0639\u0631\u0648\u0636', en: 'All offers', tr: 'T\u00fcm f\u0131rsatlar', ru: '\u0412\u0441\u0435 \u0430\u043a\u0446\u0438\u0438',
  fa: '\u0647\u0645\u0647 \u067e\u06cc\u0634\u0646\u0647\u0627\u062f\u0647\u0627', de: 'Alle Angebote', fr: 'Toutes les offres',
  es: 'Todas las ofertas', ur: '\u062a\u0645\u0627\u0645 \u0622\u0641\u0631\u0632',
};

export async function protoStore(request, env, storeId, lang, pageNo, plain) {
  const started = Date.now();
  try {
    const origin = new URL(request.url).origin;
    await siteOrigin(env, origin);
    const counts = await storesCounts(env, origin);
    const total = Number(counts[storeId] || 0);
    if (!total) return null;
    const pages = Math.max(1, Math.ceil(total / CAT_PAGE));
    // A page number past the end and page 0 are different addresses. A number that was
    // valid when it was linked and is not any more keeps its link: 301 to the last page,
    // so a page that existed yesterday does not become a dead end today. Page 0 is not an
    // address anyone linked to, so it falls through to the site's own 404. A path whose
    // page is not a number never reaches this function: the router matches digits only.
    const asked = pageNo == null || pageNo === '' ? 1 : Number(pageNo);
    if (!Number.isInteger(asked) || asked < 1) return null;
    const page = Math.min(asked, pages);
    if (asked > pages) {
      const u = new URL(request.url);
      u.pathname = u.pathname.replace(/\/(\d+)\/?$/, '/' + pages + '/');
      return Response.redirect(u.toString(), 301);
    }
    const start = (page - 1) * CAT_PAGE;
    const chunkNo = Math.floor(start / CAT_CHUNK);
    const offset = start % CAT_CHUNK;
    const first = await storeChunk(env, origin, storeId, chunkNo);
    if (!first) return null;
    let rows = first.slice(offset, offset + CAT_PAGE);
    if (rows.length < CAT_PAGE) {
      const next = await storeChunk(env, origin, storeId, chunkNo + 1);
      if (Array.isArray(next)) rows = rows.concat(next.slice(0, CAT_PAGE - rows.length));
    }

    const ui = (await jsonFrom(env, origin, '/data/offer-ui.json')) || { brand: {}, stores: {}, cats: {}, catLines: {} };
    await thumbsMap(env, origin);
    const shell = await shellFor(env, origin);
    const t = T[lang] || T.ar;
    const storeName = (id) => (ui.stores && ui.stores[id]) || id;
    const name = storeName(storeId);
    const dir = DIR[lang] || 'ltr';
    const path = (p) => (lang === 'ar' ? (p === 1 ? '/store/' + storeId + '/' : `/store/${storeId}/page/${p}/`)
      : (p === 1 ? `/${lang}/store/${storeId}/` : `/${lang}/store/${storeId}/page/${p}/`));

    const langLinks = LANGS.map((l) => {
      const href = l === 'ar' ? '/store/' + storeId + '/' : `/${l}/store/${storeId}/`;
      const label = (shell && shell.switchNames && shell.switchNames[l]) || l.toUpperCase();
      return `<a href="${esc(href)}" data-lang-link="1" lang="${l}"${l === lang ? ' aria-current="true"' : ''}><span class="lg-f">${esc(label)}</span><span class="lg-s">${l.toUpperCase()}</span></a>`;
    }).join('');
    const head = shell && shell.heads && shell.heads[lang]
      ? shell.heads[lang].replace('__LANGS__', langLinks)
      : `<header class="site-head"><div class="wrap site-head__in"><a class="brand" href="${esc(pathFor({ kind: 'home' }, lang))}"><span class="brand__mark">\u20ba</span>${esc((ui.brand && ui.brand[lang]) || 'Akt\u00fcel Vitrin')}</a><div class="head-end"><div class="langs">${langLinks}</div></div></div></header>`;
    const cssHref = (shell && shell.css) || '/assets/vitrin.css';
    const buildId = (shell && shell.build) || '';
    // path(page) is already the language-free address when lang is ar, so a page-2 URL
    // canonicalises to itself rather than to page 1.
    const canonical = SITE + path(page);
    const storeAlt = (l) => SITE + '/' + (l === 'ar' ? '' : l + '/') + 'store/' + storeId + '/' + (page > 1 ? 'page/' + page + '/' : '');
    const alts = LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${storeAlt(l)}">`).join('\n')
      + `\n<link rel="alternate" hreflang="x-default" href="${storeAlt('ar')}">`;

    const cards = rows.map((o) => {
      // The chunk row carries its picture, so a store page needs no second lookup.
      // The manifest stays as the fallback for a chunk written before the field existed.
      const thumb = o.th || THUMBS_JSON[String(o.id)] || '';
      // A row whose picture the build never copied carries the catalogue's own image URL
      // and shows it, the way the built page 1 does. Measured on 26 Dec: 17,017 of 24,469
      // rows have no local copy, and page 2 of a store was rendering 40 cards with no
      // picture at all while page 1 of the same store had all 40. A row with neither a
      // local copy nor an image gets the neutral tile, never an empty box.
      const img = thumb ? '/assets/thumbs/' + thumb : (o.i || '/assets/ph.svg');
      const href = lang === 'ar' ? offerPath(o.id) : `/${lang}/offer/${encodeURIComponent(o.id)}/`;
      const was = o.w != null && Number(o.w) > Number(o.p) ? `<s>${esc(money(o.w))}</s>` : '';
      const off = o.d ? `<span class="pv-off">%${String(o.d).replace('.', ',')}</span>` : '';
      return `<li class="pv-card"><a href="${esc(href)}">${img ? `<img src="${esc(img)}" alt="${esc(o.t)}" loading="lazy" width="420" height="420" onerror="this.onerror=null;this.style.display='none'">` : ''}<b>${esc(o.t)}</b><span class="pv-price">${esc(money(o.p))} ${was} ${off}</span><span class="pv-store">${esc(storeName(o.s))}</span></a></li>`;
    }).join('');

    const nav = [];
    if (page > 1) nav.push(`<a rel="prev" href="${esc(path(page - 1))}">\u2039</a>`);
    for (let i = 1; i <= pages; i += 1) {
      if (i === 1 || i === pages || Math.abs(i - page) <= 2) nav.push(i === page ? `<b aria-current="page">${i}</b>` : `<a href="${esc(path(i))}">${i}</a>`);
      else if (Math.abs(i - page) === 3) nav.push('<span>\u2026</span>');
    }
    if (page < pages) nav.push(`<a rel="next" href="${esc(path(page + 1))}">\u203a</a>`);

    const ld = JSON.stringify({
      '@context': 'https://schema.org', '@type': 'CollectionPage',
      name, inLanguage: lang, url: canonical,
      mainEntity: { '@type': 'ItemList', numberOfItems: total, itemListElement: rows.slice(0, 10).map((o, i) => ({ '@type': 'ListItem', position: start + i + 1, name: o.t, url: SITE + (lang === 'ar' ? offerPath(o.id) : `/${lang}/offer/${encodeURIComponent(o.id)}/`) })) },
    });

    const html = `<!doctype html>
<html lang="${HTML_LANG[lang] || lang}" dir="${dir}" data-lang="${lang}" data-build="${esc(buildId)}" data-store="${esc(storeId)}" data-page="${page}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(name)} \u2014 ${esc((ui.brand && ui.brand[lang]) || 'Akt\u00fcel Vitrin')}</title>
<meta name="description" content="${esc(name)} \u00b7 ${total} ${esc(t.offers)}">
<meta name="robots" content="${page > 1 ? 'noindex,follow' : 'index,follow'}">
<link rel="canonical" href="${esc(canonical)}">
${alts}
<link rel="stylesheet" href="${esc(cssHref)}">
<script type="application/ld+json">${ld}</script>
</head>
<body data-lang="${lang}">
${head}
<main class="wrap shell" id="main">
  <div class="page-head"><div>
    <div class="kicker">${esc(name)}</div>
    <h1 class="h1">${esc(name)}</h1>
    <div class="meta"><span><b class="num">${total}</b> ${esc(t.offers)}</span></div>
  </div></div>
  <ul class="pv-grid">${cards}</ul>
  <nav class="pv-pages">${nav.join('')}</nav>
</main>
<script src="/assets/langpick.js?v=${esc(buildId)}" defer></script>
${shell && shell.foots && shell.foots[lang] ? shell.foots[lang] : ''}
</body>
</html>`;
    return new Response(html, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=300',
        'x-proto-ms': String(Date.now() - started),
        'x-frame-options': 'DENY',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch (e) {
    return null;
  }
}

// ar, en, tr and ru get a brand page built for every brand, and de, fa, fr, es and ur got
// none: /tr/brand/pinar/ was a page and /de/brand/pinar/ was a 404, so a German reader
// could not browse a brand at all. Building them is 8,330 more files on a site that
// already writes 7,847 of the 20,000 Pages keeps, and five more passes of render time.
// A brand page is a list of one brand's offers - the same page a category is - so it is
// rendered here from an index the build writes, the way a category page is.
let BRANDS_JSON = null;
let BRANDS_AT = 0;
async function brandCounts(env, origin) {
  if (BRANDS_AT && Date.now() - BRANDS_AT < 300000) return BRANDS_JSON;
  BRANDS_JSON = (await jsonFrom(env, origin, '/data/idx/brands.json')) || {};
  BRANDS_AT = Date.now();
  return BRANDS_JSON;
}
// Where the brand's rows start in the shared brand list: one list of every offer grouped
// by brand, cut into 500-row files, so 1,666 brands cost the files one catalogue list
// costs instead of 1,668 of their own.
let BRAND_AT_JSON = null;
async function brandAt(env, origin) {
  if (!BRAND_AT_JSON) BRAND_AT_JSON = (await jsonFrom(env, origin, '/data/idx/brand-at.json')) || {};
  return BRAND_AT_JSON;
}
async function brandChunk(env, origin, i) {
  const key = 'brandrows-' + i;
  const hit = CHUNK_CACHE.get(key);
  if (hit && Date.now() - hit.at < 300000) return hit.rows;
  const rows = await jsonFrom(env, origin, `/data/idx/brandrows-${i}.json`);
  if (!Array.isArray(rows)) return null;
  CHUNK_CACHE.set(key, { rows, at: Date.now() });
  return rows;
}
let BRAND_NAMES = null;
async function brandName(env, origin, slug) {
  if (!BRAND_NAMES) BRAND_NAMES = (await jsonFrom(env, origin, '/data/idx/brand-names.json')) || {};
  return BRAND_NAMES[slug] || slug;
}

export async function protoBrand(request, env, slug, lang, pageNo, plain) {
  const started = Date.now();
  try {
    const origin = new URL(request.url).origin;
    await siteOrigin(env, origin);
    const counts = await brandCounts(env, origin);
    const total = Number(counts[slug] || 0);
    if (!total) return null;
    const pages = Math.max(1, Math.ceil(total / CAT_PAGE));
    const asked = pageNo == null || pageNo === '' ? 1 : Number(pageNo);
    if (!Number.isInteger(asked) || asked < 1) return null;
    const page = Math.min(asked, pages);
    if (asked > pages) {
      const u = new URL(request.url);
      u.pathname = u.pathname.replace(/\/(\d+)\/?$/, '/' + pages + '/');
      return Response.redirect(u.toString(), 301);
    }
    const start = Number((await brandAt(env, origin))[slug] || 0) + (page - 1) * CAT_PAGE;
    const chunkNo = Math.floor(start / CAT_CHUNK);
    const offset = start % CAT_CHUNK;
    const first = await brandChunk(env, origin, chunkNo);
    if (!first) return null;
    let rows = first.slice(offset, offset + CAT_PAGE);
    if (rows.length < CAT_PAGE) {
      const next = await brandChunk(env, origin, chunkNo + 1);
      if (Array.isArray(next)) rows = rows.concat(next.slice(0, CAT_PAGE - rows.length));
    }

    const ui = (await jsonFrom(env, origin, '/data/offer-ui.json')) || { brand: {}, stores: {}, cats: {}, catLines: {} };
    await thumbsMap(env, origin);
    const shell = await shellFor(env, origin);
    const t = T[lang] || T.ar;
    const name = await brandName(env, origin, slug);
    const storeName = (id) => (ui.stores && ui.stores[id]) || id;
    const dir = DIR[lang] || 'ltr';
    const path = (p) => (lang === 'ar' ? (p === 1 ? '/brand/' + slug + '/' : `/brand/${slug}/page/${p}/`)
      : (p === 1 ? `/${lang}/brand/${slug}/` : `/${lang}/brand/${slug}/page/${p}/`));

    const langLinks = LANGS.map((l) => {
      const href = l === 'ar' ? '/brand/' + slug + '/' : `/${l}/brand/${slug}/`;
      const label = (shell && shell.switchNames && shell.switchNames[l]) || l.toUpperCase();
      return `<a href="${esc(href)}" data-lang-link="1" lang="${l}"${l === lang ? ' aria-current="true"' : ''}><span class="lg-f">${esc(label)}</span><span class="lg-s">${l.toUpperCase()}</span></a>`;
    }).join('');
    const head = shell && shell.heads && shell.heads[lang]
      ? shell.heads[lang].replace('__LANGS__', langLinks)
      : `<header class="site-head"><div class="wrap site-head__in"><a class="brand" href="${esc(pathFor({ kind: 'home' }, lang))}"><span class="brand__mark">\u20ba</span>${esc((ui.brand && ui.brand[lang]) || 'Akt\u00fcel Vitrin')}</a><div class="head-end"><div class="langs">${langLinks}</div></div></div></header>`;
    const cssHref = (shell && shell.css) || '/assets/vitrin.css';
    const buildId = (shell && shell.build) || '';
    const canonical = SITE + path(page);
    const brAlt = (l) => SITE + '/' + (l === 'ar' ? '' : l + '/') + 'brand/' + slug + '/' + (page > 1 ? 'page/' + page + '/' : '');
    const alts = LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${brAlt(l)}">`).join('\n')
      + `\n<link rel="alternate" hreflang="x-default" href="${brAlt('ar')}">`;

    const cards = rows.map((o) => {
      const thumb = o.th || THUMBS_JSON[String(o.id)] || '';
      const img = thumb ? '/assets/thumbs/' + thumb : (o.i || '/assets/ph.svg');
      const href = lang === 'ar' ? offerPath(o.id) : `/${lang}/offer/${encodeURIComponent(o.id)}/`;
      const was = o.w != null && Number(o.w) > Number(o.p) ? `<s>${esc(money(o.w))}</s>` : '';
      const off = o.d ? `<span class="pv-off">%${String(o.d).replace('.', ',')}</span>` : '';
      return `<li class="pv-card"><a href="${esc(href)}">${img ? `<img src="${esc(img)}" alt="${esc(o.t)}" loading="lazy" width="420" height="420" onerror="this.onerror=null;this.style.display='none'">` : ''}<b>${esc(o.t)}</b><span class="pv-price">${esc(money(o.p))} ${was} ${off}</span><span class="pv-store">${esc(storeName(o.s))}</span></a></li>`;
    }).join('');

    const nav = [];
    if (page > 1) nav.push(`<a rel="prev" href="${esc(path(page - 1))}">\u2039</a>`);
    for (let i = 1; i <= pages; i += 1) {
      if (i === 1 || i === pages || Math.abs(i - page) <= 2) nav.push(i === page ? `<b aria-current="page">${i}</b>` : `<a href="${esc(path(i))}">${i}</a>`);
      else if (Math.abs(i - page) === 3) nav.push('<span>\u2026</span>');
    }
    if (page < pages) nav.push(`<a rel="next" href="${esc(path(page + 1))}">\u203a</a>`);

    const ld = JSON.stringify({
      '@context': 'https://schema.org', '@type': 'CollectionPage',
      name, inLanguage: lang, url: canonical,
      mainEntity: { '@type': 'ItemList', numberOfItems: total, itemListElement: rows.slice(0, 10).map((o, i) => ({ '@type': 'ListItem', position: start + i + 1, name: o.t, url: SITE + (lang === 'ar' ? offerPath(o.id) : `/${lang}/offer/${encodeURIComponent(o.id)}/`) })) },
    });

    const html = `<!doctype html>
<html lang="${HTML_LANG[lang] || lang}" dir="${dir}" data-lang="${lang}" data-build="${esc(buildId)}" data-brand="${esc(slug)}" data-page="${page}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(name)} \u2014 ${esc((ui.brand && ui.brand[lang]) || 'Akt\u00fcel Vitrin')}</title>
<meta name="description" content="${esc(name)} \u00b7 ${total} ${esc(t.offers)}">
<meta name="robots" content="${page > 1 ? 'noindex,follow' : 'index,follow'}">
<link rel="canonical" href="${esc(canonical)}">
${alts}
<link rel="stylesheet" href="${esc(cssHref)}">
<script type="application/ld+json">${ld}</script>
</head>
<body data-lang="${lang}">
${head}
<main class="wrap shell" id="main">
  <div class="page-head"><div>
    <div class="kicker">${esc(name)}</div>
    <h1 class="h1">${esc(name)}</h1>
    <div class="meta"><span><b class="num">${total}</b> ${esc(t.offers)}</span></div>
  </div></div>
  <ul class="pv-grid">${cards}</ul>
  <nav class="pv-pages">${nav.join('')}</nav>
</main>
<script src="/assets/langpick.js?v=${esc(buildId)}" defer></script>
${shell && shell.foots && shell.foots[lang] ? shell.foots[lang] : ''}
</body>
</html>`;
    return new Response(html, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=300',
        'x-proto-ms': String(Date.now() - started),
        'x-frame-options': 'DENY',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch (e) {
    return null;
  }
}

export async function handleProto(context) {
  const url = new URL(context.request.url);
  // Every language the page carries, not the four it was first built for: the labels,
  // the price-history table, the month names, the direction and the hreflang set in this
  // file already cover all nine, so this regex was the only thing keeping de, fr, es, fa
  // and ur at a 404.
  const m = url.pathname.match(new RegExp('^/(' + LANGS.join('|') + ')/offer/([^/]+)/?$'));
  if (m) return protoOffer(context.request, context.env, decodeURIComponent(m[2]), m[1], false);
  const plain = url.pathname.match(/^\/offer\/([^/]+)\/?$/);
  if (plain) return protoOffer(context.request, context.env, decodeURIComponent(plain[1]), 'ar', true);
  // A category page, with or without a language prefix and with or without /page/N/.
  const catL = url.pathname.match(/^\/(ar|en|tr|ru|fa|de|fr|es|ur)\/category\/([a-z0-9-]+)(?:\/page\/(\d+))?\/?$/);
  if (catL) return protoCategory(context.request, context.env, catL[2], catL[1], catL[3] || 1, false);
  const catP = url.pathname.match(/^\/category\/([a-z0-9-]+)(?:\/page\/(\d+))?\/?$/);
  // A brand page for the five top-only languages, rendered from the build's brand index.
  // ar, en, tr and ru have a built page per brand and keep it: the static file is richer
  // (it lists the brands beside it), so only the languages without one come here.
  const brL = url.pathname.match(/^\/(fa|de|fr|es|ur)\/brand\/([a-z0-9-]+)(?:\/page\/(\d+))?\/?$/);
  if (brL) return protoBrand(context.request, context.env, brL[2], brL[1], brL[3] || 1, false);
  if (catP) return protoCategory(context.request, context.env, catP[1], 'ar', catP[2] || 1, true);
  // A store's paginated page. Page 1 is still a built file; only 2..N come from here,
  // and they are drawn from the same ordered index the build wrote for that store.
  const stL = url.pathname.match(/^\/(ar|en|tr|ru|fa|de|fr|es|ur)\/store\/([a-z0-9-]+)\/page\/(\d+)\/?$/);
  if (stL) return protoStore(context.request, context.env, stL[2], stL[1], stL[3], false);
  const stP = url.pathname.match(/^\/store\/([a-z0-9-]+)\/page\/(\d+)\/?$/);
  if (stP) return protoStore(context.request, context.env, stP[1], 'ar', stP[2], true);
  // The global list's pagination, the same slice of one index.
  const pgL = url.pathname.match(/^\/(ar|en|tr|ru|fa|de|fr|es|ur)\/page\/(\d+)\/?$/);
  if (pgL) return protoList(context.request, context.env, pgL[1], pgL[2], false);
  const pgP = url.pathname.match(/^\/page\/(\d+)\/?$/);
  if (pgP) return protoList(context.request, context.env, 'ar', pgP[1], true);
  return null;
}

export async function protoOffer(request, env, id, lang, plain) {
  const started = Date.now();
  try {
    const origin = new URL(request.url).origin;
    await siteOrigin(env, origin);
    const index = await jsonFrom(env, origin, '/data/shards/index.json');
    if (!index) return null;
    const shardNo = index[String(id)];
    if (shardNo == null) return await goneToStore(env, origin, id, lang);
    const shard = await jsonFrom(env, origin, `/data/shards/shard-${shardNo}.json`);
    if (!Array.isArray(shard)) return null;
    const o = shard.find((x) => String(x.id) === String(id));
    // The comparison this offer belongs to, if any chain sells the same thing.
    const cmp = (await compareIndexOf(env, origin))[String(id)] || null;
    if (!o) return await goneToStore(env, origin, id, lang);
    // The prose the build wrote for this offer (pipeline/offertext.mjs), one entry per
    // sentence, in this page's language. The build writes one file per language and
    // shard, and only for the languages that have a pack: a language without one has no
    // file, so this reads null and the page keeps its short sentence instead of showing
    // prose in another language. Absent file, absent key or a failed read means no
    // section at all - the page is complete without it.
    const offerParas = TEXT_LANGS.includes(lang)
      ? (((await jsonFrom(env, origin, `/data/offertext-${lang}-${shardNo}.json`)) || {})[String(id)] || [])
      : [];
    const ui = (await jsonFrom(env, origin, '/data/offer-ui.json')) || { brand: {}, stores: {}, cats: {}, catLines: {} };
    await thumbsMap(env, origin);

    const t = T[lang] || T.ar;
    const storeName = (ui.stores && ui.stores[o.store]) || o.store;
    const catName = (ui.cats && ui.cats[o.category]) || null;
    const catLine = (ui.catLines && ui.catLines[o.category]) || null;
    const brandName = (ui.brand && ui.brand[lang]) || 'Oferta';

    // The strip is "more of the same kind of thing", not "more from the same aisle":
    // the type the build writes on each row and not the category. On 24 Dec a Saka Su
    // water page recommended six Nescafe coffees because coffee and water are both
    // "drinks". No type, or no sibling in this shard, means no strip at all: an empty
    // block is honest and six coffees are not.
    // Two blocks, and neither is a price comparison. /data/rel/shard-N.json is written by
    // scripts/relblocks.mjs from the whole catalogue: "related" is other offers of the same
    // kind (the row's product type plus a second shared word), "similar" is the matcher's
    // same-product groups, which carry no price at all. The shard-local strip below is the
    // fallback for a deployment that has no rel file yet.
    const relFile = await jsonFrom(env, origin, `/data/rel/shard-${shardNo}.json`);
    const relOf = (kind) => (relFile && relFile[kind] && relFile[kind][String(id)]) || null;
    const relSimilar = relOf('similar');
    const relRelated = relOf('related');
    const related = relRelated ? [] : (o.t
      ? shard
        .filter((x) => String(x.id) !== String(id) && x.t === o.t && Number(x.price) > 0)
        .sort((a, b) => ((b.image ? 1 : 0) - (a.image ? 1 : 0))
          || (Math.abs(Number(a.price) - Number(o.price)) - Math.abs(Number(b.price) - Number(o.price))))
        .slice(0, 6)
      : []);

    // The page is a shell plus an offer: without the shell it is a bare document with
    // no brand, no way to another store and no language switch, which is what shipped
    // on 23 Dec and what the UI audit scored down. The header comes from the build, so
    // its links are the site's own links, not a second copy that can drift.
    const shell = await shellFor(env, origin);
    const langLinks = LANGS.map((l) => {
      const href = l === 'ar' ? offerPath(o.id) : `/${l}/offer/${encodeURIComponent(o.id)}/`;
      const label = (shell && shell.switchNames && shell.switchNames[l]) || l.toUpperCase();
      return `<a href="${esc(href)}" data-lang-link="1" lang="${l}"${l === lang ? ' aria-current="true"' : ''}><span class="lg-f">${esc(label)}</span><span class="lg-s">${l.toUpperCase()}</span></a>`;
    }).join('');
    const head = shell && shell.heads && shell.heads[lang]
      ? shell.heads[lang].replace('__LANGS__', langLinks)
      : `<header class="site-head"><div class="wrap site-head__in"><a class="brand" href="${esc(pathFor({ kind: 'home' }, lang))}"><span class="brand__mark">\u20ba</span>${esc((ui.brand && ui.brand[lang]) || 'Akt\u00fcel Vitrin')}</a><div class="head-end"><div class="langs">${langLinks}</div></div></div></header>`;
    const cssHref = (shell && shell.css) || '/assets/vitrin.css';
    const buildId = (shell && shell.build) || '';

    // 1. The canonical is the language URL, because that is what the live language page
    //    declares: functions/_middleware.js rewrites the built file's canonical to
    //    /<lang>/offer/<id>/ before it answers (mw.js, renderLang). The plain /offer/<id>/
    //    file keeps its own language-free canonical. Matching the live page matters more
    //    than matching the file, because the language URLs are the ones in the sitemap.
    const canonical = plain ? SITE + offerPath(o.id) : `${SITE}/${lang}/offer/${encodeURIComponent(o.id)}/`;
    // 2. Nine alternates plus x-default, and the Arabic one is the plain path: that is the
    //    address the built document, every card and every breadcrumb name, and the one the
    //    sitemap now lists. The plain page used to declare none at all, which left the
    //    Arabic page outside the cluster while /ar/offer/<id>/ claimed the same document
    //    as its own canonical - two addresses, one page, neither naming the other.
    const offerAlt = (l) => (l === 'ar' ? SITE + offerPath(o.id) : `${SITE}/${l}/offer/${encodeURIComponent(o.id)}/`);
    const alts = LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${offerAlt(l)}">`).join('\n')
      + `\n<link rel="alternate" hreflang="x-default" href="${offerAlt('ar')}">`;
    // 3. Title: product, brand, store name, price, site name.
    const title = `${o.title}${o.brand ? ' · ' + o.brand : ''} — ${storeName} ${money(o.price)} | ${brandName}`;
    // 4. Description: the built sentence, cut at 300 characters like the built page.
    const desc = sentence(o, lang, storeName, catLine, catName).slice(0, 300);
    // The picture is the local copy the build already made, never the chain's own URL:
    // a generated page that points at a shop's CDN is slower than the built page and, on
    // the chains that block a non-browser request, it is no picture at all.
    const thumb = THUMBS_JSON[String(o.id)] || '';
    const localThumb = thumb ? '/assets/thumbs/' + thumb : '';
    // The shard carries the URL the ingest read, which asks the chain's image CDN for a
    // 216px rendition. The old page asked the same CDN for 800, and the picture is drawn
    // 420 wide here: 216 upscaled to 420 is soft where the old page was sharp. Same
    // picture, same framing - only the requested size differs - so the size in the URL is
    // raised to 800 and nothing else about it changes.
    const img = localThumb || String(o.image || '').replace(
      /(\/cdn-cgi\/image\/)width=\d+,height=\d+/,
      '$1width=800,height=800'
    );
    const absImg = /^https?:/.test(img) ? img : (img ? SITE + img : SITE + '/assets/og.png');

    // 5. Structured data: Product and the breadcrumb trail, the same fields the built
    // page carries.
    const validEnd = o.valid && o.valid.end ? String(o.valid.end) : '';
    const product = JSON.stringify({
      '@context': 'https://schema.org', '@type': 'Product',
      name: o.title,
      brand: o.brand ? { '@type': 'Brand', name: o.brand } : undefined,
      // A Product with no image is the one required-ish field the structured-data audit
      // found missing (307 offer pages, all offers with no picture). The page shows the
      // neutral tile, which is an SVG drawn by CSS and is not a Product image Google
      // accepts, so the field names the site's own PNG instead of being absent.
      image: img ? absImg : SITE + '/assets/og.png',
      category: (catName && catName[lang]) || undefined,
      offers: {
        '@type': 'Offer', price: Number(o.price).toFixed(2), priceCurrency: 'TRY',
        availability: 'https://schema.org/InStock',
        validThrough: validEnd ? `${validEnd}T23:59:59+03:00` : undefined,
        seller: { '@type': 'Organization', name: storeName },
        url: canonical,
      },
      mainEntityOfPage: canonical,
    }).replace(/</g, '\\u003c');
    const crumbs = JSON.stringify({
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: t.home, item: SITE + pathFor({ kind: 'home' }, lang) },
        { '@type': 'ListItem', position: 2, name: storeName, item: SITE + pathFor({ kind: 'store', store: o.store }, lang) },
        { '@type': 'ListItem', position: 3, name: (catName && catName[lang]) || (catLine && catLine[lang]) || '', item: SITE + pathFor({ kind: 'cat', slug: o.category }, lang) },
        { '@type': 'ListItem', position: 4, name: o.title },
      ],
    }).replace(/</g, '\\u003c');

    const storeLabel = (st) => esc((ui.stores && ui.stores[st]) || st);
    // The related block: other offers of the same kind, with their prices, because they
    // are offers. It never says the two are the same product.
    const relatedHtml = relRelated
      ? relRelated.map(([rid, rtitle, rstore, rprice]) => `
      <li><a href="${offerPath(rid)}">
        <span class="pv-t">${esc(rtitle)}</span>
        <span class="pv-s">${storeLabel(rstore)}</span>
        <span class="pv-p2">${esc(money(rprice))}</span>
      </a></li>`).join('')
      : related.map((r) => `
      <li><a href="${offerPath(r.id)}">
        ${r.image ? `<img src="${esc(r.image)}" alt="${esc(r.title)}" width="160" height="160" loading="lazy" onerror="this.onerror=null;this.style.display='none'">` : ''}
        <span class="pv-t">${esc(r.title)}</span>
        <span class="pv-p2">${esc(money(r.price))}</span>
      </a></li>`).join('');
    // The similar block: the matcher's same-product groups. No price, no image, no
    // Product or Offer markup - a price beside "the same product" reads as a comparison,
    // and this is not one.
    const similarHtml = relSimilar
      ? relSimilar.map(([sid, stitle, sstore]) => `
      <li><a href="${offerPath(sid)}">
        <span class="pv-t">${esc(stitle)}</span>
        <span class="pv-s">${storeLabel(sstore)}</span>
      </a></li>`).join('')
      : '';

    const L = LABELS[lang] || LABELS.ar;
    const catLabel = (catName && catName[lang]) || (catLine && catLine[lang]) || '';
    const catLineLabel = (catLine && catLine[lang]) || '';
    const HH = H[lang] || H.ar;
    // The pack as a reader should see it: the size the pipeline parsed from the title
    // wins, because a store field that says "1 Adet" for a 300 g sausage is not the pack.
    // Where the size did come from the store's own field, the page says so in a small
    // line instead of passing it off as the product's stated size.
    const sizeText = String(o.size_text || '').trim()
      || (o.size && Number(o.size.qty) > 0 ? `${o.size.qty} ${o.size.base || ''}`.trim() : '')
      || (String(o.unit || '').toLowerCase() === 'kg' || echoesTitle(o.unit, o.title) ? '' : String(o.unit || '').trim());
    const normS = (v) => String(v || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const sizeFromStore = !!sizeText && o.unit_from !== 'title' && normS(sizeText) === normS(o.unit);
    // A chain that sells by weight publishes "kg" and no pack: there the price IS the
    // kilo price, and saying "size not stated" would hide that.
    const soldByWeight = !sizeText && String(o.unit || '').toLowerCase() === 'kg';

    const html = `<!doctype html>
<html lang="${HTML_LANG[lang] || 'ar'}" dir="${DIR[lang] || 'ltr'}" data-lang="${lang}" data-build="${esc(buildId)}" data-design="v2">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(canonical)}">
${alts}
<meta property="og:type" content="product"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(absImg)}"><meta property="og:url" content="${esc(canonical)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${esc(absImg)}">
<script type="application/ld+json">${product}</script>
<script type="application/ld+json">${crumbs}</script>
<link rel="stylesheet" href="${esc(cssHref)}">
<!-- The offer page's add button carries data-add, and the handler for it lives in
     list.js, which every other page that can add loads and this one never did: the
     button was clickable and did nothing. Same version query as the site's other
     asset tags, because /assets/* is immutable for a year in _headers. -->
<script src="/assets/list.js?v=${esc(buildId)}" defer></script>
<!-- The site stylesheet carries the header, the type scale and the colours; these few
     rules only lay out the prototype's own block, and every class is pv-* so nothing
     here can override a site rule. -->
<style>
/* The old static offer page's own rules, for the classes its markup uses. That page was
   styled by app.css, which cannot be loaded beside vitrin.css (both set body, h1 and
   .wrap), so the offer block's rules are carried here under the same class names the old
   page used - .offer, .offer-media, .offer-img, .offer-body, .row1, .brandline,
   .offer-price, .price-big, .num, .cur, .old, .save, .btn-add, .btn-share,
   .offer-sentence, .facts, .phist, .cta-note - copied from app.css, so a block that
   exists on the old page is present and styled the same here. Measured 23 Dec 2026: the
   prototype had the title, the price and a paragraph and nothing else, while the old page
   carried two buttons, a seven-row fact table and the call-to-action note. */
:root{--line:#e5e7eb;--muted:#5a6a5f;--brand:#103d2c;--accent:#e34b3a;--disc:#2f6b34;--disc-bg:#eef6ea}
.offer{display:grid;grid-template-columns:1fr 1fr;gap:26px;align-items:start;padding-block:8px 10px}
.offer-img{position:relative;background:#fff;border:1px solid var(--line);border-radius:22px;padding:22px;display:grid;place-items:center}
.offer-img img{width:100%;max-width:420px;height:auto;object-fit:contain}
/* A hero whose picture the chain no longer serves - or an offer with no picture at all -
   shows the same neutral tile a card shows, not the browser's broken-image glyph with the
   product name in bold inside the box. Measured on /offer/avon-27529/ at 390 wide on
   30 Dec: a white box with the whole title in it and a torn-page icon in the corner, on
   the most-seen image on the site. The name stays above the picture, where it belongs,
   which is also why the image carries an empty alt: it would be the title twice. */
.offer-ph{display:none;align-items:center;justify-content:center;width:100%;max-width:420px;aspect-ratio:1;background:#efece6;color:#6f675d;border-radius:16px}
.offer-img.noimg .offer-ph,.offer-img img.broken + .offer-ph{display:flex}
.offer-img img.broken{display:none}
.offer-img .store{position:absolute;inset-block-start:10px;inset-inline-start:10px;border-radius:6px;font-size:var(--t-sm);font-weight:800;padding:3px 8px}
.store{font-size:var(--t-sm);font-weight:800;padding:3px 7px;border-radius:7px;color:#103D2C;background:#EEF2EE;border:1px solid #DDE4DE}
.row1{display:flex;align-items:center;gap:6px}
.row1 .cat{font-size:var(--t-sm);font-weight:600;color:var(--muted)}
.offer-body h1{font-size:clamp(20px,4.6vw,28px);font-weight:800;line-height:34px;margin:8px 0 4px;letter-spacing:-.02em;text-align:start}
.brandline{display:flex;align-items:center;min-height:44px;font-size:var(--t-sm);font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#B45309;text-align:start}
.brandline a{color:var(--brand);text-decoration:underline;text-underline-offset:2px}
.offer-price{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin:10px 0 6px;direction:ltr;justify-content:flex-start}
.offer-price .price-big{display:inline-flex;align-items:baseline;gap:3px}
.offer-price .price-big .num{font-size:var(--t-2xl);line-height:38px;font-weight:800;color:var(--brand);letter-spacing:-.02em}
.offer-price .price-big .cur{font-size:var(--t-lg);font-weight:700;color:var(--brand)}
.offer-price .old{font-size:var(--t-md);color:var(--muted);text-decoration:line-through}
.offer-price .save{background:var(--disc-bg);color:var(--disc);border-radius:8px;font-size:var(--t-sm);font-weight:800;padding:3px 7px}
.offer-price .savelira{font-size:var(--t-sm);font-weight:700;color:var(--disc);white-space:nowrap}
.btn-compare{display:inline-flex;align-items:center;gap:.4rem;margin:.7rem 0 .3rem .4rem;padding:.6rem 1rem;border:1px solid var(--brand);background:var(--brand);color:#fff;border-radius:999px;font:inherit;font-weight:700;font-size:var(--t-md);text-decoration:none}
.btn-add{display:inline-flex;align-items:center;gap:.4rem;margin:.7rem 0 .3rem;padding:.6rem 1rem;border:1px solid var(--brand);background:#fff;color:var(--brand);border-radius:999px;font:inherit;font-weight:700;font-size:var(--t-md);cursor:pointer}
.btn-add span{font-size:var(--t-lg);line-height:1}
.btn-add.done{background:var(--brand);color:#fff}
.btn-share{display:inline-block;margin:.5rem 0 0 .5rem;padding:10px 16px;border-radius:12px;border:1px solid var(--line);color:var(--brand);font-weight:700;text-decoration:none;font-size:var(--t-md)}
.btn-share::before{content:"\\2197";margin-inline-end:6px}
.offer-sentence{color:#4B5563;font-size:var(--t-md);margin:4px 0 12px;text-align:start}
.makernote{display:inline-block;margin:2px 0 6px;padding:4px 10px;border-radius:8px;background:#eef2ee;border:1px solid #dde4de;color:#103d2c;font-size:var(--t-sm);font-weight:700}
.facts{margin:0 0 16px;padding:0;display:grid;grid-template-columns:minmax(0,1fr);gap:8px}
.facts>div{display:flex;justify-content:flex-start;direction:inherit;gap:10px;font-size:var(--t-md);line-height:1.45;border-bottom:1px dashed var(--line);padding:0 0 7px}
.facts dt{color:var(--muted);min-width:92px;font-weight:600;text-align:start}
.facts dd{margin:0;color:#1F2937;font-weight:600;text-align:start}
.facts dd .sizenote{display:block;font-size:var(--t-sm);font-weight:500;color:var(--muted);margin-top:2px}
.phist{margin:18px 0 0}
.phist h2{font-size:var(--t-md);margin:0 0 6px;color:#111827}
/* The related-offers heading is a bare h2, so it drew at the browser default
   h2 size (1.5em of the body step = 25.5px). It names a step instead. */
main>h2,.pv-sim h2,.pv-kind h2{font-size:var(--t-xl)}
.pv-sim h2,.pv-kind h2{margin:22px 0 8px}
.pv-nopic li a{display:flex;flex-direction:column;gap:2px;padding:10px;border:1px solid var(--line);border-radius:10px;background:#fff}
.pv-s{font-size:var(--t-sm);color:var(--muted)}
.phist ul{list-style:none;margin:0;padding:0;display:grid;gap:4px}
.phist li{display:flex;justify-content:space-between;gap:10px;font-size:var(--t-sm);padding:4px 8px;border:1px solid var(--line);border-radius:8px;font-variant-numeric:tabular-nums}
.phist li b{direction:ltr;unicode-bidi:isolate;font-weight:700}
.phist li.today{border-color:var(--brand);background:#f6faf7}
.phist-note{font-size:var(--t-sm);margin:6px 0 0;color:var(--muted)}
.phist-note.down{color:#0b6b4f}
.phist-note.up{color:#b42318}
/* The paragraphs the build writes from catalogue fields. Arabic body text needs a
   taller line than the fact table: 1.75 rather than 1.45, and a lighter colour so it
   reads as prose and not as another row of facts. */
.pv-text{margin:16px 0 0;text-align:start}
.pv-text p{color:#374151;font-size:var(--t-md);line-height:1.75;margin:0 0 10px}
.altline{font-size:var(--t-md);margin:14px 0 0;line-height:1.55}
.altline a{color:var(--brand);font-weight:700;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px}
.altline .muted{color:var(--muted);font-size:var(--t-sm);white-space:nowrap}
.cta-note{font-size:var(--t-sm);color:var(--muted);margin:8px 0 0}
.pv-main{max-width:1200px;margin-inline:auto;padding:0 24px;text-align:start}
.pv-crumbs{font-size:var(--t-md);margin-block:4px 14px;text-align:start}.pv-crumbs a{color:inherit}
.pv-rel{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}
.pv-rel img{width:100%;height:auto;border-radius:8px}.pv-rel a{text-decoration:none;display:block;text-align:start}
.pv-t{display:block;font-size:var(--t-sm);line-height:1.3}.pv-p2{font-weight:600}
@media (max-width:640px){.offer{grid-template-columns:1fr;gap:16px}.offer-body h1{font-size:var(--t-xl)}}
/* The colours this block has always named, in the tokens this page actually loads.
   The offer page loads vitrin.css, which calls the same five colours --ink, --n-3, --n-4
   and has no discount red; app.css's names below were never defined here, so every
   var(--brand) in this block resolved to nothing and the page inherited instead. */
:root{--brand:#103D2C;--line:#DCE3DC;--muted:#5A6A5F;--disc:#C52235;--disc-bg:#FCE9EC}
/* ---- phone: the picture does not own the first screen ----
   At 390 the product page was one column: a 301px picture box, then the store, the title,
   a stranded price at 40px and the two buttons below the fold. The picture is now a
   156px square beside the top of the text, the price sits directly under the title, and
   the buttons are on the first screen instead of past a full one. At 320, where a
   156px column would squeeze the text, the picture goes back above the text at the full
   width of the screen - bigger than 156, not smaller. */
@media (max-width:640px){
  .offer{display:grid;grid-template-columns:168px minmax(0,1fr);column-gap:14px;row-gap:4px;align-items:start}
  .offer-media{grid-column:1;grid-row:1/span 4;margin:0}
  .offer-img{padding:6px;border-radius:16px}
  .offer-img img{max-width:100%;width:100%}
  .offer-body{display:contents}
  .offer-body>*{grid-column:1/-1}
  .offer-body>.row1{grid-column:2;grid-row:1;margin:0}
  .offer-body>h1{grid-column:2;grid-row:2;font-size:var(--t-lg);line-height:1.25;margin:0}
  .offer-body>.brandline{grid-column:2;grid-row:3;margin:0}
  .offer-body>.offer-price{grid-column:2;grid-row:4;margin:2px 0 0}
  .offer-price .price-big .num{font-size:var(--t-xl);line-height:1.2}
  .offer-price .price-big .cur{font-size:var(--t-md)}
  /* The row is 160px wide at 390 and the three pieces need 169px, so the chip used to
     wrap to a line of its own and read as something that had fallen off the price. The
     chip now stays on the price line and the struck original moves under it: the two
     numbers a shopper compares are on one line, and the old price is on the next. */
  .offer-price{row-gap:2px}
  .offer-price .price-big{order:1}
  .offer-price .save{order:2;margin-inline-start:6px}
  .offer-price .old{order:3}
  .btn-add{margin:10px 0 0;justify-content:center;min-height:44px}
  .btn-share{margin:6px 0 0;text-align:center;min-height:44px}
}
@media (max-width:359px){
  .offer{grid-template-columns:minmax(0,1fr)}
  .offer-media{grid-column:1;grid-row:auto}
  .offer-img{max-height:230px}
  .offer-img img{max-height:214px;width:auto;margin:0 auto}
  .offer-body>.row1,.offer-body>h1,.offer-body>.brandline,.offer-body>.offer-price{grid-column:1;grid-row:auto}
}

</style>
</head>
<body data-offer="${esc(o.id)}" data-lang="${lang}">
${head}
<main class="pv-main" id="main">
<nav class="pv-crumbs" aria-label="${esc(t.home)}"><a href="${pathFor({ kind: 'home' }, lang)}">${esc(t.home)}</a> › <a href="${pathFor({ kind: 'store', store: o.store }, lang)}">${esc(storeName)}</a> › <span aria-current="page">${esc(o.title)}</span></nav>
<article class="offer">
  <div class="offer-media">
    <div class="offer-img${img ? '' : ' noimg'}"><span class="store ${esc(o.store)}">${esc(storeName)}</span>${img ? `<img src="${esc(absImg)}" alt="" width="600" height="600" fetchpriority="high" decoding="async" onerror="this.onerror=null;this.classList.add('broken')">` : ''}<span class="offer-ph" aria-hidden="true"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 7.5 12 3l9 4.5v9L12 21 3 16.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/></svg></span></div>
  </div>
  <div class="offer-body">
    <div class="row1"><span class="store ${esc(o.store)}">${esc(storeName)}</span>${catLabel ? `<span class="cat">${esc(catLabel)}</span>` : ''}</div>
    <h1>${esc(o.title)}</h1>
    ${o.brand ? `<div class="brandline">${esc(o.brand)}</div>` : ''}
    <div class="offer-price"><span class="price-big"><span class="num">${esc(money(o.price).replace(' \u20ba', ''))}</span><span class="cur">\u20ba</span></span>${o.old_price && Number(o.old_price) > Number(o.price) ? `<span class="old">${esc(money(o.old_price))}</span><span class="save">\u2212${Math.round((1 - Number(o.price) / Number(o.old_price)) * 100)}%</span><span class="savelira">${esc(SAVE_T[lang] || SAVE_T.en)} ${esc(money(Number(o.old_price) - Number(o.price)))}</span>` : ''}</div>
    ${cardNote(o, lang, ui)}
    ${makerNote(o, lang, ui)}
    <button class="btn-add" type="button" data-add="${esc(o.id)}"><span aria-hidden="true">+</span> ${esc(L.add)}</button>
    ${cmp ? `<a class="btn-compare" href="${esc(cmpPath(cmp[0], lang))}">${esc(CMP_TITLE[lang] || CMP_TITLE.en)} <span class="num">${esc(String(cmp[1]))}</span></a>` : ''}
    <a class="btn-share" href="https://wa.me/?text=${esc(encodeURIComponent(`${o.title} \u00b7 ${money(o.price)} \u00b7 ${storeName} \u00b7 ${SITE}${offerPath(o.id)}`))}" target="_blank" rel="noopener nofollow">${esc(L.share)}</a>
    <p class="offer-sentence">${esc(desc)}</p>
    <dl class="facts">
      ${o.brand ? `<div><dt>${esc(L.brand)}</dt><dd>${esc(o.brand)}</dd></div>` : ''}
      ${sizeText ? `<div><dt>${esc(L.pack)}</dt><dd>${esc(sizeLabel(lang, sizeText))}${sizeFromStore ? `<span class="sizenote">${esc(HH.fromStore)}</span>` : ''}</dd></div>` : ''}
      ${soldByWeight ? `<div><dt>${esc(HH.perKg)}</dt><dd>${esc(money(o.price))}</dd></div>` : ''}
      ${!sizeText && !soldByWeight ? `<div><dt>${esc(L.pack)}</dt><dd>${esc(HH.packNone)}</dd></div>` : ''}
      ${(() => {
        // The same three conditions scripts/unitguard.mjs applies at build time, inline
        // because this bundle does not import from scripts/. unitguard.test.mjs fails if
        // the two ever disagree.
        const up = o.unit_price;
        if (!up || !(Number(up.value) > 0)) return '';
        const u = String(up.unit || '').toLowerCase();
        const wv = /^(kg|g|100g|100 g|100gr|l|lt|litre|ml|100ml|100 ml)$/.test(u);
        const noWeight = /^(electronics|toys|clothing|stationery)$/.test(String(o.category || ''));
        if (wv && noWeight) return '';
        const per100 = /^(kg|l|lt|litre)$/.test(u) ? Number(up.value) / 10
          : /^(100g|100ml|100 g|100 ml)$/.test(u) ? Number(up.value)
            : /^(g|ml)$/.test(u) ? Number(up.value) / 100 : null;
        if (wv && per100 !== null && per100 > 20000) return '';
        if (!wv && Number(up.value) > Number(o.price) * 1000) return '';
        return `<div><dt>${esc(L.unit)}</dt><dd>${esc(money(up.value))}/${esc(unitLabel(lang, up.unit))}</dd></div>`;
      })()}
      <div><dt>${esc(L.store)}</dt><dd>${esc(storeName)}</dd></div>
      ${o.url ? `<div><dt>${esc(L.source)}</dt><dd><a href="${esc(o.url)}" target="_blank" rel="noopener nofollow">${esc(storeName)} \u2197</a></dd></div>` : ''}
      ${catLabel ? `<div><dt>${esc(L.cat)}</dt><dd><a href="${esc(pathFor({ kind: 'cat', slug: o.category }, lang))}">${esc(catLabel)}</a></dd></div>` : ''}
      ${catLineLabel ? `<div><dt>${esc(L.catalog)}</dt><dd>${esc(catLineLabel)}</dd></div>` : ''}
    </dl>
    ${offerParas.length ? `<section class="pv-text">${offerParas.map((p) => `<p>${esc(p)}</p>`).join('')}</section>` : ''}
    ${(() => {
      const h = o.hist;
      if (!h || !Array.isArray(h.points) || !h.points.length) return '';
      const pts = h.points.map((pt) => ({ day: pt[0], price: Number(pt[1]), today: false }));
      pts.push({ day: '', price: Number(o.price), today: true });
      const rows = pts.map((pt) => `<li${pt.today ? ' class="today"' : ''}><span>${esc(pt.today ? HH.today : fmtDate(pt.day, lang))}</span><b>${esc(money(pt.price))}</b></li>`).join('');
      const when = h.prev ? HH.since.replace('{d}', fmtDate(h.prev, lang)) : '';
      let note; let cls = '';
      if (h.delta === null || h.delta === undefined) { note = HH.none; }
      else if (Number(h.delta) === 0) { note = `${HH.same} ${when}`.trim(); cls = 'flat'; }
      else {
        const amt = money(Math.abs(Number(h.delta)));
        const pct = h.pct === null || h.pct === undefined ? '' : ` (%${String(Math.abs(Number(h.pct))).replace('.', ',')})`;
        note = `${amt}${pct} ${Number(h.delta) > 0 ? HH.up : HH.down} ${when}`.trim();
        cls = Number(h.delta) > 0 ? 'up' : 'down';
      }
      return `<section class="phist"><h2>${esc(HH.history)}</h2><ul>${rows}</ul><p class="phist-note ${cls}">${esc(note)}${h.lowest ? ` \u00b7 ${esc(HH.low)}` : ''}</p></section>`;
    })()}
    ${o.alt ? (() => {
      const st = (ui.stores && ui.stores[o.alt.store]) || o.alt.store;
      const label = (o.alt.same ? HH.altSame : HH.altCat).replace('{store}', st).replace('{price}', money(o.alt.price));
      const href = lang === 'ar' ? offerPath(o.alt.id) : `/${lang}/offer/${encodeURIComponent(o.alt.id)}/`;
      const up = o.alt.unit_price && Number(o.alt.unit_price.value) > 0
        ? ` <span class="muted">\u00b7 ${esc(HH.altUnit)} ${esc(money(o.alt.unit_price.value))}/${esc(unitLabel(lang, o.alt.unit_price.unit))}</span>` : '';
      return `<p class="altline"><a href="${esc(href)}">${esc(label)}</a>${up}</p>`;
    })() : ''}
    <p class="cta-note">${esc(L.note)}</p>
  </div>
</article>
${similarHtml ? `<section class="pv-sim"><h2>${esc(t.similar)}</h2><ul class="pv-rel pv-nopic">${similarHtml}
</ul></section>` : ''}
${relatedHtml ? `<section class="pv-kind"><h2>${esc(t.samekind)}</h2><ul class="pv-rel${relRelated ? ' pv-nopic' : ''}">${relatedHtml}
</ul></section>` : ''}
</main>
<script src="/assets/langpick.js?v=${esc(buildId)}" defer></script>
${shell && shell.foots && shell.foots[lang] ? shell.foots[lang] : ''}
</body>
</html>`;
    // The function reports how long its own work took, so the measurement does not depend
    // on a dashboard that may not render in the session reading it. This is wall time
    // inside the invocation (asset fetches included), not the CPU figure the plan is
    // billed on; the two are reported side by side, never as the same number.
    const ms = Date.now() - started;
    return new Response(html, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=300',
        'x-proto-ms': String(ms),
        // The five the static pages carry, copied from site/_headers rather than
        // invented, plus nosniff. A Pages _headers rule does not reach a function's
        // own Response, which is why these pages shipped without any of them while
        // every built page had all five. Measured 23 Dec 2026: the offer page
        // returned only content-type, cache-control and x-proto-ms.
        // The CSP is the site's own and restricts nothing this page loads: it sets
        // frame-ancestors, base-uri and form-action only, so there is no img-src to
        // block a store's picture, no style-src to block the inline block, and no
        // script-src to block the nav toggle. Adding a default-src here would.
        'x-frame-options': 'DENY',
        'content-security-policy': "frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
        'permissions-policy': 'geolocation=(), microphone=(), camera=(), payment=()',
        'strict-transport-security': 'max-age=31536000; includeSubDomains',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'strict-origin-when-cross-origin',
      },
    });
  } catch (e) {
    // A prototype that throws turns into a 500 on a URL a crawler may already hold.
    // Falling through to the static site is the honest failure: the reader gets a page,
    // and the log line says the render did not happen.
    console.log('proto render failed', id, String((e && e.message) || e));
    return null;
  }
}
