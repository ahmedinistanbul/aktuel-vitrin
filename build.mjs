// Build the static site: node build.mjs
import { createHash } from 'node:crypto';
import { buildThumbs } from './scripts/thumbs.mjs';
import { largeImage, chainMaxWidth } from './pipeline/images.mjs';
import { readFileSync, writeFileSync, appendFileSync, mkdirSync, rmSync, copyFileSync, existsSync, readdirSync } from 'node:fs';
import { fixBrandUnit, fixDiscount, brandFromTitle, brandKey } from './scripts/ingest/rowrules.mjs';
import { parseSize, unitPrice } from './pipeline/size.mjs';
import { freshnessFromDisk } from './scripts/ingest/freshness.mjs';
import { dedupeOffers } from './scripts/ingest/dedupe.mjs';
import { lastReadAt } from './scripts/storepage.mjs';
import { buildPriceHistory, deltaFor } from './scripts/pricehistory.mjs';
import { perUnitOf, sameProductElsewhere as sameProductIn } from './scripts/unitprice.mjs';
import { topTerms, termSlug } from './scripts/searchterms.mjs';
import { CATEGORIES, CAT_BY_SLUG, normalizeCategory } from './pipeline/taxonomy.mjs';
import STAPLES from './pipeline/staples.mjs';
import { createRequire } from 'node:module';
// The browser dictionary is a plain script; load it here so the pages generated for
// people without JavaScript use the same ranking the search does.
globalThis.self = globalThis;
createRequire(import.meta.url)('./site/lexicon.js');
const LEX = globalThis.AVLEX;

// A glyph the fonts do not carry is invisible until a shopper reads a word in a
// fallback face, so the build refuses to run when a character the catalogue or the
// interface can print is in neither shipped font.
await import('./scripts/check-font-coverage.mjs');

const SITE = process.env.SITE || 'https://aktuel-vitrin.pages.dev';
const VERIFY_META = '<meta name="google-site-verification" content="_WcVKm9TcupGXr69gLryQ_J33GqNgDW8YGEiKjmvXpo" />';
// The icon set. The inline SVG is the mark itself and costs no request; the two
// files answer what a browser and a phone ask for by name. /favicon.ico and
// /apple-touch-icon.png were 404s on every visit before they existed, because the
// page declared only the data-URI icon.
const ICON_LINKS = `<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%23E11D48'/%3E%3Ctext x='32' y='44' font-family='Arial' font-size='34' font-weight='bold' fill='white' text-anchor='middle'%3E%E2%82%BA%3C/text%3E%3C/svg%3E">`;
const data = JSON.parse(readFileSync('data/offers.json', 'utf8'));
// data-generated is read by the page to say how fresh it is, and it used to print the
// catalogue's own stamp: that froze at 21:57 while four builds went out under it.
const BUILT_AT = new Date().toISOString();
// The stamp on every page is the last time a catalogue was actually read, not the
// time this file was written: the two drifted apart when a rebuild republished
// unchanged data (21:57 while the offers had moved on).
const newestRead = (list) => {
  let best = null;
  for (const o of list || []) {
    const t = Date.parse(o.read_at || '');
    if (!Number.isNaN(t) && (best === null || t > best)) best = t;
  }
  return best === null ? null : new Date(best).toISOString();
};
const NEWEST_READ = newestRead(data.offers);
if (NEWEST_READ && (!data.generated_at || Date.parse(NEWEST_READ) > Date.parse(data.generated_at))) data.generated_at = NEWEST_READ;
// A monitor is not a supermarket offer. Electronics keep their category and store
// pages, but they are not in the default list a visitor lands on.
const NOT_GROCERY_CATS = new Set(['electronics']);
// A chain's own aisle label is not one of our categories. 525 offers carried the
// chain's raw Turkish value, and a category page that does not exist answers 404:
// /category/tablet/ and /category/İçecekler/ were live broken links. Every offer is
// filed through one normaliser here, so the pages, the counts and the API agree, and
// the original label is kept beside it rather than thrown away.
for (const o of data.offers || []) {
  // One rule file, applied to every offer here. The pipeline runs the same function
  // before the build, and running it again is the point: a classification fix used to
  // wait for the next scrape, and the aisle numbers on the site stayed wrong for an
  // hour after the rule was already on main. Applying it at build time makes any rule
  // change ship with a site-only build.
  const before = o.category;
  const c = normalizeCategory(o.category, o.title, o.store);
  if (c !== before) { if (!o.raw_category) o.raw_category = before; o.category = c; }
}
// A file-fed chain (A101 today, CarrefourSA and the others read by a browser job) is
// not read inside the pipeline, so its rows carry the time we looked. The store page
// says that time out loud: a price from a catalogue is not today's price.
const readAtOf = (store) => {
  let best = null;
  for (const o of data.offers) {
    if (o.store !== store || !o.read_at) continue;
    const t = new Date(o.read_at).getTime();
    if (!Number.isNaN(t) && (best === null || t > best)) best = t;
  }
  return best === null ? null : new Date(best).toISOString();
};
// Some chain feeds carry HTML entities inside the product name ("T&#252;rk"), and
// they reach the page as literal text. Decode once, here, so every title the site
// shows and every title the matcher reads is the real word.
const decodeEnt = (v) => String(v == null ? '' : v)
  .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(Number(d)))
  .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
// Assets are cached for a year, so a fixed stylesheet could never reach a visitor
// who had loaded the site once. Every asset URL now carries a hash of the assets
// themselves: a deploy that changes them changes the URL, and the old copy in a
// browser cache is simply never asked for again.
const ASSET_V = (() => {
  // site/sw.js is hashed as its template, before __BUILD__ is substituted, so a
  // change to the worker alone moves the version too: a worker fix that kept the
  // old cache name was indistinguishable from no change at all.
  return createHash('sha1').update(['site/app.css', 'site/vitrin.css', 'site/app.js', 'site/lexicon.js', 'site/sheets.js', 'site/list.js', 'site/search.js', 'site/consent.js', 'scripts/unitprice.mjs', 'site/chat.css', 'site/sw.js',
   'site/fonts/manrope-latin.woff2', 'site/fonts/manrope-latin-ext.woff2', 'site/fonts/noto-arabic-400.woff2', 'site/fonts/noto-arabic-700.woff2']
    .map((f) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } }).join('\n')).digest('hex').slice(0, 8);
})();
const asset = (f) => `/assets/${f}?v=${ASSET_V}`;
// /data/page.json is the 3MB offers payload and is cached for a year, so its URL has to
// move on every build - ASSET_V only moves when an asset file changes, and a build that
// changed only the catalogue would keep the same URL and serve yesterday's prices from
// a browser cache. This one is stamped per build.
const PAGE_V = createHash('sha1').update(BUILT_AT).digest('hex').slice(0, 8);

// Each chain's read age against its own cadence. A chain that has missed more than
// one of its publication days is stale: its prices still ship, because a frozen
// site helps nobody, but they are marked wherever they are shown and the state is
// carried into the published snapshot, the status endpoint and the alert path.
const FRESH = freshnessFromDisk('.');

// Every price we have recorded for a product, so a card can say what the price did
// since we last saw it. The files are the weekly snapshots plus the per-chain daily
// ones; scripts/pricehistory.mjs owns the matching rule (chain + normalised title +
// pack) and never invents a delta for a product it has seen only once.
const PRICE_FILES = (() => {
  const dir = 'data/history';
  if (!existsSync(dir)) return [];
  const out = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    let j = null;
    try { j = JSON.parse(readFileSync(dir + '/' + f, 'utf8')); } catch { /* a half-written file is not a price */ continue; }
    // Two shapes live in this folder: the weekly snapshot ({week, rows}) and the
    // per-chain daily read ({store, catalog, valid, offers}). Only the first was read
    // here, so every per-chain day was collected and then ignored, and a product read
    // twice in a week showed no change at all. A daily read is turned into the same
    // row shape, dated by the catalogue's own first valid day: the price is the one
    // that read recorded, not a later one.
    if (!Array.isArray(j.rows) && Array.isArray(j.offers)) {
      const day = (j.valid && (j.valid.start || j.valid.end)) || j.day || '';
      j = { week: f.replace('.json', ''), day, rows: j.offers.map((o) => ({ ...o, store: o.store || j.store, day: o.day || day })) };
    }
    if (Array.isArray(j.rows)) out.push(j);
  }
  return out;
})();
const PH = buildPriceHistory(PRICE_FILES);
const PRICE_TODAY = () => istDayOf(data.generated_at) || null;
const PD_T = {
  ar: { up: 'ارتفع', down: 'انخفض', same: 'السعر ثابت', low: 'أدنى سعر مسجّل', since: 'منذ {d}', history: 'تاريخ السعر', none: 'أول مرة نسجّل سعر هذا المنتج.' },
  en: { up: 'Up', down: 'Down', same: 'Price unchanged', low: 'lowest we have seen', since: 'since {d}', history: 'Price history', none: 'First time we record this product.' },
  tr: { up: 'zamlandı', down: 'ucuzladı', same: 'Fiyatı değişmedi', low: 'en düşük', since: '{d} tarihinden beri', history: 'Fiyat geçmişi', none: 'Bu ürünün fiyatını ilk kez kaydediyoruz.' },
}
// Russian: written for this site, reviewed against the English map key by key.
PD_T.ru = {
 "up": "Подорожал",
 "down": "Подешевел",
 "same": "Цена не изменилась",
 "low": "самая низкая из наших записей",
 "since": "с {d}",
 "history": "История цены",
 "none": "Первый раз записываем этот товар."
};
;
const priceDeltaOf = (o) => deltaFor({ ...o, __day: PRICE_TODAY() }, PH);
// Every product whose price fell since the last reading, biggest fall first. A page
// that promises "price drops" and shows nothing is worse than no page: below twenty
// real drops the route is not built, the nav link is not drawn and the sitemap does
// not list it. Computed on first use, because the day it compares against is set up
// further down this file.
let __drops = null;
const dropsRows = () => {
  if (__drops) return __drops;
  __drops = data.offers
    .map((o) => ({ o, ph: priceDeltaOf(o) }))
    .filter((x) => x.ph && x.ph.delta !== null && x.ph.delta < 0)
    .sort((a, b) => (a.ph.pct === null ? 0 : a.ph.pct) - (b.ph.pct === null ? 0 : b.ph.pct));
  return __drops;
};
const dropsReady = () => dropsRows().length >= 20;
// The same product at another chain, read off this build's catalogue.
const sameProductElsewhere = (o) => sameProductIn(data.offers, o);
function cheapestSameProduct(o) {
  const best = sameProductElsewhere(o)[0];
  return best && Number(best.price) < Number(o.price) ? best : null;
}
const STALE = new Map(FRESH.filter((f) => f.stale).map((f) => [f.chain, f]));
const STALE_T = {
  ar: {
    bar: 'آخر قراءة لهذا المتجر كانت في {d}. الكتالوج التالي لم يُقرأ بعد، فتحقّق من السعر في المتجر.',
    never: 'لم نقرأ كتالوج هذا المتجر بعد. الأسعار المعروضة من قراءة سابقة، فتحقّق منها في المتجر.',
    mark: 'قراءة متأخرة',
  },
  en: {
    bar: 'This store was last read on {d}. The next catalogue has not been read yet, so check the price in the store.',
    never: 'This store has never been read successfully. Check the price in the store.',
    mark: 'stale read',
  },
  tr: {
    bar: 'Bu marketin son okuması {d} tarihinde yapıldı. Yeni katalog henüz okunmadı; fiyatı mağazada doğrulayın.',
    never: 'Bu marketin kataloğu hiç okunmadı. Fiyatı mağazada doğrulayın.',
    mark: 'gecikmiş okuma',
  },
}
STALE_T.ru = {
 "bar": "Этот магазин последний раз прочитан {d}. Следующий каталог ещё не прочитан, сверьте цену в магазине.",
 "never": "Мы ещё не читали каталог этого магазина. Цены показаны по прошлому чтению, сверьте их в магазине.",
 "mark": "позднее чтение"
};
;
// The read date that is already on the page, never a new timestamp to trust.
const staleBar = (chainId, lang) => {
  const f = STALE.get(chainId);
  if (!f) return '';
  const txt = f.never_read ? STALE_T[lang].never : STALE_T[lang].bar.replace('{d}', fmtDate(f.last_read_date, lang));
  return `<p class="stalebar" role="status">${esc(txt)}</p>`;
};

let decodedTitles = 0;
for (const o of data.offers) {
  const t2 = decodeEnt(o.title); const b2 = decodeEnt(o.brand);
  if (t2 !== o.title || b2 !== o.brand) decodedTitles++;
  o.title = t2; if (o.brand) o.brand = b2;
}
if (decodedTitles) console.log('decoded entities in', decodedTitles, 'titles');

// Live shelf prices from Market Fiyatı (marketfiyati.org.tr). These are not
// weekly catalogue offers: each one carries the timestamp the source reports
// for its price, and nothing here is ever inferred.
const MF_CAT = {
  'Süt': 'dairy-breakfast', 'Yoğurt': 'dairy-breakfast', 'Peynir': 'dairy-breakfast', 'Ayran ve Kefir': 'dairy-breakfast',
  'Kahvaltılık': 'dairy-breakfast', 'Yumurta': 'dairy-breakfast', 'Tereyağı': 'dairy-breakfast', 'Krema': 'dairy-breakfast',
  'Ekmek ve Unlu Mamüller': 'bakery', 'Kek': 'snacks', 'Bisküvi ve Kraker': 'snacks', 'Çikolata': 'snacks',
  'Gofret': 'snacks', 'Cips': 'snacks', 'Kuruyemiş ve Kuru Meyve': 'snacks', 'Helva Tahin ve Pekmez': 'snacks',
  'Bakliyat': 'pantry', 'Mantı Makarna ve Erişte': 'pantry', 'Salça': 'pantry', 'Ketçap Mayonez Sos ve Sirkeler': 'pantry',
  'Şeker ve Tatlandırıcılar': 'pantry', 'Tuz Baharat ve Harçlar': 'pantry', 'Sıvı Yağlar': 'pantry', 'Un': 'pantry',
  'Konserve': 'pantry', 'Zeytin': 'pantry', 'Bal': 'pantry', 'Reçel': 'pantry',
  'Gazlı İçecekler': 'drinks', 'Meyve Suyu': 'drinks', 'Su': 'drinks', 'Çay ve Bitki Çayları': 'drinks',
  'Kahve': 'drinks', 'Enerji İçecekleri': 'drinks',
  'Şarküteri': 'meat-deli', 'Beyaz Et': 'meat-deli', 'Kırmızı Et': 'meat-deli', 'Deniz Ürünleri': 'meat-deli',
  'Sebze': 'fruits-vegetables', 'Meyve': 'fruits-vegetables',
  'Hazır Yemekler': 'ready-food', 'Dondurulmuş': 'frozen', 'Dondurma': 'frozen',
  'Saç Bakım': 'personal-care', 'Makyaj': 'personal-care', 'Ağız Bakım': 'personal-care',
  'Parfüm ve Deodorant': 'personal-care', 'Tıraş Ürünleri': 'personal-care', 'Duş Banyo ve Sabun': 'personal-care',
  'Cilt Bakım': 'personal-care',
  'Çamaşır Temizlik Ürünleri': 'cleaning', 'Genel Temizlik Ürünleri': 'cleaning', 'Bulaşık Temizlik Ürünleri': 'cleaning',
  'Kağıt Ürünler': 'paper', 'Bebek': 'baby-kids', 'Anne Bebek': 'baby-kids', 'Pet Shop': 'pets',
  'Takviye Edici Gıda': 'supplements', 'Vitamin': 'supplements',
  'Ev ve Yaşam': 'home-living', 'Züccaciye': 'home-living', 'Küçük Ev Aletleri': 'home-living', 'Giyim': 'clothing',
};
const MF_MARKET = readFileSyncSafe('data/market.json');
function readFileSyncSafe(f) {
  try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; }
}
if (MF_MARKET && Array.isArray(MF_MARKET.offers) && MF_MARKET.offers.length) {
  const seen = new Set(data.offers.map((o) => o.id));
  for (const o of MF_MARKET.offers) {
    if (seen.has(o.id)) continue;
    data.offers.push({
      ...o,
      category: MF_CAT[o.category] || MF_CAT[o.sub_category] || 'other',
      valid: null,
      catalog: null,
    });
  }
  data.market_generated_at = MF_MARKET.generated_at;
}
const gen = new Date(data.generated_at);
// an offer whose own window has closed is not published at all
// The site's days are Istanbul days. A UTC slice calls a 02:30 Istanbul build
// yesterday's, which is the window where expired offers and the calendar disagreed
// with the reader's clock.
const istDay = (d = new Date()) => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const g = (k) => (p.find((x) => x.type === k) || {}).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
};
// A timestamp that will not parse gives null, not an exception.
const istDayOf = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? null : istDay(d); };
const TODAY = istDay();
const dropExpired = (list) => list.filter((o) => !(o.valid && o.valid.end && o.valid.end < TODAY));
// Kim Market's pictures are collected the same way Vatan's are: the file holds the
// bytes, the build writes them under our own origin, and only an offer that has no
// picture of its own takes the path. A missing or malformed file leaves every Kim
// card on the placeholder instead of failing the build.
const KIM_IMAGES = (() => {
  try { return JSON.parse(readFileSync('data/kim-images.json', 'utf8')); } catch { return null; }
})();
const KIM_FILE = (id) => (KIM_IMAGES && KIM_IMAGES.images && KIM_IMAGES.images[id] ? '/assets/kim/' + id + '.jpg' : null);

// A Kim card with a collected picture points at it; a card that already carries an
// image of its own keeps that one.
for (const o of data.offers) {
  if (o.store !== 'kimmarket') continue;
  if (String(o.image || '').trim()) continue;
  const kp = KIM_FILE(o.id);
  if (kp) o.image = kp;
}
data.offers = dropExpired(data.offers);
// The chains' list thumbnails are 95-216px wide and were being stretched by the card.
// Every stored URL is rewritten to the largest file that chain actually serves, which
// also fixes the offers already in the catalogue: the transform is part of the URL,
// so no re-scrape is needed for the chains where it applies.
let imageUpgraded = 0;
data.offers = data.offers.map((o) => {
  const big = largeImage(o.store, o.image);
  if (big && big !== o.image) imageUpgraded += 1;
  return big === o.image ? o : { ...o, image: big };
});
console.log(`images: ${imageUpgraded} offers now point at the chain's largest file`);
{
  const small = data.offers.filter((o) => (chainMaxWidth(o.store) || 9999) < 500).length;
  const byStore = {};
  for (const o of data.offers) {
    const m = chainMaxWidth(o.store);
    if (m && m < 500) byStore[o.store] = (byStore[o.store] || 0) + 1;
  }
  console.log(`images: ${small} offers are on chains that publish nothing wider than 500px ${JSON.stringify(byStore)}`);
}

// One product under two product codes is one card, not two. The rule and its guards
// live in scripts/ingest/dedupe.mjs; here it is applied to the catalogue the site is
// built from, so the pages, dist/data/offers.json and data/published.json all show
// the same set. What was removed is written down: the run log carries the count per
// store, data/dedupe-log.jsonl keeps the rows, and the pipeline's build step reads
// data/dedupe-last.json into its own record.
const DEDUPE = dedupeOffers(data.offers);
data.offers = DEDUPE.offers;
{
  const perStore = Object.entries(DEDUPE.byStore).sort((a, b) => b[1] - a[1]);
  const line = perStore.map(([st, n]) => `${st} ${n}`).join(', ');
  console.log(`duplicates: ${DEDUPE.removed.length} row(s) removed${line ? ` (${line})` : ''}`);
  const record = {
    at: new Date().toISOString(),
    removed: DEDUPE.removed.length,
    by_store: DEDUPE.byStore,
    rows: DEDUPE.removed,
  };
  writeFileSync('data/dedupe-last.json', JSON.stringify(record, null, 1));
  // The build runs once per language; one line per pipeline run is enough, and the
  // first pass is the one that writes it.
  const firstPass = (process.env.PAGES || 'ar,en,tr').split(',')[0] === 'ar';
  if (firstPass) appendFileSync('data/dedupe-log.jsonl', JSON.stringify(record) + '\n');
}

const LANGS = ['ar', 'en', 'tr', 'ru'];

// The legal pages are the approved text and nothing else: the manifest carries the
// wording for each page in each language, and an empty manifest means no legal page
// exists and no footer link points at one. Nothing here invents a sentence.
const LEGAL = (() => {
  try { return JSON.parse(readFileSync('data/legal.json', 'utf8')); } catch { return { pages: [] }; }
})();
const LEGAL_PAGES = Array.isArray(LEGAL.pages) ? LEGAL.pages.filter((p) => p && p.slug) : [];
const ONLY = (process.env.PAGES || 'ar,en,tr').split(',');
const CLEAN = process.env.CLEAN !== '0';
const MONTHS = {
  ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  tr: ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'],
  // Russian dates read "19 декабря", so these are the genitive forms a date takes,
  // not the dictionary names.
  ru: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
};

const T = {
  ar: {
    htmlLang: 'ar', dir: 'rtl', switchName: 'العربية', menu: 'القائمة', more: 'المزيد', pages: 'الصفحات',
    tagline: 'عروض السوبرماركت في تركيا في مكان واحد',
    h1: 'عروض السوبرماركت هذا الأسبوع في تركيا',
    h1store: (n) => `عروض ${n} هذا الأسبوع`,
    h1cat: (n) => `عروض ${n} هذا الأسبوع`,
    lead: 'نجمع كتالوجات السوبرماركت الأسبوعية من مواقع المتاجر الرسمية ونعرضها هنا بالعربية والإنجليزية والتركية: كل عرض بسعره وتاريخ قراءته.',
    weekOf: (s) => `أسبوع ${s}`,
    readLine: 'قُرئ في {d}',
    updated: 'آخر تحديث',
    offers: 'عرض',
    allStores: 'كل المتاجر', allCats: 'كل الأقسام',
    notFoundTitle: 'الصفحة غير موجودة', notFoundLead: 'الرابط الذي فتحته لم يعد موجوداً، أو لم يكن موجوداً أصلاً. ابحث عن المنتج، أو ابدأ من أحد المتاجر.',
    search: 'ابحث عن منتج…', sortSmart: 'الأنسب أولاً', sortDisc: 'أعلى خصم', sortAsc: 'الأرخص أولاً', sortDesc: 'الأغلى أولاً',
    loadMore: 'عرض المزيد', shown: 'عرض {n} من {m}', noResults: 'لا توجد عروض مطابقة.',
    disc: 'خصم', price: 'السعر', any: 'الكل', activeFilters: 'فلاتر مفعّلة', clearAll: 'مسح الكل',
    emptyWhy: 'لا توجد عروض تطابق {f}. جرّب تخفيف الفلاتر أو مسحها.',
    noSize: 'الحجم غير مذكور',
    archiveLink: 'أرشيف كتالوجات هذا المتجر',
    calendar: 'مواعيد الكتالوجات',
    priceIndex: 'مؤشر الأسعار',
    priceIndexScope: 'المؤشر يغطي متاجر السوبرماركت والصيدليات ومتاجر التنظيف فقط. متاجر الإلكترونيات والأثاث تبيع أشياء أخرى، ومتوسطها لا يُقارن بمتوسط سعر المنتج في السوبرماركت.',
    priceIndexLead: 'متوسط سعر المنتج الواحد: المنتجات التي ظهرت في كل أسبوع سجّلناه، لكل متجر على حدة، بسعر آخر أسبوع مسجّل. لا نضيف تقديراً ولا نقطة بداية من عندنا.',
    basedOnWeeks: 'مبني على {n}',
    weekOne: 'أسبوع واحد مسجّل',
    weeksMany: 'أسابيع مسجّلة',
    weekCol: 'الأسبوع',
    basketOf: 'متوسط {n} منتجاً', priceCountNote: 'كل بطاقة تعرض متوسط سعر المنتج الواحد في ذلك المتجر: المنتجات التي وردت في كل أسبوع مسجّل، بسعر آخر أسبوع مسجّل. الرقم ليس مجموع سلة.',
    needTwo: 'المقارنة تحتاج أسبوعاً ثانياً',
    changeCol: 'التغير',
    priceHistory: 'سعر هذا المنتج في الأسابيع السابقة',
    priceSince: 'التغير منذ أول أسبوع سجّلناه: {p}',
    myList: 'قائمتي',
    rubiCta: 'اسأل Rubi',
    searchWord: 'بحث',
    popularSearches: 'أكثر ما يُبحث عنه',
    qTitle: 'نتائج البحث عن «{q}»',
    qCount: '{n} نتيجة',
    qNone: 'مفيش نتيجة لـ«{q}». جرّب كلمة أقصر، أو ابدأ من قسم.',
    qMore: '{n} نتيجة كمان — ضيّق البحث بكلمة أوضح.',
    qMoreBtn: 'اعرض المزيد',
    addToList: 'أضف إلى القائمة',
    casePrice: 'سعر الكرتونة',
    noEndDate: 'تاريخ الانتهاء غير معلن',
    shareWhats: 'شارك على واتساب',
    baskets: 'سلال المناسبات',
    basketsLead: 'سلال جاهزة من عروض هذا الأسبوع: نختار الأرخص في كل صنف من أصناف السلة، ونعرض المجموع. السلة تُضاف إلى قائمتك بضغطة واحدة.',
    basketAdd: 'أضف السلة إلى قائمتي',
    basketTotal: 'المجموع',
    basketMissing: 'ناقص: {n}',
    basketMissingNamed: 'ناقص {n}: {w} — لا يوجد عرض مطابق هذا الأسبوع.',
    bestDeals: 'أقوى الخصومات',
    bestLead: 'أكبر نسب الخصم في كتالوجات هذا الأسبوع، ومعها سعر الوحدة حتى يُرى الخصم على حقيقته: نسبة كبيرة على عبوة صغيرة ليست دائماً أرخص.',
    bestRule: 'مرتبة بنسبة الخصم، ولا يظهر العرض إلا إذا كان له سعر وحدة معروف أو كان خصمه ٤٠٪ أو أكثر.',
    bestUnit: 'سعر الوحدة',
    altSame: 'أرخص عند {store}: {price}',
    altCat: 'أرخص في نفس القسم عند {store}: {price}',
    altUnitNote: 'لنفس الوحدة',
    altNone: 'لا يوجد أرخص منه في هذا الأسبوع',
    xTitle: 'نفس المنتج في سلاسل تانية',
    xNote: 'نفس المنتج بنفس الحجم، ومقارنته بسعر الوحدة: الكيلو أو اللتر.',
    xEqual: 'نفس السعر',
    xChip: 'نفس المنتج أرخص عند {store}: {price}',
    listTitle: 'قائمة مشترياتك',
    listLead: 'أضف ما تحتاجه من أي عرض، ونحسب لك تكلفة القائمة نفسها في كل متجر - ومن ينقصه صنف نقوله لك بدل أن نخمّن سعره.',
    storeWord: 'المتجر',
    publishesOn: 'أيام نتحقق من كتالوج جديد',
    lastRead: 'آخر قراءة',
    nextExpected: 'الكتالوج القادم المتوقع',
    offersWord: 'عرضاً',
    today: 'اليوم',
    calNote: 'هذه أيام الزحف عندنا لا مواعيد معلنة من المتجر: قد يقدّم المتجر كتالوجه أو يؤخره، ونتحقق كل يوم في الموعد.',
    storeNow: 'عروض المتجر اليوم',
    priceBands: { u50: 'أقل من 50 ₺', '50-100': '50–100 ₺', '100-200': '100–200 ₺', '200p': '200 ₺ وأكثر' },
    catalogue: 'كتالوج', weekDeals: 'عروض الأسبوع', storeDeals: 'عروض المتجر',
    endsOn: 'ينتهي {d}', priceReadOn: 'السعر في {d}', filter: 'فلترة', allOffers: 'كل العروض', sortBy: 'الترتيب', showAll: 'اعرض {n} عرضاً', close: 'إغلاق',
    rubiStrip: 'ابنِ سلتك حسب ميزانيتك', rubiKicker: 'مساعد الميزانية',
    disclaimer: 'الأسعار والصور كما نشرتها المتاجر في كتالوجاتها الرسمية. قد تتغير الأسعار أو تنتهي الكميات داخل المتجر، فتحقّق من السعر عند الشراء. هذا الموقع غير تابع لأي من المتاجر ولا يمثلها.',
    sources: 'المصادر', sourcesNote: 'نقرأ صفحات الكتالوج الرسمية لكل متجر في الأيام التي ينشر فيها كتالوجه، باحترام قواعد الزحف، ونحتفظ برابط المنتج وتاريخ الكتالوج مع كل عرض.',
    home: 'الرئيسية', stores: 'المتاجر', categories: 'الأقسام', footNote: 'أسعار بالليرة التركية (₺)',
    lastChecked: 'قُرئت من مواقع المتاجر',
  },
  en: {
    htmlLang: 'en', dir: 'ltr', switchName: 'English', menu: 'Menu', more: 'More', pages: 'Pages',
    tagline: 'Every Turkish supermarket deal in one place',
    h1: "This week's supermarket deals in Turkey",
    h1store: (n) => `${n} deals this week`,
    h1cat: (n) => `${n} deals this week`,
    lead: 'We read the weekly supermarket catalogues from the chains’ own sites and show them here in Arabic, English and Turkish: every offer with its price and the date we read it.',
    weekOf: (s) => `Week of ${s}`,
    readLine: 'Read on {d}',
    updated: 'Updated',
    offers: 'offers',
    allStores: 'All stores', allCats: 'All categories',
    notFoundTitle: 'Page not found', notFoundLead: 'The link you opened is gone, or it never existed. Search for the product, or start from one of the stores.',
    search: 'Search a product…', sortSmart: 'Best matches first', sortDisc: 'Biggest discount', sortAsc: 'Price: low to high', sortDesc: 'Price: high to low',
    loadMore: 'Show more', shown: 'Showing {n} of {m}', noResults: 'No offers match.',
    disc: 'Discount', price: 'Price', any: 'Any', activeFilters: 'Active filters', clearAll: 'Clear all',
    emptyWhy: 'No offers match {f}. Try loosening or clearing the filters.',
    noSize: 'Size not stated',
    archiveLink: "This store's catalogue archive",
    calendar: 'Catalogue calendar',
    priceIndex: 'Price index',
    priceIndexScope: 'The index covers supermarkets, pharmacies and household shops only. Electronics and furniture stores sell other things, and their average is not comparable with a supermarket product average.',
    priceIndexLead: 'The average price of one product: the products that appear in every week we recorded, per chain, at the last recorded week\u2019s price. No estimate and no baseline of our own.',
    basedOnWeeks: 'Based on {n}',
    weekOne: 'recorded week',
    weeksMany: 'recorded weeks',
    weekCol: 'Week',
    basketOf: 'mean over {n} products', priceCountNote: 'Each card shows that chain\u2019s average price for one product: the products it carried in every recorded week, at the last recorded week\u2019s price. It is not a basket total.',
    needTwo: 'a comparison needs a second week',
    changeCol: 'Change',
    priceHistory: 'This product in earlier weeks',
    priceSince: 'Change since the first week we recorded: {p}',
    myList: 'My list',
    rubiCta: 'Ask Rubi',
    searchWord: 'Search',
    popularSearches: 'What people search for',
    qTitle: 'Results for “{q}”',
    qCount: '{n} results',
    qNone: 'Nothing for “{q}”. Try a shorter word, or start from a category.',
    qMore: '{n} more results — narrow the search with a clearer word.',
    qMoreBtn: 'Show more',
    addToList: 'Add to list',
    casePrice: 'Case price',
    noEndDate: 'End date not announced',
    shareWhats: 'Share on WhatsApp',
    baskets: 'Occasion baskets',
    basketsLead: 'Ready baskets from this week\u2019s offers: we take the cheapest offer for each item in the basket and show the total. One tap puts the basket on your list.',
    basketAdd: 'Add the basket to my list',
    basketTotal: 'Total',
    basketMissing: 'missing: {n}',
    basketMissingNamed: 'missing {n}: {w} — no matching offer this week.',
    bestDeals: 'Biggest discounts',
    bestLead: 'The largest percentage discounts in this week\u2019s catalogues, each shown with its unit price, because a big percentage on a small pack is not always the cheaper buy.',
    bestRule: 'Ordered by discount. An offer appears when it has a known unit price or a discount of 40% or more.',
    bestUnit: 'Unit price',
    altSame: 'Cheaper at {store}: {price}',
    altCat: 'Cheaper in the same aisle at {store}: {price}',
    altUnitNote: 'for the same unit',
    altNone: 'Nothing cheaper this week',
    xTitle: 'Same product at other chains',
    xNote: 'The same product in the same pack, compared by unit price: per kilo or per litre.',
    xEqual: 'same price',
    xChip: 'Same product cheaper at {store}: {price}',
    listTitle: 'Your shopping list',
    listLead: 'Add what you need from any offer and we price the same list at every store - and say which store is missing an item instead of guessing its price.',
    storeWord: 'Store',
    publishesOn: 'Days we check for a new catalogue',
    lastRead: 'Last read',
    nextExpected: 'Expected next catalogue',
    offersWord: 'offers',
    today: 'today',
    calNote: 'These are our check days, not dates the store announced: a store can move its catalogue earlier or later, and we look again on the scheduled day.',
    storeNow: "This store's offers today",
    priceBands: { u50: 'under 50 ₺', '50-100': '50–100 ₺', '100-200': '100–200 ₺', '200p': '200 ₺ and up' },
    catalogue: 'Catalogue', weekDeals: "Week's deals", storeDeals: 'Store deals',
    endsOn: 'Ends {d}', priceReadOn: 'Price as of {d}', filter: 'Filter', allOffers: 'All offers', sortBy: 'Sort', showAll: 'Show {n} offers', close: 'Close',
    rubiStrip: 'build a basket to your budget', rubiKicker: 'Budget assistant',
    disclaimer: 'Prices and images are as published by the stores in their own catalogues. Prices can change or sell out in store, so check the price at the till. This site is not affiliated with, or endorsed by, any store.',
    sources: 'Sources', sourcesNote: 'We read each store’s official catalogue pages on the days it publishes them, respecting their crawl rules, and keep the product link and catalogue date with every offer.',
    home: 'Home', stores: 'Stores', categories: 'Categories', footNote: 'Prices in Turkish lira (₺)',
    lastChecked: 'Read from the stores’ own sites',
  },
  tr: {
    htmlLang: 'tr', dir: 'ltr', switchName: 'Türkçe', menu: 'Menü', more: 'Diğer', pages: 'Sayfalar',
    tagline: 'Türkiye’deki market fırsatları tek yerde',
    h1: 'Bu haftanın market fırsatları',
    h1store: (n) => `${n} bu haftanın fırsatları`,
    h1cat: (n) => `${n} fırsatları`,
    lead: 'Haftalık market kataloglarını marketlerin kendi sitelerinden okuyup burada Arapça, İngilizce ve Türkçe gösteriyoruz: her fırsat fiyatı, gramajı ve okunma tarihiyle.',
    weekOf: (s) => `${s} haftası`,
    readLine: '{d} tarihinde okundu',
    updated: 'Güncellendi',
    offers: 'ürün',
    allStores: 'Tüm marketler', allCats: 'Tüm kategoriler',
    notFoundTitle: 'Sayfa bulunamadı', notFoundLead: 'Açtığınız bağlantı artık yok ya da hiç var olmadı. Ürünü arayın veya marketlerden birinden başlayın.',
    search: 'Ürün ara…', sortSmart: 'Öne çıkanlar', sortDisc: 'En yüksek indirim', sortAsc: 'Fiyat: artan', sortDesc: 'Fiyat: azalan',
    loadMore: 'Daha fazla', shown: '{n} / {m} gösteriliyor', noResults: 'Eşleşen fırsat yok.',
    disc: 'İndirim', price: 'Fiyat', any: 'Tümü', activeFilters: 'Aktif filtreler', clearAll: 'Tümünü temizle',
    emptyWhy: '{f} için fırsat yok. Filtreleri gevşetmeyi veya temizlemeyi deneyin.',
    noSize: 'Boyut belirtilmemiş',
    archiveLink: 'Bu marketin katalog arşivi',
    calendar: 'Katalog takvimi',
    priceIndex: 'Fiyat endeksi',
    priceIndexScope: 'Endeks yalnızca marketleri, kişisel bakım ve temizlik mağazalarını kapsar. Elektronik ve mobilya mağazaları başka ürünler satar; ortalamaları market ürün ortalamasıyla karşılaştırılamaz.',
    priceIndexLead: 'Tek bir ürünün ortalama fiyatı: kaydettiğimiz her haftada görünen ürünler, zincir bazında, son kaydedilen haftanın fiyatıyla. Kendi tahminimizi veya başlangıç noktamızı eklemiyoruz.',
    basedOnWeeks: '{n} haftaya dayanıyor',
    weekOne: 'kayıtlı hafta',
    weeksMany: 'kayıtlı hafta',
    weekCol: 'Hafta',
    basketOf: '{n} ürünün ortalaması', priceCountNote: 'Her kart o marketin tek ürün için ortalama fiyatını gösterir: kaydedilen her haftada taşıdığı ürünler, son kaydedilen haftanın fiyatıyla. Sepet toplamı değildir.',
    needTwo: 'karşılaştırma ikinci bir hafta ister',
    changeCol: 'Değişim',
    priceHistory: 'Bu ürünün önceki haftalardaki fiyatı',
    priceSince: 'Kaydettiğimiz ilk haftadan bu yana değişim: {p}',
    myList: 'Listem',
    rubiCta: "Rubi'ye sor",
    searchWord: 'Arama',
    popularSearches: 'En çok arananlar',
    qTitle: '“{q}” için sonuçlar',
    qCount: '{n} sonuç',
    qNone: '“{q}” için sonuç yok. Daha kısa bir kelime deneyin ya da bir kategoriden başlayın.',
    qMore: '{n} sonuç daha var — daha belirgin bir kelimeyle daraltın.',
    qMoreBtn: 'Daha fazla göster',
    addToList: 'Listeye ekle',
    casePrice: 'Koli fiyatı',
    noEndDate: 'Bitiş tarihi açıklanmadı',
    shareWhats: "WhatsApp'ta paylaş",
    baskets: 'Fırsat sepetleri',
    basketsLead: 'Bu haftanın fırsatlarından hazır sepetler: sepetin her kalemi için en ucuz fırsatı alıyoruz ve toplamı gösteriyoruz. Tek dokunuşla listenize eklenir.',
    basketAdd: 'Sepeti listeme ekle',
    basketTotal: 'Toplam',
    basketMissing: 'eksik: {n}',
    basketMissingNamed: 'eksik {n}: {w} — bu hafta uyan fırsat yok.',
    bestDeals: 'En yüksek indirimler',
    bestLead: 'Bu haftanın kataloglarındaki en yüksek yüzde indirimleri, birim fiyatıyla birlikte: küçük paketteki büyük yüzde her zaman daha ucuz değildir.',
    bestRule: 'İndirime göre sıralı. Bir fırsat, birim fiyatı biliniyorsa veya indirimi %40 ve üzerindeyse listelenir.',
    bestUnit: 'Birim fiyat',
    altSame: '{store} daha ucuz: {price}',
    altCat: 'Aynı reyonda daha ucuz, {store}: {price}',
    altUnitNote: 'aynı birim için',
    altNone: 'Bu hafta daha ucuzu yok',
    xTitle: 'Aynı ürün diğer marketlerde',
    xNote: 'Aynı ürün, aynı boyut; birim fiyatla karşılaştırıldı: kilo veya litre başına.',
    xEqual: 'aynı fiyat',
    xChip: 'Aynı ürün {store} marketinde daha ucuz: {price}',
    listTitle: 'Alışveriş listeniz',
    listLead: 'İhtiyacınızı herhangi bir fırsattan ekleyin; aynı listenin her marketteki tutarını hesaplıyoruz - bir ürünü olmayan marketi tahmin etmek yerine söylüyoruz.',
    storeWord: 'Market',
    publishesOn: 'Yeni katalog kontrol günlerimiz',
    lastRead: 'Son okuma',
    nextExpected: 'Beklenen sonraki katalog',
    offersWord: 'fırsat',
    today: 'bugün',
    calNote: 'Bunlar marketin ilan ettiği tarihler değil, bizim kontrol günlerimiz: market kataloğunu öne veya geriye alabilir; planlanan günde yeniden bakıyoruz.',
    storeNow: 'Bu marketin güncel fırsatları',
    priceBands: { u50: '50 ₺ altı', '50-100': '50–100 ₺', '100-200': '100–200 ₺', '200p': '200 ₺ ve üzeri' },
    catalogue: 'Katalog', weekDeals: 'Haftanın Fırsatları', storeDeals: 'Fırsat Ürünleri',
    endsOn: "{d} tarihine kadar", priceReadOn: "{d} fiyatı", filter: 'Filtrele', allOffers: 'Tüm fırsatlar', sortBy: 'Sırala', showAll: '{n} fırsatı göster', close: 'Kapat',
    rubiStrip: 'bütçene göre sepet kur', rubiKicker: 'Bütçe asistanı',
    disclaimer: 'Fiyatlar ve görseller marketlerin kendi kataloglarında yayınladığı gibidir. Fiyatlar değişebilir veya stok bitebilir; kasada kontrol edin. Bu site hiçbir markete bağlı değildir.',
    sources: 'Kaynaklar', sourcesNote: 'Her marketin resmî katalog sayfalarını kataloğunu yayımladığı günlerde, tarama kurallarına uyarak okuyoruz; her fırsatla birlikte ürün bağlantısını ve katalog tarihini saklıyoruz.',
    home: 'Ana sayfa', stores: 'Marketler', categories: 'Kategoriler', footNote: 'Fiyatlar Türk lirası (₺)',
    lastChecked: 'Marketlerin kendi sitelerinden okundu',
  },
}
// Russian: written for this site, reviewed against the English map key by key.
T.ru = {
 "htmlLang": "ru",
 "dir": "ltr",
 "switchName": "Русский",
 "menu": "Меню",
 "more": "Ещё",
 "pages": "Страницы",
 "tagline": "Все акции турецких супермаркетов в одном месте",
 "h1": "Акции супермаркетов в Турции на этой неделе",
 "lead": "Мы читаем недельные каталоги супермаркетов на их собственных сайтах и показываем их здесь на арабском, английском, турецком и русском: каждая акция с ценой и датой каталога. Ссылка ведёт на товар у самого магазина.",
 "readLine": "Прочитано {d}",
 "updated": "Обновлено",
 "offers": "акций",
 "allStores": "Все магазины",
 "allCats": "Все категории",
 "notFoundTitle": "Страница не найдена",
 "notFoundLead": "Ссылка устарела или её никогда не было. Найдите товар через поиск или начните с одного из магазинов.",
 "search": "Найти товар…",
 "sortSmart": "Сначала подходящие",
 "sortDisc": "Самая большая скидка",
 "sortAsc": "Цена: по возрастанию",
 "sortDesc": "Цена: по убыванию",
 "loadMore": "Показать ещё",
 "shown": "Показано {n} из {m}",
 "noResults": "Подходящих акций нет.",
 "disc": "Скидка",
 "price": "Цена",
 "any": "Любая",
 "activeFilters": "Выбранные фильтры",
 "clearAll": "Сбросить всё",
 "emptyWhy": "Нет акций по условию {f}. Попробуйте ослабить или сбросить фильтры.",
 "noSize": "Объём не указан",
 "archiveLink": "Архив каталогов этого магазина",
 "calendar": "Календарь каталогов",
 "priceIndex": "Индекс цен",
 "priceIndexScope": "Индекс охватывает только супермаркеты, аптеки и магазины бытовой химии. Магазины электроники и мебели продают другое, и их средняя цена несравнима со средней ценой продукта в супермаркете.",
 "priceIndexLead": "Средняя цена одного товара: товары, которые были в каждом записанном нами недельном каталоге, по каждой сети, по цене последней записанной недели. Без оценок и без догадок.",
 "basedOnWeeks": "На основе {n}",
 "weekOne": "записанной недели",
 "weeksMany": "записанных недель",
 "weekCol": "Неделя",
 "basketOf": "в среднем по {n} товарам",
 "priceCountNote": "На каждой карточке — средняя цена одного товара в этой сети: товары, которые были у неё в каждой записанной неделе, по цене последней недели. Это не сумма корзины.",
 "needTwo": "для сравнения нужна вторая неделя",
 "changeCol": "Изменение",
 "priceHistory": "Этот товар в прошлые недели",
 "priceSince": "Изменение с первой записанной нами недели: {p}",
 "myList": "Мой список",
 "rubiCta": "Спросить Rubi",
 "searchWord": "Поиск",
 "popularSearches": "Что чаще всего ищут",
 "qTitle": "Результаты по «{q}»",
 "qCount": "{n} результатов",
 "qNone": "По «{q}» ничего нет. Попробуйте слово короче или начните с категории.",
 "qMore": "Ещё {n} результатов — уточните запрос.",
 "qMoreBtn": "Показать ещё",
 "addToList": "Добавить в список",
 "casePrice": "Цена за коробку",
 "noEndDate": "Дата окончания не объявлена",
 "shareWhats": "Поделиться в WhatsApp",
 "baskets": "Готовые корзины",
 "basketsLead": "Готовые корзины из акций этой недели: для каждого товара мы берём самое дешёвое предложение и показываем итог. Одно нажатие — и корзина в вашем списке.",
 "basketAdd": "Добавить корзину в мой список",
 "basketTotal": "Итого",
 "basketMissing": "не хватает: {n}",
 "basketMissingNamed": "не хватает {n}: {w} — подходящей акции на этой неделе нет.",
 "bestDeals": "Самые большие скидки",
 "bestLead": "Самые большие скидки в процентах в каталогах этой недели, каждая с ценой за единицу: большая скидка на маленькую упаковку не всегда выгоднее.",
 "bestRule": "Отсортировано по скидке. Акция попадает сюда, если у неё известна цена за единицу или скидка 40% и больше.",
 "bestUnit": "Цена за единицу",
 "altSame": "Дешевле в {store}: {price}",
 "altCat": "Дешевле в той же категории в {store}: {price}",
 "altUnitNote": "за ту же единицу",
 "altNone": "На этой неделе дешевле нет",
 "xTitle": "Тот же товар в других сетях",
 "xNote": "Тот же товар в той же упаковке, сравнение по цене за единицу: за килограмм или за литр.",
 "xEqual": "та же цена",
 "xChip": "Тот же товар дешевле в {store}: {price}",
 "listTitle": "Ваш список покупок",
 "listLead": "Добавляйте нужное из любой акции — мы посчитаем тот же список в каждом магазине и скажем, где какого товара нет, вместо того чтобы придумывать цену.",
 "storeWord": "Магазин",
 "publishesOn": "Дни, когда мы проверяем новый каталог",
 "lastRead": "Последнее чтение",
 "nextExpected": "Ожидаемый следующий каталог",
 "offersWord": "акций",
 "today": "сегодня",
 "calNote": "Это дни наших проверок, а не даты, объявленные магазином: каталог может выйти раньше или позже, и мы смотрим снова в назначенный день.",
 "storeNow": "Акции этого магазина сегодня",
 "priceBands": {
  "u50": "до 50 ₺",
  "50-100": "50–100 ₺",
  "100-200": "100–200 ₺",
  "200p": "от 200 ₺"
 },
 "catalogue": "Каталог",
 "weekDeals": "Акции недели",
 "storeDeals": "Акции магазина",
 "endsOn": "До {d}",
 "priceReadOn": "Цена на {d}",
 "filter": "Фильтр",
 "allOffers": "Все акции",
 "sortBy": "Сортировка",
 "showAll": "Показать {n} акций",
 "close": "Закрыть",
 "rubiStrip": "соберу корзину по вашему бюджету",
 "rubiKicker": "Помощник по бюджету",
 "disclaimer": "Цены и изображения — как их опубликовали сами магазины в своих каталогах. Цена может измениться или товар закончиться, поэтому сверяйтесь с ценой на кассе. Сайт не продаёт товары.",
 "sources": "Источники",
 "sourcesNote": "Мы читаем официальные страницы каталогов каждого магазина в дни их публикации, соблюдая правила обхода, и сохраняем ссылку на товар и дату каталога вместе с каждой акцией.",
 "home": "Главная",
 "stores": "Магазины",
 "categories": "Категории",
 "footNote": "Цены в турецких лирах (₺)",
 "lastChecked": "Прочитано с сайтов самих магазинов"
};
// Three entries in this map are functions, so they cannot come from the JSON the rest
// was written in. Russian keeps the store or category name as it is.
T.ru.h1store = (n) => `Акции ${n} на этой неделе`;
T.ru.h1cat = (n) => `Акции «${n}» на этой неделе`;
T.ru.weekOf = (s) => `Неделя ${s}`;

;

const STORES = [
  { id: 'bim', name: 'BİM', url: 'https://www.bim.com.tr/Categories/100/aktuel-urunler.aspx', catalogNote: { ar: 'كتالوج أكتويل', en: 'Aktüel catalogue', tr: 'Aktüel katalog' } },
  { id: 'sok', name: 'Şok', url: 'https://www.sokmarket.com.tr/indirimli-urunler-cms-pl1', catalogNote: { ar: 'عروض الأسبوع', en: "Week's deals", tr: 'Haftanın Fırsatları' } },
  { id: 'bizimtoptan', name: 'Bizim Toptan', url: 'https://www.bizimtoptan.com.tr/gorulmemis-firsatlar', catalogNote: { ar: 'منتجات الفرص', en: 'Deal products', tr: 'Fırsat Ürünleri' } },
  { id: 'a101', name: 'A101', url: 'https://www.a101.com.tr/aktuel-katalog/', catalogNote: { ar: 'كتالوج أكتويل', en: 'Aktüel catalogue', tr: 'Aktüel katalog' } },
  { id: 'migros', name: 'Migros', url: 'https://www.migros.com.tr/tum-indirimli-urunler-dt-0', catalogNote: { ar: 'كتالوج ميجروس', en: 'Migros catalogue', tr: 'Migros katalog' } },
  { id: 'carrefoursa', name: 'CarrefourSA', url: 'https://www.carrefoursa.com/firsatlar/c/9002', catalogNote: { ar: 'كتالوج كارفور', en: 'CarrefourSA catalogue', tr: 'CarrefourSA katalog' } },
  { id: 'tarimkredi', name: 'Tarım Kredi', url: 'https://www.tkkoop.com.tr/haftalik-kampanyalar', catalogNote: { ar: 'عروض كوب ماركت الأسبوعية', en: 'Weekly Koop Market campaigns', tr: 'Haftalık Koop Market kampanyaları' } },
  { id: 'yunus', name: 'Yunus Market', url: 'https://www.yunusonline.com/', catalogNote: { ar: 'أسعار Yunus أونلاين', en: 'Yunus Online prices', tr: 'Yunus Online fiyatları' } },
  { id: 'hakmar', name: 'Hakmar', url: 'https://hakmar.com.tr/indirim/', catalogNote: { ar: 'نشرة الخصومات', en: 'Discount bulletin', tr: 'İndirim bülteni' } },
  { id: 'happy', name: 'Happy Center', url: 'https://www.happycenter.com.tr/aktuel', catalogNote: { ar: 'عروض الأسبوع', en: "Week's offers", tr: 'Haftanın fırsatları' } },
  { id: 'rossmann', name: 'Rossmann', url: 'https://www.rossmann.com.tr/indirimli-urunler', catalogNote: { ar: 'أسعار روسمان', en: 'Rossmann prices', tr: 'Rossmann fiyatları' } },
  { id: 'hakmarexpress', name: 'Hakmar Express', url: 'https://www.hakmarexpress.com.tr/', catalogNote: { ar: 'أسعار أونلاين من Hakmar Express', en: 'Hakmar Express online prices', tr: 'Hakmar Express online fiyatları' } },
  { id: 'gratis', name: 'Gratis', url: 'https://www.gratis.com/kampanyalar', catalogNote: { ar: 'أسعار Gratis', en: 'Gratis prices', tr: 'Gratis fiyatları' } },
  { id: 'mopas', name: 'Mopaş', url: 'https://www.mopas.com.tr/kataloglar', catalogNote: { ar: 'كتالوج موباش', en: 'Mopaş catalogue', tr: 'Mopaş katalog' } },
  { id: 'kimmarket', name: 'Kim Market', url: 'https://www.kimmarket.com/kurumsal/kim-insert.html', catalogNote: { ar: 'كتالوج كيم', en: 'Kim Market insert', tr: 'Kim insert' } },
  { id: 'macrocenter', name: 'Macrocenter', url: 'https://www.macrocenter.com.tr/tum-indirimli-urunler', catalogNote: { ar: 'عروض ماكروسنتر', en: 'Macrocenter deals', tr: 'Macrocenter indirimleri' } },
  { id: 'gurmar', name: 'Gürmar', url: 'https://www.gurmar.com.tr/katalog-indirimleri-l', catalogNote: { ar: 'عروض غورمار', en: 'Gürmar catalogue deals', tr: 'Gürmar katalog indirimleri' } },
  { id: 'ikea', name: 'IKEA', url: 'https://www.ikea.com.tr/sayfalar/kis-indirimi', catalogNote: { ar: 'تخفيضات IKEA', en: 'IKEA sale', tr: 'IKEA indirimi' } },
  { id: 'watsons', name: 'Watsons', url: 'https://www.watsons.com.tr/', catalogNote: { ar: 'أسعار المتجر', en: 'Store prices', tr: 'Mağaza fiyatları' } },
  { id: 'teknosa', name: 'Teknosa', url: 'https://www.teknosa.com/tekno-firsat', catalogNote: { ar: 'عروض تكنوسا', en: 'Tekno Fırsat offers', tr: 'Tekno Fırsat' } },
  { id: 'vatan', name: 'Vatan Bilgisayar', url: 'https://www.vatanbilgisayar.com/kampanya', catalogNote: { ar: 'عروض فاتان', en: 'Vatan campaigns', tr: 'Vatan kampanyaları' } },
  // Onur's insert is read by OCR and kept in data/onurmarket.json, so it needs its
  // store page like every other chain: without this line its offers were in the data
  // and its /store/ URL answered 404.
  { id: 'onurmarket', name: 'Onur Market', url: 'https://kurumsal.onurmarket.com/tr/kampanyalar/insertlerimiz?region=istanbul', catalogNote: { ar: 'كتالوج أونور', en: 'Onur insert', tr: 'Onur insert' } },
  // Metro's insert prints unit prices, not pack prices: every price is per 100 g,
  // so the card and the offer page have to say so or the number reads as a pack.
  { id: 'metro', name: 'Metro', url: 'https://brosurler.metro-tr.com/', catalogNote: { ar: 'كتالوج Metro - الأسعار أسعار وحدة (لكل 100 جم)', en: 'Metro catalogue - prices are unit prices per 100 g', tr: 'Metro kataloğu - fiyatlar 100 g birim fiyatıdır' } },
  // Koçtaş is not a grocer: it belongs in the diverse group, away from the basket
  // comparisons, so a basket of food never picks up a drill.
  { id: 'koctas', name: 'Koçtaş', url: 'https://www.koctas.com.tr/firsat-urunleri', group: 'diverse', catalogNote: { ar: 'عروض Koçtaş', en: 'Koçtaş deals', tr: 'Koçtaş fırsatları' } },
];

// Russian names for the same catalogue lines. Added here, beside the stores, so a
// new chain needs its Russian note in the same edit as the others.
const RU_STORE_NOTES = {
  bim: 'Актуальный каталог', sok: 'Акции недели', bizimtoptan: 'Товары по акции',
  a101: 'Актуальный каталог', migros: 'Каталог Migros', carrefoursa: 'Каталог CarrefourSA',
  tarimkredi: 'Недельные кампании Koop Market', yunus: 'Цены интернет-магазина Yunus',
  macrocenter: 'Скидки Macrocenter', gurmar: 'Скидки по каталогу Gürmar', ikea: 'Распродажа IKEA',
  hakmar: 'Бюллетень скидок', happy: 'Акции недели', rossmann: 'Цены Rossmann',
  hakmarexpress: 'Цены Hakmar Express онлайн', gratis: 'Цены Gratis', mopas: 'Каталог Mopaş',
  kimmarket: 'Каталог Kim Market', watsons: 'Цены магазина', teknosa: 'Акции Tekno Fırsat',
  vatan: 'Кампании Vatan', onurmarket: 'Каталог Onur Market',
  metro: 'Каталог Metro (цена за 100 г)',
  koctas: 'Акции Koçtaş',
};
for (const st of STORES) if (st.catalogNote && RU_STORE_NOTES[st.id]) st.catalogNote.ru = RU_STORE_NOTES[st.id];
const STORE_BY_ID = Object.fromEntries(STORES.map((x) => [x.id, x]));
// Every chain the site knows, or the badge prints the word "undefined": a card from
// Gürmar (gurmar) shipped on the live home page on 19 Dec with exactly that label.
const STORE_BADGE = { mopas: 'Mopaş', bim: 'BİM', sok: 'Şok', bizimtoptan: 'Bizim Toptan', a101: 'A101', migros: 'Migros',
  carrefoursa: 'CarrefourSA', tarimkredi: 'Tarım Kredi', hakmar: 'Hakmar', happy: 'Happy Center', gratis: 'Gratis',
  watsons: 'Watsons', teknosa: 'Teknosa', vatan: 'Vatan Bilgisayar', rossmann: 'Rossmann', hakmarexpress: 'Hakmar Express',
  kimmarket: 'Kim Market', yunus: 'Yunus Market', gurmar: 'Gürmar', macrocenter: 'Macrocenter', ikea: 'IKEA', metro: 'Metro', koctas: 'Koçtaş',
  onur: 'Onur', file: 'File', sec: 'Seç', onurmarket: 'Onur Market' };
// A badge is never blank: an unknown id falls back to the store's own name from the
// data rather than to the string "undefined".
const badgeName = (o) => STORE_BADGE[o.store] || (STORE_BY_ID[o.store] && STORE_BY_ID[o.store].name) || o.store;
const ACTIVE_STORES = () => STORES.filter((st) => data.offers.some((o) => o.store === st.id));

// Chains we present but do not read at product level. Each URL is the chain's
// own catalogue page where one exists and its official site otherwise; every
// link was opened and confirmed to be the chain's own page.
const CHAINS = [
  { id: 'a101', name: 'A101', acc: '#0E7BC4', url: 'https://www.a101.com.tr/aktuel-katalog/' },
  { id: 'migros', name: 'Migros', acc: '#EE4023', url: 'https://www.migros.com.tr/tum-indirimli-urunler-dt-0' },
  { id: 'carrefoursa', name: 'CarrefourSA', acc: '#004E9F', url: 'https://www.carrefoursa.com/kataloglar' },
  { id: 'hakmar', name: 'Hakmar', acc: '#E30613', url: 'https://hakmar.com.tr/indirim/' },
  { id: 'metro', name: 'Metro', acc: '#003D7D', url: 'https://www.metro-tr.com/brans-kataloglari' },
  { id: 'bizimtoptan', name: 'Bizim Toptan', acc: '#E4002B', url: 'https://www.bizimtoptan.com.tr/' },
  { id: 'gratis', name: 'Gratis', acc: '#E6007E', url: 'https://www.gratis.com/kampanyalar' },
  { id: 'watsons', name: 'Watsons', acc: '#00A0A0', url: 'https://www.watsons.com.tr/' },
  { id: 'rossmann', name: 'Rossmann', acc: '#E2001A', url: 'https://www.rossmann.com.tr/kataloglar' },
  { id: 'teknosa', name: 'Teknosa', acc: '#F07C00', url: 'https://www.teknosa.com/tekno-firsat' },
  { id: 'vatan', name: 'Vatan Bilgisayar', acc: '#D6001C', url: 'https://www.vatanbilgisayar.com/kampanya' },
  { id: 'onur', name: 'Onur Market', acc: '#00843D', url: 'https://www.onurmarket.com/aktuel' },
  { id: 'kimmarket', name: 'Kim Market', acc: '#D81E05', url: 'https://www.kimmarket.com/' },
  { id: 'file', name: 'File Market', acc: '#F5A200', url: 'https://www.file.com.tr/' },
  { id: 'mopas', name: 'Mopaş', acc: '#C4122F', url: 'https://www.mopas.com.tr/kataloglar' },
  { id: 'sec', name: 'Seç Market', acc: '#004A99', url: 'https://www.secmarket.com.tr/' },
  { id: 'happy', name: 'Happy Center', acc: '#E4002B', url: 'https://www.happycenter.com.tr/aktuel' },
  { id: 'yunus', name: 'Yunus Market', acc: '#1B5FA8', url: 'https://www.yunusonline.com/' },
];

const BRAND = (() => { try { return JSON.parse(readFileSync('data/brand.json', 'utf8')); } catch { return { ar: 'Aktüel Vitrin', en: 'Aktüel Vitrin', tr: 'Aktüel Vitrin' }; } })();

const CHAIN_T = {
  ar: { h: 'كل المتاجر', note: 'كل متاجر تركيا في مكان واحد. البطاقات المعلّمة بـ«صفحاتنا» تفتح صفحات العروض عندنا. بقية المتاجر قادمة قريبًا.', coming: 'قادمة قريبًا', open: 'كتالوج المتجر', ours: 'صفحاتنا', offer: 'عرضًا', all: 'كل المتاجر' },
  en: { h: 'Every store', note: 'Every Turkish chain in one place. Cards marked “Our offer pages” open the offer pages we publish here. The rest are coming soon.', coming: 'Coming soon', open: 'Store catalogue', ours: 'Our offer pages', offer: 'offers', all: 'All stores' },
  tr: { h: 'Tüm marketler', note: 'Tüm Türkiye marketleri tek yerde. “Fırsat sayfalarımız” yazan kartlar bizim yayımladığımız fırsat sayfalarını açar. Diğer marketler yakında.', coming: 'Yakında', open: 'Market kataloğu', ours: 'Fırsat sayfalarımız', offer: 'fırsat', all: 'Tüm marketler' },
}
// Russian for the chain section.
CHAIN_T.ru = {
 "h": "Все магазины",
 "note": "Все турецкие сети в одном месте. Карточки с пометкой «наши страницы» открывают страницы акций, которые публикуем мы. Остальные сети — скоро.",
 "coming": "Скоро",
 "open": "Каталог магазина",
 "ours": "наши страницы",
 "offer": "акций",
 "all": "Все магазины"
};
;

function chainsHTML(lang) {
  const ct = CHAIN_T[lang];
  const mine = ACTIVE_STORES().map((st) => {
    const n = data.offers.filter((o) => o.store === st.id).length;
    return `<a class="chain chain-ours" href="${esc(pathFor({ kind: 'store', store: st.id }, lang))}"><span class="chain-mark">${esc(st.name)}</span><span class="chain-meta"><b>${n}</b> ${esc(ct.offer)}</span><span class="chain-note">${esc(ct.ours)}<svg class="ic-int" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></span></a>`;
  }).join('');
  // A chain with no offers of ours is not a card. A card that leaves our site for the
  // chain's own catalogue sits under our branding and sends a visitor to another shop;
  // a card that opens nothing is the same promise broken. So the chains we do not read
  // are named in plain text under a "coming" line, and nothing more.
  const covered = new Set(ACTIVE_STORES().map((st) => st.id));
  const rest = CHAINS.filter((c) => !covered.has(c.id));
  const coming = rest.length
    ? `<div class="chains-coming"><span class="chains-coming-label">${esc(ct.coming)}</span>${rest.map((c) => `<span class="chain-name">${esc(c.name)}</span>`).join('')}</div>`
    : '';
  return `<section class="chains" id="chains"><div class="chains-head"><h2>${esc(ct.h)}</h2><p class="small">${esc(ct.note)}</p></div><div class="chain-grid">${mine}</div>${coming}</section>`;
}

const CHAT_API = 'https://aktuel-vitrin-api.ahmedinistanbul.workers.dev';
const CHAT_T = {
  ar: {
    h: 'قل ميزانيتك، ونبني لك سلة من عروض هذا الأسبوع',
    lead: 'اكتب ميزانيتك والمدة، وسنجمع لك سلة من العروض الحقيقية في الموقع. تابع بـ«أرخص» أو «بدون مشروبات» أو «من شوك فقط» وستتعدل السلة نفسها.',
    budget: 'الميزانية (₺)', period: 'المدة', day: 'يوم', week: 'أسبوع', month: 'شهر',
    placeholder: 'مثال: 500 ليرة لأسبوع، بدون لحوم', send: 'ابنِ السلة', thinking: 'أبني السلة…',
    total: 'الإجمالي', budgetWord: 'الميزانية', left: 'باقي', items: 'منتج', leftOut: 'لم يتسع له',
    empty: 'لا توجد منتجات بهذه الميزانية.', needBudget: 'اكتب الميزانية أولاً.',
    suggestions: ['سلة أسبوع بـ 500 ليرة', 'أرخص سلة بـ 200 ليرة ليوم', 'شهر بـ 2000 ليرة بدون ألبان'],
    err: 'حدث خطأ، جرّب مرة أخرى.', cheaperAt: 'أرخص في', alsoAt: 'أيضاً في',
    alternatives: 'بدائل أرخص', fits: 'يدخل في الميزانية', stillOver: 'ما زال فوق الميزانية',
    restored: 'هذه سلتك السابقة، تابع منها.',
    askPh: 'اسأل روبي…', askSend: 'اسأل', askThink: 'أفكر…', askErr: 'مش قادر أرد دلوقتي، جرّب تاني.', askHint: 'مثال: إيه أرخص بديل للبن؟', answer: 'إجابة روبي',
  },
  en: {
    h: 'Tell me your budget, and I build a basket from this week’s offers',
    lead: 'Set a budget and a period and you get a basket of real offers from this site. Then say "cheaper", "no drinks" or "only Şok" and the same basket changes with you.',
    budget: 'Budget (₺)', period: 'Period', day: 'Day', week: 'Week', month: 'Month',
    placeholder: 'e.g. 500 lira for a week, no meat', send: 'Build the basket', thinking: 'Building…',
    total: 'Total', budgetWord: 'Budget', left: 'Left', items: 'items', leftOut: 'Did not fit',
    empty: 'Nothing fits that budget.', needBudget: 'Enter a budget first.',
    suggestions: ['A week for 500 lira', 'Cheapest day basket for 200 lira', 'A month for 2000 lira, no dairy'],
    err: 'Something went wrong, try again.', cheaperAt: 'Cheaper at', alsoAt: 'Also at',
    alternatives: 'Cheaper alternatives', fits: 'fits the budget', stillOver: 'still over budget',
    restored: 'This is your last basket, carry on from it.',
    askPh: 'Ask Rubi…', askSend: 'Ask', askThink: 'Thinking…', askErr: 'I could not answer just now, try again.', askHint: 'e.g. what is the cheapest coffee alternative?', answer: 'Rubi',
  },
  tr: {
    h: 'Bütçeni söyle, bu haftanın fırsatlarından sepet kuralım',
    lead: 'Bütçeni ve süreyi yaz; sitedeki gerçek fırsatlardan sepet kuruyoruz. Sonra "daha ucuz", "içecek yok" ya da "sadece Şok" de, aynı sepet ona göre değişsin.',
    budget: 'Bütçe (₺)', period: 'Süre', day: 'Gün', week: 'Hafta', month: 'Ay',
    placeholder: 'örn. bir hafta için 500 lira, etsiz', send: 'Sepeti kur', thinking: 'Kuruyorum…',
    total: 'Toplam', budgetWord: 'Bütçe', left: 'Kalan', items: 'ürün', leftOut: 'Sığmayanlar',
    empty: 'Bu bütçeye ürün yok.', needBudget: 'Önce bütçeyi yaz.',
    suggestions: ['500 liralık haftalık sepet', '200 liraya en ucuz günlük sepet', '2000 liralık aylık, sütsüz'],
    err: 'Bir hata oldu, tekrar dene.', cheaperAt: 'Daha ucuz:', alsoAt: 'Ayrıca',
    alternatives: 'Daha ucuz alternatifler', fits: 'bütçeye giriyor', stillOver: 'hâlâ bütçe üstü',
    restored: 'Bu son sepetin, buradan devam et.',
    askPh: 'Rubi’ye sor…', askSend: 'Sor', askThink: 'Düşünüyorum…', askErr: 'Şu an cevap veremedim, tekrar dene.', askHint: 'örn. en ucuz kahve alternatifi ne?', answer: 'Rubi',
  },
}
// Russian: written for this site, reviewed against the English map key by key.
CHAT_T.ru = {
 "h": "Скажите бюджет — и я соберу корзину из акций этой недели",
 "lead": "Задайте бюджет и срок, и вы получите корзину из настоящих акций с этого сайта. Потом скажите «дешевле», «без напитков» или «только Şok» — корзина пересоберётся.",
 "budget": "Бюджет (₺)",
 "period": "Срок",
 "day": "День",
 "week": "Неделя",
 "month": "Месяц",
 "placeholder": "например: 500 лир на неделю, без мяса",
 "send": "Собрать корзину",
 "thinking": "Собираю…",
 "total": "Итого",
 "budgetWord": "Бюджет",
 "left": "Остаток",
 "items": "товаров",
 "leftOut": "Не поместилось",
 "empty": "В этот бюджет ничего не помещается.",
 "needBudget": "Сначала укажите бюджет.",
 "suggestions": [
  "Неделя за 500 лир",
  "Самая дешёвая корзина на день за 200 лир",
  "Месяц за 2000 лир, без молочного"
 ],
 "err": "Что-то пошло не так, попробуйте ещё раз.",
 "cheaperAt": "Дешевле в",
 "alsoAt": "Также в",
 "alternatives": "Более дешёвые варианты",
 "fits": "укладывается в бюджет",
 "stillOver": "всё ещё выше бюджета",
 "restored": "Это ваша прошлая корзина, продолжайте с неё.",
 "askPh": "Спросите Руби…",
 "askSend": "Спросить",
 "askThink": "Думаю…",
 "askErr": "Сейчас не получилось ответить, попробуйте ещё раз.",
 "askHint": "например: какой кофе самый дешёвый?",
 "answer": "Руби"
};
;
function chatUi(lang) {
  return JSON.stringify({ t: CHAT_T[lang] }).replace(/</g, '\\u003c');
}
function builderHTML(lang) {
  const c = CHAT_T[lang];
  return `<section class="chat-hero" id="chat">
  <h2>${esc(c.h)}</h2>
  <p class="lead">${esc(c.lead)}</p>
  <form class="builder" id="builder">
    <div class="builder-row">
      <label class="field"><span>${esc(c.budget)}</span><input id="budget" type="number" min="50" step="10" inputmode="numeric" placeholder="500"></label>
      <div class="field"><span>${esc(c.period)}</span><div class="chips period" id="period">
        <button type="button" class="chip" data-period="day">${esc(c.day)}</button>
        <button type="button" class="chip" data-period="week" aria-pressed="true">${esc(c.week)}</button>
        <button type="button" class="chip" data-period="month">${esc(c.month)}</button>
      </div></div>
    </div>
    <div class="sayrow">
      <input id="msg" type="text" placeholder="${esc(c.placeholder)}" autocomplete="off">
      <button class="sendbtn" type="submit" id="send">${esc(c.send)}</button>
    </div>
    <div class="chips suggest" id="suggest">${c.suggestions.map((x) => `<button type="button" class="chip">${esc(x)}</button>`).join('')}</div>
  </form>
  <section id="log" class="log" aria-live="polite"></section>
  <form class="askrow" id="askform" autocomplete="off">
    <input id="ask-in" type="text" placeholder="${esc(c.askPh)}" aria-label="${esc(c.askPh)}">
    <button class="askbtn" type="submit" id="ask-send">${esc(c.askSend)}</button>
  </form>
</section>`;
}

// Every store badge was white text on whatever sat behind it: the stylesheet colours
// only BİM, Şok and Bizim Toptan, so most of the chains rendered a white label on a
// white card and the chain name was invisible. Each chain's accent colour is already
// in STORES; the label colour is picked from that colour so the badge stays readable
// whichever chain it is (the pick is by contrast ratio, not by eye).
const badgeStyle = (id) => {
  // The accent colours live in CHAINS, which lists the chains the site presents; a
  // chain that is read at product level but absent there has no colour of its own.
  // Those fall back to the site's own deep green rather than to no style at all,
  // which is what left a white label on a white card.
  // BİM and Şok are the two the stylesheet colours itself; leaving them alone keeps
  // their own brand colours, which were already readable.
  if (id === 'bim' || id === 'sok') return '';
  const st = CHAINS.find((s) => s.id === id) || STORES.find((s) => s.id === id);
  const hex = (st && st.acc) || '#103D2C';
  const n = parseInt(hex.slice(1), 16);
  const lin = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  const lum = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  const inkLum = 0.0089; // #14181F
  const white = 1.05 / (lum + 0.05);
  const dark = (lum + 0.05) / (inkLum + 0.05);
  return ` style="background:${hex};color:${white >= dark ? '#FFFFFF' : '#14181F'}"`;
};

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (v, lang) => {
  const loc = 'tr-TR';
  try { return new Intl.NumberFormat(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2, numberingSystem: 'latn' }).format(v) + ' ₺'; }
  catch { return v.toFixed(2) + ' ₺'; }
};
const fmtDate = (iso, lang, withYear) => {
  const d = new Date(iso + 'T12:00:00Z');
  return `${d.getUTCDate()} ${MONTHS[lang][d.getUTCMonth()]}${withYear ? ' ' + d.getUTCFullYear() : ''}`;
};
const rangeLabel = (v, lang) => {
  if (!v) return '';
  return '\u2066' + rangeLabelInner(v, lang) + '\u2069';
};
const rangeLabelInner = (v, lang) => {
  if (!v) return '';
  const a = new Date(v.start + 'T12:00:00Z'), b = new Date(v.end + 'T12:00:00Z');
  if (v.start === v.end) return fmtDate(v.start, lang, false);
  if (a.getUTCMonth() === b.getUTCMonth()) return `${a.getUTCDate()}–${fmtDate(v.end, lang, false)}`;
  return `${fmtDate(v.start, lang, false)} – ${fmtDate(v.end, lang, false)}`;
};
const weekRange = (lang) => {
  const dt = new Date(Date.UTC(gen.getUTCFullYear(), gen.getUTCMonth(), gen.getUTCDate()));
  const day = (dt.getUTCDay() + 6) % 7;
  const mon = new Date(dt.getTime() - day * 864e5), sun = new Date(mon.getTime() + 6 * 864e5);
  const s = (d) => `${d.getUTCDate()} ${MONTHS[lang][d.getUTCMonth()]}`;
  const core = mon.getUTCMonth() === sun.getUTCMonth() ? `${mon.getUTCDate()}–${s(sun)}` : `${s(mon)} – ${s(sun)}`;
  return `${lang === 'ar' ? '\u2067' : '\u2066'}${core} ${sun.getUTCFullYear()}\u2069`;
};
const updatedLabel = (lang) => {
  const d = new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : lang === 'tr' ? 'tr-TR' : lang === 'ru' ? 'ru-RU' : 'en-GB', {
    timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', numberingSystem: 'latn',
  }).format(gen);
  return d;
};

// A store page must say when that chain's prices were last actually read, not when
// the site was built. Watsons was read at 00:53 and, because a chain already read
// today is not read again, the 07:35 build printed its own build time on the page:
// the date looked stale and said nothing about the chain. FRESH carries last_read_at
// per chain (data/state/<chain>.json last_ok_at, written on every successful read,
// whether or not the prices changed), and that is what a store page shows.
// Which time a store page prints: the offers' own read_at first (a file-fed chain
// was read at that moment, whatever the pipeline's own state says), then the chain's
// recorded read, then the build time. The rule lives in scripts/storepage.mjs so the
// choice is tested without building the site.
const lastReadAtOf = (store) => lastReadAt({ store, offers: data.offers, fresh: FRESH, generatedAt: data.generated_at });
const checkedLabel = (store, lang) => {
  const d = new Date(lastReadAtOf(store));
  if (Number.isNaN(d.getTime())) return updatedLabel(lang);
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : lang === 'tr' ? 'tr-TR' : 'en-GB', {
    timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', numberingSystem: 'latn',
  }).format(d);
};
const PRICE_CHECK_T = { ar: 'آخر تحقق من السعر', en: 'Price last checked', tr: 'Fiyat son kontrol', ru: 'Цена проверена',
};

// One row of links at the bottom of every page, and only for pages that exist. A
// link to a page that was never built is a 404 in the footer of the whole site.
// The cookie/storage bar. Two answers, and both leave the site working: what the
// site keeps on a device today is the list and the language, and the bar says so
// instead of implying a consent the site does not need yet. The choice is stored
// so anything non-essential added later has something real to read.
const CT = {
  ar: { h: 'ملفات الكوكيز والتخزين',
        p: 'بنخزّن على جهازك حاجتين بس: قائمة مشترياتك ولغة الموقع. مفيش إعلانات ولا تتبّع، والموقع شغال سواء قبلت أو رفضت.',
        yes: 'موافق', no: 'رفض', more: 'اللي بنخزنه بالتفصيل', settings: 'إعدادات الكوكيز' },
  en: { h: 'Cookies and storage',
        p: 'We store two things on your device: your shopping list and your language. No ads and no tracking, and the site works whether you accept or reject.',
        yes: 'Accept', no: 'Reject', more: 'What we store, in detail', settings: 'Cookie settings' },
  tr: { h: 'Çerezler ve depolama',
        p: 'Cihazınızda yalnızca iki şey saklıyoruz: listeniz ve dil tercihiniz. Reklam ve izleme yok; kabul etseniz de reddetseniz site çalışır.',
        yes: 'Kabul et', no: 'Reddet', more: 'Neyi sakladığımızın ayrıntısı', settings: 'Çerez ayarları' },
}
// Russian: written for this site, reviewed against the English map key by key.
CT.ru = {
 "h": "Файлы cookie и хранение",
 "p": "Мы храним на вашем устройстве две вещи: ваш список покупок и язык сайта. Никакой рекламы и отслеживания, и сайт работает и при согласии, и при отказе.",
 "yes": "Принять",
 "no": "Отказаться",
 "more": "Что именно мы храним",
 "settings": "Настройки cookie"
};
;
const cookieBar = (lang) => {
  const c = CT[lang] || CT.en;
  const storage = pathFor({ kind: 'legal', slug: 'storage' }, lang);
  return `<div class="cookiebar" id="cookiebar" hidden role="region" aria-label="${esc(c.h)}"><div class="cookiebar-in">`
    + `<div class="cookiebar-txt"><b>${esc(c.h)}</b><p>${esc(c.p)}</p></div>`
    + `<div class="cookiebar-btns"><button type="button" class="chip" id="cookie-yes">${esc(c.yes)}</button>`
    + `<button type="button" class="chip ghost" id="cookie-no">${esc(c.no)}</button>`
    + `<a class="cookiebar-link" href="${esc(storage)}">${esc(c.more)}</a></div>`
    + `</div></div>`;
};
const legalLinks = (lang) => (LEGAL_PAGES.length
  ? `<div class="legal-links"><h2>${esc(LEGAL.heading ? (LEGAL.heading[lang] || LEGAL.heading.en) : '')}</h2><ul>${LEGAL_PAGES.map((p) => `<li><a href="${esc(pathFor({ kind: 'legal', slug: p.slug }, lang))}">${esc((p.nav && (p.nav[lang] || p.nav.en)) || p.slug)}</a></li>`).join('')}<li><button type="button" class="linklike" data-consent-open>${esc((CT[lang] || CT.en).settings)}</button></li></ul></div>`
  : '');

const pathFor = (route, lang) => {
  const base = lang === 'ar' ? '/' : `/${lang}/`;
  if (route.kind === 'home') return base;
  if (route.kind === 'store') return `${base}store/${route.store}/`;
  if (route.kind === 'cat') return `${base}category/${route.slug}/`;
  if (route.kind === 'catalog') return `${base}catalog/${route.store}/${route.week}/`;
  if (route.kind === 'calendar') return `${base}calendar/`;
  if (route.kind === 'monthly') return `${base}prices/`;
  if (route.kind === 'best') return `${base}best/`;
  if (route.kind === 'compare') return `${base}compare/${route.slug}/`;
  if (route.kind === 'drops') return `${base}drops/`;
  if (route.kind === 'baskets') return `${base}baskets/`;
  if (route.kind === 'brand') return `${base}brand/${route.slug}/`;
  if (route.kind === 'list') return `${base}list/`;
  if (route.kind === 'searchIndex') return `${base}search/`;
  if (route.kind === 'search') return `${route.lang ? (route.lang === 'ar' ? '/' : `/${route.lang}/`) : base}search/${route.slug}/`;
  if (route.kind === 'deals') return `${base}deals/${route.band}/`;
  if (route.kind === 'page') {
    if (route.base === 'store') return `${base}store/${route.store}/page/${route.n}/`;
    if (route.base === 'cat') return `${base}category/${route.slug}/page/${route.n}/`;
    return `${base}page/${route.n}/`;
  }
  if (route.kind === 'legal') return `${base}${route.slug}/`;
  if (route.kind === 'chat') return `${base}chat/`;
  return base;
};
const url = (route, lang) => SITE + pathFor(route, lang);

// The Monday and Sunday of an ISO week, so a week is written as dates a shopper reads.
// "14-20 ديسمبر" when the week sits inside one month, otherwise both dates.
// Arabic joins the two days with the word "إلى": a hyphen between two numbers is
// a neutral character, so in a right-to-left line the bidi algorithm reverses the
// pair and the week reads 20-14. A word cannot be reversed, and it reads better.
const weekLabel = (a, b, lang) => {
  const fa = fmtDate(a, lang); const fb = fmtDate(b, lang);
  const da = (fa.match(/^\d+/) || [''])[0]; const db = (fb.match(/^\d+/) || [''])[0];
  const ma = fa.replace(/^\d+\s*/, ''); const mb = fb.replace(/^\d+\s*/, '');
  if (lang === 'ar') return ma === mb ? `${da} \u0625\u0644\u0649 ${db} ${ma}` : `${fa} \u0625\u0644\u0649 ${fb}`;
  return ma === mb ? `${da}-${db} ${ma}` : `${fa} - ${fb}`;
};

const isoWeekRange = (week) => {
  const m = /^(\d{4})-W(\d{2})$/.exec(week || '');
  if (!m) return null;
  const y = Number(m[1]); const n = Number(m[2]);
  const jan4 = new Date(Date.UTC(y, 0, 4));
  const dow = jan4.getUTCDay() || 7;
  const mon = new Date(jan4.getTime() + (n - 1) * 7 * 86400000 - (dow - 1) * 86400000);
  const sun = new Date(mon.getTime() + 6 * 86400000);
  const iso = (d) => d.toISOString().slice(0, 10);
  return [iso(mon), iso(sun)];
};
// The date we last read the price source, written in the reader's language.
const liveStamp = (lang) => {
  const iso = MF_MARKET && MF_MARKET.generated_at ? (istDayOf(MF_MARKET.generated_at) || String(MF_MARKET.generated_at).slice(0, 10)) : null;
  if (!iso) return '';
  return new Date(iso + 'T12:00:00Z').toLocaleDateString(lang === 'ar' ? 'ar' : lang === 'tr' ? 'tr-TR' : 'en-GB', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric', numberingSystem: 'latn' });
};
const TR_MONTHS = { Ocak: 1, 'Şubat': 2, Mart: 3, Nisan: 4, 'Mayıs': 5, Haziran: 6, Temmuz: 7, 'Ağustos': 8, 'Eylül': 9, Ekim: 10, 'Kasım': 11, 'Aralık': 12 };
const WEEK_END = (() => {
  const m = String(data.week_label || '').match(/(\d{1,2})\s+(\S+)\s+(\d{4})/);
  if (!m) return null;
  const mo = TR_MONTHS[m[2]];
  if (!mo) return null;
  return `${m[3]}-${String(mo).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
})();
// The size the chain published, and the price per kilo or litre when it is known.
// Nothing is guessed: no size means no per-unit price, and the page says so.
// Clothing carries a garment size (S-M, 4-5 Yaş), not a weight or a volume, so it
// never gets a per-unit price even if a stray number parses as one.
const NO_UNIT_CATS = new Set(['clothing']);
const withUnitPrice = (o) => {
  if (NO_UNIT_CATS.has(o.category)) return o;
  const size = parseSize(o.title, o.unit);
  if (size.grams || size.litres || size.pieces) o.size = size;
  const up = unitPrice(o.price, size);
  if (up) o.unit_price = { value: Math.round(up.value * 100) / 100, unit: up.unit };
  return o;
};
// One spelling per brand, chosen from this snapshot: the most common spelling of
// each brand wins, so a card can never show "Dr.Oetker" beside "Dr. Oetker".
const BRAND_CANON = (() => {
  const seen = new Map();
  for (const o of data.offers || []) {
    const k = brandKey(o.brand);
    if (!k) continue;
    if (!seen.has(k)) seen.set(k, new Map());
    const m = seen.get(k);
    m.set(o.brand, (m.get(o.brand) || 0) + 1);
  }
  const out = new Map();
  for (const [k, m] of seen) {
    let best = null; let n = -1;
    for (const [name, c] of m) if (c > n) { best = name; n = c; }
    out.set(k, best);
  }
  return out;
})();
// The brands this snapshot already knows, for the rows that carry theirs only in
// the title. Built before the loop, so a row cannot borrow a brand from itself.
const BRAND_KEYS = new Map([...BRAND_CANON].map(([k, v]) => [k, v]));
// data/brands.json holds the names a person reviewed, so a card can take a brand its
// title carries but this snapshot has never seen. The rule stays strict: the title
// has to BEGIN with the name, and the run log prints how many cards it filled, so a
// drop in coverage is visible in the run rather than found later on the site.
const BRAND_LIST = (() => {
  try {
    const j = JSON.parse(readFileSync('data/brands.json', 'utf8'));
    return (j.brands || []).map((b) => (typeof b === 'string' ? b : (b && b.name) || '')).filter(Boolean);
  } catch { return []; }
})();
for (const name of BRAND_LIST) { const k = brandKey(name); if (k && !BRAND_KEYS.has(k)) BRAND_KEYS.set(k, name); }
let BRAND_FILLED = 0;
(data.offers || []).forEach((o) => {
  fixBrandUnit(o);
  const canon = BRAND_CANON.get(brandKey(o.brand));
  if (canon) o.brand = canon;
  const hadBrand = String(o.brand || '').trim();
  brandFromTitle(o, BRAND_KEYS);
  if (!hadBrand && String(o.brand || '').trim()) BRAND_FILLED++;
  fixDiscount(o);
  withUnitPrice(o);
});
// build.mjs runs once per language, so this line prints three times per run; it is
// a count, not a page fact, and the run log is where it belongs.
console.log(`brands: ${BRAND_FILLED} cards took their brand from the title, ${BRAND_LIST.length} names in data/brands.json`);
const moneyParts = (v, lang) => { const full = money(v, lang); return { num: full.replace(/\s*\u20BA$/, ''), cur: '\u20BA' }; };
// One page per offer, in every language inside it. Cloudflare Pages caps a free
// deployment at 20,000 files, and three pages per offer put the build over it: the
// page is now one file, and the language is chosen inside it.
const offerPath = (lang, id) => '/offer/' + id + '/';

// A row without an image used to throw here and take the whole build with it: one
// Şok offer with no image stopped every page from being written. The card already
// hides a broken image, so a missing one is an empty src, not a failed build.
// Vatan answers a bot challenge to every client that is not a real browser, so its
// pictures cannot be fetched by the build or shown by a visitor. They were captured
// once through a real browser and are carried here as bytes: the cards load from our
// own origin, and the page depends on nobody's CDN. Source and capture time are in
// the file itself.
const VATAN_IMAGES = (() => {
  try { return JSON.parse(readFileSync('data/vatan-images.json', 'utf8')); } catch { return null; }
})();
const VATAN_FILE = (url) => {
  if (!VATAN_IMAGES || !url) return null;
  const p = String(url).replace('https://cdn.vatanbilgisayar.com/Upload/PRODUCT/', '');
  return VATAN_IMAGES.images && VATAN_IMAGES.images[p] ? '/assets/vatan/' + p.replace(/\//g, '_') : null;
};
// Filled once the thumbnails are built, so a picture we already hold locally is the
// one the page asks for. It starts empty because the thumbnail step itself asks
// imgOf for the chain's own URL - the map must not exist yet when it does.
let THUMB_MAP = new Map();
const thumbFileOf = (o, widths = [640, 668, 320]) => {
  const th = THUMB_MAP.get(o.id);
  if (!th || !th.files) return null;
  for (const w of widths) if (th.files[w]) return th.files[w];
  return null;
};
// One chain publishes its bulletin as page scans, so a few offers have no picture at
// all. An <img src=""> reads as a broken tile; the placeholder is a local file that
// says the same thing without pretending to be a photo.
const NO_PHOTO = '/assets/ph.svg';
const imgOf = (o) => {
  if (!o.image) return NO_PHOTO;
  const local = o.store === 'vatan' ? VATAN_FILE(o.image) : null;
  if (local) return local;
  const own = thumbFileOf(o);
  if (own) return '/assets/thumbs/' + own;
  return o.store === 'sok' ? String(o.image).replace('width=216,height=216', 'width=400,height=400') : o.image;
};
const catLabelOf = (o, lang) => {
  if (o.source === 'marketfiyati') return 'Market Fiyatı';
  if (o.store === 'bim') return `${T[lang].catalogue} ${rangeLabel(o.valid, lang)}`.trim();
  if (o.store === 'sok') return T[lang].weekDeals;
  return T[lang].storeDeals;
};

// The cards a visitor sees before scrolling load with the page; a card that is
// waiting on a lazy fetch reads as a blank tile, and a blank tile is the most
// visible defect a price card can have. Reset per page.
let IMG_SEQ = 0;
function cardHTML(o, lang, opts = {}) {
  const t = T[lang];
  const pr = moneyParts(o.price, lang);
  const isLive = o.source === 'marketfiyati';
  const stampIso = isLive && o.price_stamped ? trStampToIso(o.price_stamped) : null;
  // No catalogue end date means no end date is shown: a fallback week end would
  // be a date we invented.
  const endIso = (o.valid && o.valid.end) || null;
  // The chain's own end date when it published one, and the date we read the
  // catalogue when it did not - never a week the chain never claimed.
  const readTxt = t.readLine.replace('{d}', fmtDate(istDayOf(data.generated_at) || '', lang));
  // An offer with no end date says that plainly instead of borrowing the read date,
  // which is not the same thing.
  const endTxt = isLive
    ? (stampIso ? t.priceReadOn.replace('{d}', fmtDate(stampIso, lang)) : readTxt)
    : (endIso ? t.endsOn.replace('{d}', fmtDate(endIso, lang)) : t.noEndDate);
  // An archive row for an offer that has left the catalogue keeps its title, its
  // recorded price and its date, but not a link: the offer page only exists for
  // offers still in the catalogue, so the link would 404. The check reads the same
  // map the offer pages are generated from, never a hand-kept list.
  const wrap = opts.link === false ? 'div' : 'a';
  const open = wrap === 'a' ? `<a class="card" href="${esc(offerPath(lang, o.id))}">` : '<div class="card card-static">';
  // A chain that ships no image, and a chain whose image host refuses the request,
  // both used to leave an empty white box under the badges. The card now draws a
  // labelled tile instead: the category in the visitor's language, so the card still
  // says what the thing is when the picture is missing.
  // No text in the placeholder: it printed an Arabic label on the Turkish and
  // Russian pages too. A drawn mark reads the same in every language.
  const ph = `<span class="thumb-ph"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M3 7.5 12 3l9 4.5v9L12 21 3 16.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/></svg></span>`;
  const seq = IMG_SEQ++;
  // The first card's picture is the LCP element on every list page (measured: 8.8 s
  // on a throttled phone, and 90% of that was this one image loading from the
  // store's CDN), so it is marked high priority and asked for first. Two are eager
  // and the rest lazy: six eager images competed with it for the same connection.
  const prio = seq === 0 ? ' loading="eager" fetchpriority="high"' : seq < 2 ? ' loading="eager"' : ' loading="lazy"';
  const th = THUMBS.get(o.id);
  const alt = esc((o.brand ? o.brand + ' ' : '') + o.title);
  const thWide = th ? (th.files[640] || th.files[668]) : null;
  const thSmall = th ? (th.files[320] || thWide) : null;
  const thSet = th && thSmall !== thWide ? ` srcset="/assets/thumbs/${thSmall} 320w, /assets/thumbs/${thWide} 640w" sizes="(max-width: 640px) 46vw, 210px"` : '';
  const img = imgOf(o)
    ? (th && thWide
      ? `<img src="/assets/thumbs/${thWide}"${thSet} alt="${alt}" width="400" height="320"${prio} decoding="async" onerror="this.classList.add('broken')">`
      : `<img src="${esc(imgOf(o))}" alt="${alt}" width="400" height="320"${prio} decoding="async" onerror="this.classList.add('broken')">`)
    : '';
  return `${open}
<div class="thumb${img ? '' : ' noimg'}">${o.discount_pct ? `<span class="disc">\u2212${o.discount_pct}%</span>` : ''}<span class="addbtn" role="button" tabindex="0" data-add="${esc(o.id)}" aria-label="${esc(t.addToList)}">+</span><span class="store ${o.store}"${badgeStyle(o.store)}>${esc(badgeName(o))}</span>${o.store === 'bizimtoptan' ? `<span class="caselab">${esc(t.casePrice)}</span>` : ''}${img}${ph}</div>
<div class="body">${o.brand ? `<div class="brandline">${esc(o.brand)}</div>` : ''}<h2 class="title">${esc(o.title)}</h2>${o.unit ? `<div class="unit">\u2066${esc(o.unit)}\u2069</div>` : ''}
<div class="prices"><span class="price"><span class="num">${esc(pr.num)}</span><span class="cur">${pr.cur}</span></span>${o.old_price ? `<span class="old">${money(o.old_price, lang)}</span>` : ''}</div>
${(() => {
  const ph = priceDeltaOf(o);
  if (!ph || ph.delta === null) return '';
  const t2 = PD_T[lang];
  const sign = ph.delta > 0 ? '\u2191' : ph.delta < 0 ? '\u2193' : '';
  const cls = ph.delta > 0 ? 'up' : ph.delta < 0 ? 'down' : 'same';
  if (ph.delta === 0) return `<div class="pd same">${esc(t2.same)}</div>`;
  const amt = money(Math.abs(ph.delta), lang);
  const pct = ph.pct === null ? '' : ` (%${esc(String(Math.abs(ph.pct)).replace('.', ','))})`;
  return `<div class="pd ${cls}"><bdi>${sign} ${esc(amt)}${pct} ${esc(ph.delta > 0 ? t2.up : t2.down)}</bdi>${ph.lowest ? ` <span class="pdlow">${esc(t2.low)}</span>` : ''}</div>`;
})()}
${perUnitOf(o) ? `<div class="unitp">${esc(unitLine(perUnitOf(o), lang))}</div>` : ''}
${(() => {
  const xc = cheapestSameProduct(o);
  if (!xc) return '';
  const st6 = STORE_BY_ID[xc.store];
  return `<div class="xchip">${esc(t.xChip.replace('{store}', st6 ? st6.name : (STORE_BADGE[xc.store] || xc.store)).replace('{price}', money(xc.price, lang)))}</div>`;
})()}
${endTxt ? `<div class="meta endline"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 11h18"/></svg>${esc(endTxt)}</div>` : ''}</div></${wrap}>`;
}

// ---- design system v2 (home page) ------------------------------------------
// The chain's own accent, for the dot beside its name in a card. Same source the
// badge used, so a chain never changes colour between two pages.
const chainColor = (id) => {
  const st = CHAINS.find((x) => x.id === id) || STORES.find((x) => x.id === id);
  return (st && st.acc) || '#103D2C';
};
const SAVE_T = { ar: 'توفير', tr: 'Tasarruf', en: 'Save', ru: 'Экономия' };
const CHEAP_T = { ar: 'أرخص عند', tr: 'Daha ucuz:', en: 'Cheaper at', ru: 'Дешевле в' };
const DISC_T = { ar: 'الخصم', tr: 'İndirim', en: 'Discount', ru: 'Скидка' };
const RUBI_T = {
  ar: 'قل ميزانيتك، ويبني لك سلة من عروض هذا الأسبوع.',
  tr: 'Bütçeni söyle, bu haftanın fırsatlarından sepet kursun.',
  en: 'Say your budget and it builds a basket from this week\u2019s offers.',
  ru: 'Назовите бюджет — соберём корзину из акций этой недели.',
};

// The card from the design system: the picture is the plate, the price block is one
// shape everywhere, and the name is clamped to two lines so the price never moves
// down a row. Same fields, same links, same list button as before.
function cardModern(o, lang, opts = {}) {
  const t = T[lang];
  const pr = moneyParts(o.price, lang);
  const href = offerPath(lang, o.id);
  const th = THUMBS.get(o.id);
  const alt = esc((o.brand ? o.brand + ' ' : '') + o.title);
  const thWide = th ? (th.files[640] || th.files[668]) : null;
  const thSmall = th ? (th.files[320] || thWide) : null;
  const src = thWide ? `/assets/thumbs/${thWide}` : imgOf(o);
  const srcset = thWide && thSmall !== thWide ? ` srcset="/assets/thumbs/${thSmall} 320w, /assets/thumbs/${thWide} 640w" sizes="(max-width: 640px) 46vw, 240px"` : '';
  const save = o.old_price && Number(o.old_price) > Number(o.price) ? Number(o.old_price) - Number(o.price) : 0;
  const per = perUnitOf(o);
  const cheaper = cheapestSameProduct(o);
  const cheaperSt = cheaper ? STORE_BY_ID[cheaper.store] : null;
  const link = opts.link === false ? null : href;
  // The link around the picture needs a name of its own (the image is decorative and
  // the placeholder is hidden once a picture loads, so without one it is an unnamed
  // link). The name starts with the text the card actually shows, then adds the price
  // and the discount: a label that does not begin with the visible text is what the
  // label-content-name-mismatch audit flags.
  const plateName = `${o.title}${o.price ? ' ' + money(o.price, lang) : ''}${o.discount_pct ? ` \u2212${o.discount_pct}%` : ''}`;
  return `<article class="card">
  <a class="card__plate"${link ? ` href="${esc(href)}" aria-label="${esc(plateName)}"` : ''} tabindex="-1">
    ${o.discount_pct ? `<span class="badge-off num">\u2212${esc(String(o.discount_pct))}%</span>` : ''}
    ${src ? `<img src="${esc(src)}"${srcset} alt="" width="400" height="300" loading="lazy" decoding="async" onerror="this.onerror=function(){this.classList.add('broken')};${th ? `this.src='${esc(imgOf(o))}'` : "this.classList.add('broken')"}">` : ''}
    <span class="thumb-ph"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M3 7.5 12 3l9 4.5v9L12 21 3 16.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/></svg><b>${esc(o.title)}</b></span>
  </a>
  <div class="card__body">
    <div class="store"><span class="store__dot" style="background:${esc(chainColor(o.store))}"></span><b>${esc(badgeName(o))}</b></div>
    ${o.brand ? `<div class="brandline">${esc(o.brand)}</div>` : '<div class="brandline"></div>'}
    <h2 class="card__title">${link ? `<a href="${esc(href)}">${esc(o.title)}</a>` : esc(o.title)}</h2>
    <div class="card__sub num">${o.unit ? `\u2066${esc(o.unit)}\u2069` : ''}</div>
    ${cheaper ? `<div class="cheaper">${esc((CHEAP_T[lang] || CHEAP_T.en) + ' ' + (cheaperSt ? cheaperSt.name : cheaper.store) + ' · ' + money(cheaper.price, lang))}</div>` : ''}
    <div class="price">
      <div class="price__l">
        ${save > 0 ? `<div class="saving num">${esc((SAVE_T[lang] || SAVE_T.en) + ' ' + money(save, lang))}</div>` : ''}
        <div class="price__row"><span class="price__now num">${esc(pr.num)}</span><span class="price__cur">${esc(pr.cur)}</span>${o.old_price ? `<span class="price__was num">${esc(moneyParts(o.old_price, lang).num)} ${esc(moneyParts(o.old_price, lang).cur)}</span>` : ''}</div>
        ${per ? `<div class="price__unit num">${esc(unitLine(per, lang))}</div>` : ''}
      </div>
      <button class="add" type="button" data-add="${esc(o.id)}" aria-label="${esc(t.addToList)}">+</button>
    </div>
  </div>
</article>`;
}

const trStampToIso = (s) => {
  const m = String(s || '').match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
};

// The price per kilo or litre, written the way the shelf does: ₺/kg, ₺/L.
// "500.00 ₺/kg" is one left-to-right run. Inside an Arabic line the bidi
// algorithm would otherwise reorder it to "kg / 500.00", so it is isolated.
const unitLine = (up, lang) => `\u2066${moneyParts(up.value, lang).num} \u20BA/${up.unit}\u2069`;

// The first screen decides whether a visitor stays. Sorted by discount it was the
// clearance bin: hand creams, a lollipop, a toy car. The default now puts the
// staples a household actually shops for first, ends the soonest inside that, and
// keeps at most two of the same product side by side.
const STAPLE_CATS = new Set(['pantry', 'dairy-breakfast', 'meat-deli', 'fruits-vegetables', 'bakery', 'frozen', 'drinks']);
const endKey = (o) => (o.valid && o.valid.end ? o.valid.end : '9999-12-31');
// A card with no picture at all reads as broken, and one chain publishes its
// bulletin as page scans, so 109 of its offers have no image. They keep their pages
// and stay in the catalogue; they just stop taking the first screen from the offers
// that have a picture.
const hasImage = (o) => !!(o.image && String(o.image).trim());

const smartSort = (list) => {
  const ordered = [...list].sort((a, b) =>
    (STAPLE_CATS.has(b.category) ? 1 : 0) - (STAPLE_CATS.has(a.category) ? 1 : 0)
    || (endKey(a) < endKey(b) ? -1 : endKey(a) > endKey(b) ? 1 : 0)
    || a.price - b.price);
  const seen = new Map();
  const kept = [];
  // A third copy of the same product is held back, not thrown away. Skipping it
  // entirely left 22 offers in no page of the site at all while the header still
  // counted 862. The held-back copies go after the first screen, in the order they
  // were sorted, so the visible order only gains the items that were missing.
  const deferred = [];
  for (const o of ordered) {
    const k = `${o.brand || ''}|${String(o.title || '').slice(0, 18).toLowerCase()}`;
    const n = seen.get(k) || 0;
    if (n >= 2 && kept.length < 40) { deferred.push(o); continue; }
    seen.set(k, n + 1);
    kept.push(o);
  }
  // Sorted by price alone, the cheapest chain took the first two screens: 80 BİM
  // cards before another shop appeared. Each chain keeps its own order, but the
  // page deals them out in turn so the first screen shows more than one shop.
  const queues = new Map();
  for (const o of kept) {
    if (!queues.has(o.store)) queues.set(o.store, []);
    queues.get(o.store).push(o);
  }
  const out = [];
  let pushed = true;
  while (pushed) {
    pushed = false;
    for (const q of queues.values()) {
      const next = q.shift();
      if (next) { out.push(next); pushed = true; }
    }
  }
  // Pictureless offers go last, in the order they already had: the shop-by-shop
  // deal above still holds inside each group.
  const withPic = [];
  const noPic = [];
  for (const o of out.concat(deferred)) (hasImage(o) ? withPic : noPic).push(o);
  return withPic.concat(noPic);
};
const sortOffers = (list) => smartSort(list);

// ---- catalogue calendar ----
// Each chain's publishing days come from data/chains.json, the same schedule the
// crawl runs on, so the page cannot drift from what the pipeline actually does.
const WD = {
  ar: ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  tr: ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'],
  ru: ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'],
};
// The no-JavaScript entry to search: a real GET form plus the pages that exist.
// The monthly index: a fixed basket per chain, built only from products that
// appear in every week we have recorded. With one week there is nothing to
// compare, so the page says how many weeks it rests on and shows no change
// rather than a line drawn from a baseline we invented.
// The week's biggest discounts, each with its unit price, because a large
// percentage on a small pack is not the cheaper buy. Nothing is ranked that we
// cannot compare: an offer needs a known unit price or a discount of 40% or more.
// A brand page: every offer of one brand this week, rendered statically so it
// works without JavaScript, with the same card as everywhere else.
// Occasion baskets: a fixed list of things one occasion needs, each filled with
// the cheapest offer that actually matches it this week. A basket that cannot be
// filled says what is missing instead of quietly pricing a shorter basket.
const BASKETS = [
  { key: 'breakfast', ar: 'سلة الفطور', en: 'Breakfast basket', tr: 'Kahvaltı sepeti',
    cats: ['dairy-breakfast', 'bakery', 'pantry', 'drinks', 'fruits-vegetables'],
    words: ['süt', 'yumurta', 'peynir', 'zeytin', 'çay', 'tereyağı'] },
  { key: 'coffee', ar: 'سلة القهوة', en: 'Coffee basket', tr: 'Kahve sepeti',
    cats: ['dairy-breakfast', 'pantry', 'snacks', 'drinks'],
    words: ['kahvesi', 'toz şeker', 'süt', 'bisküvi'] },
  { key: 'cleaning', ar: 'سلة التنظيف', en: 'Cleaning basket', tr: 'Temizlik sepeti',
    cats: ['cleaning', 'home-living', 'paper'],
    words: ['deterjan', 'çamaşır', 'bulaşık', 'yumuşatıcı'] },
  { key: 'snacks', ar: 'سلة السناكس', en: 'Snack basket', tr: 'Atıştırmalık sepeti',
    cats: ['snacks', 'drinks'],
    words: ['cips', 'çikolata', 'kola', 'bisküvi', 'kek'] },
];
const basketLower = (v) => String(v || '').toLocaleLowerCase('tr');
// A staple word inside a snack name is not that staple: "Alpella Sütlü Bisküvi"
// is a biscuit, not milk. A basket fills a word only from a title that carries the
// word as a word and is not a snack.
const SNACK_MARKERS = ['bisküvi', 'çerez', 'cips', 'kek', 'gofret', 'bar', 'sakız', 'çikolata', 'kraker', 'kurabiye'];
// Words that mean the product is not food at all, whatever word appears later in
// the name: "Colgate White Çay & Kahve ... Diş Macunu" is toothpaste.
const NONFOOD_MARKERS = ['diş macunu', 'diş fırçası', 'şampuan', 'sabun', 'duş jeli', 'deodorant', 'krem', 'temizleyici', 'deterjan', 'çamaşır suyu', 'yumuşatıcı', 'peçete', 'havlu', 'poşet'];
function basketItems(b) {
  const out = []; const used = new Set();
  const unfilled = [];
  for (const w of b.words) {
    const isSnackWord = ['cips', 'çikolata', 'bisküvi', 'kek'].includes(w);
    // The word has to sit near the front of the name, where the product says what
    // it is: "Colgate White Çay & Kahve ... Diş Macunu" is toothpaste, not coffee.
    const posOf = (t2) => {
      const words = t2.split(/[^a-zçğıöşü0-9,%.]+/).filter(Boolean);
      if (w.includes(' ')) {
        const i = t2.indexOf(w);
        if (i < 0) return -1;
        return t2.slice(0, i).split(/[^a-zçğıöşü0-9,%.]+/).filter(Boolean).length;
      }
      return words.findIndex((x) => x === w);
    };
    const cand = data.offers
      .filter((o) => { const t2 = basketLower(o.title); const pos = posOf(t2); const food = ['breakfast', 'coffee', 'snacks'].includes(b.key); return !used.has(o.id) && (b.cats || []).includes(o.category) && pos >= 0 && pos <= 3 && (isSnackWord || !SNACK_MARKERS.some((m) => t2.includes(m))) && (!food || !NONFOOD_MARKERS.some((m) => t2.includes(m))); })
      .sort((x, y) => (Number((x.unit_price || {}).value) || Number(x.price)) - (Number((y.unit_price || {}).value) || Number(y.price)))[0];
    if (cand) { used.add(cand.id); out.push({ word: w, o: cand }); } else { unfilled.push(w); }
  }
  out.unfilled = unfilled;
  return out;
}
function basketsBlock(lang) {
  const t = T[lang];
  const cards = BASKETS.map((b) => {
    const items = basketItems(b);
    const total = items.reduce((a, it) => a + Number(it.o.price), 0);
    const missing = b.words.length - items.length;
    // "ناقص: 1" told nobody anything: the words that found no offer are named.
    const missingWords = (items.unfilled || []).join(lang === 'ar' ? '، ' : ', ');
    const ids = items.map((it) => it.o.id).join(',');
    const rows = items.map((it) => `<li><a href="${esc(offerPath(lang, it.o.id))}">${esc(it.o.title)}</a><span class="bsmall">${esc(STORES.find((s5) => s5.id === it.o.store) ? STORES.find((s5) => s5.id === it.o.store).name : it.o.store)}</span><b>${esc(money(it.o.price, lang))}</b></li>`).join('');
    return `<article class="basket"><h2>${esc(b[lang] || b.en)}</h2>
<ul class="bitems">${rows}</ul>
<div class="btotal"><span>${esc(t.basketTotal)}</span><b>${esc(money(total, lang))}</b></div>
${missing ? `<div class="bmissing">${esc(t.basketMissingNamed.replace('{n}', missing).replace('{w}', missingWords))}</div>` : ''}
<a class="bbtn" href="${esc(pathFor({ kind: 'list' }, lang))}?ids=${esc(ids)}">${esc(t.basketAdd)}</a></article>`;
  }).join('');
  return `<section class="baskets">${cards}</section>`;
}

function brandBlock(lang, route) {
  const b = BRAND_BY_SLUG.get(route.slug);
  if (!b) return '';
  const list = b.offers.slice().sort((x, y) => (Number(y.discount_pct || 0) - Number(x.discount_pct || 0)) || (Number(x.price) - Number(y.price)));
  return `<section class="brandgrid"><div class="grid">${list.map((o) => cardHTML(o, lang)).join('\n')}</div></section>`;
}

// What counts as a best deal, in one place: the list and the number above it must
// never disagree, and the number used to be read from a list this page does not have.
const bestRows = () => data.offers
  .filter((o) => Number(o.discount_pct) >= 20 && o.old_price && (o.unit_price || Number(o.discount_pct) >= 40))
  .sort((a, b) => (Number(b.discount_pct) - Number(a.discount_pct)) || (Number(a.price) - Number(b.price)))
  .slice(0, 40);
const bestRowCount = () => bestRows().length;

// The comparison table: one row per chain that sells this product, cheapest first.
function compareBlock(lang, route) {
  const g = COMPARE_BY_SLUG.get(route.slug);
  const t = COMPARE_T[lang] || COMPARE_T.en;
  if (!g) return `<section class="cmp"><p class="muted">${esc(t.none)}</p></section>`;
  const rows = g.offers.slice().sort((a, b) => Number(a.price) - Number(b.price));
  const cheapest = rows[0];
  const stName = (id) => { const st = STORES.find((x) => x.id === id); return st ? st.name : id; };
  const body = rows.map((o, i) => {
    const diff = Number(o.price) - Number(cheapest.price);
    const cls = i === 0 ? ' class="best"' : '';
    return `<tr${cls}>
<td><span class="cmp-store">${esc(stName(o.store))}</span>${i === 0 ? ` <span class="cmp-flag">${esc(t.cheapest)}</span>` : ''}</td>
<td class="cmp-price"><b>${esc(money(o.price, lang))}</b>${diff > 0 ? `<span class="cmp-diff">${esc(t.save.replace('{s}', stName(cheapest.store)).replace('{d}', money(diff, lang)))}</span>` : ''}</td>
<td>${o.unit_price ? esc(moneyParts(o.unit_price.value, lang).num) + ' ₺/' + esc(o.unit_price.unit) : '—'}</td>
<td>${o.discount_pct ? '−' + esc(o.discount_pct) + '%' : '—'}</td>
<td class="cmp-read">${esc(String(o.read_at || '').slice(0, 10))}</td>
<td><a class="cmp-add" href="${esc(offerPath(lang, o.id))}">${esc(t.add)}</a></td>
</tr>`;
  }).join('');
  return `<section class="cmp"><table class="cmp-table">
<thead><tr><th>${esc(t.store)}</th><th>${esc(t.price)}</th><th>${esc(t.unit)}</th><th>${esc(t.disc)}</th><th>${esc(t.read)}</th><th></th></tr></thead>
<tbody>${body}</tbody></table></section>`;
}

function bestBlock(lang) {
  const t = T[lang];
  const rows = bestRows();
  if (!rows.length) return `<section class="bestlist"><p class="muted">${esc(lang === 'ar' ? 'لا توجد خصومات مسجّلة هذا الأسبوع.' : lang === 'tr' ? 'Bu hafta kayıtlı indirim yok.' : 'No discounts recorded this week.')}</p></section>`;
  const li = rows.map((o, i) => {
    const st4 = STORES.find((s4) => s4.id === o.store);
    // The best-deals page was the one page on the site with no picture on it: forty rows
    // of text. It gets the same picture a card gets - the local thumbnail when we have
    // one, the chain's own file otherwise - at 112px, so the row still reads as a list.
    const th = THUMBS.get(o.id);
    const thWide = th ? (th.files[640] || th.files[668] || th.files[320]) : null;
    const bsrc = thWide ? `/assets/thumbs/${thWide}` : imgOf(o);
    return `<li><a class="brow" href="${esc(offerPath(lang, o.id))}">
<span class="bthumb">${bsrc ? `<img src="${esc(bsrc)}" alt="" width="112" height="112" loading="lazy" decoding="async">` : ''}</span>
<span class="bhead"><span class="brank">${i + 1}</span><b class="bt">${esc(o.title)}</b><span class="bdisc">\u2066\u2212${esc(o.discount_pct)}%\u2069</span></span>
<span class="bmeta"><span class="bstore">${esc(st4 ? st4.name : o.store)}</span><span class="bprice"><b>${esc(money(o.price, lang))}</b>${o.old_price ? `<span class="bwas">${esc(money(o.old_price, lang))}</span>` : ''}</span>${o.unit_price ? `<span class="bunit">${esc(t.bestUnit)} \u2066${esc(moneyParts(o.unit_price.value, lang).num)} \u20BA/${esc(o.unit_price.unit)}\u2069</span>` : ''}</span>
</a></li>`;
  }).join('');
  // The number is written here, in the build, from the rows that are actually on the
  // page: the counter above the list used to sit at zero because the client-side
  // script that was supposed to fill it never runs on this page.
  return `<section class="bestlist"><p class="bestcount">${esc(t.qCount.replace('{n}', String(rows.length)))}</p><p class="mlead">${esc(t.bestRule)}</p><ol class="bestul">${li}</ol></section>`;
}

// The products whose price fell since the last time we read them. The delta comes
// from scripts/pricehistory.mjs, the same rule the cards and the offer pages use, so
// a product that says "down 12%" on its card appears here with the same number.
const DROPS_T = {
  ar: { name: 'المنخفضات',
        lead: 'منتجات نزل سعرها عن آخر قراءة لينا. الرقم من قراءتنا نفسها، مش تقدير.',
        empty: 'مفيش منتج نزل سعره في القراءة الحالية.',
        note: 'بنعرض {n} منتج نزل سعرهم، الأكبر نزولاً الأول.' },
  en: { name: 'Price drops',
        lead: 'Products whose price fell since we last read them. The number comes from our own readings, not an estimate.',
        empty: 'No product has dropped since the last reading.',
        note: 'Showing {n} products that fell, biggest drop first.' },
  tr: { name: 'Fiyatı düşenler',
        lead: 'Son okumamızdan beri fiyatı düşen ürünler. Rakam kendi okumamızdan, tahmin değil.',
        empty: 'Son okumada fiyatı düşen ürün yok.',
        note: 'Fiyatı düşen {n} ürün, en çok düşen önce.' },
}
// Russian: written for this site, reviewed against the English map key by key.
DROPS_T.ru = {
 "name": "Цены упали",
 "lead": "Товары, которые подешевели с нашей прошлой проверки. Цифра из наших собственных замеров, не оценка.",
 "empty": "С последней проверки ни один товар не подешевел.",
 "note": "Показано {n} товаров, которые подешевели, сильнее всего — первыми."
};
;
function dropsBlock(lang) {
  const t2 = DROPS_T[lang] || DROPS_T.en;
  const rows = dropsRows().slice(0, 120);
  if (!rows.length) return `<section class="drops"><p class="listempty">${esc(t2.empty)}</p></section>`;
  return `<section class="drops"><p class="small">${esc(t2.note.replace('{n}', String(rows.length)))}</p>`
    + `<div class="grid">${rows.map((x) => cardHTML(x.o, lang)).join('\n')}</div></section>`;
}

function monthlyBlock(lang) {
  const t = T[lang];
  const weeks = HISTORY.map((h) => h.week).sort();
  if (!weeks.length) return `<section class="monidx"><p>${esc(lang === 'ar' ? 'لا يوجد أسبوع مسجّل بعد.' : lang === 'tr' ? 'Henüz kayıtlı hafta yok.' : 'No week recorded yet.')}</p></section>`;
  const priceAt = (h) => {
    const m = new Map();
    for (const r of (h.rows || [])) {
      const row = Array.isArray(r) ? { id: r[0], store: r[1], price: r[2] } : r;
      if (!row || !row.id || !(Number(row.price) > 0)) continue;
      const store = row.store || (OFFER_BY_ID.get(row.id) || {}).store || '';
      m.set(row.id, { price: Number(row.price), store });
    }
    return m;
  };
  const byWeek = new Map(weeks.map((w) => [w, priceAt(HISTORY.find((h) => h.week === w) || { rows: [] })]));
  // Each chain's basket is its own set of products, so four baskets side by side
  // are four different things: the cross-store row is gone. What is left is each
  // chain's own basket followed across the weeks we recorded.
  // A price index is a comparison, so the shops in it have to sell comparable things.
  // Teknosa, Vatan and IKEA are real stores with real offers and they stay on the
  // site, but their average product price (28.905,06 and 26.706,50 on 19 Dec) sat
  // beside BIM's 824,22 as if a fridge and a kilo of tomatoes were the same unit.
  // They are named here rather than derived from categories, because several grocery
  // chains still carry their own untranslated category names, and a share test would
  // quietly drop those chains instead of these three.
  const NOT_GROCERY = new Set(['teknosa', 'vatan', 'ikea']);
  const stores = ACTIVE_STORES().map((st) => st.id).filter((id) => !NOT_GROCERY.has(id));
  const keys = stores;
  const basket = {};
  for (const k of keys) {
    let keep = null;
    for (const w of weeks) {
      const ids = new Set();
      for (const [id, v] of byWeek.get(w)) if (k === 'all' || v.store === k) ids.add(id);
      keep = keep === null ? ids : new Set([...keep].filter((id) => ids.has(id)));
    }
    basket[k] = keep || new Set();
  }
  const avgOf = (k, w) => {
    let sum = 0; let n = 0;
    for (const id of basket[k]) { const v = byWeek.get(w).get(id); if (v) { sum += v.price; n++; } }
    return n ? { avg: sum / n, n } : null;
  };
  const first = {};
  for (const k of keys) first[k] = avgOf(k, weeks[0]);
  const last = weeks[weeks.length - 1];
  const nameOf = (k) => (k === 'all' ? (lang === 'ar' ? 'كل المتاجر' : lang === 'tr' ? 'Tüm marketler' : 'All stores') : (STORE_BY_ID[k] || { name: k }).name);
  const cards = keys.map((k) => {
    const a2 = avgOf(k, last);
    if (!a2) return '';
    let delta = '';
    if (weeks.length > 1 && first[k] && first[k].avg > 0) {
      const pct = Math.round(((a2.avg - first[k].avg) / first[k].avg) * 100);
      const sign = pct > 0 ? '+' : pct < 0 ? '\u2212' : '';
      delta = `<span class="mchg ${pct < 0 ? 'down' : pct > 0 ? 'up' : 'flat'}">\u2066${sign}${Math.abs(pct)}%\u2069</span>`;
    }
    return `<li><div class="mname">${esc(nameOf(k))}</div><div class="mrow"><b>${esc(money(a2.avg, lang))}</b>${delta}</div><div class="msmall">${esc(t.basketOf.replace('{n}', a2.n))}</div></li>`;
  }).join('');
  const based = t.basedOnWeeks.replace('{n}', `\u2066${weeks.length}\u2069`);
  const from = weekLabel(...(isoWeekRange(weeks[0]) || [weeks[0], weeks[0]]), lang);
  const to = weekLabel(...(isoWeekRange(last) || [last, last]), lang);
  return `<section class="monidx">
  <p class="mlead"><b>${esc(based)}</b> ${esc(weeks.length === 1 ? t.weekOne : t.weeksMany)} · ${esc(from)}${weeks.length > 1 ? ` — ${esc(to)}` : ''}${weeks.length === 1 ? ` · ${esc(t.needTwo)}` : ''}</p>
  <ul class="mcards">${cards}</ul>
  <p class="mnote">${esc(t.priceCountNote)}</p>
  <p class="mnote">${esc(t.priceIndexScope)}</p>
</section>`;
}

function searchIndexBlock(lang) {
  const t = T[lang];
  const stapleLinks = STAPLES.map((st) => `<a class="staple" href="${esc(staplePath(st, lang))}">${esc(st[lang] || st.tr)}</a>`);
  const termLinks = SEARCH_TERMS.map((x) => `<a class="staple" href="${esc(pathFor({ kind: 'search', slug: termSlug(x.term), q: { tr: x.term }, lang: 'tr' }, 'tr'))}">${esc(x.term)}</a>`);
  return `<section class="searchidx">
  <form action="${esc(pathFor({ kind: 'searchIndex' }, lang))}" method="get" role="search" id="search-form">
    <input type="search" name="q" id="search-q" placeholder="${esc(t.search)}" aria-label="${esc(t.search)}" autocomplete="off">
    <button type="submit">${esc(lang === 'ar' ? 'ابحث' : lang === 'tr' ? 'Ara' : 'Search')}</button>
  </form>
  <section class="searchres" id="search-root" hidden>
    <h2 id="search-head"></h2>
    <div class="grid" id="search-grid">${Array.from({ length: 6 }, () => '<div class="sk-card" aria-hidden="true"><div class="sk-plate"></div><div class="sk-line"></div><div class="sk-line short"></div></div>').join('')}</div>
    <p class="search-more" id="search-more" hidden></p>
  </section>
  <h2 class="idxhead">${esc(t.popularSearches)}</h2>
  <div class="staples">${[...stapleLinks, ...termLinks].join('')}</div>
</section>`;
}

function calendarTable(lang) {
  const t = T[lang];
  const chains = JSON.parse(readFileSync('data/chains.json', 'utf8'));
  const todayIso = istDayOf(data.generated_at) || istDay();
  const todayDow = new Date(todayIso + 'T12:00:00Z').getUTCDay();
  const rows = [];
  for (const [id, c] of Object.entries(chains)) {
    if (!c.enabled) continue;
    const days = (c.days || []).slice().sort((a, b) => a - b);
    if (!days.length) continue;
    const deltas = days.map((d) => (d - todayDow + 7) % 7);
    const delta = Math.min(...deltas);
    const next = new Date(new Date(todayIso + 'T12:00:00Z').getTime() + delta * 86400000);
    let st = {};
    try { st = JSON.parse(readFileSync(`data/state/${id}.json`, 'utf8')); } catch { st = {}; }
    const lastIso = st.last_ok_at ? String(st.last_ok_at).slice(0, 10) : null;
    // The configured days are the chain's publishing days; the read date is what we
    // actually did. When a read landed on another weekday, that weekday is named
    // too, so "we check on Wednesdays" never sits above a Thursday read.
    const readDow = lastIso ? new Date(lastIso + 'T12:00:00Z').getUTCDay() : null;
    const shownDays = readDow !== null && !days.includes(readDow) ? [...days, readDow].sort((a, b) => a - b) : days;
    rows.push({
      id, name: c.name, days,
      dayNames: shownDays.map((d) => WD[lang][d]).join(lang === 'ar' ? ' و' : ', '),
      nextIso: next.toISOString().slice(0, 10),
      nextLabel: delta === 0 ? t.today : `${WD[lang][next.getUTCDay()]} ${fmtDate(next.toISOString().slice(0, 10), lang)}`,
      delta,
      lastLabel: lastIso ? fmtDate(lastIso, lang) : '-',
      // The repaired count, the same one the chips and the header use: the state
      // file still carries what the chain published, which is 223 for BİM against
      // the 216 offers that survive the build's own repairs.
      count: countsByStore[id] || 0,
    });
  }
  rows.sort((a, b) => a.delta - b.delta || b.count - a.count);
  // A list of rows rather than a table: on a phone a five-column table either
  // scrolls sideways or drops columns, and both hide the numbers people came for.
  const body = rows.map((r) => `<li class="calrow">
    <a class="calname" href="${esc(pathFor({ kind: 'store', store: r.id }, lang))}">${esc(r.name)}</a>
    <span class="calcount"><b>${r.count}</b> ${esc(t.offers)}${STALE.has(r.id) ? ` <span class="calstale">${esc(STALE_T[lang].mark)}</span>` : ''}</span>
    <dl class="calmeta">
      <div><dt>${esc(t.publishesOn)}</dt><dd>${esc(r.dayNames)}</dd></div>
      <div><dt>${esc(t.nextExpected)}</dt><dd>${esc(r.nextLabel)}</dd></div>
      <div><dt>${esc(t.lastRead)}</dt><dd>${esc(r.lastLabel)}</dd></div>
    </dl>
  </li>`).join('');
  return `<section class="cal">
  <ul class="callist">${body}</ul>
  <p class="calnote">${esc(t.calNote)}</p>
</section>`;
}

// A menu button for the header navigation. Below 900px the stylesheet hides the nav
// completely, so a phone had no route to the store pages, the baskets, the price
// index, the calendar, the list or search: the footer was the only way through.
// The button and its script travel together so every shell gets the same behaviour
// from one insertion, and a page without a header nav gains nothing but a hidden button.
const NAV_TOGGLE = (lang) => `<button class="navtoggle" type="button" aria-expanded="false" aria-controls="head-nav" aria-label="${esc(T[lang].menu)}"><svg class="icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button><script>(function(){var b=document.querySelector('.navtoggle'),n=document.getElementById('head-nav');if(!b||!n)return;var set=function(o){b.setAttribute('aria-expanded',o?'true':'false');n.classList.toggle('open',o);var w=n.closest('.nav');if(w)w.classList.toggle('open',o);};b.addEventListener('click',function(e){e.preventDefault();set(!n.classList.contains('open'));});n.addEventListener('click',function(e){if(e.target.closest('a'))set(false);});document.addEventListener('keydown',function(e){if(e.key==='Escape')set(false);});var mb=document.querySelector('.navmore-btn'),ml=document.querySelector('.navmore');if(mb&&ml){mb.addEventListener('click',function(e){e.preventDefault();e.stopPropagation();var o=ml.classList.toggle('open');mb.setAttribute('aria-expanded',o?'true':'false');});document.addEventListener('click',function(e){if(!ml.contains(e.target)){ml.classList.remove('open');mb.setAttribute('aria-expanded','false');}});document.addEventListener('keydown',function(e){if(e.key==='Escape'){ml.classList.remove('open');mb.setAttribute('aria-expanded','false');}});}document.addEventListener('click',function(e){if(!n.contains(e.target)&&!b.contains(e.target))set(false);});})();</script>`;

// The header's links live in one place. Every shell renders the same menu, so a
// phone on a 404 page or a product page is not offered a shorter list than a phone
// on the home page: the stores, the baskets, the best deals, the drops page when it
// is live, the price index, the catalogue calendar, the list and search.
const STORE_LINKS = (lang) => ACTIVE_STORES().map((s) => `<a href="${esc(pathFor({ kind: 'store', store: s.id }, lang))}">${esc(s.name)}</a>`).join('');
const PAGE_LINKS = (lang, t) => `<a href="${esc(pathFor({ kind: 'baskets' }, lang))}">${esc(t.baskets)}</a><a href="${esc(pathFor({ kind: 'best' }, lang))}">${esc(t.bestDeals)}</a>${dropsReady() ? `<a href="${esc(pathFor({ kind: 'drops' }, lang))}">${esc((DROPS_T[lang] || DROPS_T.en).name)}</a>` : ''}<a href="${esc(pathFor({ kind: 'monthly' }, lang))}">${esc(t.priceIndex)}</a><a href="${esc(pathFor({ kind: 'calendar' }, lang))}">${esc(t.calendar)}</a><a href="${esc(pathFor({ kind: 'list' }, lang))}">${esc(t.myList)}</a><a href="${esc(pathFor({ kind: 'searchIndex' }, lang))}">${esc(t.searchWord)}</a>`;
// The header row has 1132px of usable width at the widest breakpoint, and the
// store names differ a lot in length (Şok against Happy Center). The row used to
// take all twenty stores and ran past the edge: on the live home page the last
// link was clippe