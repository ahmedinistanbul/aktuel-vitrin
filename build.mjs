// Build the static site: node build.mjs
import { moneyTR, countTR, setCountLang } from './pipeline/money.mjs';
import { weekLabel as isoWeekLabel } from './pipeline/week.mjs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';
import { buildThumbs } from './scripts/thumbs.mjs';
import { heavyFirst, HEAVY_BYTES } from './scripts/pictures.mjs';
import { pruneManifest } from './scripts/thumbbudget.mjs';
import { keyFile } from './scripts/indexnow.mjs';
import { matchAll, sameProduct } from './pipeline/match.mjs';
import { plannedBaseFiles, IMAGE_CAP, FILE_CAP } from './scripts/budget.mjs';
import { goneOffers, mergeGone, recentlyGone, endedForGood, GONE_AFTER_DAYS, ADVERTISE_GONE_DAYS } from './scripts/prune.mjs';
import { MF_CAT as MFCATS } from './pipeline/mfcats.mjs';
import { largeImage, chainMaxWidth } from './pipeline/images.mjs';
import { offerDescOf } from './scripts/offerdesc.mjs';
import { fillDescriptions } from './scripts/descfill.mjs';
import { readFileSync, writeFileSync, appendFileSync, mkdirSync, rmSync, copyFileSync, existsSync, readdirSync } from 'node:fs';
import { fixBrandUnit, fixDiscount, brandFromTitle, brandKey } from './scripts/ingest/rowrules.mjs';
import { offerText, TEXTLANGS } from './pipeline/offertext.mjs';
import { unitLabel, sizeLabel } from './pipeline/offertext.mjs';
import { parseSize, unitPrice } from './pipeline/size.mjs';
import { freshnessFromDisk } from './scripts/ingest/freshness.mjs';
import { buildCompareRedirects } from './scripts/compare-redirects.mjs';
import { UNIT_ABSURD, PER_100_CAP, absurdRule } from './scripts/unitguard.mjs';
import { dedupeOffers } from './scripts/ingest/dedupe.mjs';
import { cleanTitle } from './scripts/ingest/titles.mjs';
import { isOlderThan } from './scripts/ingest/readstamp.mjs';
import { dedupeSitemapBlocks } from './scripts/sitemap-urls.mjs';
import { lastReadAt } from './scripts/storepage.mjs';
import { storeBar } from './scripts/storebar.mjs';
import { holdsByStore, holdLine } from './scripts/hold.mjs';
import { calendarRows, chainModuleIds, missingModuleLine } from './scripts/chainset.mjs';
import { topDiscounts, cheapestPerAisle, publishingDays, renderStoreSeo } from './scripts/storeseo.mjs';
import { pickCheapest, shelfCounts, matchesShelf } from './scripts/qapages.mjs';
import { buildPriceHistory, deltaFor } from './scripts/pricehistory.mjs';
import { enrich as enrichOfferRows } from './scripts/offerextras.mjs';
import { perUnitOf, sameProductElsewhere as sameProductIn, sameLineKey } from './scripts/unitprice.mjs';
import { topTerms, termSlug, indexWords } from './scripts/searchterms.mjs';
import { CATEGORIES, CAT_BY_SLUG, normalizeCategory } from './pipeline/taxonomy.mjs';
import { chunkRow } from './pipeline/chunkrow.mjs';
import STAPLES from './pipeline/staples.mjs';
import { createRequire } from 'node:module';
import { gunzipSync } from 'node:zlib';
// The browser dictionary is a plain script; load it here so the pages generated for
// people without JavaScript use the same ranking the search does.
globalThis.self = globalThis;
createRequire(import.meta.url)('./site/lexicon.js');
const LEX = globalThis.AVLEX;
// The card-price line, from the same table the offer page and the tests read.
createRequire(import.meta.url)('./site/cardprice.js');
const AVCARD = globalThis.AVCARD;
// What happens when a word is both an alias and something a Turkish title already says.
import { mergeShadowed } from './scripts/aliasmerge.mjs';
import { resolveSynonyms } from './scripts/synonyms.mjs';
import { blockedChains } from './scripts/blocked.mjs';
import { PageCache, codeFingerprint, configFingerprint, rowDigests, rowsFingerprint, pageKindScope } from './scripts/pagecache.mjs';
import { isEmptyStorePage, storeEmptyLine } from './scripts/storeempty.mjs';

// A glyph the fonts do not carry is invisible until a shopper reads a word in a
// fallback face, so the build refuses to run when a character the catalogue or the
// interface can print is in neither shipped font.
await import('./scripts/check-font-coverage.mjs');

// The origin every canonical, sitemap entry and structured-data URL names. oferta.com.tr
// is the domain now and the Pages custom domain is attached, but the zone is still
// Pending: a canonical that names a host with no DNS is worse than no move at all,
// because a crawler that reaches pages.dev is told the real page lives somewhere dead.
// So the build asks the domain whether it answers and keeps pages.dev until it does -
// the first build after propagation moves the canonical on its own, with no second
// commit to remember and no window where the canonical points at a dead host.
const SITE_PAGES = 'https://aktuel-vitrin.pages.dev';
const SITE_PREFERRED = process.env.SITE || 'https://oferta.com.tr';
async function siteAnswers(origin) {
  try {
    const r = await fetch(origin + '/?cb=' + Date.now(), { method: 'HEAD', signal: AbortSignal.timeout(8000), redirect: 'manual' });
    return r.status > 0 && r.status < 500;
  } catch (e) {
    return false;
  }
}
const SITE = (await siteAnswers(SITE_PREFERRED)) ? SITE_PREFERRED : SITE_PAGES;
console.log(SITE === SITE_PREFERRED ? `SITE: ${SITE}` : `SITE: ${SITE_PREFERRED} does not answer yet, canonical stays ${SITE_PAGES} for this build`);
// Search Console verification tags, one per property: the pages.dev property this
// site was verified under, and oferta.com.tr once it was added as a URL-prefix
// property. Both stay: a property that loses its tag goes unverified, and the old
// host still answers. The constant is what the homepage template emits.
const VERIFY_META = [
  '<meta name="google-site-verification" content="_WcVKm9TcupGXr69gLryQ_J33GqNgDW8YGEiKjmvXpo" />',
  '<meta name="google-site-verification" content="1vJjnjc9avp5MXFY38wNu5wX5iFYY5x4b3xLMP3tUU4" />',
].join('\n');
// The icon set. The inline SVG is the mark itself and costs no request; the two
// files answer what a browser and a phone ask for by name. /favicon.ico and
// /apple-touch-icon.png were 404s on every visit before they existed, because the
// page declared only the data-URI icon.
const ICON_LINKS = `<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%23E11D48'/%3E%3Ctext x='32' y='44' font-family='Arial' font-size='34' font-weight='bold' fill='white' text-anchor='middle'%3E%E2%82%BA%3C/text%3E%3C/svg%3E">`;
const data = JSON.parse(readFileSync('data/offers.json', 'utf8'));
// The description slot, filled here rather than committed: 29,518 offers times three
// languages would add about 18MB to the largest data file in the repo, and a generated
// sentence should follow the generator, not a commit. Offers that already carry merchant
// copy in a language are left alone in that language - `descgen` is never written over it,
// and the page never renders that copy either (scripts/offerdesc.mjs).
const CHAIN_NAMES = (() => { try { return JSON.parse(readFileSync('data/chains.json', 'utf8')); } catch { return {}; } })();
const DESC_FILL = fillDescriptions(data.offers, {
  catNamesFor: (o) => (CAT_BY_SLUG[o.category] ? { ar: CAT_BY_SLUG[o.category].ar, en: CAT_BY_SLUG[o.category].en, tr: CAT_BY_SLUG[o.category].tr } : {}),
  storeNameFor: (o) => (CHAIN_NAMES[o.store] || {}).name || o.store,
});
for (const l of ['tr', 'ar', 'en']) {
  console.log(`descriptions ${l}: ${DESC_FILL.filled[l]} filled / ${DESC_FILL.left[l]} left alone / ${DESC_FILL.none[l]} none`);
}
// A store page whose rows are Market Fiyatı shelf prices rather than catalogue offers
// must say "shelf price", never "discount", in every sentence it adds about itself. The
// rows are read from the page's own offers: data.offers is still only the base catalogue
// at this point, and the chain files are merged into it later.
const isPriceRows = (offers) => offers.some((o) => o.source === 'marketfiyati');
// A paused or disabled chain's rows stay in the catalogue the pipeline keeps, but they are
// not part of the site. They are dropped here, once, so every page, the index the edge
// functions read and the counts all agree. On 24 Dec metro was paused: its store page went
// to 404, and /store/metro/page/1/ still served its 10 cards from the index, because the
// cards were filtered on the pages the build renders and not in the data those pages read.
// Half a pause is worse than none: the shop is either covered or it is not.
{
  const cfg = (() => { try { return JSON.parse(readFileSync('data/chains.json', 'utf8')); } catch { return {}; } })();
  const off = Object.entries(cfg).filter(([, c]) => c && (c.paused === true || c.enabled === false)).map(([id]) => id);
  if (off.length) {
    const before = data.offers.length;
    data.offers = data.offers.filter((o) => !off.includes(o.store));
    const dropped = before - data.offers.length;
    if (data.counts) {
      data.counts.total = data.offers.length;
      for (const id of off) delete data.counts[id];
    }
    console.log(`paused/disabled chains left out of the build: ${off.join(', ')} (${dropped} offer(s) dropped, ${data.offers.length} published)`);
  }
}

// A chain whose newest read is not trusted serves the last catalogue it published, with
// the date that catalogue was read. A hold file in the repository says which rows those
// are and why: a shop that halves overnight is a number nobody can explain, and an
// explanation that lives in a chat message is not an explanation the next build can read.
// The rows are gzipped because the file is data, not code, and it costs one blob.
//
// A hold is a pause with an end, decided in one place (scripts/hold.mjs): one that has
// expired, or that a reviewed drop has already answered, does not apply here either. The
// build and the pipeline read the same verdict, because a rule kept in two places is the
// rule that disagrees. HELD keeps the date the prices of a held chain were actually read,
// so its store page can name it on a day the chain was not due.
const HELD = new Map();
{
  let dropAllow = null;
  try { dropAllow = JSON.parse(readFileSync('data/drop-allow.json', 'utf8')); } catch { dropAllow = null; }
  // Read here rather than from CHAINS_CFG: this block runs before that constant is built,
  // and the hold verdict needs the chain's days to know its own limit.
  let chainCfg = {};
  try { chainCfg = JSON.parse(readFileSync('data/chains.json', 'utf8')); } catch { chainCfg = {}; }
  const holds = holdsByStore({ chains: chainCfg, dropAllow, root: '.' });
  for (const entry of holds.values()) {
    const { hold, verdict } = entry;
    console.log('hold: ' + holdLine(entry));
    if (!verdict.applies) continue;
    const kept = hold.offers.map((o) => ({ ...o, store: hold.store, read_at: o.read_at || hold.last_ok_at, stale: true }));
    data.offers = data.offers.filter((o) => o.store !== hold.store).concat(kept);
    HELD.set(hold.store, hold.last_ok_at || hold.held_at || null);
  }
}
// data-generated is read by the page to say how fresh it is, and it used to print the
// catalogue's own stamp: that froze at 21:57 while four builds went out under it.
// The build stamp. Pinnable from the environment so two builds over the same data can be
// compared byte for byte - the serial-versus-parallel proof the language passes need
// cannot be run while every page carries a different clock reading.
const BUILT_AT = process.env.BUILT_AT || new Date().toISOString();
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
// Which build a page came from, in a number that means one thing.
//
// data-build is ASSET_V: a hash of the code and the assets, and it is what the asset URLs
// are versioned by. It does not move when data moves - on 29 Dec deploy 963684f0 changed
// shelves.json and data-build still read 907c5b35 in thirteen places - so anyone using it
// to prove which build is live is reading the code's version, not the deploy's.
// data-generated is the catalogue's own built_at, which moves with the catalogue build.
//
// The deploy id cannot be written here: Cloudflare assigns it after these files are
// uploaded, so putting it in the HTML would need a second deploy. The commit can be, it is
// what the deploy ships, and it is what the release record names - so the page carries it.
const BUILD_SHA = (process.env.GITHUB_SHA || '').trim().slice(0, 7) || 'local';
const ASSET_V = (() => {
  // site/sw.js is hashed as its template, before __BUILD__ is substituted, so a
  // change to the worker alone moves the version too: a worker fix that kept the
  // old cache name was indistinguishable from no change at all.
  // The scripts the middleware injects live in functions/assets and are copied into
  // dist/assets, so they are served under the same version query as the rest - but they
  // were not part of this hash, so fixing one of them left the build id where it was, the
  // query unchanged, and the immutable copy in every browser that had loaded the site
  // still winning. A file that has to reach the reader is a file whose change has to move
  // the version, which is the whole point of hashing them.
  // Every function the deployment runs, not only the injected assets. functions/_proto.js
  // renders /page/N/, /store/<id>/page/N/, the category pages and the offer pages, and a
  // fix to it left data-build exactly where it was: on 24 Dec the storeName fix shipped in
  // deploy 03a632d8 and the build id stayed at the previous build's, so the one string that
  // proves a deploy is live was blind to the file that caused the 404. A file that runs on
  // a request is a file whose change has to move the version.
  const walkFunctions = (dir) => {
    const out = [];
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = dir + '/' + e.name;
      if (e.isDirectory()) out.push(...walkFunctions(p));
      else if (e.name.endsWith('.js')) out.push(p);
    }
    return out;
  };
  const functionsJs = walkFunctions('functions').sort();
  return createHash('sha1').update(['site/app.css', 'site/vitrin.css', 'site/app.js', 'site/langpick.js', 'site/lexicon.js', 'site/sheets.js', 'site/list.js', 'site/searchmatch.js', 'site/search.js', 'site/cardprice.js', 'site/consent.js', 'site/install.js', 'scripts/unitprice.mjs', 'site/chat.css', 'site/sw.js',
   'site/fonts/manrope-latin.woff2', 'site/fonts/manrope-latin-ext.woff2', 'site/fonts/noto-arabic-400.woff2', 'site/fonts/noto-arabic-700.woff2'].concat(functionsJs)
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
// Ten, not twenty. Measured over eight days the site held 14-15 real drops a day, so a
// twenty-drop gate meant the page existed almost never; fourteen products that fell is a
// real page. A first reading is not a drop: a product with no earlier price has no delta
// and never reaches this list.
const dropsReady = () => dropsRows().length >= 10;
// The same product at another chain, read off this build's catalogue.
const sameProductElsewhere = (o) => sameProductIn(data.offers, o);
function cheapestSameProduct(o) {
  const best = sameProductElsewhere(o)[0];
  return best && Number(best.price) < Number(o.price) ? best : null;
}
const STALE = new Map(FRESH.filter((f) => f.stale).map((f) => [f.chain, f]));
// Every chain's freshness, not only the stale ones: the store page needs the last read
// date of a chain whose prices are gone.
const FRESH_BY = new Map(FRESH.map((f) => [f.chain, f]));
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
// Same gap as the two row notes below: five languages fell back to the English bar, so a
// stale store on a Spanish page explained itself in English.
Object.assign(STALE_T, {
  de: {
    bar: 'Dieser Markt wurde zuletzt am {d} gelesen. Der nächste Katalog ist noch nicht gelesen, prüfen Sie den Preis im Markt.',
    never: 'Der Katalog dieses Markts wurde noch nie gelesen. Prüfen Sie den Preis im Markt.',
    mark: 'veraltete Lesung',
  },
  fr: {
    bar: 'Ce magasin a été lu pour la dernière fois le {d}. Le prochain catalogue n’a pas encore été lu, vérifiez le prix en magasin.',
    never: 'Le catalogue de ce magasin n’a jamais été lu. Vérifiez le prix en magasin.',
    mark: 'lecture ancienne',
  },
  es: {
    bar: 'Este comercio se leyó por última vez el {d}. El próximo catálogo aún no se ha leído, comprueba el precio en la tienda.',
    never: 'El catálogo de este comercio nunca se ha leído. Comprueba el precio en la tienda.',
    mark: 'lectura antigua',
  },
  fa: {
    bar: 'این فروشگاه آخرین بار در {d} خوانده شد. کاتالوگ بعدی هنوز خوانده نشده است؛ قیمت را در فروشگاه بررسی کنید.',
    never: 'کاتالوگ این فروشگاه هرگز خوانده نشده است. قیمت را در فروشگاه بررسی کنید.',
    mark: 'خوانش قدیمی',
  },
  ur: {
    bar: 'یہ اسٹور آخری بار {d} کو پڑھا گیا تھا۔ اگلا کیٹلاگ ابھی نہیں پڑھا گیا، قیمت اسٹور میں دیکھیں۔',
    never: 'اس اسٹور کا کیٹلاگ کبھی نہیں پڑھا گیا۔ قیمت اسٹور میں دیکھیں۔',
    mark: 'پرانی قراءت',
  },
});
// The read date that is already on the page, never a new timestamp to trust.
const staleBar = (chainId, lang) => {
  const f = STALE.get(chainId);
  if (!f) return '';
  const txt = f.never_read ? (STALE_T[lang] || STALE_T.en).never : (STALE_T[lang] || STALE_T.en).bar.replace('{d}', fmtDate(f.last_read_date, lang));
  return `<p class="stalebar" role="status">${esc(txt)}</p>`;
};
// A store page carries the same bar one step earlier: as soon as a read we expected has
// not landed, the prices on the page are yesterday's and the visitor has to be told. The
// old rule waited for two missed cycles, so on 29 Dec vatan's page showed 1,182 offers at
// 28 Dec prices with nothing but a small "آخر قراءة 28 ديسمبر" line to say so - and a site
// that sells itself as a price reference cannot let a stale number look like today's.
// The card-level marks stay at the stricter rule: one late read is not a reason to stamp
// every card on every page.
// What decides the bar is the date on the PRICES, not the chain's state file. Measured
// on 29 Dec 2026: /store/arcelik/ showed 1,568 offers at 28 Dec prices with no bar at all,
// because data/state/arcelik.json said last_ok_at that morning - the state records when the
// chain was last merged, and a merge can carry yesterday's rows forward without re-reading
// them. So: if the newest price on the store's own offers is not today, and the chain was
// due today, the visitor is told the date. A weekly chain is silent on the other six days,
// because nothing was expected then.
// A catalogue that ended and was not replaced: the store page simply shows fewer offers
// and says nothing. BİM on 30 Dec is the case - 105 rows ended on the 29th, the chain is
// read on Sunday, Tuesday and Friday, so the page goes from 231 offers to 126 with no
// explanation, and no stale warning either because its freshness window is 84 hours and it
// was read 19 hours ago. Every number here comes from the data: how many rows that were on
// the site before this build are gone and had passed their own end date, and which day the
// chain's schedule names next. When the read lands the count goes to zero by itself.
// What the site published last, which is the only honest baseline for "the page is short by
// this much". published.json is committed, so a site-only build has it too; offers.prev.json
// is written by the pipeline and is gitignored, so it is the fallback rather than the source.
// Lazy on purpose: this sits above TODAY's definition in the file, and a build with no store
// page to draw should not pay 19 MB to answer a question nobody asked.
let EXPIRED_CACHE = null;
const expiredByStore = () => {
  if (EXPIRED_CACHE) return EXPIRED_CACHE;
  let prev = [];
  for (const f of ['data/published.json', 'data/offers.prev.json']) {
    try { const j = JSON.parse(readFileSync(f, 'utf8')); if (Array.isArray(j.offers) && j.offers.length) { prev = j.offers; break; } } catch { /* try the next */ }
  }
  const nowIds = new Set(data.offers.map((o) => o.id));
  const newestRead = new Map();
  for (const o of data.offers) {
    const d = o.read_at ? String(o.read_at).slice(0, 10) : null;
    if (!d) continue;
    if (!newestRead.has(o.store) || d > newestRead.get(o.store)) newestRead.set(o.store, d);
  }
  const m = new Map();
  for (const o of prev) {
    if (nowIds.has(o.id)) continue;
    const end = o.valid && o.valid.end ? String(o.valid.end) : null;
    if (!end || end >= TODAY) continue;          // it left for another reason, or has not ended
    const read = newestRead.get(o.store) || null;
    if (read && read > end) continue;            // a read landed after the end: nothing to explain
    const cur = m.get(o.store) || { n: 0, end: null };
    cur.n += 1;
    if (!cur.end || end > cur.end) cur.end = end;
    m.set(o.store, cur);
  }
  EXPIRED_CACHE = m;
  return m;
};
const EXPIRED_T = {
  ar: { next: (d) => d, line: (v) => `${v.n} عرضاً من هذا الكتالوج انتهى في ${v.date}${v.next ? `، والكتالوج التالي متوقع ${v.next}` : ''}.` },
  en: { next: (d) => `on ${d}`, line: (v) => `${v.n} offers from this catalogue ended on ${v.date}${v.next ? `; the next catalogue is expected ${v.next}` : ''}.` },
  tr: { next: (d) => `${d} günü`, line: (v) => `Bu katalogdan ${v.n} ürün ${v.date} tarihinde sona erdi${v.next ? `; yeni katalog ${v.next} bekleniyor` : ''}.` },
  ru: { next: (d) => `в ${d}`, line: (v) => `${v.n} предложений этого каталога закончились ${v.date}${v.next ? `; следующий каталог ожидается ${v.next}` : ''}.` },
  de: { next: (d) => `am ${d}`, line: (v) => `${v.n} Angebote dieses Katalogs endeten am ${v.date}${v.next ? `; der nächste Katalog wird ${v.next} erwartet` : ''}.` },
  fr: { next: (d) => `le ${d}`, line: (v) => `${v.n} offres de ce catalogue ont pris fin le ${v.date}${v.next ? ` ; le prochain catalogue est attendu ${v.next}` : ''}.` },
  es: { next: (d) => `el ${d}`, line: (v) => `${v.n} ofertas de este catálogo terminaron el ${v.date}${v.next ? `; el próximo catálogo se espera ${v.next}` : ''}.` },
  fa: { next: (d) => d, line: (v) => `${v.n} پیشنهاد از این کاتالوگ در ${v.date} پایان یافت${v.next ? `؛ کاتالوگ بعدی ${v.next} انتظار می‌رود` : ''}.` },
  ur: { next: (d) => d, line: (v) => `اس کیٹلاگ کی ${v.n} پیشکشیں ${v.date} کو ختم ہوئیں${v.next ? `؛ اگلا کیٹلاگ ${v.next} کو متوقع ہے` : ''}۔` },
};
// The next day the chain's own schedule names, counted from the build's day.
const nextCatalogueDay = (chainId) => {
  const days = ((CHAINS_CFG[chainId] || {}).days || []).map(Number).filter((d) => d >= 0 && d <= 6);
  if (!days.length) return null;
  const [y, m, d] = TODAY.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  for (let i = 1; i <= 7; i += 1) {
    const w = (wd + i) % 7;
    if (days.includes(w)) return w;
  }
  return null;
};
const storeExpiredNote = (chainId, lang) => {
  const f = expiredByStore().get(chainId);
  if (!f || !f.n) return '';
  const T = EXPIRED_T[lang] || EXPIRED_T.en;
  const w = nextCatalogueDay(chainId);
  const next = w === null ? '' : T.next((WD[lang] || WD.en)[w]);
  return `<p class="stalebar stalebar--ended" role="status">${esc(T.line({ n: countTR(f.n), date: fmtDate(f.end, lang), next }))}</p>`;
};

const storeReadBar = (chainId, lang) => {
  const f = STALE.get(chainId);
  const fresh = FRESH_BY.get(chainId);
  const verdict = storeBar({
    chainDays: ((CHAINS_CFG[chainId] || {}).days || []),
    generatedAt: data.generated_at,
    priceReadAt: readAtOf(chainId),
    neverRead: Boolean(f && f.never_read),
    // A held chain's prices are the hold's read date, and a chain with no prices at all
    // names the last read that worked instead of leaving a blank grid.
    heldSince: HELD.get(chainId) || null,
    lastReadAt: (fresh && fresh.last_read_at) || null,
  });
  if (!verdict) return '';
  const txt = verdict.kind === 'never'
    ? (STALE_T[lang] || STALE_T.en).never
    : (STALE_T[lang] || STALE_T.en).bar.replace('{d}', fmtDate(verdict.day, lang));
  return `<p class="stalebar" role="status">${esc(txt)}</p>`;
};

let decodedTitles = 0;
for (const o of data.offers) {
  // cleanTitle decodes entities and drops a separator left dangling at the end of the
  // name, so a chain's own list punctuation never reaches the card or the health report.
  const t2 = cleanTitle(o.title); const b2 = decodeEnt(o.brand);
  if (t2 !== o.title || b2 !== o.brand) decodedTitles++;
  o.title = t2; if (o.brand) o.brand = b2;
}
if (decodedTitles) console.log('cleaned', decodedTitles, 'titles (entities, trailing separators)');

// Live shelf prices from Market Fiyatı (marketfiyati.org.tr). These are not
// weekly catalogue offers: each one carries the timestamp the source reports
// for its price, and nothing here is ever inferred.
const MF_CAT = MFCATS;

const MF_MARKET = readFileSyncSafe('data/market.json');
function readFileSyncSafe(f) {
  try { return JSON.parse(readFileSync(f, 'utf8')); } catch (e) { console.error(f + ' could not be read: ' + e.message); return null; }
}
if (MF_MARKET && Array.isArray(MF_MARKET.offers) && MF_MARKET.offers.length) {
  const seen = new Set(data.offers.map((o) => o.id));
  // The platform stamps every price with the moment it read it ("26.12.2026 08:27"), and
  // that stamp is the row's read date: without it the card says the price has no recorded
  // date, which is true of a file-fed row with no stamp and false of every one of these.
  const stampIso = (v) => {
    const m = String(v || '').match(/^(\d{2})\.(\d{2})\.(\d{4})(?:\s+(\d{2}):(\d{2}))?$/);
    return m ? `${m[3]}-${m[2]}-${m[1]}T${m[4] || '00'}:${m[5] || '00'}:00+03:00` : null;
  };
  for (const o of MF_MARKET.offers) {
    if (seen.has(o.id)) continue;
    data.offers.push({
      ...o,
      read_at: o.read_at || stampIso(o.price_stamped) || MF_MARKET.generated_at,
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
// One build, one day. The site is built in five passes, five separate processes, and a
// build that crosses Istanbul midnight had the first two decide 27 Dec was today while
// the last three decided 28 Dec: the ar and en pages kept the 34 offers that ended on
// the 27th and linked to offer pages the later passes never wrote. site-only run 99 on
// 28 Dec failed its visitor gate on exactly that - 56 dead links, all of them real. The
// pipeline now decides the day once and hands it to every pass through BUILD_DAY, so a
// build that starts at 23:49 is 27 Dec from the first page to the sitemap.
const TODAY = (() => {
  const env = String(process.env.BUILD_DAY || '').trim();
  if (!env) return istDay();
  if (/^\d{4}-\d{2}-\d{2}$/.test(env)) return env;
  console.error(`BUILD_DAY "${env}" is not a yyyy-mm-dd date: using today (${istDay()}) instead`);
  return istDay();
})();
// An offer leaves the catalogue when its end date has passed AND the chain has not read it
// since: a row read after its own end date is still being published, and its date is a data
// error, not an expiry. Measured 31 Dec: 105 rows carried end 2026-12-29 and had been read
// again on 30 Dec. scripts/prune.mjs holds the rule so the 410 uses the same one.
const dropExpired = (list) => list.filter((o) => !endedForGood(o, TODAY));
// Kim Market's pictures are collected the same way Vatan's are: the file holds the
// bytes, the build writes them under our own origin, and only an offer that has no
// picture of its own takes the path. A missing or malformed file leaves every Kim
// card on the placeholder instead of failing the build.
const KIM_IMAGES = (() => {
  try { return JSON.parse(readFileSync('data/kim-images.json', 'utf8')); } catch (e) { console.error('data/kim-images.json could not be read (' + e.message + '): kim pictures are missing'); return null; }
})();
// The pruning rule lives in scripts/prune.mjs, so it can be tested on its own.
const GONE_NOW = goneOffers(data.offers, TODAY);
// The addresses that died in the last week keep one more week in the sitemap, as a <loc> with
// the day they ended: a crawler that visits sees the 410 for itself, which is how an address
// leaves an index cleanly instead of being dropped from it.
const RECENTLY_GONE = recentlyGone(data.offers, TODAY);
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

// The pass that cleans dist is the pass that owns the files outside it. The five language
// passes are meant to run at the same time one day, each writing only its own directory:
// dist/<lang>/ is private to a pass, but data/published.json, data/dedupe-last.json, the
// compare maps and the picture report are not, and five passes writing them is five
// writers racing over one file. CLEAN is the marker the pipeline already sets on the
// first pass and clears on the rest (pass('ar') then CLEAN:'0' for en, tr, ru and the
// sitemap), so it decides who writes them: one pass per run, and a single-pass build
// (which is always clean) still writes them all.
const ONLY = (process.env.PAGES || 'ar,en,tr').split(',');
const CLEAN = process.env.CLEAN !== '0';
const OWNS_SHARED = CLEAN;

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
  if (OWNS_SHARED) writeFileSync('data/dedupe-last.json', JSON.stringify(record, null, 1));
  // The build runs once per language; one line per pipeline run is enough, and the
  // first pass is the one that writes it.
  const firstPass = (process.env.PAGES || 'ar,en,tr').split(',')[0] === 'ar';
  if (firstPass) appendFileSync('data/dedupe-log.jsonl', JSON.stringify(record) + '\n');
}

const LANGS = ['ar', 'en', 'tr', 'ru', 'fa', 'de', 'fr', 'es', 'ur'];
// The five codes above that arrived last have offer pages and nothing else yet: their
// T entry, their labels and their category names exist, but the routes a language
// carries in full - a page per store, per brand, per paginated list, per catalogue -
// are ~1,852 files each, and five of those do not fit in the deployment. They get the
// top-level pages a visitor lands on, and the deeper links point at the English page
// that exists. Measured on 23 Dec from the live sitemap, per language: 309 store pages,
// 576 brand pages, 439 paginated pages, 47 catalogue pages, 11 search pages, 9 deal
// bands, 449 category pages, 12 top-level pages.
const TOP_ONLY = ['fa', 'de', 'fr', 'es', 'ur'];
// The languages the sitemap lists. The other six keep their pages and their hreflang
// alternates on the page itself; they leave the sitemap because nine languages of the
// same offers were most of its URLs, and Google's crawl budget for a new domain went to
// none of them: measured in Search Console on 26 Dec, the home page was indexed, a store
// page was "Discovered - currently not indexed" with no crawl at all, and an offer page
// was "URL is unknown to Google". Four languages put a fraction of that in the sitemap,
// and the gate that refuses typed counts in the source is right to refuse them here too:
// the number belongs in the run log, which measures it, not in a comment that will age.
// Four, not three: Russian is built, linked from every page and indexable - /ru/, /ru/offer/,
// /ru/compare/ all answer 200 - so leaving it out of the sitemap throws away real pages for
// no gain. The five top-only languages stay out, and that is also what keeps their compare
// hub URLs (which 301 to /en/) from being listed as if they were canonical.
// This list governs which pages are listed as their own <loc>. An offer page is one URL
// in every language, and its nine alternates are written by the offer loop below, which
// names all nine because the page itself does.
const SITEMAP_LANGS = ['ar', 'en', 'tr', 'ru'];
// The languages a comparison page exists in. The five top-only languages render the
// pages a visitor lands on and nothing deeper, so /fa/compare/<slug>/ is a 404: the
// sitemap and every hreflang alternate must name only the four that are built.
const COMPARE_LANGS = LANGS.filter((l) => !TOP_ONLY.includes(l));
const TOP_KINDS = new Set(['home', 'stores', 'compareHub', 'catHub', 'legal', 'calendar', 'list', 'monthly', 'best', 'drops', 'baskets', 'searchIndex', 'chat', 'aktuel', 'cheapest', 'fiyat']);
const DEEP_KINDS = 'store|brand|page|catalog|deals|search|compare|category';
// A store page and its pagination, the two kinds the top-only languages do build.
const STORE_KIND = (route) => route.kind === 'store' || (route.kind === 'page' && route.base === 'store');

// The legal pages are the approved text and nothing else: the manifest carries the
// wording for each page in each language, and an empty manifest means no legal page
// exists and no footer link points at one. Nothing here invents a sentence.
const LEGAL = (() => {
  try { return JSON.parse(readFileSync('data/legal.json', 'utf8')); } catch (e) { console.error('data/legal.json could not be read (' + e.message + '): the legal pages will be empty'); return { pages: [] }; }
})();
const LEGAL_PAGES = Array.isArray(LEGAL.pages) ? LEGAL.pages.filter((p) => p && p.slug) : [];

// The pages that explain the site itself: about, contact, and how prices are collected.
// Same shape as the legal manifest and the same renderer, so the words live in one file as
// text and are never composed here. An empty manifest builds no page and points no link.
const INFOPAGES = (() => {
  try { return JSON.parse(readFileSync('data/site-pages.json', 'utf8')); } catch (e) { console.error('data/site-pages.json could not be read (' + e.message + '): the about, contact and method pages will be empty'); return { pages: [] }; }
})();
const INFO_PAGES = Array.isArray(INFOPAGES.pages) ? INFOPAGES.pages.filter((p) => p && p.slug) : [];
// The blog: the site's own writing. Turkish only, because it is written for the shopper in
// a Turkish market; every entry lives in data/blog.json as text, and a page that is not in
// the manifest is not built, linked or listed.
const BLOG = (() => {
  try {
    const j = JSON.parse(readFileSync('data/blog.json', 'utf8'));
    return (Array.isArray(j.posts) ? j.posts : []).filter((x) => x && x.slug && x.title).sort((x, y) => String(y.date).localeCompare(String(x.date)));
  } catch (e) { console.error('data/blog.json could not be read (' + e.message + '): the blog will be empty'); return []; }
})();
const MONTHS = {
  ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  tr: ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'],
  // Russian dates read "19 декабря", so these are the genitive forms a date takes,
  // not the dictionary names.
  ru: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
  // Short forms, the way a date line reads in each language.
  fa: ['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن', 'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر'],
  de: ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'],
  fr: ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'],
  es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
  ur: ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'],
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
  discAny: 'مع خصم', discCard: 'سعر بطاقة فقط',
    disc: 'خصم', price: 'السعر', any: 'الكل', activeFilters: 'فلاتر مفعّلة', clearAll: 'مسح الكل',
    emptyWhy: 'لا توجد عروض تطابق {f}. جرّب تخفيف الفلاتر أو مسحها.', noOffersHere: 'لا توجد عروض هنا هذا الأسبوع.', noOffersHint: 'الفئات والمتاجر تحت، وفيها كل ما هو معروض الآن.',
    noSize: 'الحجم غير مذكور',
    archiveLink: 'أرشيف كتالوجات هذا المتجر',
    calendar: 'مواعيد الكتالوجات',
    priceIndex: 'مؤشر الأسعار',
    priceIndexScope: 'المؤشر يغطي متاجر السوبرماركت والصيدليات ومتاجر التنظيف فقط. متاجر الإلكترونيات والأثاث تبيع أشياء أخرى، ومتوسطها لا يُقارن بمتوسط سعر المنتج في السوبرماركت.',
    priceIndexLead: 'متوسط سعر المنتج الواحد: المنتجات التي ظهرت في كل أسبوع سجّلناه، لكل متجر على حدة، بسعر آخر أسبوع مسجّل. لا نضيف تقديراً ولا نقطة بداية من عندنا. الأسبوع الأخير لسه جاري، ومقارنته بتكتمل لما يخلص.',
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
    qShown: 'معروض {n} من {m}',
    qNone: 'مفيش نتيجة لـ«{q}». جرّب كلمة أقصر، أو ابدأ من قسم.', qStartCat: 'الأقسام', qClear: 'امسح البحث',
    qFallback: 'مفيش نتيجة لكل كلمات «{q}»، وده اللي عندنا لـ«{w}».',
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
    home: 'الرئيسية', stores: 'المتاجر', storeN: 'متجراً', categories: 'الأقسام', footNote: 'أسعار بالليرة التركية (₺)',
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
  discAny: 'With a discount', discCard: 'Card-only price',
    disc: 'Discount', price: 'Price', any: 'Any', activeFilters: 'Active filters', clearAll: 'Clear all',
    emptyWhy: 'No offers match {f}. Try loosening or clearing the filters.', noOffersHere: 'Nothing here this week.', noOffersHint: 'The categories and stores below hold everything on offer right now.',
    noSize: 'Size not stated',
    archiveLink: "This store's catalogue archive",
    calendar: 'Catalogue calendar',
    priceIndex: 'Price index',
    priceIndexScope: 'The index covers supermarkets, pharmacies and household shops only. Electronics and furniture stores sell other things, and their average is not comparable with a supermarket product average.',
    priceIndexLead: 'The average price of one product: the products that appear in every week we recorded, per chain, at the last recorded week\u2019s price. No estimate and no baseline of our own. The newest week is still in progress, so its comparison completes when the week ends.',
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
    qShown: 'showing {n} of {m}',
    qNone: 'Nothing for “{q}”. Try a shorter word, or start from a category.', qStartCat: 'Categories', qClear: 'Clear search',
    qFallback: 'Nothing matches all of “{q}”, so this is what we have for “{w}”.',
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
    home: 'Home', stores: 'Stores', storeN: 'stores', categories: 'Categories', footNote: 'Prices in Turkish lira (₺)',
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
  discAny: 'İndirimli', discCard: 'Sadece kart fiyatı',
    disc: 'İndirim', price: 'Fiyat', any: 'Tümü', activeFilters: 'Aktif filtreler', clearAll: 'Tümünü temizle',
    emptyWhy: '{f} için fırsat yok. Filtreleri gevşetmeyi veya temizlemeyi deneyin.', noOffersHere: 'Bu hafta burada fırsat yok.', noOffersHint: 'Aşağıdaki kategoriler ve marketler şu anda satışta olan her şeyi taşıyor.',
    noSize: 'Boyut belirtilmemiş',
    archiveLink: 'Bu marketin katalog arşivi',
    calendar: 'Katalog takvimi',
    priceIndex: 'Fiyat endeksi',
    priceIndexScope: 'Endeks yalnızca marketleri, kişisel bakım ve temizlik mağazalarını kapsar. Elektronik ve mobilya mağazaları başka ürünler satar; ortalamaları market ürün ortalamasıyla karşılaştırılamaz.',
    priceIndexLead: 'Tek bir ürünün ortalama fiyatı: kaydettiğimiz her haftada görünen ürünler, zincir bazında, son kaydedilen haftanın fiyatıyla. Kendi tahminimizi veya başlangıç noktamızı eklemiyoruz. En yeni hafta hâlâ sürüyor; karşılaştırması hafta bitince tamamlanır.',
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
    qShown: '{m} sonuçtan {n} tanesi gösteriliyor',
    qNone: '“{q}” için sonuç yok. Daha kısa bir kelime deneyin ya da bir kategoriden başlayın.', qStartCat: 'Kategoriler', qClear: 'Aramayı temizle',
    qFallback: '“{q}” için hepsini karşılayan sonuç yok; “{w}” için elimizde olanlar bunlar.',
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
    home: 'Ana sayfa', stores: 'Marketler', storeN: 'market', categories: 'Kategoriler', footNote: 'Fiyatlar Türk lirası (₺)',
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
  discAny: "Со скидкой", discCard: "Только цена по карте",
 "disc": "Скидка",
 "price": "Цена",
 "any": "Любая",
 "activeFilters": "Выбранные фильтры",
 "clearAll": "Сбросить всё",
 "emptyWhy": "Нет акций по условию {f}. Попробуйте ослабить или сбросить фильтры.", "noOffersHere": "На этой неделе здесь пусто.", "noOffersHint": "Ниже категории и магазины, в них всё, что сейчас в продаже.",
 "noSize": "Объём не указан",
 "archiveLink": "Архив каталогов этого магазина",
 "calendar": "Календарь каталогов",
 "priceIndex": "Индекс цен",
 "priceIndexScope": "Индекс охватывает только супермаркеты, аптеки и магазины бытовой химии. Магазины электроники и мебели продают другое, и их средняя цена несравнима со средней ценой продукта в супермаркете.",
 "priceIndexLead": "Средняя цена одного товара: товары, которые были в каждом записанном нами недельном каталоге, по каждой сети, по цене последней записанной недели. Без оценок и без догадок. Последняя неделя ещё идёт, её сравнение завершится, когда неделя закончится.",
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
 "qShown": "показано {n} из {m}",
 "qNone": "По «{q}» ничего нет. Попробуйте слово короче или начните с категории.", "qStartCat": "Категории", "qClear": "Очистить поиск",
 "qFallback": "По всему запросу «{q}» ничего нет, вот что есть по «{w}».",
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
 "stores": "Магазины", "storeN": "магазинов",
 "categories": "Категории",
 "footNote": "Цены в турецких лирах (₺)",
 "lastChecked": "Прочитано с сайтов самих магазинов"
};
// Persian. Written against the English map, key by key, and checked against the
// Turkish page it sits beside; placeholders are kept as they are.
T.fa = {
  htmlLang: 'fa', dir: 'rtl', switchName: 'فارسی', menu: 'منو', more: 'بیشتر', pages: 'صفحه‌ها',
  tagline: 'همه پیشنهادهای سوپرمارکت‌های ترکیه، یک‌جا',
  h1: 'پیشنهادهای سوپرمارکت‌های ترکیه در این هفته',
  h1store: (n) => `${n} پیشنهاد در این هفته`,
  h1cat: (n) => `${n} پیشنهاد در این هفته`,
  lead: 'کاتالوگ‌های هفتگی سوپرمارکت‌ها را از سایت خود فروشگاه‌ها می‌خوانیم و اینجا به فارسی، عربی، انگلیسی و ترکی نشان می‌دهیم: هر پیشنهاد با قیمتش و تاریخی که خوانده شده.',
  weekOf: (s) => `هفته ${s}`,
  readLine: 'خوانده‌شده در {d}',
  updated: 'آخرین به‌روزرسانی',
  offers: 'پیشنهاد',
  allStores: 'همه فروشگاه‌ها', allCats: 'همه دسته‌ها',
  notFoundTitle: 'صفحه پیدا نشد', notFoundLead: 'پیوندی که باز کردید دیگر نیست یا از اول نبوده. محصول را جست‌وجو کنید یا از یکی از فروشگاه‌ها شروع کنید.',
  search: 'جست‌وجوی محصول…', sortSmart: 'بهترین تطابق', sortDisc: 'بیشترین تخفیف', sortAsc: 'ارزان‌ترین اول', sortDesc: 'گران‌ترین اول',
  loadMore: 'بیشتر نشان بده', shown: '{n} از {m} نمایش داده شد', noResults: 'پیشنهادی مطابقت ندارد.',
  discAny: 'با تخفیف', discCard: 'فقط قیمت کارت',
  disc: 'تخفیف', price: 'قیمت', any: 'همه', activeFilters: 'فیلترهای فعال', clearAll: 'پاک کردن همه',
  emptyWhy: 'هیچ پیشنهادی با {f} مطابقت ندارد. فیلترها را بازتر کنید یا پاک کنید.', noOffersHere: 'این هفته اینجا چیزی نیست.', noOffersHint: 'دسته‌ها و فروشگاه‌های زیر هر چیزی را که الان عرضه می‌شود دارند.',
  noSize: 'حجم اعلام نشده',
  archiveLink: 'آرشیو کاتالوگ این فروشگاه',
  calendar: 'تقویم کاتالوگ‌ها',
  priceIndex: 'شاخص قیمت',
  priceIndexScope: 'این شاخص فقط سوپرمارکت‌ها، داروخانه‌ها و فروشگاه‌های لوازم خانگی را پوشش می‌دهد. فروشگاه‌های الکترونیک و مبلمان چیز دیگری می‌فروشند و میانگینشان با میانگین قیمت یک محصول سوپرمارکتی قابل مقایسه نیست.',
  priceIndexLead: 'میانگین قیمت یک محصول: محصولاتی که در هر هفته ثبت‌شده آمده‌اند، برای هر زنجیره جداگانه، با قیمت آخرین هفته ثبت‌شده. هیچ برآورد و هیچ نقطه شروع ساختگی از خودمان اضافه نمی‌کنیم. هفته آخر هنوز در جریان است و مقایسه‌اش وقتی کامل می‌شود که هفته تمام شود.',
  basedOnWeeks: 'بر پایه {n}',
  weekOne: 'هفته ثبت‌شده',
  weeksMany: 'هفته ثبت‌شده',
  weekCol: 'هفته',
  basketOf: 'میانگین {n} محصول', priceCountNote: 'هر کارت میانگین قیمت یک محصول در آن زنجیره را نشان می‌دهد: محصولاتی که در هر هفته ثبت‌شده داشته، با قیمت آخرین هفته ثبت‌شده. این عدد جمع سبد نیست.',
  needTwo: 'مقایسه به هفته دوم نیاز دارد',
  changeCol: 'تغییر',
  priceHistory: 'این محصول در هفته‌های گذشته',
  priceSince: 'تغییر از اولین هفته‌ای که ثبت کردیم: {p}',
  myList: 'فهرست من',
  rubiCta: 'از روبی بپرس',
  searchWord: 'جست‌وجو',
  popularSearches: 'پرجست‌وجوترین‌ها',
  qTitle: 'نتایج برای «{q}»',
  qCount: '{n} نتیجه',
  qShown: '{n} از {m} نمایش داده شد',
  qNone: 'برای «{q}» چیزی نیست. کلمه کوتاه‌تری امتحان کنید یا از یک دسته شروع کنید.', qStartCat: 'دسته‌ها', qClear: 'پاک کردن جست‌وجو',
  qFallback: 'برای «{q}» چیزی پیدا نشد؛ این‌ها چیزهایی است که برای «{w}» داریم.',
  qMore: '{n} نتیجه دیگر — جست‌وجو را با کلمه روشن‌تری محدود کنید.',
  qMoreBtn: 'بیشتر نشان بده',
  addToList: 'افزودن به فهرست',
  casePrice: 'قیمت کارتن',
  noEndDate: 'تاریخ پایان اعلام نشده',
  shareWhats: 'اشتراک در واتساپ',
  baskets: 'سبدهای مناسبتی',
  basketsLead: 'سبدهای آماده از پیشنهادهای این هفته: ارزان‌ترین پیشنهاد هر قلم سبد را برمی‌داریم و جمع را نشان می‌دهیم. سبد با یک ضربه به فهرست شما اضافه می‌شود.',
  basketAdd: 'سبد را به فهرست من اضافه کن',
  basketTotal: 'جمع',
  basketMissing: 'کم است: {n}',
  basketMissingNamed: '{n} کم است: {w} — این هفته پیشنهاد مطابقی نیست.',
  bestDeals: 'بزرگ‌ترین تخفیف‌ها',
  bestLead: 'بزرگ‌ترین درصدهای تخفیف کاتالوگ‌های این هفته، هر کدام با قیمت واحدش، چون درصد بزرگ روی بسته کوچک همیشه خرید ارزان‌تر نیست.',
  bestRule: 'بر اساس درصد تخفیف مرتب شده. پیشنهاد فقط وقتی می‌آید که قیمت واحد شناخته‌شده داشته باشد یا تخفیفش ۴۰٪ یا بیشتر باشد.',
  bestUnit: 'قیمت واحد',
  altSame: 'ارزان‌تر در {store}: {price}',
  altCat: 'ارزان‌تر در همان دسته در {store}: {price}',
  altUnitNote: 'برای همان واحد',
  altNone: 'این هفته ارزان‌تر از این نیست',
  xTitle: 'همین محصول در زنجیره‌های دیگر',
  xNote: 'همان محصول با همان بسته، مقایسه‌شده با قیمت واحد: هر کیلو یا هر لیتر.',
  xEqual: 'همان قیمت',
  xChip: 'همین محصول ارزان‌تر در {store}: {price}',
  listTitle: 'فهرست خرید شما',
  listLead: 'هر چه لازم دارید از هر پیشنهادی اضافه کنید؛ همین فهرست را برای هر فروشگاه قیمت می‌زنیم - و اگر فروشگاهی قلمی را نداشته باشد می‌گوییم، نه اینکه قیمتش را حدس بزنیم.',
  storeWord: 'فروشگاه',
  publishesOn: 'روزهایی که کاتالوگ تازه را بررسی می‌کنیم',
  lastRead: 'آخرین خواندن',
  nextExpected: 'کاتالوگ بعدی مورد انتظار',
  offersWord: 'پیشنهاد',
  today: 'امروز',
  calNote: 'این‌ها روزهای بررسی ما هستند، نه تاریخ‌هایی که فروشگاه اعلام کرده: فروشگاه می‌تواند کاتالوگش را جلو یا عقب بیندازد و ما در روز مقرر دوباره نگاه می‌کنیم.',
  storeNow: 'پیشنهادهای این فروشگاه امروز',
  priceBands: { u50: 'کمتر از 50 ₺', '50-100': '50–100 ₺', '100-200': '100–200 ₺', '200p': '200 ₺ و بیشتر' },
  catalogue: 'کاتالوگ', weekDeals: 'پیشنهادهای هفته', storeDeals: 'پیشنهادهای فروشگاه',
  endsOn: 'پایان {d}', priceReadOn: 'قیمت در {d}', filter: 'فیلتر', allOffers: 'همه پیشنهادها', sortBy: 'ترتیب', showAll: 'نمایش {n} پیشنهاد', close: 'بستن',
  rubiStrip: 'سبدت را بر اساس بودجه‌ات بساز', rubiKicker: 'دستیار بودجه',
  disclaimer: 'قیمت‌ها و تصویرها همان‌طور است که فروشگاه‌ها در کاتالوگ‌های رسمی خود منتشر کرده‌اند. قیمت‌ها ممکن است تغییر کند یا موجودی در فروشگاه تمام شود، پس قیمت را هنگام خرید بررسی کنید. این سایت وابسته به هیچ فروشگاهی نیست و نماینده آن‌ها نیست.',
  sources: 'منابع', sourcesNote: 'صفحه‌های کاتالوگ رسمی هر فروشگاه را در روزهایی که کاتالوگش منتشر می‌شود و با رعایت قواعد خزش می‌خوانیم و پیوند محصول و تاریخ کاتالوگ را با هر پیشنهاد نگه می‌داریم.',
  home: 'خانه', stores: 'فروشگاه‌ها', storeN: 'فروشگاه', categories: 'دسته‌ها', footNote: 'قیمت‌ها به لیر ترکیه (₺)',
  lastChecked: 'خوانده‌شده از سایت خود فروشگاه‌ها',
};// Urdu. Written against the English map, key by key. Right-to-left like Arabic, but
// with Latin digits: an Urdu reader here expects 2026, not ٢٠٢٦.
T.ur = {
  htmlLang: 'ur', dir: 'rtl', switchName: 'اردو', menu: 'مینو', more: 'مزید', pages: 'صفحات',
  tagline: 'ترکیہ کی ہر سپر مارٹ آفر ایک ہی جگہ',
  h1: 'اس ہفتے ترکیہ میں سپر مارٹ کی آفرز',
  h1store: (n) => `${n} آفرز اس ہفتے`,
  h1cat: (n) => `${n} آفرز اس ہفتے`,
  lead: 'ہم ہر زنجیر کی اپنی ویب سائٹ سے ہفتہ وار کیٹلاگ پڑھتے ہیں اور یہاں اردو، عربی، انگریزی اور ترکی میں دکھاتے ہیں: ہر آفر اپنی قیمت اور اس تاریخ کے ساتھ جس دن ہم نے اسے پڑھا۔',
  weekOf: (s) => `${s} کا ہفتہ`,
  readLine: '{d} کو پڑھا گیا',
  updated: 'تازہ کاری',
  offers: 'آفرز',
  allStores: 'تمام اسٹورز', allCats: 'تمام زمرے',
  notFoundTitle: 'صفحہ نہیں ملا', notFoundLead: 'آپ نے جو لنک کھولا وہ اب موجود نہیں، یا کبھی تھا ہی نہیں۔ پروڈکٹ تلاش کریں یا کسی اسٹور سے شروع کریں۔',
  search: 'پروڈکٹ تلاش کریں…', sortSmart: 'بہترین مماثلت', sortDisc: 'سب سے زیادہ رعایت', sortAsc: 'قیمت: کم سے زیادہ', sortDesc: 'قیمت: زیادہ سے کم',
  loadMore: 'مزید دکھائیں', shown: '{m} میں سے {n} دکھائے جا رہے ہیں', noResults: 'کوئی آفر مماثل نہیں۔',
  discAny: 'رعایت کے ساتھ', discCard: 'کارڈ والی قیمت',
  disc: 'رعایت', price: 'قیمت', any: 'تمام', activeFilters: 'فعال فلٹرز', clearAll: 'سب صاف کریں',
  emptyWhy: '{f} سے کوئی آفر مماثل نہیں۔ فلٹرز ہلکے کریں یا صاف کر دیں۔', noOffersHere: 'اس ہفتے یہاں کچھ نہیں۔', noOffersHint: 'نیچے کے زمرے اور اسٹورز وہ سب کچھ رکھتے ہیں جو ابھی پیش کیا جا رہا ہے۔',
  noSize: 'حجم درج نہیں',
  archiveLink: 'اس اسٹور کا کیٹلاگ آرکائیو',
  calendar: 'کیٹلاگ کیلنڈر',
  priceIndex: 'قیمت کا اشاریہ',
  priceIndexScope: 'یہ اشاریہ صرف سپر مارٹ، فارمیسی اور گھریلو سامان کے اسٹورز کو کور کرتا ہے۔ الیکٹرانکس اور فرنیچر کے اسٹورز دوسری چیزیں بیچتے ہیں، اور اُن کی اوسط سپر مارٹ پروڈکٹ کی اوسط سے موازنہ کے قابل نہیں۔',
  priceIndexLead: 'ایک پروڈکٹ کی اوسط قیمت: وہ پروڈکٹس جو ہر ریکارڈ شدہ ہفتے میں آئے، ہر زنجیر کے لیے الگ، آخری ریکارڈ شدہ ہفتے کی قیمت پر۔ نہ کوئی اندازہ اور نہ اپنی طرف سے کوئی بنیاد۔ آخری ہفتہ ابھی جاری ہے، اس کا موازنہ ہفتہ ختم ہونے پر مکمل ہوتا ہے۔',
  basedOnWeeks: '{n} کی بنیاد پر',
  weekOne: 'ریکارڈ شدہ ہفتہ',
  weeksMany: 'ریکارڈ شدہ ہفتے',
  weekCol: 'ہفتہ',
  basketOf: '{n} پروڈکٹس کی اوسط', priceCountNote: 'ہر کارڈ اُس زنجیر میں ایک پروڈکٹ کی اوسط قیمت دکھاتا ہے: وہ پروڈکٹس جو ہر ریکارڈ شدہ ہفتے میں اُس کے پاس تھیں، آخری ریکارڈ شدہ ہفتے کی قیمت پر۔ یہ ٹوکری کا مجموعہ نہیں۔',
  needTwo: 'موازنے کے لیے دوسرا ہفتہ درکار ہے',
  changeCol: 'تبدیلی',
  priceHistory: 'پچھلے ہفتوں میں یہ پروڈکٹ',
  priceSince: 'پہلے ریکارڈ شدہ ہفتے سے تبدیلی: {p}',
  myList: 'میری فہرست',
  rubiCta: 'روبی سے پوچھیں',
  searchWord: 'تلاش',
  popularSearches: 'سب سے زیادہ تلاش کیا گیا',
  qTitle: '«{q}» کے نتائج',
  qCount: '{n} نتائج',
  qShown: '{m} میں سے {n} دکھائے جا رہے ہیں',
  qNone: '«{q}» کے لیے کچھ نہیں۔ چھوٹا لفظ آزمائیں یا کسی زمرے سے شروع کریں۔', qStartCat: 'زمرے', qClear: 'تلاش صاف کریں',
  qFallback: '«{q}» کے لیے سب کچھ نہیں ملا؛ یہ وہی ہے جو «{w}» کے لیے ہمارے پاس ہے۔',
  qMore: '{n} مزید نتائج — تلاش کو واضح لفظ سے محدود کریں۔',
  qMoreBtn: 'مزید دکھائیں',
  addToList: 'فہرست میں شامل کریں',
  casePrice: 'کارٹن کی قیمت',
  noEndDate: 'اختتام کی تاریخ اعلان نہیں ہوئی',
  shareWhats: 'واٹس ایپ پر شیئر کریں',
  baskets: 'موقع کے مطابق ٹوکریاں',
  basketsLead: 'اس ہفتے کی آفرز سے تیار ٹوکریاں: ٹوکری کے ہر سامان کے لیے سب سے سستی آفر لیتے ہیں اور مجموعہ دکھاتے ہیں۔ ایک ٹیپ سے ٹوکری آپ کی فہرست میں آ جاتی ہے۔',
  basketAdd: 'ٹوکری میری فہرست میں شامل کریں',
  basketTotal: 'مجموعہ',
  basketMissing: 'کم ہے: {n}',
  basketMissingNamed: '{n} کم ہے: {w} — اس ہفتے کوئی مماثل آفر نہیں۔',
  bestDeals: 'سب سے بڑی رعایتیں',
  bestLead: 'اس ہفتے کے کیٹلاگ میں سب سے بڑی فیصد رعایتیں، ہر ایک اپنی فی اکائی قیمت کے ساتھ، کیونکہ چھوٹی پیکنگ پر بڑی فیصد ہمیشہ سستی خرید نہیں ہوتی۔',
  bestRule: 'رعایت کی فیصد کے مطابق ترتیب۔ آفر صرف اُس وقت آتی ہے جب اُس کی فی اکائی قیمت معلوم ہو یا رعایت 40% یا زیادہ ہو۔',
  bestUnit: 'فی اکائی قیمت',
  altSame: '{store} میں سستا: {price}',
  altCat: 'اسی زمرے میں {store} کے پاس سستا: {price}',
  altUnitNote: 'اسی اکائی کے لیے',
  altNone: 'اس ہفتے اس سے سستا کوئی نہیں',
  xTitle: 'دوسری زنجیروں میں یہی پروڈکٹ',
  xNote: 'یہی پروڈکٹ اسی پیکنگ میں، فی اکائی قیمت سے موازنہ: فی کلو یا فی لیٹر۔',
  xEqual: 'یکساں قیمت',
  xChip: 'یہی پروڈکٹ {store} میں سستا: {price}',
  listTitle: 'آپ کی خریداری کی فہرست',
  listLead: 'جو چاہیں کسی بھی آفر سے شامل کریں؛ ہم یہی فہرست ہر اسٹور میں قیمت کرتے ہیں - اور جس اسٹور کے پاس کوئی چیز نہ ہو بتا دیتے ہیں، اُس کی قیمت کا اندازہ نہیں لگاتے۔',
  storeWord: 'اسٹور',
  publishesOn: 'وہ دن جن میں ہم نیا کیٹلاگ دیکھتے ہیں',
  lastRead: 'آخری بار پڑھا',
  nextExpected: 'متوقع اگلا کیٹلاگ',
  offersWord: 'آفرز',
  today: 'آج',
  calNote: 'یہ ہمارے دیکھنے کے دن ہیں، اسٹور کے اعلان کردہ دن نہیں: اسٹور اپنا کیٹلاگ آگے پیچھے کر سکتا ہے، اور ہم مقررہ دن دوبارہ دیکھتے ہیں۔',
  storeNow: 'اس اسٹور کی آفرز آج',
  priceBands: { u50: '50 ₺ سے کم', '50-100': '50–100 ₺', '100-200': '100–200 ₺', '200p': '200 ₺ اور زیادہ' },
  catalogue: 'کیٹلاگ', weekDeals: 'ہفتے کی آفرز', storeDeals: 'اسٹور کی آفرز',
  endsOn: '{d} کو ختم', priceReadOn: '{d} کی قیمت', filter: 'فلٹر', allOffers: 'تمام آفرز', sortBy: 'ترتیب', showAll: '{n} آفرز دکھائیں', close: 'بند کریں',
  rubiStrip: 'اپنے بجٹ کے مطابق ٹوکری بنائیں', rubiKicker: 'بجٹ اسسٹنٹ',
  disclaimer: 'قیمتیں اور تصاویر ویسی ہی ہیں جیسے اسٹورز نے اپنے سرکاری کیٹلاگ میں شائع کیں۔ قیمتیں بدل سکتی ہیں یا اسٹور میں سامان ختم ہو سکتا ہے، اس لیے خریدتے وقت قیمت دیکھ لیں۔ یہ سائٹ کسی اسٹور سے وابستہ نہیں اور اُن کی نمائندہ نہیں۔',
  sources: 'ذرائع', sourcesNote: 'ہم ہر اسٹور کے سرکاری کیٹلاگ صفحات اُن دنوں پڑھتے ہیں جب وہ اپنا کیٹلاگ شائع کرتا ہے، اُن کے کرال قواعد کی پاسداری کرتے ہوئے، اور ہر آفر کے ساتھ پروڈکٹ کا لنک اور کیٹلاگ کی تاریخ رکھتے ہیں۔',
  home: 'سرورق', stores: 'اسٹورز', storeN: 'اسٹور', categories: 'زمرے', footNote: 'قیمتیں ترکی لیرا (₺) میں',
  lastChecked: 'اسٹورز کی اپنی ویب سائٹس سے پڑھا گیا',
};
// Spanish (Spain). Written against the English map, key by key, and checked against
// the Turkish page beside it; placeholders are kept exactly as they are.
T.es = {
  htmlLang: 'es', dir: 'ltr', switchName: 'Español', menu: 'Menú', more: 'Más', pages: 'Páginas',
  tagline: 'Todas las ofertas de los supermercados de Turquía en un solo lugar',
  h1: 'Las ofertas de los supermercados de Turquía esta semana',
  h1store: (n) => `${n}: ofertas de esta semana`,
  h1cat: (n) => `${n}: ofertas de esta semana`,
  lead: 'Leemos los catálogos semanales de los supermercados en las webs de las propias cadenas y los mostramos aquí en español, árabe, inglés y turco: cada oferta con su precio y la fecha en que la leímos.',
  weekOf: (s) => `Semana del ${s}`,
  readLine: 'Leído el {d}',
  updated: 'Actualizado',
  offers: 'ofertas',
  allStores: 'Todas las tiendas', allCats: 'Todas las categorías',
  notFoundTitle: 'Página no encontrada', notFoundLead: 'El enlace que abrió ya no existe, o nunca existió. Busque el producto o empiece por una de las tiendas.',
  search: 'Buscar un producto…', sortSmart: 'Mejor coincidencia', sortDisc: 'Mayor descuento', sortAsc: 'Precio: de menor a mayor', sortDesc: 'Precio: de mayor a menor',
  loadMore: 'Ver más', shown: 'Mostrando {n} de {m}', noResults: 'Ninguna oferta coincide.',
  discAny: 'Con descuento', discCard: 'Solo precio de tarjeta',
  disc: 'Descuento', price: 'Precio', any: 'Todas', activeFilters: 'Filtros activos', clearAll: 'Borrar todo',
  emptyWhy: 'Ninguna oferta coincide con {f}. Pruebe a aflojar o borrar los filtros.', noOffersHere: 'Aquí no hay nada esta semana.', noOffersHint: 'Las categorías y tiendas de abajo tienen todo lo que está en oferta ahora mismo.',
  noSize: 'Tamaño no indicado',
  archiveLink: 'Archivo de catálogos de esta tienda',
  calendar: 'Calendario de catálogos',
  priceIndex: 'Índice de precios',
  priceIndexScope: 'El índice cubre solo supermercados, farmacias y tiendas de droguería. Las tiendas de electrónica y muebles venden otras cosas, y su media no es comparable con la media del precio de un producto de supermercado.',
  priceIndexLead: 'El precio medio de un producto: los productos que aparecen en todas las semanas que hemos registrado, por cadena y al precio de la última semana registrada. Sin estimaciones y sin una base inventada por nosotros. La última semana sigue en curso, así que su comparación se completa cuando acabe.',
  basedOnWeeks: 'Sobre {n}',
  weekOne: 'semana registrada',
  weeksMany: 'semanas registradas',
  weekCol: 'Semana',
  basketOf: 'media de {n} productos', priceCountNote: 'Cada tarjeta muestra el precio medio de un producto en esa cadena: los productos que tuvo en todas las semanas registradas, al precio de la última semana registrada. No es el total de una cesta.',
  needTwo: 'la comparación necesita una segunda semana',
  changeCol: 'Cambio',
  priceHistory: 'Este producto en semanas anteriores',
  priceSince: 'Cambio desde la primera semana que registramos: {p}',
  myList: 'Mi lista',
  rubiCta: 'Pregunta a Rubi',
  searchWord: 'Buscar',
  popularSearches: 'Lo más buscado',
  qTitle: 'Resultados para «{q}»',
  qCount: '{n} resultados',
  qShown: 'mostrando {n} de {m}',
  qNone: 'Nada para «{q}». Pruebe una palabra más corta o empiece por una categoría.', qStartCat: 'Categorías', qClear: 'Borrar la búsqueda',
  qFallback: 'No hay nada para «{q}» completo, así que esto es lo que tenemos para «{w}».',
  qMore: '{n} resultados más — acote la búsqueda con una palabra más clara.',
  qMoreBtn: 'Ver más',
  addToList: 'Añadir a la lista',
  casePrice: 'Precio por caja',
  noEndDate: 'Fecha de fin no anunciada',
  shareWhats: 'Compartir en WhatsApp',
  baskets: 'Cestas por ocasión',
  basketsLead: 'Cestas listas con las ofertas de esta semana: tomamos la oferta más barata de cada artículo de la cesta y mostramos el total. Un toque y la cesta pasa a su lista.',
  basketAdd: 'Añadir la cesta a mi lista',
  basketTotal: 'Total',
  basketMissing: 'falta: {n}',
  basketMissingNamed: 'falta {n}: {w} — ninguna oferta coincide esta semana.',
  bestDeals: 'Mayores descuentos',
  bestLead: 'Los mayores descuentos en porcentaje de los catálogos de esta semana, cada uno con su precio por unidad, porque un porcentaje grande en un paquete pequeño no siempre es la compra más barata.',
  bestRule: 'Ordenado por porcentaje de descuento. Una oferta aparece cuando tiene precio por unidad conocido o un descuento del 40% o más.',
  bestUnit: 'Precio por unidad',
  altSame: 'Más barato en {store}: {price}',
  altCat: 'Más barato en la misma sección en {store}: {price}',
  altUnitNote: 'por la misma unidad',
  altNone: 'Esta semana no hay nada más barato',
  xTitle: 'El mismo producto en otras cadenas',
  xNote: 'El mismo producto con el mismo envase, comparado por precio por unidad: por kilo o por litro.',
  xEqual: 'mismo precio',
  xChip: 'El mismo producto más barato en {store}: {price}',
  listTitle: 'Su lista de la compra',
  listLead: 'Añada lo que necesite desde cualquier oferta y ponemos precio a esa misma lista en cada tienda, y le decimos qué tienda no tiene un artículo en vez de inventar su precio.',
  storeWord: 'Tienda',
  publishesOn: 'Días en que comprobamos un catálogo nuevo',
  lastRead: 'Última lectura',
  nextExpected: 'Próximo catálogo previsto',
  offersWord: 'ofertas',
  today: 'hoy',
  calNote: 'Estos son nuestros días de comprobación, no fechas anunciadas por la tienda: una tienda puede adelantar o retrasar su catálogo, y nosotros volvemos a mirar el día previsto.',
  storeNow: 'Las ofertas de esta tienda hoy',
  priceBands: { u50: 'menos de 50 ₺', '50-100': '50–100 ₺', '100-200': '100–200 ₺', '200p': '200 ₺ o más' },
  catalogue: 'Catálogo', weekDeals: 'Ofertas de la semana', storeDeals: 'Ofertas de la tienda',
  endsOn: 'Termina el {d}', priceReadOn: 'Precio del {d}', filter: 'Filtrar', allOffers: 'Todas las ofertas', sortBy: 'Ordenar', showAll: 'Ver {n} ofertas', close: 'Cerrar',
  rubiStrip: 'arma una cesta según tu presupuesto', rubiKicker: 'Asistente de presupuesto',
  disclaimer: 'Los precios y las imágenes son los que las tiendas publicaron en sus propios catálogos. Los precios pueden cambiar o agotarse en tienda, así que compruebe el precio en caja. Este sitio no está afiliado ni respaldado por ninguna tienda.',
  sources: 'Fuentes', sourcesNote: 'Leemos las páginas de catálogo oficiales de cada tienda los días en que publica su catálogo, respetando sus normas de rastreo, y guardamos el enlace del producto y la fecha del catálogo con cada oferta.',
  home: 'Inicio', stores: 'Tiendas', storeN: 'tiendas', categories: 'Categorías', footNote: 'Precios en liras turcas (₺)',
  lastChecked: 'Leído de las webs de las propias tiendas',
};
T.fr = {
  htmlLang: 'fr',
  dir: 'ltr',
  switchName: 'Français',
  menu: 'Menu',
  more: 'Plus',
  pages: 'Pages',
  tagline: 'Toutes les promos des supermarchés turcs au même endroit',
  h1: 'Les promos des supermarchés en Turquie cette semaine',
  h1store: (n) => `${n} : les promos de la semaine`,
  h1cat: (n) => `${n} : les promos de la semaine`,
  lead: 'Nous lisons les catalogues hebdomadaires des supermarchés sur les sites des enseignes et les affichons ici en français, en anglais, en turc, en arabe, en russe et en allemand : chaque offre avec son prix et la date à laquelle nous l’avons lue.',
  weekOf: (s) => `Semaine : ${s}`,
  readLine: 'Lu le {d}',
  updated: 'Mis à jour',
  offers: 'offres',
  allStores: 'Tous les magasins',
  allCats: 'Toutes les catégories',
  notFoundTitle: 'Page introuvable',
  notFoundLead: 'Le lien que vous avez ouvert n’existe plus, ou n’a jamais existé. Cherchez le produit, ou partez de l’un des magasins.',
  search: 'Rechercher un produit…',
  sortSmart: 'Meilleures correspondances',
  sortDisc: 'Remise la plus forte',
  sortAsc: 'Prix croissant',
  sortDesc: 'Prix décroissant',
  loadMore: 'Afficher plus',
  shown: '{n} sur {m} affichés',
  noResults: 'Aucune offre ne correspond.',
  discAny: 'Avec remise', discCard: 'Prix carte uniquement',
  disc: 'Remise',
  price: 'Prix',
  any: 'Tous',
  activeFilters: 'Filtres actifs',
  clearAll: 'Tout effacer',
  emptyWhy: 'Aucune offre ne correspond à {f}. Essayez d’assouplir ou d’effacer les filtres.',
  noOffersHere: 'Rien ici cette semaine.',
  noOffersHint: 'Les catégories et les magasins ci-dessous contiennent tout ce qui est en promo en ce moment.',
  noSize: 'Taille non indiquée',
  archiveLink: 'Archives des catalogues de ce magasin',
  calendar: 'Calendrier des catalogues',
  priceIndex: 'Indice des prix',
  priceIndexScope: 'L’indice ne couvre que les supermarchés, les parapharmacies et les magasins de produits ménagers. Les enseignes d’électronique et de mobilier vendent autre chose, et leur moyenne n’est pas comparable à celle d’un produit de supermarché.',
  priceIndexLead: 'Le prix moyen d’un produit : les produits présents dans chaque semaine enregistrée, par enseigne, au prix de la dernière semaine enregistrée. Aucune estimation et aucun point de départ de notre part. La semaine la plus récente est encore en cours, sa comparaison ne sera complète qu’à la fin de la semaine.',
  basedOnWeeks: 'Sur {n}',
  weekOne: 'semaine enregistrée',
  weeksMany: 'semaines enregistrées',
  weekCol: 'Semaine',
  basketOf: 'moyenne sur {n} produits',
  priceCountNote: 'Chaque carte montre le prix moyen d’un produit dans cette enseigne : les produits qu’elle a eus chaque semaine enregistrée, au prix de la dernière semaine enregistrée. Ce n’est pas le total d’un panier.',
  needTwo: 'une comparaison demande une deuxième semaine',
  changeCol: 'Variation',
  priceHistory: 'Ce produit lors des semaines précédentes',
  priceSince: 'Variation depuis la première semaine enregistrée : {p}',
  myList: 'Ma liste',
  rubiCta: 'Demander à Rubi',
  searchWord: 'Recherche',
  popularSearches: 'Les recherches les plus fréquentes',
  qTitle: 'Résultats pour « {q} »',
  qCount: '{n} résultats',
  qShown: '{n} sur {m} affichés',
  qNone: 'Rien pour « {q} ». Essayez un mot plus court, ou partez d’une catégorie.',
  qFallback: 'Rien ne correspond à « {q} » en entier, voici ce que nous avons pour « {w} ».',
  qStartCat: 'Catégories',
  qClear: 'Effacer la recherche',
  qMore: '{n} résultats de plus. Affinez la recherche avec un mot plus précis.',
  qMoreBtn: 'Afficher plus',
  addToList: 'Ajouter à la liste',
  casePrice: 'Prix du carton',
  noEndDate: 'Date de fin non annoncée',
  shareWhats: 'Partager sur WhatsApp',
  baskets: 'Paniers pour chaque occasion',
  basketsLead: 'Des paniers prêts à partir des offres de la semaine : nous prenons l’offre la moins chère pour chaque article du panier et affichons le total. Un appui ajoute le panier à votre liste.',
  basketAdd: 'Ajouter le panier à ma liste',
  basketTotal: 'Total',
  basketMissing: 'manquant : {n}',
  basketMissingNamed: 'manquant {n} : {w}, aucune offre correspondante cette semaine.',
  bestDeals: 'Les plus grosses remises',
  bestLead: 'Les plus fortes remises en pourcentage des catalogues de cette semaine, chacune avec son prix à l’unité, car un gros pourcentage sur un petit paquet n’est pas toujours l’achat le moins cher.',
  bestRule: 'Trié par remise. Une offre apparaît si son prix à l’unité est connu ou si sa remise atteint 40 % ou plus.',
  bestUnit: 'Prix à l’unité',
  altSame: 'Moins cher chez {store} : {price}',
  altCat: 'Moins cher dans la même catégorie chez {store} : {price}',
  altUnitNote: 'pour la même unité',
  altNone: 'Rien de moins cher cette semaine',
  xTitle: 'Le même produit dans d’autres enseignes',
  xNote: 'Le même produit dans le même paquet, comparé au prix à l’unité : au kilo ou au litre.',
  xEqual: 'même prix',
  xChip: 'Le même produit moins cher chez {store} : {price}',
  listTitle: 'Votre liste de courses',
  listLead: 'Ajoutez ce qu’il vous faut depuis n’importe quelle offre et nous chiffrons la même liste dans chaque magasin - et nous disons quel magasin n’a pas un article au lieu d’en deviner le prix.',
  storeWord: 'Magasin',
  publishesOn: 'Jours où nous vérifions un nouveau catalogue',
  lastRead: 'Dernière lecture',
  nextExpected: 'Prochain catalogue attendu',
  offersWord: 'offres',
  today: 'aujourd’hui',
  calNote: 'Ce sont nos jours de vérification, pas des dates annoncées par le magasin : un magasin peut avancer ou reculer son catalogue, et nous regardons à nouveau le jour prévu.',
  storeNow: 'Les offres de ce magasin aujourd’hui',
  priceBands: { u50: 'moins de 50 ₺', '50-100': '50–100 ₺', '100-200': '100–200 ₺', '200p': '200 ₺ et plus' },
  catalogue: 'Catalogue',
  weekDeals: 'Promos de la semaine',
  storeDeals: 'Offres du magasin',
  endsOn: 'Jusqu’au {d}',
  priceReadOn: 'Prix au {d}',
  filter: 'Filtrer',
  allOffers: 'Toutes les offres',
  sortBy: 'Trier',
  showAll: 'Afficher {n} offres',
  close: 'Fermer',
  rubiStrip: 'composez un panier selon votre budget',
  rubiKicker: 'Assistant budget',
  disclaimer: 'Les prix et les images sont ceux publiés par les magasins dans leurs propres catalogues. Les prix peuvent changer ou les stocks s’épuiser en magasin, vérifiez le prix en caisse. Ce site n’est affilié à aucun magasin et n’est approuvé par aucun d’entre eux.',
  sources: 'Sources',
  sourcesNote: 'Nous lisons les pages de catalogue officielles de chaque magasin les jours où il les publie, dans le respect de ses règles de crawl, et conservons le lien du produit et la date du catalogue avec chaque offre.',
  home: 'Accueil',
  stores: 'Magasins', storeN: 'enseignes',
  categories: 'Catégories',
  footNote: 'Prix en livres turques (₺)',
  lastChecked: 'Lus sur les sites des magasins',
};
T.de = {
  htmlLang: 'de',
  dir: 'ltr',
  switchName: 'Deutsch',
  menu: 'Menü',
  more: 'Mehr',
  pages: 'Seiten',
  tagline: 'Alle Supermarkt-Angebote der Türkei an einem Ort',
  h1: 'Die Supermarkt-Angebote dieser Woche in der Türkei',
  h1store: (n) => `${n}: Angebote dieser Woche`,
  h1cat: (n) => `${n}: Angebote dieser Woche`,
  lead: 'Wir lesen die wöchentlichen Supermarkt-Kataloge auf den eigenen Seiten der Ketten und zeigen sie hier auf Deutsch, Englisch, Türkisch, Arabisch, Russisch und Französisch: jedes Angebot mit Preis und dem Datum, an dem wir es gelesen haben.',
  weekOf: (s) => `Woche: ${s}`,
  readLine: 'Gelesen am {d}',
  updated: 'Aktualisiert',
  offers: 'Angebote',
  allStores: 'Alle Märkte',
  allCats: 'Alle Kategorien',
  notFoundTitle: 'Seite nicht gefunden',
  notFoundLead: 'Der Link, den Sie geöffnet haben, existiert nicht mehr oder hat nie existiert. Suchen Sie das Produkt oder starten Sie bei einem der Märkte.',
  search: 'Produkt suchen…',
  sortSmart: 'Beste Treffer zuerst',
  sortDisc: 'Höchster Rabatt',
  sortAsc: 'Preis aufsteigend',
  sortDesc: 'Preis absteigend',
  loadMore: 'Mehr anzeigen',
  shown: '{n} von {m} angezeigt',
  noResults: 'Keine passenden Angebote.',
  discAny: 'Mit Rabatt', discCard: 'Nur mit Karte',
  disc: 'Rabatt',
  price: 'Preis',
  any: 'Alle',
  activeFilters: 'Aktive Filter',
  clearAll: 'Alle zurücksetzen',
  emptyWhy: 'Keine Angebote für {f}. Lockern Sie die Filter oder setzen Sie sie zurück.',
  noOffersHere: 'Diese Woche gibt es hier nichts.',
  noOffersHint: 'Die Kategorien und Märkte unten enthalten alles, was gerade im Angebot ist.',
  noSize: 'Größe nicht angegeben',
  archiveLink: 'Katalogarchiv dieses Markts',
  calendar: 'Katalogkalender',
  priceIndex: 'Preisindex',
  priceIndexScope: 'Der Index deckt nur Supermärkte, Drogerien und Haushaltsgeschäfte ab. Elektronik- und Möbelgeschäfte verkaufen andere Dinge; ihr Durchschnitt ist nicht mit dem Durchschnitt eines Supermarktprodukts vergleichbar.',
  priceIndexLead: 'Der Durchschnittspreis eines Produkts: die Produkte, die in jeder erfassten Woche vorkommen, je Kette zum Preis der letzten erfassten Woche. Keine Schätzung und kein eigener Ausgangspunkt. Die neueste Woche läuft noch, ihr Vergleich ist erst vollständig, wenn die Woche endet.',
  basedOnWeeks: 'Grundlage: {n}',
  weekOne: 'erfasste Woche',
  weeksMany: 'erfasste Wochen',
  weekCol: 'Woche',
  basketOf: 'Durchschnitt aus {n} Produkten',
  priceCountNote: 'Jede Karte zeigt den Durchschnittspreis eines Produkts dieser Kette: die Produkte, die sie in jeder erfassten Woche führte, zum Preis der letzten erfassten Woche. Es ist keine Korbsumme.',
  needTwo: 'ein Vergleich braucht eine zweite Woche',
  changeCol: 'Änderung',
  priceHistory: 'Dieses Produkt in früheren Wochen',
  priceSince: 'Änderung seit der ersten erfassten Woche: {p}',
  myList: 'Meine Liste',
  rubiCta: 'Rubi fragen',
  searchWord: 'Suche',
  popularSearches: 'Was am häufigsten gesucht wird',
  qTitle: 'Ergebnisse für „{q}“',
  qCount: '{n} Ergebnisse',
  qShown: '{n} von {m} angezeigt',
  qNone: 'Nichts für „{q}“. Versuchen Sie ein kürzeres Wort oder starten Sie bei einer Kategorie.',
  qFallback: 'Für „{q}“ als Ganzes gibt es nichts, das hier ist, was wir zu „{w}“ haben.',
  qStartCat: 'Kategorien',
  qClear: 'Suche löschen',
  qMore: '{n} weitere Ergebnisse. Grenzen Sie die Suche mit einem genaueren Wort ein.',
  qMoreBtn: 'Mehr anzeigen',
  addToList: 'Zur Liste hinzufügen',
  casePrice: 'Kartonpreis',
  noEndDate: 'Enddatum nicht angekündigt',
  shareWhats: 'Auf WhatsApp teilen',
  baskets: 'Körbe für jeden Anlass',
  basketsLead: 'Fertige Körbe aus den Angeboten dieser Woche: Wir nehmen für jede Position im Korb das günstigste Angebot und zeigen die Summe. Ein Tippen legt den Korb auf Ihre Liste.',
  basketAdd: 'Korb zu meiner Liste hinzufügen',
  basketTotal: 'Summe',
  basketMissing: 'fehlt: {n}',
  basketMissingNamed: 'fehlt {n}: {w} – diese Woche kein passendes Angebot.',
  bestDeals: 'Größte Rabatte',
  bestLead: 'Die größten prozentualen Rabatte in den Katalogen dieser Woche, jeweils mit Stückpreis, denn ein großer Prozentsatz auf eine kleine Packung ist nicht immer der günstigere Kauf.',
  bestRule: 'Nach Rabatt sortiert. Ein Angebot erscheint, wenn sein Stückpreis bekannt ist oder der Rabatt 40 % oder mehr beträgt.',
  bestUnit: 'Stückpreis',
  altSame: 'Günstiger bei {store}: {price}',
  altCat: 'Günstiger in derselben Kategorie bei {store}: {price}',
  altUnitNote: 'für dieselbe Einheit',
  altNone: 'Diese Woche nichts Günstigeres',
  xTitle: 'Dasselbe Produkt bei anderen Ketten',
  xNote: 'Dasselbe Produkt in derselben Packung, verglichen über den Stückpreis: pro Kilo oder pro Liter.',
  xEqual: 'gleicher Preis',
  xChip: 'Dasselbe Produkt günstiger bei {store}: {price}',
  listTitle: 'Ihre Einkaufsliste',
  listLead: 'Fügen Sie aus jedem beliebigen Angebot hinzu, was Sie brauchen; wir berechnen dieselbe Liste für jeden Markt und sagen, welchem Markt eine Position fehlt, statt den Preis zu schätzen.',
  storeWord: 'Markt',
  publishesOn: 'Tage, an denen wir einen neuen Katalog prüfen',
  lastRead: 'Zuletzt gelesen',
  nextExpected: 'Erwarteter nächster Katalog',
  offersWord: 'Angebote',
  today: 'heute',
  calNote: 'Das sind unsere Prüftage, nicht vom Markt angekündigte Termine: Ein Markt kann seinen Katalog vorziehen oder verschieben, und wir sehen am geplanten Tag erneut nach.',
  storeNow: 'Angebote dieses Markts heute',
  priceBands: { u50: 'unter 50 ₺', '50-100': '50–100 ₺', '100-200': '100–200 ₺', '200p': '200 ₺ und mehr' },
  catalogue: 'Katalog',
  weekDeals: 'Angebote der Woche',
  storeDeals: 'Angebote des Markts',
  endsOn: 'Endet am {d}',
  priceReadOn: 'Preis vom {d}',
  filter: 'Filter',
  allOffers: 'Alle Angebote',
  sortBy: 'Sortieren',
  showAll: '{n} Angebote anzeigen',
  close: 'Schließen',
  rubiStrip: 'Korb nach Ihrem Budget bauen',
  rubiKicker: 'Budget-Assistent',
  disclaimer: 'Preise und Bilder entsprechen den Angaben der Märkte in ihren eigenen Katalogen. Preise können sich ändern und Bestände im Markt ausverkauft sein. Prüfen Sie den Preis an der Kasse. Diese Seite ist keinem Markt angeschlossen und wird von keinem empfohlen.',
  sources: 'Quellen',
  sourcesNote: 'Wir lesen die offiziellen Katalogseiten jedes Markts an den Tagen, an denen er sie veröffentlicht, unter Beachtung der Crawl-Regeln, und bewahren zu jedem Angebot den Produktlink und das Katalogdatum auf.',
  home: 'Start',
  stores: 'Märkte', storeN: 'Märkte',
  categories: 'Kategorien',
  footNote: 'Preise in türkischen Lira (₺)',
  lastChecked: 'Gelesen auf den eigenen Seiten der Märkte',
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
  // Three chains the catalogue reads but this table never listed: 97 offers between
  // them showed the raw id ("mediamarkt") instead of the brand, and the store count
  // said 23 where the data held 26. Colours are their own, checked against every
  // accent already in the table.
  { id: 'mediamarkt', name: 'MediaMarkt', url: 'https://www.mediamarkt.com.tr/', acc: '#C8102E', catalogNote: { ar: 'عروض MediaMarkt', en: 'MediaMarkt deals', tr: 'MediaMarkt fırsatları' } },
  { id: 'karaca', name: 'Karaca', url: 'https://www.karaca.com/indirimli-urunler', acc: '#8A1538', catalogNote: { ar: 'منتجات Karaca المخفّضة', en: 'Karaca reduced items', tr: 'Karaca indirimli ürünler' } },
  { id: 'decathlon', name: 'Decathlon', url: 'https://www.decathlon.com.tr/', acc: '#0082C3', catalogNote: { ar: 'عروض Decathlon', en: 'Decathlon deals', tr: 'Decathlon fırsatları' } },
  // Metro's insert prints unit prices, not pack prices: every price is per 100 g,
  // so the card and the offer page have to say so or the number reads as a pack.
  { id: 'metro', name: 'Metro', url: 'https://brosurler.metro-tr.com/', catalogNote: { ar: 'كتالوج Metro - الأسعار أسعار وحدة (لكل 100 جم)', en: 'Metro catalogue - prices are unit prices per 100 g', tr: 'Metro kataloğu - fiyatlar 100 g birim fiyatıdır' } },
  // Koçtaş is not a grocer: it belongs in the diverse group, away from the basket
  // comparisons, so a basket of food never picks up a drill.
  { id: 'koctas', name: 'Koçtaş', url: 'https://www.koctas.com.tr/firsat-urunleri', group: 'diverse', catalogNote: { ar: 'عروض Koçtaş', en: 'Koçtaş deals', tr: 'Koçtaş fırsatları' } },
];

// A chain that is read but not curated above is still a store. data/chains.json carries
// its name and its source URL, and the catalogue carries its offers, so nothing has to be
// remembered in two places. This is the third time the count drifted: the page counted
// this list while meta.json counted the catalogue, and cagri and flormar - read since
// 22 Dec, 5,407 and 1,988 offers between them on 23 Dec - were in one and not the other.
// Measured 23 Dec 2026: the home page said 26 stores, meta.json held 28.
// readJson does not exist in this file: the helper was removed in a refactor and this
// one call was left behind. The try/catch around it turned the ReferenceError into an
// empty map, so every chain in data/chains.json was silently dropped: cagri and flormar
// had no route (404 on the largest chain in the catalogue), /stores/ printed their ids,
// and the store pages had no display name. Read the file directly, and say so if it
// cannot be read instead of pretending the catalogue has no chains.
const CHAINS_CFG = (() => {
  try {
    return JSON.parse(readFileSync('data/chains.json', 'utf8')) || {};
  } catch (e) {
    console.error('data/chains.json could not be read: ' + e.message);
    return {};
  }
})();
const GENERIC_NOTE = { ar: '\u0643\u062a\u0627\u0644\u0648\u062c \u0627\u0644\u0645\u062a\u062c\u0631', en: 'Store catalogue', tr: 'Ma\u011faza katalo\u011fu', ru: '\u041a\u0430\u0442\u0430\u043b\u043e\u0433 \u043c\u0430\u0433\u0430\u0437\u0438\u043d\u0430' };
GENERIC_NOTE.fa = 'کاتالوگ فروشگاه';
GENERIC_NOTE.ur = 'اسٹور کا کیٹلاگ';
GENERIC_NOTE.es = 'Catálogo de la tienda';
GENERIC_NOTE.fr = 'Catalogue du magasin';
GENERIC_NOTE.de = 'Katalog des Markts';
for (const [id, c] of Object.entries(CHAINS_CFG)) {
  if (STORES.some((x) => x.id === id)) continue;
  STORES.push({ id, name: (c && c.name) || id, url: (c && c.source) || '', catalogNote: { ...GENERIC_NOTE } });
}
// A chain that sells its own products at its own list price. There is no catalogue
// discount to speak of, so a page that calls them "this week's offers" says something
// untrue: Arçelik and Vestel are the manufacturer's own catalogue, read off each
// product page's JSON-LD, and neither publishes a discount rate at all. Marked in
// data/chains.json beside the chain it belongs to, so a third manufacturer is one line.
const MAKER = new Set(Object.entries(CHAINS_CFG)
  .filter(([, c]) => c && c.manufacturer === true)
  .map(([id]) => id));
const MAKER_NOTE = {
  ar: 'أسعار قائمة المصنع، مش عرض خصم',
  tr: 'Üretici liste fiyatı, indirim değil',
  en: 'Manufacturer list price, not a discount',
  ru: 'Цена по прайсу производителя, не скидка',
  de: 'Listenpreis des Herstellers, kein Rabatt',
  fr: 'Prix catalogue du fabricant, pas une remise',
  es: 'Precio de lista del fabricante, no un descuento',
  fa: 'قیمت فهرست کارخانه است، نه تخفیف',
  ur: 'یہ فیکٹری لسٹ قیمت ہے، رعایت نہیں',
};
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
// The chat's badge table, built from the same two sources the cards use, so a chain
// added to data/chains.json is named in the chat as well as on its own page.
const storeNamesJson = () => {
  const names = {};
  for (const [id, cfg] of Object.entries(CHAINS_CFG)) if (cfg && cfg.name) names[id] = cfg.name;
  for (const [id, n] of Object.entries(STORE_BADGE)) if (!names[id]) names[id] = n;
  return JSON.stringify(names);
};
const STORE_BY_ID = Object.fromEntries(STORES.map((x) => [x.id, x]));
// One way to name a chain, used by the cards, the menus and the store page body. A name
// that is only the id is not a name: data/chains.json carries the display name of every
// chain we read, and a page whose heading reads "cagri" while the card beside it reads
// "Çağrı Market" is the same fault twice. If neither source has a name the build stops,
// because that is a data problem and printing the slug hides it.
const storeMeta = (id) => {
  const cur = STORE_BY_ID[id];
  if (cur && cur.name && cur.name !== id) return cur;
  const cfg = CHAINS_CFG[id] || {};
  if (cfg.name) {
    return {
      ...(cur || {}), id, name: cfg.name,
      url: (cur && cur.url) || cfg.source || '',
      catalogNote: (cur && cur.catalogNote) || { ...GENERIC_NOTE },
    };
  }
  console.error(`build stopped: the chain "${id}" has no display name.`);
  console.error(`Add it to data/chains.json as {"${id}": {"name": "..."}} and build again.`);
  process.exit(1);
};
// Every chain the site knows, or the badge prints the word "undefined": a card from
// Gürmar (gurmar) shipped on the live home page on 19 Dec with exactly that label.
const STORE_BADGE = { mopas: 'Mopaş', bim: 'BİM', sok: 'Şok', bizimtoptan: 'Bizim Toptan', a101: 'A101', migros: 'Migros',
  carrefoursa: 'CarrefourSA', tarimkredi: 'Tarım Kredi', hakmar: 'Hakmar', happy: 'Happy Center', gratis: 'Gratis',
  watsons: 'Watsons', teknosa: 'Teknosa', vatan: 'Vatan Bilgisayar', rossmann: 'Rossmann', hakmarexpress: 'Hakmar Express',
  kimmarket: 'Kim Market', yunus: 'Yunus Market', gurmar: 'Gürmar', macrocenter: 'Macrocenter', ikea: 'IKEA', metro: 'Metro', koctas: 'Koçtaş',
  onur: 'Onur', file: 'File', sec: 'Seç', onurmarket: 'Onur Market',
  mediamarkt: 'MediaMarkt', karaca: 'Karaca', decathlon: 'Decathlon' };
// A badge is never blank: an unknown id falls back to the store's own name from the
// data rather than to the string "undefined".
const badgeName = (o) => STORE_BADGE[o.store] || storeMeta(o.store).name;
// The count comes from the catalogue, never from the list above: a chain that is read but
// missing from STORES was counted in meta.json and not on the page, and the two drifted
// every time a chain was added. Deriving the set from the offers means a new chain is
// counted the day its first offer is read, whatever this file says about it.
// A chain we could not read this week keeps its page: see scripts/blocked.mjs for the
// rule and for what the numbers mean.
const PIPELINE_LAST = (() => {
  try { return JSON.parse(readFileSync('data/pipeline-last.json', 'utf8')); } catch (e) { return null; }
})();
// The history, not one run: a chain that published before and publishes nothing now is a
// chain we lost, and only the history knows it ever published.
const PIPELINE_RUNS = (() => {
  const out = [];
  try {
    for (const line of readFileSync('data/pipeline-runs.jsonl', 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try { out.push(JSON.parse(line)); } catch (e) { /* one bad line must not stop the build */ }
    }
  } catch (e) { /* no history is a build with nothing blocked */ }
  if (PIPELINE_LAST) out.push(PIPELINE_LAST);
  return out;
})();
const BLOCKED_CHAINS = () => blockedChains({ offers: data.offers, chains: CHAINS_CFG, runs: PIPELINE_RUNS });
// The stores that have at least one offer. Built once and reused: HEAD_NAV, the store
// chips and the page header all ask for it, three and a half times on every page, and
// each answer used to walk the whole catalogue (28,480 rows on 28 Dec, 203 million rows
// per 2,000 pages, 37 percent of the page phase's time). data.offers is fixed before the
// first page is written - it is replaced once, above, and filtered once, before the page
// loop - so the answer cannot change inside a build. If a later change starts mutating
// data.offers after the first page, this cache has to be dropped at that point.
let __activeStores = null;
const ACTIVE_STORES = () => {
  if (__activeStores) return __activeStores;
  const seen = new Set();
  const out = [];
  for (const o of data.offers) {
    if (seen.has(o.store)) continue;
    seen.add(o.store);
    // data/chains.json carries the name and the source of every chain we read, so a
    // chain nobody curated is still named properly instead of by its id.
    const cfg = CHAINS_CFG[o.store] || {};
    out.push(storeMeta(o.store));
  }
  __activeStores = out;
  return out;
};
// How many offers each chain has right now. Built once and reused: HEAD_NAV runs for
// every page, and counting 9,600 offers per page would cost more than the pages.
let __storeCounts = null;
const storeCount = (id) => {
  if (!__storeCounts) {
    __storeCounts = new Map();
    for (const o of data.offers) __storeCounts.set(o.store, (__storeCounts.get(o.store) || 0) + 1);
  }
  return __storeCounts.get(id) || 0;
};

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
  { id: 'happy', name: 'Happy Center', acc: '#D22630', url: 'https://www.happycenter.com.tr/aktuel' },
  { id: 'cagri', name: 'Çağrı Market', url: 'https://www.cagri.com/', acc: '#B0202E', catalogNote: { ar: 'الكتالوج الأونلاين كامل عبر API الموقع نفسه؛ السعر سعر العلبة، وسعر الوحدة زي ما الموقع بيسميه.', en: "The whole online catalogue through the site's own API; the price is the pack price, and the unit price as the site names it.", tr: "Kataloğun tamamı sitenin kendi API'si üzerinden; fiyat paket fiyatı, birim fiyat sitenin adlandırdığı gibi." } },
  { id: 'yunus', name: 'Yunus Market', acc: '#1B5FA8', url: 'https://www.yunusonline.com/' },
];

const BRAND = (() => { try { return JSON.parse(readFileSync('data/brand.json', 'utf8')); } catch (e) { console.error('data/brand.json could not be read (' + e.message + '): falling back to the default site name'); return { ar: 'أوفيرتا', en: 'Oferta', tr: 'Oferta', ru: 'Oferta', de: 'Oferta', fr: 'Oferta', es: 'Oferta', fa: 'Oferta', ur: 'Oferta' }; } })();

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
  const ct = CHAIN_T[lang] || CHAIN_T.en;
  const mine = ACTIVE_STORES().map((st) => {
    const n = data.offers.filter((o) => o.store === st.id).length;
    return `<a class="chain chain-ours" href="${esc(pathFor({ kind: 'store', store: st.id }, lang))}"><span class="chain-mark">${esc(st.name)}</span><span class="chain-meta"><b>${countTR(n)}</b> ${esc(ct.offer)}</span><span class="chain-note">${esc(ct.ours)}<svg class="ic-int" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></span></a>`;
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
    empty: 'لا توجد منتجات بهذه الميزانية.', needBudget: 'اكتب الميزانية أولاً.', retry: 'حاول تاني',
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
    empty: 'Nothing fits that budget.', needBudget: 'Enter a budget first.', retry: 'Try again',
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
    empty: 'Bu bütçeye ürün yok.', needBudget: 'Önce bütçeyi yaz.', retry: 'Yeniden dene',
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
 "needBudget": "Сначала укажите бюджет.", "retry": "Повторить",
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
  return JSON.stringify({ t: CHAT_T[lang] || CHAT_T.en }).replace(/</g, '\\u003c');
}
function builderHTML(lang) {
  const c = CHAT_T[lang] || CHAT_T.en;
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
const money = (v, lang) => moneyTR(v);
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
  const s = (d) => `${d.getUTCDate()} ${(MONTHS[lang] || MONTHS.en)[d.getUTCMonth()]}`;
  const core = mon.getUTCMonth() === sun.getUTCMonth() ? `${mon.getUTCDate()}–${s(sun)}` : `${s(mon)} – ${s(sun)}`;
  return `${lang === 'ar' ? '\u2067' : lang === 'ur' ? '\u2067' : lang === 'fa' ? '\u2067' : '\u2066'}${core} ${sun.getUTCFullYear()}\u2069`;
};
const updatedLabel = (lang) => {
  const d = new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : lang === 'tr' ? 'tr-TR' : lang === 'ru' ? 'ru-RU' : lang === 'es' ? 'es-ES' : lang === 'ur' ? 'ur-PK' : lang === 'fa' ? 'fa-IR' : lang === 'de' ? 'de-DE' : lang === 'fr' ? 'fr-FR' : lang === 'ur' ? 'ur-PK' : 'en-GB', {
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
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : lang === 'tr' ? 'tr-TR' : lang === 'es' ? 'es-ES' : lang === 'ur' ? 'ur-PK' : lang === 'fa' ? 'fa-IR' : lang === 'de' ? 'de-DE' : lang === 'fr' ? 'fr-FR' : lang === 'ur' ? 'ur-PK' : 'en-GB', {
    timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', numberingSystem: 'latn',
  }).format(d);
};
// The deal chips are drawn only where the page behind them exists: a deal band is a deep
// page, and fa, de, fr, es and ur do not build it, so linking it in those five languages
// was 35 dead links (measured 26 Dec on the live site: /de/{10..70}/deals/ all 404).
// This note lives here, in code. It was written inside the page template once and every
// visitor to the home page read it as a paragraph of English above the filter row.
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
        p: 'بنخزّن على جهازك قائمة مشترياتك وآخر فلتر استخدمته، ونسخة أوفلاين من الصفحات (بضعة ميجابايت) عشان الموقع يفتح من غير نت. مفيش إعلانات ولا تتبّع، والموقع شغال سواء قبلت أو رفضت.',
        yes: 'موافق', no: 'رفض', more: 'اللي بنخزنه بالتفصيل', settings: 'إعدادات الكوكيز' },
  en: { h: 'Cookies and storage',
        p: 'We store your shopping list and the last filter you used, plus an offline copy of the pages (a few megabytes) so the site opens without a connection. No ads and no tracking, and the site works whether you accept or reject.',
        yes: 'Accept', no: 'Reject', more: 'What we store, in detail', settings: 'Cookie settings' },
  tr: { h: 'Çerezler ve depolama',
        p: 'Cihazınızda listenizi ve son kullandığınız filtreyi, ayrıca sayfaların çevrimdışı bir kopyasını (birkaç megabayt) saklıyoruz; böylece site bağlantı olmadan da açılır. Reklam ve izleme yok; kabul etseniz de reddetseniz site çalışır.',
        yes: 'Kabul et', no: 'Reddet', more: 'Neyi sakladığımızın ayrıntısı', settings: 'Çerez ayarları' },
}
// Russian: written for this site, reviewed against the English map key by key.
CT.ru = {
 "h": "Файлы cookie и хранение",
 "p": "Мы храним на вашем устройстве список покупок и последний использованный фильтр, а также офлайн-копию страниц (несколько мегабайт), чтобы сайт открывался без связи. Никакой рекламы и отслеживания, и сайт работает и при согласии, и при отказе.",
 "yes": "Принять",
 "no": "Отказаться",
 "more": "Что именно мы храним",
 "settings": "Настройки cookie"
};
;
// GA4 for oferta.com.tr: property 571984672, web stream 16654646840, G-WESJMEWVV8.
//
// The tag does not load until the visitor has said yes. The site is Turkish, so KVKK wants
// consent for analytics cookies, and the cookie bar already records that choice under
// av:consent:v1 and fires an av:consent event - the tag follows that, and nothing else.
// No choice, no tag; accept, tag; the choice changes later, the tag follows it. Loading
// gtag.js unconditionally would put a _ga cookie on a visitor who never agreed, and the
// bar's own text promises the opposite.
//
// The strings below (the storage key and the event name) are the ones in site/consent.js;
// scripts/tests/ga4tag.test.mjs reads both files and fails if they drift apart.
const GA4_ID = 'G-WESJMEWVV8';
const GA4_TAG = `<script>(function(){var ID='${GA4_ID}';function ok(){try{var s=JSON.parse(localStorage.getItem('av:consent:v1')||'null');return !!(s&&s.v==='accept');}catch(e){return false;}}function load(){if(window.__ga4)return;window.__ga4=1;var s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtag/js?id='+ID;document.head.appendChild(s);window.dataLayer=window.dataLayer||[];window.gtag=function(){dataLayer.push(arguments);};gtag('js',new Date());gtag('config',ID);}if(ok())load();document.addEventListener('av:consent',function(e){if(e&&e.detail&&e.detail.v==='accept')load();});})();</script>`;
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
  : '') + sitePageLinks(lang);
// The site's own pages sit beside the legal ones in every footer: a reader who wants to know
// who runs the site, how a price was read, or where to write should not have to guess an address.
const sitePageLinks = (lang) => (INFO_PAGES.length
  ? `<div class="legal-links"><h2>${esc((INFOPAGES.heading && (INFOPAGES.heading[lang] || INFOPAGES.heading.en)) || '')}</h2><ul>${INFO_PAGES.map((p) => `<li><a href="${esc(pathFor({ kind: 'legal', slug: p.slug }, lang))}">${esc((p.nav && (p.nav[lang] || p.nav.en)) || p.slug)}</a></li>`).join('')}</ul></div>`
  : '');

const pathFor = (route, lang) => {
  const base = lang === 'ar' ? '/' : `/${lang}/`;
  if (route.kind === 'home') return base;
  if (route.kind === 'store') return `${base}store/${route.store}/`;
  if (route.kind === 'cat') return `${base}category/${route.slug}/`;
  if (route.kind === 'catHub') return `${base}category/`;
  if (route.kind === 'catalog') return `${base}catalog/${route.store}/${route.week}/`;
  if (route.kind === 'calendar') return `${base}calendar/`;
  if (route.kind === 'monthly') return `${base}prices/`;
  if (route.kind === 'best') return `${base}best/`;
  if (route.kind === 'stores') return `${base}stores/`;
  if (route.kind === 'aktuel') return `${base}aktuel/`;
  if (route.kind === 'cheapest') return `${base}en-ucuz-market/`;
  if (route.kind === 'fiyat') return `${base}fiyat/${route.slug}/`;
  if (route.kind === 'compare') return `${base}compare/${route.slug}/`;
  if (route.kind === 'compareHub') return `${base}compare/`;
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
  if (route.kind === 'blog') return '/tr/blog/';
  if (route.kind === 'post') return '/tr/blog/' + route.slug + '/';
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
  if (lang === 'fa') return ma === mb ? `${da} تا ${db} ${ma}` : `${fa} تا ${fb}`;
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
  return new Date(iso + 'T12:00:00Z').toLocaleDateString(lang === 'ar' ? 'ar' : lang === 'tr' ? 'tr-TR' : lang === 'es' ? 'es-ES' : lang === 'ur' ? 'ur-PK' : lang === 'fa' ? 'fa-IR' : lang === 'de' ? 'de-DE' : lang === 'fr' ? 'fr-FR' : lang === 'ur' ? 'ur-PK' : 'en-GB', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric', numberingSystem: 'latn' });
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
// A per-unit price more than a thousand times the item's own price is not a price, it is a
// parse failure: even a one gram item gives exactly a thousand, so nothing real lands above
// it. Measured 28 Dec 2026, "5G" in a phone title was read as five grams and the Galaxy S26
// Ultra at 99,999 TL printed 19,999,800 TL/kg on 165 rows. The guard is here, in the
// renderer, not in the ingest: it holds whatever the next read does to the data. The row
// keeps its price and loses only the per-unit line, and the count is published so a
// suppressed row is visible instead of silently hidden.
let UNIT_SUPPRESSED = 0;
// Split by the rule that fired: a count nobody can decompose gets read as the wrong thing.
const UNIT_BY_RULE = { 1: 0, 2: 0, 3: 0 };
const withUnitPrice = (o) => {
  if (NO_UNIT_CATS.has(o.category)) return o;
  const size = parseSize(o.title, o.unit);
  if (size.grams || size.litres || size.pieces) o.size = size;
  const up = unitPrice(o.price, size);
  if (up) o.unit_price = { value: Math.round(up.value * 100) / 100, unit: up.unit };
  const rule = absurdRule(o.unit_price, o.price, o.category);
  if (rule) {
    o.unit_price = null;
    UNIT_SUPPRESSED += 1;
    UNIT_BY_RULE[rule] += 1;
  }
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
  } catch (e) { console.error('data/brands.json could not be read (' + e.message + '): no reviewed brand will be matched'); return []; }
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
// The plain path is the Arabic page: functions/_proto.js answers /offer/<id>/ in Arabic.
// A card on a German page that pointed there sent a German visitor to an Arabic page,
// and it did the same for English, Turkish and Russian. Every language now has its own
// address, and the function answers all nine of them.
const offerPath = (lang, id) => (lang === 'ar' ? '/offer/' + id + '/' : '/' + lang + '/offer/' + id + '/');

// A row without an image used to throw here and take the whole build with it: one
// Şok offer with no image stopped every page from being written. The card already
// hides a broken image, so a missing one is an empty src, not a failed build.
// Vatan answers a bot challenge to every client that is not a real browser, so its
// pictures cannot be fetched by the build or shown by a visitor. They were captured
// once through a real browser and are carried here as bytes: the cards load from our
// own origin, and the page depends on nobody's CDN. Source and capture time are in
// the file itself.
const VATAN_IMAGES = (() => {
  try { return JSON.parse(readFileSync('data/vatan-images.json', 'utf8')); } catch (e) { console.error('data/vatan-images.json could not be read (' + e.message + '): vatan pictures are missing'); return null; }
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
// The pictures already on disk, from the cache manifest: 7,813 of 17,598 offers have a
// local file, and THUMB_MAP used to hold only the few hundred this run happened to
// fetch. Everything else fell back to the chain's own CDN even though the file was
// sitting in dist. Filled by thumbCacheIn and read by thumbFileOf through the map.
let THUMB_MANIFEST = {};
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
// A chain that has no picture for a product serves its own placeholder, and that file
// was the largest element on the home page: 98 Tarım Kredi offers pointed at
// tkkoop.com.tr/assets/image/yok.png, which the browser fetched from the chain's CDN,
// lazily, on our page - the LCP and a third-party request for a picture of nothing.
// "No picture" means our own file, served from our own origin.
const PH_PATTERN = /(?:^|\/)(?:yok|placeholder|no[-_]?image|no[-_]?photo|default[-_]?image|image[-_]?default|resim[-_]?yok|bos|empty|missing[-_]?image)\d*\.(?:png|jpe?g|webp|svg)(?:\?|$)/i;
const isPlaceholderPic = (url) => PH_PATTERN.test(String(url || ''));
// Filled once the catalogue is loaded: an offer whose picture is a placeholder or a
// banner shared by its whole chain renders the neutral tile, never the picture.
const BAD_PIC = new Set();
// Pictures the chain's own server answered 404 to, remembered between builds: asking again
// every run costs a request and changes nothing, and the card has to know before it writes
// an <img>. Only 404 is recorded - a 403 is this host being refused by a CDN that serves a
// real browser (scripts/pictures.mjs), and treating that as dead would delete pictures a
// visitor sees.
const DEAD_PICS = (() => {
  try { return new Set(Object.keys((JSON.parse(readFileSync('data/dead-images.json', 'utf8')) || {}).dead || {})); } catch { return new Set(); }
})();
const imgOf = (o) => {
  if (!o.image || isPlaceholderPic(o.image) || BAD_PIC.has(String(o.id))) return NO_PHOTO;
  // A picture the chain's server no longer has is not a picture: the card takes the same
  // neutral tile a placeholder takes, instead of hotlinking a URL that will never load.
  if (DEAD_PICS.has(String(o.image))) return NO_PHOTO;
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
let CARD_SEQ = 0;
function cardHTML(o, lang, opts = {}) {
  const t = T[lang];
  const pr = moneyParts(o.price, lang);
  // On the drops page the row's headline number is our own last-read delta, never the
  // store's crossed-out discount. Badge, crossed price and delta line all come from
  // that one source, so a card can't say "-40%" on the badge and "-21%" underneath it.
  const dm = opts.drops === true;
  const phD = dm ? priceDeltaOf(o) : null;
  // The badge prints the same number the delta line prints, to the same decimal: a
  // badge that rounds 28,7 to 29 while the line under it says 28,7 is two numbers for
  // one fact, which is the defect this whole row was fixed for.
  const discNum = dm
    ? (phD && phD.pct !== null && phD.pct < 0 ? String(Math.abs(phD.pct)).replace('.', ',') : null)
    : (o.discount_pct || null);
  const oldNum = dm ? (phD && phD.prev && Number(phD.prev.price) > 0 ? Number(phD.prev.price) : null) : (o.old_price || null);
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
  const hasReal = !!(o.image && !isPlaceholderPic(o.image));
  const img = hasReal
    ? (th && thWide
      ? `<img src="/assets/thumbs/${thWide}"${thSet} alt="${alt}" width="400" height="320"${prio} decoding="async" onerror="this.classList.add('broken')">`
      : `<img src="${esc(imgOf(o))}" alt="${alt}" width="400" height="320"${prio} decoding="async" onerror="this.classList.add('broken')">`)
    : '';
  return `${open}
<div class="thumb${img ? '' : ' noimg'}">${discNum ? `<span class="disc">\u2212${discNum}%</span>` : ''}<button class="addbtn" type="button" data-add="${esc(o.id)}" aria-label="${esc(t.addToList)}">+</button><span class="store ${o.store}"${badgeStyle(o.store)}>${esc(badgeName(o))}</span>${o.store === 'bizimtoptan' ? `<span class="caselab">${esc(t.casePrice)}</span>` : ''}${img}${ph}</div>
<div class="body">${o.brand ? `<div class="brandline">${esc(o.brand)}</div>` : ''}<h2 class="title">${esc(o.title)}</h2>${o.unit ? `<div class="unit">\u2066${esc(o.unit)}\u2069</div>` : ''}
<div class="prices"><span class="price"><span class="num">${esc(pr.num)}</span><span class="cur">${pr.cur}</span></span>${oldNum ? `<span class="old">${money(oldNum, lang)}</span>` : ''}</div>
${AVCARD.cardLine(o, lang, (v) => money(v, lang))}
${(() => {
  const ph = dm ? phD : priceDeltaOf(o);
  if (!ph || ph.delta === null) return '';
  const t2 = PD_T[lang] || PD_T.en;
  const sign = ph.delta > 0 ? '\u2191' : ph.delta < 0 ? '\u2193' : '';
  const cls = ph.delta > 0 ? 'up' : ph.delta < 0 ? 'down' : 'same';
  if (ph.delta === 0) return `<div class="pd same">${esc(t2.same)}</div>`;
  const amt = money(Math.abs(ph.delta), lang);
  const pct = ph.pct === null ? '' : ` (%${esc(String(Math.abs(ph.pct)).replace('.', ','))})`;
  const since = dm && ph.prev && ph.prev.day ? ` <span class="pdsince">${esc(t2.since.replace('{d}', fmtDate(ph.prev.day, lang)))}</span>` : '';
  return `<div class="pd ${cls}"><bdi>${sign} ${esc(amt)}${pct} ${esc(ph.delta > 0 ? t2.up : t2.down)}</bdi>${since}${ph.lowest ? ` <span class="pdlow">${esc(t2.low)}</span>` : ''}</div>`;
})()}
${perUnitOf(o) ? `<div class="unitp">${esc(unitLine(perUnitOf(o), lang))}</div>` : ''}
${(() => {
  const xc = cheapestSameProduct(o);
  if (!xc) return '';
  const st6 = STORE_BY_ID[xc.store];
  return `<div class="xchip">${esc(t.xChip.replace('{store}', STORE_BADGE[xc.store] || storeMeta(xc.store).name).replace('{price}', money(xc.price, lang)))}</div>`;
})()}
${staleRowBar(o, lang)}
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
// A weekly fall and a discount off the old price are two different claims and they sit
// side by side on the same card, so each carries its own word: "−17%" is the chain's
// discount, "↓ 8% نزل" is our own reading against the last price we saw.
const DROP_WORD = { ar: 'نزل', en: 'fell', tr: 'düştü', ru: 'упал', de: 'gesunken', fr: 'baisse', es: 'bajó', fa: 'کاهش', ur: 'کمی' };
// A price we read two days ago is not today's price, and the small read date under the
// card did not say that out loud. A row whose own read_at is older than 48 hours carries
// a line of its own, naming the date we read it. Only the three languages the site is
// written in; the rest read the English line rather than an invented translation.
const STALE_ROW_T = {
  ar: 'آخر قراءة للسعر في {d}، وليس سعر اليوم',
  en: "Price last read on {d}, not today's price",
  tr: 'Fiyat {d} tarihinde okundu, bugünün fiyatı değil',
};
// Fifteen thousand rows carry no read date at all - the catalogue on 26 Dec had 15,211 of
// 20,354 without one - and the note above formatted that missing date anyway: every list
// page showed "آخر قراءة للسعر في NaN undefined" under the card, 26 of them on the home
// page alone. A row with no date is still worth a warning; it just cannot name a day.
const STALE_ROW_NODATE_T = {
  ar: 'لم نسجّل تاريخ آخر قراءة لهذا السعر، فتحقّق منه في المتجر',
  en: 'We have no recorded date for this price, so check it in the store',
  tr: 'Bu fiyatın okunduğu tarih kayıtlı değil, fiyatı mağazada doğrulayın',
};
// The six languages the two notes above were missing. They fell back to English, so a
// Spanish store page carried the sentence "We have no recorded date for this price, so
// check it in the store" in the middle of Spanish copy - found by the render gate on
// 26 Dec, on 1,142 pages.
Object.assign(STALE_ROW_T, {
  ru: 'Цена прочитана {d}, это не сегодняшняя цена',
  de: 'Preis am {d} gelesen, nicht der heutige Preis',
  fr: 'Prix lu le {d}, ce n’est pas le prix du jour',
  es: 'Precio leído el {d}, no es el precio de hoy',
  fa: 'قیمت در {d} خوانده شد، نه قیمت امروز',
  ur: 'قیمت {d} کو پڑھی گئی، آج کی قیمت نہیں',
});
Object.assign(STALE_ROW_NODATE_T, {
  ru: 'Дата прочтения этой цены не записана — проверьте её в магазине',
  de: 'Für diesen Preis ist kein Lesedatum gespeichert – prüfen Sie ihn im Markt',
  fr: 'Aucune date de lecture n’est enregistrée pour ce prix ; vérifiez-le en magasin',
  es: 'No tenemos fecha de lectura de este precio; compruébalo en la tienda',
  fa: 'تاریخ خواندن این قیمت ثبت نشده است؛ آن را در فروشگاه بررسی کنید',
  ur: 'اس قیمت کی پڑھنے کی تاریخ درج نہیں؛ اسے اسٹور میں دیکھیں',
});
const STALE_MS = 48 * 60 * 60 * 1000;
const staleRowBar = (o, lang) => {
  // One rule, shared with the pipeline: a row is stale when the last read that saw this
  // price is older than 48 hours, and a row with no date at all is stale too.
  if (!isOlderThan(o && o.read_at, STALE_MS / 3600000)) return '';
  // A date that does not parse is not a date: say the price has no recorded read date
  // instead of formatting "undefined" into the sentence.
  const day = o && o.read_at ? String(o.read_at).slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(new Date(day + 'T12:00:00Z').getTime())) {
    const nod = STALE_ROW_NODATE_T[lang] || STALE_ROW_NODATE_T.en;
    return `<div class="card__stale" role="note">${esc(nod)}</div>`;
  }
  const d = fmtDate(day, lang);
  const txt = (STALE_ROW_T[lang] || STALE_ROW_T.en).replace('{d}', d);
  return `<div class="card__stale" role="note">${esc(txt)}</div>`;
};
const STORES_T = {
  ar: 'في {n} متاجر', en: 'in {n} shops', tr: '{n} markette', ru: 'в {n} магазинах',
  de: 'in {n} Märkten', fr: 'dans {n} magasins', es: 'en {n} tiendas', fa: 'در {n} فروشگاه', ur: '{n} اسٹورز میں',
};
const RUBI_T = {
  ar: 'قل ميزانيتك، ويبني لك سلة من عروض هذا الأسبوع.',
  tr: 'Bütçeni söyle, bu haftanın fırsatlarından sepet kursun.',
  en: 'Say your budget and it builds a basket from this week\u2019s offers.',
  ru: 'Назовите бюджет — соберём корзину из акций этой недели.',
};

// The pack a card shows. The size parsed from the title wins, because a store field
// that says "1 Adet" for a 300 g sausage is not the pack; the store's own field is the
// fallback. Where the value did come from that field, the card says so in a small line
// rather than passing it off as the product's stated size. A chain that sells by weight
// publishes "kg" and no pack: there the price IS the kilo price.
const SIZE_NOTE = { ar: 'الحجم من المتجر', en: 'size from the store', tr: 'boyut mağazadan', ru: 'размер от магазина' };
const PER_KG = { ar: 'سعر الكيلو', en: 'per kilo', tr: 'kilo fiyatı', ru: 'за кило' };
const sizeOf = (o) => {
  const text = String(o.size_text || '').trim()
    || (o.size && Number(o.size.qty) > 0 ? `${o.size.qty} ${o.size.base || ''}`.trim() : '')
    || (String(o.unit || '').toLowerCase() === 'kg' ? '' : String(o.unit || '').trim());
  const n = (v) => String(v || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const fromStore = !!text && o.unit_from !== 'title' && n(text) === n(o.unit);
  return { text, fromStore, byWeight: !text && String(o.unit || '').toLowerCase() === 'kg' };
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
  // An offer with no picture of its own gets no <img> at all. It used to point at the
  // grey icon file, which then hid the .thumb-ph tile underneath and left the card as an
  // empty grey rectangle with a picture icon in it: the one thing a shopper reads as
  // "this site is unfinished". Without the <img>, the tile shows the product's own name.
  const realPic = o.image && !isPlaceholderPic(o.image) && !BAD_PIC.has(String(o.id));
  const src = thWide ? `/assets/thumbs/${thWide}` : (realPic ? imgOf(o) : '');
  const srcset = thWide && thSmall !== thWide ? ` srcset="/assets/thumbs/${thSmall} 320w, /assets/thumbs/${thWide} 640w" sizes="(max-width: 640px) 46vw, 240px"` : '';
  const save = o.old_price && Number(o.old_price) > Number(o.price) ? Number(o.old_price) - Number(o.price) : 0;
  const per = perUnitOf(o);
  const cheaper = cheapestSameProduct(o);
  // The fall since the last reading, and how many chains carry this product. Both are
  // already computed for the drops page and the comparison pages; the card is the first
  // place a visitor meets them.
  const fall = priceDeltaOf(o);
  const fallPct = fall && fall.delta !== null && fall.delta < 0 && fall.pct !== null ? Math.abs(fall.pct) : null;
  const group = compareGroupOf(o);
  const cheaperSt = cheaper ? STORE_BY_ID[cheaper.store] : null;
  const link = opts.link === false ? null : href;
  // The link around the picture needs a name of its own (the image is decorative and
  // the placeholder is hidden once a picture loads, so without one it is an unnamed
  // link). The name starts with the text the card actually shows, then adds the price
  // and the discount: a label that does not begin with the visible text is what the
  // label-content-name-mismatch audit flags.
  const plateName = `${o.title}${o.price ? ' ' + money(o.price, lang) : ''}${o.discount_pct ? ` \u2212${o.discount_pct}%` : ''}`;
  // The first card's picture is the largest thing above the fold on the home page and
  // on every list page, so it is the LCP element: it loads eager and first. The audit
  // flagged lcp-lazy-loaded because this template asked for it lazily.
  // Only a card that actually draws a picture can be the LCP element: a pictureless
  // offer renders the named tile instead, and it must not take the eager slot.
  const cardSeq = src ? CARD_SEQ++ : -1;
  // The eager slot went to the first card that draws a picture, and on a phone the grid
  // is two columns: the neighbour in the same row paints larger than the first card and
  // was the real LCP element. Measured on 95ee9c47 at 390px: card 1 (thumb-af1c5e5c) was
  // eager+high at 147x126, while card 2 (thumb-bf947c88) was lazy at 146x146 and painted
  // more pixels - the audit's LCP element. Both cards of the first row load first.  
  return `<article class="card">
  <a class="card__plate"${link ? ` href="${esc(href)}" aria-label="${esc(plateName)}"` : ''} tabindex="-1">
    ${o.discount_pct ? `<span class="badge-off num">\u2212${esc(String(o.discount_pct))}%</span>` : ''}
    ${fallPct !== null ? `<span class="badge-drop num">\u2193 ${esc(String(fallPct).replace('.', ','))}% <b>${esc(DROP_WORD[lang] || DROP_WORD.en)}</b></span>` : ''}
    ${src ? `<img src="${esc(src)}"${srcset} alt="${esc(o.title)}" width="400" height="300"${cardSeq >= 0 && cardSeq < 2 ? ' loading="eager" fetchpriority="high"' : ' loading="lazy"'} decoding="async" onerror="this.onerror=null;this.classList.add('broken')">` : ''}
    <span class="thumb-ph"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M3 7.5 12 3l9 4.5v9L12 21 3 16.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/></svg><b>${esc(o.title)}</b></span>
  </a>
  <div class="card__body">
    <div class="store"><span class="store__dot" style="background:${esc(chainColor(o.store))}"></span><b>${esc(badgeName(o))}</b>${group && group.stores.size > 1 ? `<a class="card__stores" href="${esc(pathFor({ kind: 'compare', slug: group.slug }, lang))}">${esc((STORES_T[lang] || STORES_T.en).replace('{n}', String(group.stores.size)))}</a>` : ''}</div>
    ${o.brand ? `<div class="brandline">${esc(o.brand)}</div>` : '<div class="brandline"></div>'}
    <h2 class="card__title">${link ? `<a href="${esc(href)}">${esc(o.title)}</a>` : esc(o.title)}</h2>
    ${(() => {
      const sz = sizeOf(o);
      if (sz.text) return `<div class="card__sub num">\u2066${esc(sizeLabel(lang, sz.text))}\u2069</div>${sz.fromStore ? `<div class="card__sizenote">${esc(SIZE_NOTE[lang] || SIZE_NOTE.en)}</div>` : ''}`;
      if (sz.byWeight) return `<div class="card__sub num">\u2066${esc(PER_KG[lang] || PER_KG.en)}\u2069</div>`;
      return '<div class="card__sub num"></div>';
    })()}
    ${cheaper ? `<div class="cheaper">${esc((CHEAP_T[lang] || CHEAP_T.en) + ' ' + storeMeta(cheaper.store).name + ' · ' + money(cheaper.price, lang))}</div>` : ''}
    <div class="price">
      <div class="price__l">
        ${save > 0 ? `<div class="saving num">${esc((SAVE_T[lang] || SAVE_T.en) + ' ' + money(save, lang))}</div>` : ''}
        <div class="price__row"><span class="price__now num">${esc(pr.num)}</span><span class="price__cur">${esc(pr.cur)}</span>${o.old_price ? `<span class="price__was num">${esc(moneyParts(o.old_price, lang).num)} ${esc(moneyParts(o.old_price, lang).cur)}</span>` : ''}</div>
        ${AVCARD.cardLine(o, lang, (v) => moneyParts(v, lang).num)}
        ${per ? `<div class="price__unit num">${esc(unitLine(per, lang))}</div>` : ''}
      </div>
      <button class="add" type="button" data-add="${esc(o.id)}" aria-label="${esc(t.addToList)}">+</button>
    </div>
    ${staleRowBar(o, lang)}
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
const unitLine = (up, lang) => `\u2066${moneyParts(up.value, lang).num} \u20BA/${unitLabel(lang, up.unit)}\u2069`;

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
WD.de = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
WD.fr = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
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
    const missingWords = (items.unfilled || []).join(lang === 'ar' ? '، ' : lang === 'ur' ? '، ' : lang === 'fa' ? '، ' : ', ');
    const ids = items.map((it) => it.o.id).join(',');
    const rows = items.map((it) => `<li><a href="${esc(offerPath(lang, it.o.id))}">${esc(it.o.title)}</a><span class="bsmall">${esc(storeMeta(it.o.store).name)}</span><b>${esc(money(it.o.price, lang))}</b></li>`).join('');
    return `<article class="basket"><h2>${esc(b[lang] || b.en)}</h2>
<ul class="bitems">${rows}</ul>
<div class="btotal"><span>${esc(t.basketTotal)}</span><b>${esc(money(total, lang))}</b></div>
${missing ? `<div class="bmissing">${esc(t.basketMissingNamed.replace('{n}', missing).replace('{w}', missingWords))}</div>` : ''}
<a class="bbtn" href="${esc(pathFor({ kind: 'list' }, lang))}?ids=${esc(ids)}">${esc(t.basketAdd)}</a></article>`;
  }).join('');
  return `<section class="baskets">${cards}</section>`;
}

// A brand page used to render every offer the brand has, and each card hotlinked the
// chain's own picture at its full size. /brand/vestel/ was 784 cards and 104.1 MB, and it
// exists in four languages, so that is 104 MB per visitor per language. Measured 30 Dec
// over the 200 heaviest pages: the median was 8.57 MB and 82 pages were over 10 MB. A
// phone cannot open those, and the owner judges the site on a phone.
//
// So the first screen renders 24 cards and the rest are in the same page, in the same
// grid, hidden - revealed 24 at a time by one button. Nothing leaves the catalogue: every
// offer keeps its card and its link in the HTML, which is what a crawler reads, and the
// first paint fetches 24 pictures instead of 784.
const BRAND_FIRST = 24;
const BRAND_STEP = 24;
function brandBlock(lang, route) {
  const b = BRAND_BY_SLUG.get(route.slug);
  if (!b) return '';
  const list = b.offers.slice().sort((x, y) => (Number(y.discount_pct || 0) - Number(x.discount_pct || 0)) || (Number(x.price) - Number(y.price)));
  const cards = list.map((o, i) => {
    const c = cardHTML(o, lang);
    // The class, not the `hidden` attribute: the card's own CSS sets its display, and an
    // author rule beats the attribute's user-agent rule, so `hidden` would not hide it.
    // The card's root is <article class="card"> in the modern layout and <a class="card">
    // in the older one, so the class goes on whichever root the card was built with.
    return i < BRAND_FIRST ? c : c.replace(/^(<(?:article|a|div) class="card)([" ])/, '$1 is-hidden$2');
  }).join('\n');
  const rest = Math.max(0, list.length - BRAND_FIRST);
  const more = rest ? `<div class="brandmore-wrap"><button class="brandmore" type="button" data-step="${BRAND_STEP}" aria-label="${esc(T[lang].allOffers)}">+ ${rest}</button></div>
<script>(function(){var b=document.querySelector('.brandmore');if(!b)return;var step=Number(b.getAttribute('data-step'))||24;
var cards=document.querySelectorAll('.brandgrid .card.is-hidden');
b.addEventListener('click',function(){var n=0;for(var i=0;i<cards.length&&n<step;i++){if(cards[i].classList.contains('is-hidden')){cards[i].classList.remove('is-hidden');n++;}}
var left=document.querySelectorAll('.brandgrid .card.is-hidden').length;
if(!left){b.parentNode.removeChild(b);}else{b.textContent='+ '+left;}});})();</script>` : '';
  return `<section class="brandgrid"><div class="grid">${cards}</div>${more}</section>`;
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
  // A row whose pack size differs from the group's reference is unit price only: the
  // shelf prices of a 35 g bar and an 840 g box are not a comparison, and the "cheaper
  // than" line would be a false claim about two different purchases.
  const tierOf = (o) => (g.tier ? (g.tier.get(o.id) || 2) : 1);
  const priced = rows.filter((o) => tierOf(o) === 1);
  const cheapest = priced[0] || null;
  const stName = (id) => storeMeta(id).name;
  const body = rows.map((o, i) => {
    const unitOnly = tierOf(o) === 2;
    const isBest = cheapest && !unitOnly && Number(o.price) === Number(cheapest.price);
    const diff = cheapest ? Number(o.price) - Number(cheapest.price) : 0;
    const cls = isBest ? ' class="best"' : '';
    const priceCell = unitOnly
      ? `<b>${o.unit_price ? esc(moneyParts(o.unit_price.value, lang).num) + ' ₺/' + esc(o.unit_price.unit) : '—'}</b><span class="cmp-diff">${esc(t.unitOnly)}</span>`
      : `<b>${esc(money(o.price, lang))}</b>${diff > 0 ? `<span class="cmp-diff">${esc(t.save.replace('{s}', stName(cheapest.store)).replace('{d}', money(diff, lang)))}</span>` : ''}`;
    return `<tr${cls}>
<td><span class="cmp-store">${esc(stName(o.store))}</span>${isBest ? ` <span class="cmp-flag">${esc(t.cheapest)}</span>` : ''}</td>
<td class="cmp-price">${priceCell}</td>
<td>${o.unit_price ? esc(moneyParts(o.unit_price.value, lang).num) + ' ₺/' + esc(o.unit_price.unit) : '—'}</td>
<td>${o.discount_pct ? '−' + esc(o.discount_pct) + '%' : '—'}</td>
<td class="cmp-read">${esc(String(o.read_at || lastReadAtOf(o.store) || '').slice(0, 10))}</td>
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
  if (!rows.length) return `<section class="bestlist"><p class="muted">${esc(lang === 'ar' ? 'لا توجد خصومات مسجّلة هذا الأسبوع.' : lang === 'tr' ? 'Bu hafta kayıtlı indirim yok.' : lang === 'de' ? 'Diese Woche sind keine Rabatte erfasst.' : lang === 'fr' ? 'Aucune remise enregistrée cette semaine.' : lang === 'es' ? 'No hay descuentos registrados esta semana.' : lang === 'ur' ? 'اس ہفتے کوئی رعایت ریکارڈ نہیں ہوئی۔' : lang === 'fa' ? 'این هفته تخفیفی ثبت نشده است.' : 'No discounts recorded this week.')}</p></section>`;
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
<span class="bmeta"><span class="bstore">${esc(storeMeta(o.store).name)}</span><span class="bprice"><b>${esc(money(o.price, lang))}</b>${o.old_price ? `<span class="bwas">${esc(money(o.old_price, lang))}</span>` : ''}</span>${o.unit_price ? `<span class="bunit">${esc(t.bestUnit)} \u2066${esc(moneyParts(o.unit_price.value, lang).num)} \u20BA/${esc(o.unit_price.unit)}\u2069</span>` : ''}</span>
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
        note: 'بنعرض {n} منتج نزل سعرهم، الأكبر نزولاً الأول.',
        read: 'الأسعار اتقرأت آخر مرة: {d}' },
  en: { name: 'Price drops',
        lead: 'Products whose price fell since we last read them. The number comes from our own readings, not an estimate.',
        empty: 'No product has dropped since the last reading.',
        note: 'Showing {n} products that fell, biggest drop first.',
        read: 'Prices last read: {d}' },
  tr: { name: 'Fiyatı düşenler',
        lead: 'Son okumamızdan beri fiyatı düşen ürünler. Rakam kendi okumamızdan, tahmin değil.',
        empty: 'Son okumada fiyatı düşen ürün yok.',
        note: 'Fiyatı düşen {n} ürün, en çok düşen önce.',
        read: 'Fiyatlar son okunma: {d}' },
}
// Russian: written for this site, reviewed against the English map key by key.
DROPS_T.ru = {
 "name": "Цены упали",
 "lead": "Товары, которые подешевели с нашей прошлой проверки. Цифра из наших собственных замеров, не оценка.",
 "empty": "С последней проверки ни один товар не подешевел.",
 "note": "Показано {n} товаров, которые подешевели, сильнее всего — первыми.",
 "read": "Цены прочитаны в последний раз: {d}"
};
;
function dropsBlock(lang) {
  const t2 = DROPS_T[lang] || DROPS_T.en;
  const rows = dropsRows().slice(0, 120);
  if (!rows.length) return `<section class="drops"><p class="listempty">${esc(t2.empty)}</p></section>`;
  // The page's whole value is that it is fresh, so it says when the prices were read:
  // date and time, from the build's own stamp, not a relative "today".
  const readAt = `${fmtDate(istDayOf(data.generated_at) || '', lang)} ${new Date(data.generated_at).toLocaleTimeString('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' })}`;
  return `<section class="drops"><p class="small drops-read">${esc((t2.read || '{d}').replace('{d}', readAt))}</p><p class="small">${esc(t2.note.replace('{n}', String(rows.length)))}</p>`
    + `<div class="grid">${rows.map((x) => cardHTML(x.o, lang, { drops: true })).join('\n')}</div></section>`;
}

function monthlyBlock(lang) {
  const t = T[lang];
  // A week that has not ended yet is not a week: comparing a half-filled basket with a
  // complete one reads as a fall in every chain (22 December: 1 of 7 days recorded, every
  // store at 0%). Only completed weeks take part.
  const weeks = HISTORY.map((h) => h.week).sort().filter((w) => {
    const r = isoWeekRange(w);
    return !r || String(r[1]).slice(0, 10) < TODAY;
  });
  if (!weeks.length) return `<section class="monidx"><p>${esc(lang === 'ar' ? 'لا يوجد أسبوع مسجّل بعد.' : lang === 'tr' ? 'Henüz kayıtlı hafta yok.' : lang === 'de' ? 'Noch keine Woche erfasst.' : lang === 'fr' ? 'Aucune semaine enregistrée pour l’instant.' : lang === 'es' ? 'Todavía no hay ninguna semana registrada.' : lang === 'ur' ? 'ابھی کوئی ہفتہ ریکارڈ نہیں ہوا۔' : lang === 'fa' ? 'هنوز هفته‌ای ثبت نشده است.' : 'No week recorded yet.')}</p></section>`;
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
  const nameOf = (k) => (k === 'all' ? (lang === 'ar' ? 'كل المتاجر' : lang === 'tr' ? 'Tüm marketler' : lang === 'es' ? 'Todas las tiendas' : lang === 'ur' ? 'تمام اسٹورز' : lang === 'fa' ? 'همه فروشگاه‌ها' : 'All stores') : storeMeta(k).name);
  const cards = keys.map((k) => {
    const a2 = avgOf(k, last);
    if (!a2) return '';
    let delta = '';
    if (weeks.length > 1 && first[k] && first[k].avg > 0) {
      const pct = Math.round(((a2.avg - first[k].avg) / first[k].avg) * 100);
      const sign = pct > 0 ? '+' : pct < 0 ? '\u2212' : '';
      delta = `<span class="mchg ${pct < 0 ? 'down' : pct > 0 ? 'up' : 'flat'}">\u2066${sign}${Math.abs(pct)}%\u2069</span>`;
    }
    return `<li><div class="mname">${esc(nameOf(k))}</div><div class="mrow"><b>${esc(money(a2.avg, lang))}</b>${delta}</div><div class="msmall">${esc(t.basketOf.replace('{n}', countTR(a2.n)))}</div></li>`;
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
  // The terms are read from the Turkish catalogues, so they are Turkish words. On an
  // Arabic page they arrived as raw fragments - "sac", "kremi", "boyasi" - under a
  // heading that says "what people search for" in Arabic. A page shows the pills it can
  // read: the Turkish ones in Turkish, and the categories, which are translated, in the
  // other three languages.
  const termLinks = lang === 'tr'
    ? SEARCH_TERMS.map((x) => `<a class="staple" href="${esc(pathFor({ kind: 'search', slug: termSlug(x.term), q: { tr: x.term }, lang: 'tr' }, 'tr'))}">${esc(x.term)}</a>`)
    : CATEGORIES.slice(0, 24).map((c) => `<a class="staple" href="${esc(pathFor({ kind: 'cat', slug: c.slug }, lang))}">${esc(c[lang] || c.tr || c.slug)}</a>`);
  return `<section class="searchidx">
  <form action="${esc(pathFor({ kind: 'searchIndex' }, lang))}" method="get" role="search" id="search-form">
    <input type="search" name="q" id="search-q" placeholder="${esc(t.search)}" aria-label="${esc(t.search)}" autocomplete="off">
    <button type="submit">${esc(lang === 'ar' ? 'ابحث' : lang === 'tr' ? 'Ara' : lang === 'ur' ? 'تلاش' : lang === 'fa' ? 'جست‌وجو' : 'Search')}</button>
  </form>
  <!-- The skeleton sits outside #search-root on purpose: that section is hidden until
       the first result arrives, so a skeleton inside it was never on screen. This one is
       visible from the first paint and the page's own script removes it. -->
  <div class="grid" id="search-skel">${Array.from({ length: 6 }, () => '<div class="sk-card" aria-hidden="true"><div class="sk-plate"></div><div class="sk-line"></div><div class="sk-line short"></div></div>').join('')}</div>
  <section class="searchres" id="search-root" hidden>
    <h2 id="search-head"></h2>
    <div class="grid" id="search-grid"></div>
    <p class="search-more" id="search-more" hidden></p>
  </section>
  <h2 class="idxhead">${esc(t.popularSearches)}</h2>
  <div class="staples">${[...stapleLinks, ...termLinks].join('')}</div>
</section>`;
}

// A chain in data/chains.json with no reader module can never publish anything, and the
// calendar used to link it anyway: on 27 Dec Vestel and Arcelik were registered before
// their readers existed, and every language linked a store page that was never built.
// Named once per build pass, where the registration is, instead of surfacing 43 minutes
// later as eighteen dead links in the visitor gate.
const CHAIN_MODULE_IDS = chainModuleIds();
{
  const cfgAll = JSON.parse(readFileSync('data/chains.json', 'utf8'));
  const line = missingModuleLine(calendarRows(cfgAll, {}, CHAIN_MODULE_IDS).missingModule);
  if (line) console.log(line);
}

function calendarTable(lang) {
  const t = T[lang];
  const chains = JSON.parse(readFileSync('data/chains.json', 'utf8'));
  const todayIso = istDayOf(data.generated_at) || istDay();
  const todayDow = new Date(todayIso + 'T12:00:00Z').getUTCDay();
  // A row names a store page, so it may only name a chain this build really published
  // offers for: a store page that was never written is a dead link in nine languages
  // (scripts/chainset.mjs holds the rule and the day it was learned).
  const listed = new Set(calendarRows(chains, countsByStore, CHAIN_MODULE_IDS).rows);
  const rows = [];
  for (const [id, c] of Object.entries(chains)) {
    if (!listed.has(id)) continue;
    const days = (c.days || []).slice().sort((a, b) => a - b);
    if (!days.length) continue;
    const deltas = days.map((d) => (d - todayDow + 7) % 7);
    const delta = Math.min(...deltas);
    const next = new Date(new Date(todayIso + 'T12:00:00Z').getTime() + delta * 86400000);
    let st = {};
    try { st = JSON.parse(readFileSync(`data/state/${id}.json`, 'utf8')); } catch (e) { console.error(`data/state/${id}.json could not be read (${e.message}): this chain's last read is unknown`); st = {}; }
    const lastIso = st.last_ok_at ? String(st.last_ok_at).slice(0, 10) : null;
    // The configured days are the chain's publishing days; the read date is what we
    // actually did. When a read landed on another weekday, that weekday is named
    // too, so "we check on Wednesdays" never sits above a Thursday read.
    const readDow = lastIso ? new Date(lastIso + 'T12:00:00Z').getUTCDay() : null;
    const shownDays = readDow !== null && !days.includes(readDow) ? [...days, readDow].sort((a, b) => a - b) : days;
    rows.push({
      id, name: c.name, days,
      dayNames: shownDays.map((d) => (WD[lang] || WD.en)[d]).join(lang === 'ar' ? ' و' : lang === 'es' ? ', ' : lang === 'ur' ? ' و' : lang === 'fa' ? ' و' : ', '),
      nextIso: next.toISOString().slice(0, 10),
      nextLabel: delta === 0 ? t.today : `${(WD[lang] || WD.en)[next.getUTCDay()]} ${fmtDate(next.toISOString().slice(0, 10), lang)}`,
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
    <span class="calcount"><b>${r.count}</b> ${esc(t.offers)}${STALE.has(r.id) ? ` <span class="calstale">${esc((STALE_T[lang] || STALE_T.en).mark)}</span>` : ''}</span>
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
// A page that answers "this week's catalogues" or "the cheapest chain per aisle" is
// only worth writing when there is an answer. With no source read and no aisle holding
// five chains, the route does not exist at all: no file, no sitemap entry, no link in
// the menu. A page with a title and an empty body is worse than a 404, and a 404 that
// nothing links to costs nothing.
const AKTUEL_READY = () => (data.sources || []).some((x) => x && (x.offers || 0) > 0 && x.status === 'ok');
// One page per product three or more chains sell, inside the four product types that
// have no question page of their own (çay, kahve, çikolata, peynir). Identity is brand +
// size + category, and the type is required: without it "Eti 60 g" would put a biscuit
// and a chocolate on the same page.
let FIYAT_CACHE = null;
const FIYAT_GENERIC = new Set(['gr', 'g', 'kg', 'ml', 'lt', 'l', 'adet', 'li', 'lu', 've', 'ile', 'paket', 'kutu', 'sise', 'pet', 'tane', 'turk', 'turkiye', 'x']);
const fiyatGroups = () => {
  if (FIYAT_CACHE) return FIYAT_CACHE;
  const foldOf = (x) => String(x || '').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const types = [
    { slug: 'cay', tr: 'çay', re: /(^| )cay( |$)/ },
    { slug: 'kahve', tr: 'kahve', re: /(^| )kahve( |$)/ },
    { slug: 'cikolata', tr: 'çikolata', re: /(^| )cikolata( |$)/ },
    { slug: 'peynir', tr: 'peynir', re: /(^| )peynir( |$)/ },
  ];
  const sizeKey = (o) => {
    const z = o.size || {};
    if (z.litres) return { u: 'L', v: Math.round(Number(z.litres) * 1000) / 1000 };
    if (z.grams) return { u: 'g', v: Math.round(Number(z.grams) * 1000) / 1000 };
    if (z.pieces) return { u: 'p', v: Number(z.pieces) };
    return null;
  };
  const out = [];
  const seen = new Set();
  for (const t of types) {
    const inType = data.offers.filter((o) => Number(o.price) > 0 && t.re.test(foldOf(o.title)));
    const byKey = new Map();
    for (const o of inType) {
      const sz = sizeKey(o);
      const brand = foldOf(o.brand);
      if (!sz || !brand) continue;
      // The words that tell two products of the same brand and size apart: everything in
      // the title except the brand, the type word, the size and the pack words. "Eti 60 g
      // çikolata" is not one product - sütlü, bitter and fıstıklı are three, and a page
      // that compares them is a page that lies.
      const brandToks = new Set(brand.split(' '));
      const variant = [...new Set(foldOf(o.title).split(' ').filter((w) => w && !brandToks.has(w) && w !== t.slug && !FIYAT_GENERIC.has(w) && !/^\d+$/.test(w)))].sort().join('+');
      const k = brand + '|' + sz.u + sz.v + '|' + String(o.category || '') + '|' + variant;
      if (!byKey.has(k)) byKey.set(k, { brand, size: sz, cat: o.category || '', offers: [] });
      byKey.get(k).offers.push(o);
    }
    for (const g of byKey.values()) {
      const stores = [...new Set(g.offers.map((o) => o.store))];
      if (stores.length < 3) continue;
      const slug = (g.brand.replace(/ /g, '-') + '-' + (g.size.u === 'p' ? g.size.v + 'adet' : g.size.v + g.size.u) + '-' + t.slug)
        .replace(/-+/g, '-');
      if (seen.has(slug)) continue;
      seen.add(slug);
      out.push({ slug, brand: g.brand, size: g.size, type: t, cat: g.cat, offers: g.offers });
    }
  }
  out.sort((a, b) => a.slug.localeCompare(b.slug));
  FIYAT_CACHE = out;
  return out;
};

let CHEAP_ROWS_CACHE = null;
const cheapestRows = () => {
  if (CHEAP_ROWS_CACHE) return CHEAP_ROWS_CACHE;
  const basisOf = (u) => (u === '100g' || u === 'kg' ? 'kg' : u === '100ml' || u === 'L' ? 'L' : u === 'adet' ? 'adet' : null);
  const multOf = (u) => (u === '100g' || u === '100ml' ? 10 : 1);
  const out = [];
  const catSlugs = [...new Set(data.offers.map((o) => o.category).filter(Boolean))];
  for (const slug of catSlugs) {
    const inCat = data.offers.filter((o) => o.category === slug && o.unit_price && Number(o.unit_price.value) > 0);
    if (!inCat.length) continue;
    const byBasis = new Map();
    for (const o of inCat) {
      const b = basisOf(o.unit_price.unit);
      if (!b) continue;
      byBasis.set(b, (byBasis.get(b) || 0) + 1);
    }
    if (!byBasis.size) continue;
    // One basis per aisle: a kilo average is never compared against a litre average.
    const basis = [...byBasis.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const perStore = new Map();
    for (const o of inCat) {
      if (basisOf(o.unit_price.unit) !== basis) continue;
      const v = Number(o.unit_price.value) * multOf(o.unit_price.unit);
      if (!(v > 0)) continue;
      const acc = perStore.get(o.store) || { sum: 0, n: 0 };
      acc.sum += v; acc.n++;
      perStore.set(o.store, acc);
    }
    const ranked = [...perStore.entries()]
      .filter(([, a]) => a.n >= 10)
      .map(([store, a]) => ({ store, avg: a.sum / a.n, n: a.n }))
      .sort((a, b) => a.avg - b.avg);
    if (ranked.length < 5) continue;
    out.push({ slug, basis, chains: ranked.length, win: ranked[0] });
  }
  CHEAP_ROWS_CACHE = out;
  return out;
};

const STORE_LINKS = (lang) => ACTIVE_STORES().map((s) => `<a href="${esc(pathFor({ kind: 'store', store: s.id }, lang))}">${esc(s.name)}</a>`).join('');
const PAGE_LINKS = (lang, t) => `${AKTUEL_READY() ? `<a href="${esc(pathFor({ kind: 'aktuel' }, lang))}">${esc((AKTUEL_T[lang] || AKTUEL_T.en).nav)}</a>` : ''}${cheapestRows().length ? `<a href="${esc(pathFor({ kind: 'cheapest' }, lang))}">${esc((CHEAP_PAGE[lang] || CHEAP_PAGE.en).nav)}</a>` : ''}<a href="${esc(pathFor({ kind: 'stores' }, lang))}">${esc(t.allStores)}</a>${COMPARE_BY_SLUG.size ? `<a href="${esc(pathFor({ kind: 'compareHub' }, lang))}">${esc((COMPARE_T[lang] || COMPARE_T.en).title)}</a>` : ''}<a href="${esc(pathFor({ kind: 'baskets' }, lang))}">${esc(t.baskets)}</a><a href="${esc(pathFor({ kind: 'best' }, lang))}">${esc(t.bestDeals)}</a>${dropsReady() ? `<a href="${esc(pathFor({ kind: 'drops' }, lang))}">${esc((DROPS_T[lang] || DROPS_T.en).name)}</a>` : ''}<a href="${esc(pathFor({ kind: 'monthly' }, lang))}">${esc(t.priceIndex)}</a><a href="${esc(pathFor({ kind: 'calendar' }, lang))}">${esc(t.calendar)}</a><a href="${esc(pathFor({ kind: 'list' }, lang))}">${esc(t.myList)}</a><a href="${esc(pathFor({ kind: 'searchIndex' }, lang))}">${esc(t.searchWord)}</a>`;
// The header row has 1132px of usable width at the widest breakpoint, and the
// store names differ a lot in length (Şok against Happy Center). The row used to
// take all twenty stores and ran past the edge: on the live home page the last
// link was clipped mid-word ("ppy Center", 19 Dec). So the row is filled by an
// estimated width budget and every store that does not fit moves behind "More".
const navTextWidth = (str) => [...str].reduce((w, ch) => w + (/[\u0600-\u06FF\u0750-\u077F]/.test(ch) ? 6.9 : 7.5), 0);
const navItemWidth = (label) => navTextWidth(label) + 24;
// The header row measures 744px at 1280 wide: the brand and the language switch take
// the rest. Twenty store links plus seven site pages never fitted, so the row ran off
// the edge and the last link was cut mid-word ("ppy Center" on the live home page,
// 19 Dec). Stores fill the row up to this width; every other store and every site
// page sits in the More menu, still plain links in the HTML for a crawler.
const NAV_STORE_WIDTH = 470;
const HEAD_NAV = (lang, t) => {
  const stores = ACTIVE_STORES();
  const pages = [
    { href: pathFor({ kind: 'stores' }, lang), label: t.allStores },
    ...(COMPARE_BY_SLUG.size ? [{ href: pathFor({ kind: 'compareHub' }, lang), label: (COMPARE_T[lang] || COMPARE_T.en).title }] : []),
    { href: pathFor({ kind: 'baskets' }, lang), label: t.baskets },
    { href: pathFor({ kind: 'best' }, lang), label: t.bestDeals },
    ...(dropsReady() ? [{ href: pathFor({ kind: 'drops' }, lang), label: (DROPS_T[lang] || DROPS_T.en).name }] : []),
    { href: pathFor({ kind: 'monthly' }, lang), label: t.priceIndex },
    { href: pathFor({ kind: 'calendar' }, lang), label: t.calendar },
    { href: pathFor({ kind: 'list' }, lang), label: t.myList },
    { href: pathFor({ kind: 'searchIndex' }, lang), label: t.searchWord },
  ];
  let budget = NAV_STORE_WIDTH;
  const top = [];
  const rest = [];
  for (const st of stores) {
    const w = navItemWidth(st.name);
    if (rest.length === 0 && w <= budget) { top.push(st); budget -= w; } else { rest.push(st); }
  }
  const link = (st) => `<a href="${esc(pathFor({ kind: 'store', store: st.id }, lang))}">${esc(st.name)}</a>`;
  const pageLinks = pages.map((pg) => `<a href="${esc(pg.href)}">${esc(pg.label)}</a>`).join('');
  // The menu carries every chain the row could not hold, most offers first: the chains a
  // reader is most likely to look for come before the ones with a handful of items. The
  // header says how many there are, so the row above it is not mistaken for the whole
  // list - 23 names do not fit in a 600px row, they measure about 1,700px.
  const restSorted = rest.slice().sort((a, b) => storeCount(b.id) - storeCount(a.id));
  const more = `<div class="navmore"><button class="navmore-btn" type="button" aria-expanded="false" aria-haspopup="true">${esc(t.more)}</button><div class="navmore-list">`
    + (rest.length ? `<span class="navmore-h">${esc(t.stores)} (${stores.length})</span>${restSorted.map(link).join('')}` : '')
    + `<span class="navmore-h">${esc(t.pages)}</span>${pageLinks}</div></div>`;
  return `<nav class="head-nav" id="head-nav">${top.map(link).join('')}${more}</nav>`;
};

// A deals rail link. The five top-only languages build the deals hub and not the band
// pages, so their rail points at the hub: a German front page whose discount strip is
// three 404s is what the visitor gate found on 25 Dec, 15 links, five front pages.
const dealsRailHref = (lang, band) => (TOP_ONLY.includes(lang)
  ? (lang === 'ar' ? '/' : `/${lang}/`) + 'deals/'
  : pathFor({ kind: 'deals', band }, lang));

// A store page answered a brand query with a heading and a grid. What a searcher typing
// "çağrı market" wants to know is how much the chain has on offer right now, in which
// aisles, and how fresh the read is - facts the page already holds and never said. This
// block says them, once, in the language of the page, with links to the aisles it names.
// It adds no page and no claim: every number is counted from the offers on this page.
// A price store (Market Fiyatı shelf prices) gets the shelf wording, never "discount":
// its own lead already says these are not advertised discounts, and the block must not
// contradict the sentence above it.
const SF = {
  ar: { sep: '، ', and: ' و', h: (n2, n) => `${n2}: ${n} منتج مخفض`, hp: (n2, n) => `${n2}: ${n} منتج بسعر رف`, p: (v) => `كتالوج ${v.name} فيه دلوقتي ${v.n} منتج مخفض${v.cats ? `. أكتر الأقسام ${v.cats}` : ''}${v.date ? `. آخر قراءة ${v.date}` : ''}.`, pp: (v) => `${v.name} عندنا ${v.n} منتج بسعره على الرف${v.cats ? `، أكترها في ${v.cats}` : ''}${v.date ? `، مقروء في ${v.date}` : ''}.` , unit: 'منتج', redNone: (v) => `كتالوج ${v.name} فيه دلوقتي ${v.n} منتج بأسعاره من غير خصم مطبوع${v.cats ? `. أكتر الأقسام ${v.cats}` : ''}${v.date ? `. آخر قراءة ${v.date}` : ''}.`, redSome: (v) => `كتالوج ${v.name} فيه دلوقتي ${v.n} منتج، منهم ${v.red} بخصم مطبوع${v.cats ? `. أكتر الأقسام ${v.cats}` : ''}${v.date ? `. آخر قراءة ${v.date}` : ''}.`, h2: (n2, n) => `${n2}: ${n} منتج` },
  tr: { sep: ', ', and: ' ve ', h: (n2, n) => `${n2}: ${n} indirimli ürün`, hp: (n2, n) => `${n2}: ${n} ürünün raf fiyatı`, p: (v) => `${v.name} kataloğunda şu an ${v.n} indirimli ürün var${v.cats ? `. En büyük bölümü ${v.cats}` : ''}${v.date ? `. Son okuma ${v.date}` : ''}.`, pp: (v) => `${v.name} için şu an ${v.n} ürünün raf fiyatı var${v.cats ? `, en çoğu ${v.cats}` : ''}${v.date ? `, ${v.date} tarihinde okundu` : ''}.` , unit: 'ürün', redNone: (v) => `${v.name} kataloğunda şu an ${v.n} ürün var, fiyatlar indirimsiz${v.cats ? `. En büyük bölümü ${v.cats}` : ''}${v.date ? `. Son okuma ${v.date}` : ''}.`, redSome: (v) => `${v.name} kataloğunda şu an ${v.n} ürün var, ${v.red} tanesi indirimli${v.cats ? `. En büyük bölümü ${v.cats}` : ''}${v.date ? `. Son okuma ${v.date}` : ''}.`, h2: (n2, n) => `${n2}: ${n} ürün` },
  en: { sep: ', ', and: ' and ', h: (n2, n) => `${n2}: ${n} discounted products`, hp: (n2, n) => `${n2}: ${n} products with a shelf price`, p: (v) => `The ${v.name} catalogue has ${v.n} discounted products right now${v.cats ? `. The largest parts are ${v.cats}` : ''}${v.date ? `. Last read ${v.date}` : ''}.`, pp: (v) => `${v.name} shows a shelf price for ${v.n} products${v.cats ? `, most of them in ${v.cats}` : ''}${v.date ? `, read on ${v.date}` : ''}.` , unit: 'products', redNone: (v) => `The ${v.name} catalogue holds ${v.n} products right now with no printed discount${v.cats ? `. The largest parts are ${v.cats}` : ''}${v.date ? `. Last read ${v.date}` : ''}.`, redSome: (v) => `The ${v.name} catalogue holds ${v.n} products right now, ${v.red} of them with a printed discount${v.cats ? `. The largest parts are ${v.cats}` : ''}${v.date ? `. Last read ${v.date}` : ''}.`, h2: (n2, n) => `${n2}: ${n} products` },
  ru: { sep: ', ', and: ' и ', h: (n2, n) => `${n2}: ${n} товаров со скидкой`, hp: (n2, n) => `${n2}: ${n} товаров с полочной ценой`, p: (v) => `В каталоге ${v.name} сейчас ${v.n} товаров со скидкой${v.cats ? `. Больше всего — ${v.cats}` : ''}${v.date ? `. Последнее чтение: ${v.date}` : ''}.`, pp: (v) => `${v.name} показывает полочную цену на ${v.n} товаров${v.cats ? `, больше всего в ${v.cats}` : ''}${v.date ? `, чтение ${v.date}` : ''}.` , unit: 'товаров', redNone: (v) => `В каталоге ${v.name} сейчас ${v.n} товаров без напечатанной скидки${v.cats ? `. Больше всего — ${v.cats}` : ''}${v.date ? `. Последнее чтение: ${v.date}` : ''}.`, redSome: (v) => `В каталоге ${v.name} сейчас ${v.n} товаров, из них ${v.red} со скидкой${v.cats ? `. Больше всего — ${v.cats}` : ''}${v.date ? `. Последнее чтение: ${v.date}` : ''}.`, h2: (n2, n) => `${n2}: ${n} товаров` },
  de: { sep: ', ', and: ' und ', h: (n2, n) => `${n2}: ${n} reduzierte Produkte`, hp: (n2, n) => `${n2}: ${n} Produkte mit Regalpreis`, p: (v) => `Im Katalog von ${v.name} stehen derzeit ${v.n} reduzierte Produkte${v.cats ? `. Die größten Teile sind ${v.cats}` : ''}${v.date ? `. Letzte Lesung: ${v.date}` : ''}.`, pp: (v) => `${v.name} zeigt für ${v.n} Produkte einen Regalpreis${v.cats ? `, die meisten in ${v.cats}` : ''}${v.date ? `, gelesen am ${v.date}` : ''}.` , unit: 'Produkte', redNone: (v) => `Im Katalog von ${v.name} stehen derzeit ${v.n} Produkte ohne ausgewiesenen Rabatt${v.cats ? `. Die größten Teile sind ${v.cats}` : ''}${v.date ? `. Letzte Lesung: ${v.date}` : ''}.`, redSome: (v) => `Im Katalog von ${v.name} stehen derzeit ${v.n} Produkte, davon ${v.red} mit Rabatt${v.cats ? `. Die größten Teile sind ${v.cats}` : ''}${v.date ? `. Letzte Lesung: ${v.date}` : ''}.`, h2: (n2, n) => `${n2}: ${n} Produkte` },
  fr: { sep: ', ', and: ' et ', h: (n2, n) => `${n2} : ${n} produits en promotion`, hp: (n2, n) => `${n2} : ${n} produits avec un prix en rayon`, p: (v) => `Le catalogue ${v.name} compte actuellement ${v.n} produits en promotion${v.cats ? `. Les plus grands rayons : ${v.cats}` : ''}${v.date ? `. Dernière lecture : ${v.date}` : ''}.`, pp: (v) => `${v.name} affiche un prix en rayon pour ${v.n} produits${v.cats ? `, surtout en ${v.cats}` : ''}${v.date ? `, lecture du ${v.date}` : ''}.` , unit: 'produits', redNone: (v) => `Le catalogue ${v.name} compte actuellement ${v.n} produits sans remise affichée${v.cats ? `. Les plus grands rayons : ${v.cats}` : ''}${v.date ? `. Dernière lecture : ${v.date}` : ''}.`, redSome: (v) => `Le catalogue ${v.name} compte actuellement ${v.n} produits, dont ${v.red} en promotion${v.cats ? `. Les plus grands rayons : ${v.cats}` : ''}${v.date ? `. Dernière lecture : ${v.date}` : ''}.`, h2: (n2, n) => `${n2} : ${n} produits` },
  es: { sep: ', ', and: ' y ', h: (n2, n) => `${n2}: ${n} productos rebajados`, hp: (n2, n) => `${n2}: ${n} productos con precio de estantería`, p: (v) => `El catálogo de ${v.name} tiene ahora ${v.n} productos rebajados${v.cats ? `. Los bloques mayores son ${v.cats}` : ''}${v.date ? `. Última lectura: ${v.date}` : ''}.`, pp: (v) => `${v.name} muestra precio de estantería de ${v.n} productos${v.cats ? `, sobre todo en ${v.cats}` : ''}${v.date ? `, leído el ${v.date}` : ''}.` , unit: 'productos', redNone: (v) => `El catálogo de ${v.name} tiene ahora ${v.n} productos sin descuento impreso${v.cats ? `. Los bloques mayores son ${v.cats}` : ''}${v.date ? `. Última lectura: ${v.date}` : ''}.`, redSome: (v) => `El catálogo de ${v.name} tiene ahora ${v.n} productos, ${v.red} de ellos rebajados${v.cats ? `. Los bloques mayores son ${v.cats}` : ''}${v.date ? `. Última lectura: ${v.date}` : ''}.`, h2: (n2, n) => `${n2}: ${n} productos` },
  fa: { sep: '، ', and: ' و ', h: (n2, n) => `${n2}: ${n} محصول تخفیف‌دار`, hp: (n2, n) => `${n2}: ${n} محصول با قیمت قفسه`, p: (v) => `کاتالوگ ${v.name} الان ${v.n} محصول تخفیف‌دار دارد${v.cats ? `. بیشترین بخش‌ها ${v.cats}` : ''}${v.date ? `. آخرین خوانش: ${v.date}` : ''}.`, pp: (v) => `${v.name} برای ${v.n} محصول قیمت قفسه دارد${v.cats ? `، بیشتر در ${v.cats}` : ''}${v.date ? `، خوانده‌شده در ${v.date}` : ''}.` , unit: 'محصول', redNone: (v) => `کاتالوگ ${v.name} الان ${v.n} محصول بدون تخفیف درج‌شده دارد${v.cats ? `. بیشترین بخش‌ها ${v.cats}` : ''}${v.date ? `. آخرین خوانش: ${v.date}` : ''}.`, redSome: (v) => `کاتالوگ ${v.name} الان ${v.n} محصول دارد، ${v.red} مورد با تخفیف${v.cats ? `. بیشترین بخش‌ها ${v.cats}` : ''}${v.date ? `. آخرین خوانش: ${v.date}` : ''}.`, h2: (n2, n) => `${n2}: ${n} محصول` },
  ur: { sep: '، ', and: ' اور ', h: (n2, n) => `${n2}: ${n} رعایتی مصنوعات`, hp: (n2, n) => `${n2}: ${n} مصنوعات کی شیلف قیمت`, p: (v) => `${v.name} کے کیٹلاگ میں اب ${v.n} رعایتی مصنوعات ہیں${v.cats ? `۔ سب سے بڑے حصے ${v.cats}` : ''}${v.date ? `۔ آخری قراءت ${v.date}` : ''}۔`, pp: (v) => `${v.name} ${v.n} مصنوعات کی شیلف قیمت دکھاتا ہے${v.cats ? `، زیادہ تر ${v.cats} میں` : ''}${v.date ? `، ${v.date} کو پڑھی گئی` : ''}۔` , unit: 'مصنوعات', redNone: (v) => `${v.name} کے کیٹلاگ میں اب ${v.n} مصنوعات ہیں، کوئی رعایت درج نہیں${v.cats ? `۔ سب سے بڑے حصے ${v.cats}` : ''}${v.date ? `۔ آخری قراءت ${v.date}` : ''}۔`, redSome: (v) => `${v.name} کے کیٹلاگ میں اب ${v.n} مصنوعات ہیں، جن میں ${v.red} پر رعایت ہے${v.cats ? `۔ سب سے بڑے حصے ${v.cats}` : ''}${v.date ? `۔ آخری قراءت ${v.date}` : ''}۔`, h2: (n2, n) => `${n2}: ${n} مصنوعات` },
};
function storeFactsBlock(lang, storeId, offers, topCats, catCounts, priceStore) {
  const T = SF[lang] || SF.en;
  const s = storeMeta(storeId);
  priceStore = priceStore || isPriceRows(offers);
  const n = offers.length;
  if (!n) return '';
  const names = topCats.slice(0, 3).map((c) => `${c[lang]} (${countTR(catCounts[c.slug])})`);
  // "Yemeklik (52) ve Kişisel Bakım (25) ve Atıştırmalık (23)" is not how Turkish lists
  // three things: commas between, the conjunction only before the last one.
  const cats = names.length <= 1 ? names.join('')
    : names.length === 2 ? names[0] + T.and + names[1]
      : names.slice(0, -1).join(T.sep) + T.and + names[names.length - 1];
  const at = readAtOf(s.id);
  const date = at ? fmtDate(String(at).slice(0, 10), lang) : '';
  // Text links, not chips: the rail right beside this block is a stack of filter chips, and
  // a second row of chips that navigates instead of filtering reads as the same control.
  // Names only: the counts are in the sentence above (mobile) or in the rail beside it
  // (desktop), and repeating them inside the links put the same numbers twice on screen.
  const links = topCats.slice(0, 6).map((c) => `<a class="sfacts__link" href="${esc(pathFor({ kind: 'cat', slug: c.slug }, lang))}">${esc(c[lang])}</a>`).join('');
  // The aisles are already listed with their counts in the rail beside this block on a
  // wide screen, so the block names them only where the rail is gone (under 1000px): one
  // fact stated twice on the same screen reads as a repeat, not as an explanation.
  // Each piece is escaped on its own - escaping the names and then the sentence printed
  // "Anne &amp;amp; Bebek" on the rossmann page.
  // The sentence is built once with a placeholder where the aisle names go, then split at
  // the clause that names them ("... var. En büyük bölümü Kişisel Bakım (656) ...") so the
  // whole clause, label included, can be dropped on a wide screen. Hiding only the names
  // left "... var. En büyük bölümü . Son okuma" on the page.
  const PH = '\u0002';
  const reduced = offers.filter((o) => Number(o.old_price) > Number(o.price)).length;
  const raw = (priceStore ? T.pp : reduced === 0 ? T.redNone : reduced < n ? T.redSome : T.p)({ name: s.name, n: countTR(n), red: countTR(reduced), cats: cats ? PH : '', date });
  const i = raw.indexOf(PH);
  let pre = raw, clauseText = '', post = '';
  if (i >= 0) {
    const before = raw.slice(0, i);
    const m = before.match(/[.۔]\s[^.۔]*$/);
    const start = m ? i - m[0].length : i;
    pre = raw.slice(0, start);
    clauseText = raw.slice(start, i);
    post = raw.slice(i + 1);
  }
  const catsHtml = cats ? `<span class="sfacts__cats">${esc(clauseText)}${esc(cats)}</span>` : '';
  // "1.200 indirimli ürün" was wrong on a chain whose rows carry a card price and no
  // printed old price: rossmann's page claimed 1.200 discounts while the discount filter
  // found none. The heading says how many products the chain has, and the sentence says
  // how many of them carry a printed discount - none, some or all.
  const heading = priceStore ? T.hp(s.name, countTR(n))
    : reduced === n ? T.h(s.name, countTR(n))
      : T.h2(s.name, countTR(n));
  // A manufacturer's own catalogue has no discount to disclose, and the sentence above
  // already says so in its own words; this line says it once, plainly, in the page's
  // language, so nobody reads a list price as a saving.
  const maker = MAKER.has(s.id) ? `<p class="sfacts__maker">${esc(MAKER_NOTE[lang] || MAKER_NOTE.en)}</p>` : '';
  return `<section class="sfacts"><h2 class="h2">${esc(heading)}</h2><p>${esc(pre)}${catsHtml}${esc(post)}</p>${maker}<p class="sfacts__links">${links}</p></section>`;
}

// A store page held the answers to the queries it ranks for and said none of them:
// when the catalogue comes out, what the cheapest thing in each aisle costs, and which
// drops this week are the deepest. Every number is counted from the rows on the page and
// every day comes from data/chains.json; the block claims nothing about the chain that
// the data cannot show (no opening hours, no delivery, no store count - we do not know
// those, and a wrong fact about a shop is worse than no page).
const SS = {
  tr: { andDays: ', ', hS: 'Katalog takvimi', every: (v) => `${v.name} kataloğu haftanın her günü yayınlanıyor${v.date ? `; son okuma ${v.date}` : ''}.`, some: (v) => `${v.name} kataloğu ${v.days} günleri yayınlanıyor${v.date ? `; son okuma ${v.date}` : ''}.`, hC: 'Bölüm bölüm en düşük fiyat', hD: 'En yüksek indirimler', was: (v) => `${v.price} · önceki ${v.old} (%${v.pct})` },
  en: { andDays: ' and ', hS: 'Catalogue schedule', every: (v) => `${v.name} publishes its catalogue every day${v.date ? `; last read ${v.date}` : ''}.`, some: (v) => `${v.name} publishes its catalogue on ${v.days}${v.date ? `; last read ${v.date}` : ''}.`, hC: 'Cheapest in each aisle', hD: 'Biggest discounts', was: (v) => `${v.price} · was ${v.old} (${v.pct}% off)` },
  ar: { andDays: ' و', hS: 'مواعيد الكتالوج', every: (v) => `كتالوج ${v.name} يصدر كل يوم${v.date ? `؛ آخر قراءة ${v.date}` : ''}.`, some: (v) => `كتالوج ${v.name} يصدر أيام ${v.days}${v.date ? `؛ آخر قراءة ${v.date}` : ''}.`, hC: 'الأرخص في كل قسم', hD: 'أكبر الخصومات', was: (v) => `${v.price} · كان ${v.old} (خصم ${v.pct}%)` },
  ru: { andDays: ' и ', hS: 'График каталога', every: (v) => `Каталог ${v.name} выходит каждый день${v.date ? `; последнее чтение ${v.date}` : ''}.`, some: (v) => `Каталог ${v.name} выходит по дням: ${v.days}${v.date ? `; последнее чтение ${v.date}` : ''}.`, hC: 'Самое дешёвое в каждом отделе', hD: 'Самые большие скидки', was: (v) => `${v.price} · было ${v.old} (скидка ${v.pct}%)` },
  de: { andDays: ' und ', hS: 'Katalog-Rhythmus', every: (v) => `Der Katalog von ${v.name} erscheint jeden Tag${v.date ? `; letzte Lesung ${v.date}` : ''}.`, some: (v) => `Der Katalog von ${v.name} erscheint an ${v.days}${v.date ? `; letzte Lesung ${v.date}` : ''}.`, hC: 'Günstigstes je Abteilung', hD: 'Größte Rabatte', was: (v) => `${v.price} · vorher ${v.old} (${v.pct} % Rabatt)` },
  fr: { andDays: ' et ', hS: 'Calendrier du catalogue', every: (v) => `Le catalogue ${v.name} paraît tous les jours${v.date ? ` ; dernière lecture : ${v.date}` : ''}.`, some: (v) => `Le catalogue ${v.name} paraît les ${v.days}${v.date ? ` ; dernière lecture : ${v.date}` : ''}.`, hC: 'Le moins cher par rayon', hD: 'Plus fortes remises', was: (v) => `${v.price} · avant ${v.old} (${v.pct} % de remise)` },
  es: { andDays: ' y ', hS: 'Calendario del catálogo', every: (v) => `El catálogo de ${v.name} sale todos los días${v.date ? `; última lectura: ${v.date}` : ''}.`, some: (v) => `El catálogo de ${v.name} sale los ${v.days}${v.date ? `; última lectura: ${v.date}` : ''}.`, hC: 'Lo más barato por pasillo', hD: 'Mayores descuentos', was: (v) => `${v.price} · antes ${v.old} (${v.pct}% de descuento)` },
  fa: { andDays: ' و ', hS: 'زمان‌بندی کاتالوگ', every: (v) => `کاتالوگ ${v.name} هر روز منتشر می‌شود${v.date ? `؛ آخرین خوانش ${v.date}` : ''}.`, some: (v) => `کاتالوگ ${v.name} در روزهای ${v.days} منتشر می‌شود${v.date ? `؛ آخرین خوانش ${v.date}` : ''}.`, hC: 'ارزان‌ترین در هر بخش', hD: 'بیشترین تخفیف‌ها', was: (v) => `${v.price} · پیش‌تر ${v.old} (${v.pct}٪ تخفیف)` },
  ur: { andDays: ' اور ', hS: 'کیٹلاگ کا شیڈول', every: (v) => `${v.name} کا کیٹلاگ ہر روز شائع ہوتا ہے${v.date ? `؛ آخری قراءت ${v.date}` : ''}۔`, some: (v) => `${v.name} کا کیٹلاگ ${v.days} کو شائع ہوتا ہے${v.date ? `؛ آخری قراءت ${v.date}` : ''}۔`, hC: 'ہر شعبے میں سب سے سستا', hD: 'سب سے زیادہ رعایتیں', was: (v) => `${v.price} · پہلے ${v.old} (${v.pct}٪ رعایت)` },
};
function storeSeoBlock(lang, storeId, offers, topCats) {
  const T2 = SS[lang] || SS.en;
  const s = storeMeta(storeId);
  if (!offers || !offers.length) return '';
  const cfg = (JSON.parse(readFileSync('data/chains.json', 'utf8')) || {})[storeId] || {};
  const at = readAtOf(s.id);
  const date = at ? fmtDate(String(at).slice(0, 10), lang) : '';
  const cheap = cheapestPerAisle(offers, topCats, 6).map(({ slug, offer }) => {
    const aisle = topCats.find((c) => c.slug === slug);
    const per = perUnitOf(offer);
    return {
      aisleName: aisle ? aisle[lang] || aisle.en : slug,
      aisleHref: pathFor({ kind: 'cat', slug }, lang),
      title: offer.title,
      // offerPath2 is declared below this function, so calling it here read a const
      // before it existed and the build died on the first store page. The address it
      // returns is the plain one.
      href: '/offer/' + offer.id + '/',
      price: money(offer.price, lang),
      per: per ? `\u2066${unitLine(per, lang)}\u2069` : '',
    };
  });
  const drops = topDiscounts(offers, 5).map((o) => ({
    title: o.title,
    href: '/offer/' + o.id + '/',
    price: money(o.price, lang),
    old: money(o.old_price, lang),
    pct: countTR(o.pct),
  }));
  return renderStoreSeo({
    T: T2, name: s.name, date, days: publishingDays(cfg.days), dayNames: WD[lang] || WD.en,
    and: T2.andDays || ', ', cheap, drops, esc,
  });
}

function pageShell({ lang, route, title, desc, body, offers, allOffers, h1, lead, scope }) {
  // A top-only language has no brand, catalogue, deals-band, compare or search page. Its
  // links to those point at the English page, which exists: a German homepage whose
  // brand card is a 404 is worse than one that sends you to the English brand page.
  // Store pages and their pagination now exist in these languages too, so they are left
  // alone; offer links are untouched because the edge serves those in every language.
  if (TOP_ONLY.includes(lang)) {
    // The segment has to survive the rewrite: the old pattern matched "compare/" as
    // part of the match and replaced it with "en/", so every group link on the German,
    // French, Spanish, Persian and Urdu hubs pointed at /en/<slug>/ and 404'd - 295 of
    // them on /de/compare/ alone. Keep the segment, move only the language.
    const deep = new RegExp(`href="/${lang}/(brand|page|catalog|deals|search|compare)/`, 'g');
    body = String(body || '').replace(deep, 'href="/en/$1/');
  }
  const t = T[lang];
  const isHome = route.kind === 'home';
  // Stage 1 of the redesign: the home page carries the new system, every other page
  // keeps the stylesheet it was built with until its own stage lands.
  const MODERN = ['home', 'store', 'cat', 'search', 'best', 'deals', 'page', 'stores', 'compareHub'].includes(route.kind);
  const linkIn = (l) => (route.kind === 'search' ? staplePath(route.q, l) : pathFor(route, l));
  // The cards are on the page and the structured data said nothing about them: a listing
  // page declared a WebSite and an Organization, and not one product. An ItemList of the
  // first twenty cards is what the page is, and it is what lets a search engine read a
  // page of products as a page of products. A comparison page gets the same list from
  // its own group - the one page that answers "which chains sell this, at what price" had
  // no structured data at all.
  const ITEM_LIST = (() => {
    const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;
    const item = (o, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: o.title,
      url: `${SITE}${offerPath(lang, o.id)}`,
      offers: {
        '@type': 'Offer',
        price: Number(o.price).toFixed(2),
        priceCurrency: 'TRY',
        availability: 'https://schema.org/InStock',
        url: `${SITE}${offerPath(lang, o.id)}`,
      },
    });
    const list = (rows) => {
      const clean = (rows || []).filter((o) => o && o.id && Number(o.price) > 0).slice(0, 20);
      if (clean.length < 2) return '';
      return ld({ '@context': 'https://schema.org', '@type': 'ItemList', numberOfItems: clean.length, itemListElement: clean.map(item) });
    };
    if (['home', 'store', 'cat', 'best', 'deals'].includes(route.kind)) return list(offers);
    if (route.kind === 'compare') return list((COMPARE_BY_SLUG.get(route.slug) || { offers: [] }).offers);
    if (route.kind === 'compareHub') {
      const groups = [...COMPARE_BY_SLUG.values()].slice(0, 20);
      if (groups.length < 2) return '';
      return ld({
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        numberOfItems: groups.length,
        itemListElement: groups.map((g, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          name: (g.offers && g.offers[0] && g.offers[0].title) || g.slug,
          url: SITE + pathFor({ kind: 'compare', slug: g.slug }, lang),
        })),
      });
    }
    return '';
  })();
  // The languages this page exists in. A comparison page is built only for the languages
  // that carry deep routes, so the switcher and the hreflang block named five languages
  // whose page is a 404. One predicate, derived from LANGS and TOP_ONLY, so a language
  // added later is either built and listed, or not built and not listed.
  // The languages this page exists in, from the same predicate that writes the files. A
  // comparison page is built for four. A brand page is built for the four deep-route
  // languages and not for the five top-only ones, and its switcher named all nine: five
  // entries on each of 917 brand pages were 404s, 4,585 links a visitor could click,
  // measured 25 Dec. A language a page is not built in is not offered.
  const pageLangs = route.kind === 'compare' ? COMPARE_LANGS
    : route.kind === 'brand' || route.kind === 'catalog' ? LANGS.filter((l) => writesPage(l, route))
    : LANGS;
  const alts = pageLangs.map((l) => `<link rel="alternate" hreflang="${l}" href="${esc(SITE + linkIn(l))}">`).join('\n');
  // hreflang removed: on the offer page every language resolves to the same document
  // with ?lang=, so naming four alternates tells a search engine something untrue.
  const langLinks = pageLangs.map((l) => `<a href="${esc(linkIn(l))}" data-lang-link="1" lang="${l}" ${l === lang ? 'aria-current="true"' : ''}><span class="lg-f">${T[l].switchName}</span><span class="lg-s">${l.toUpperCase()}</span></a>`).join('');
  const readDate = fmtDate(istDayOf(data.generated_at) || '', lang);
  // Only the fields the page's own scripts read: the full offer objects carry three
  // descriptions each and a source URL, and none of that is used in the browser.
  const CLIENT_FIELDS = ['id', 'title', 'brand', 'unit', 'price', 'old_price', 'discount_pct', 'store', 'category', 'image', 'valid', 'source', 'price_stamped', 'unit_price'];
  // Where "more" goes with JavaScript off: page 2 of this same list.
  const moreBase = route.kind === 'page' ? route.base : route.kind;
  const moreTotal = moreBase === 'home' ? data.offers.length
    : moreBase === 'store' ? data.offers.filter((o) => o.store === route.store).length
    : moreBase === 'cat' ? data.offers.filter((o) => o.category === route.slug).length : 0;
  const moreNext = route.kind === 'page' ? route.n + 1 : 2;
  const moreRoute = moreTotal > (moreNext - 1) * PER_PAGE
    ? { kind: 'page', base: moreBase, store: route.store, slug: route.slug, n: moreNext } : null;
  // Pagination is a chain a crawler walks by links, and it was one hop long: page 1 named
  // page 2 and page 2 named nothing, so karaca's 104 pages of offers were 200s that no
  // link and no sitemap entry reached - 2,480 offer pages, 10% of the catalogue, with no
  // inbound link at all. Every numbered page now names the page before it and the page
  // after it in the head, in both directions, and the body's "more" control keeps its own
  // link. The sitemap is untouched.
  const pageOf = (n) => ({ kind: 'page', base: moreBase, store: route.store, slug: route.slug, n });
  const pageTotal = moreBase === 'home' ? pageCountOf(data.offers.length)
    : moreBase === 'store' ? pageCountOf(moreTotal)
      : moreBase === 'cat' ? pageCountOf(moreTotal) : 0;
  const pagerLinks = route.kind !== 'page' ? ''
    : [
      route.n > 1 ? `<link rel="prev" href="${esc(SITE + pathFor(pageOf(route.n - 1), lang))}">` : '',
      route.n < pageTotal ? `<link rel="next" href="${esc(SITE + pathFor(pageOf(route.n + 1), lang))}">` : '',
    ].filter(Boolean).join('\n');
  const slim = (o) => {
    const out = {};
    for (const k of CLIENT_FIELDS) if (o[k] !== undefined && o[k] !== null) out[k] = o[k];
    return out;
  };
  const payload = JSON.stringify(offers.map(slim)).replace(/</g, '\\u003c');
  const ui = JSON.stringify({
    cats: Object.fromEntries(CATEGORIES.map((c) => [c.slug, c[lang]])),
    months: MONTHS[lang], catalogue: t.catalogue, weekDeals: t.weekDeals, shown: t.shown, loadMore: t.loadMore, showAll: t.showAll,
    noResults: t.noResults, disc: t.disc, discAny: t.discAny, discCard: t.discCard, price: t.price, any: t.any, priceBands: t.priceBands,
    activeFilters: t.activeFilters, clearAll: t.clearAll, emptyWhy: t.emptyWhy,
    endsOn: t.endsOn, priceReadOn: t.priceReadOn, weekEnd: WEEK_END, filterWord: t.filter, addToList: t.addToList, noSize: t.noSize,
    qTitle: t.qTitle, qCount: t.qCount, qShown: t.qShown, qNone: t.qNone, qMore: t.qMore, qMoreBtn: t.qMoreBtn,
    qFallback: t.qFallback, qStartCat: t.qStartCat, qClear: t.qClear, qNear: t.qNear,
    // The card price label, in the visitor's language, for the cards the page draws.
    cardPrice: AVCARD.label(lang), cardPriceNote: AVCARD.sentence(lang),
  }).replace(/</g, '\\u003c');
  // The counts are the whole set the page belongs to, not the slice on this page:
  // "Şok 0" on page 2 of a list that holds 537 Şok offers is a false zero, and a
  // zero chip can only lead to an empty page.
  const chipOffers = allOffers || offers;
// A page with no offer grid has nothing to filter: the price index and the other
// summary pages were shipping the filter button and "No offers match" under their
// own content, which reads as a page that failed to load its offers.
const NO_GRID = ['calendar', 'list', 'searchIndex', 'monthly', 'best', 'brand', 'baskets', 'stores', 'compareHub', 'compare'].includes(scope);
// A chain we could not read keeps its page, and that page must not also say the shop has
// nothing. On 25 Dec the Karaca page carried the true sentence - we read 30 of the 4,575
// products its catalogue states - and directly under it "nothing here this week", a zero
// count and a "show more" button for offers that do not exist. A blocked page has no list
// to draw, so the list's chrome is not emitted at all: the lead is the whole page.
const BLOCKED_PAGE = route.kind === 'store' && route.blocked === true;
// The pages whose body is their own list - this week's catalogues, the cheapest chain
// per aisle - carry no offer grid, no "All offers" header and no count of offers they
// do not show. Without this the topbar printed "0 ürün" above a page listing 31 stores.
const OWN_LIST = (scope) => scope === 'aktuel' || scope === 'cheapest' || scope === 'fiyat';
const NO_LIST = NO_GRID || BLOCKED_PAGE;
// A store page that shows no offer at all: either we have no rows for it, or it is held
// behind the publish floor. Both answer 200 with an empty grid, which is a thin page for a
// search engine and a dead end for a shopper, so both are noindex,follow while empty.
const EMPTY_STORE_PAGE = isEmptyStorePage(route, offers, BLOCKED_PAGE);
  const storeChips = `<button class="chip" data-f-store="" aria-pressed="true">${esc(t.allStores)}</button>` +
    ACTIVE_STORES().map((s) => ({ s, n: chipOffers.filter((o) => o.store === s.id).length }))
      .filter((x) => x.n > 0)
      .map((x) => `<button class="chip" data-f-store="${x.s.id}" aria-pressed="false">${esc(x.s.name)}<span class="n">${x.n}</span></button>`).join('');
  const catCounts = {};
  offers.forEach((o) => { catCounts[o.category] = (catCounts[o.category] || 0) + 1; });
  // Every category that has an offer, not the top fourteen. The slice hid the small
  // ones, and electronics was one of them: once the home page lists the whole
  // catalogue, a category a visitor cannot see in the filter is a category they cannot
  // reach, even though its own page exists.
  const topCats = CATEGORIES.filter((c) => catCounts[c.slug]).sort((a, b) => catCounts[b.slug] - catCounts[a.slug]);
  const catChips = `<button class="chip" data-f-cat="" aria-pressed="true">${esc(t.allCats)}</button>` +
    topCats.map((c) => `<button class="chip" data-f-cat="${c.slug}" aria-pressed="false">${esc(c[lang])}<span class="n">${catCounts[c.slug]}</span></button>`).join('');
  // The three states the reader actually thinks in, then the percentage steps as extra
  // precision. A row with a card price but no printed percentage is still a saving, and
  // the percentage chips alone were hiding every one of them.
  // A chip that promises a view has to say how many offers that view holds, and the
  // number has to be the number of rows the grid will show: a count beside a filter that
  // disagrees with the filter is worse than no count. "Reduced" is old_price above price
  // - a printed old price - which is not the same as a card-only price, and that has its
  // own chip. app.js recomputes all of these against the live list after every change;
  // these are the numbers a visitor without JavaScript sees.
  // One pass over the page's offers, not six: the build renders thousands of pages and a
  // filter per chip per page was six array passes each time. The card-price count is a
  // number computed here, never a price printed in the chip - the rule in
  // scripts/tests/cardprice.test.mjs reads any markup line that mentions the field.
  const discN = { all: 0, red: 0, card: 0, d20: 0, d30: 0, d50: 0 };
  for (const o of offers) {
    discN.all++;
    if (Number(o.old_price) > Number(o.price)) discN.red++;
    if (o.card_price) discN.card++;
    const d = o.discount_pct || 0;
    if (d >= 20) discN.d20++;
    if (d >= 30) discN.d30++;
    if (d >= 50) discN.d50++;
  }
  const discChips = `<button class="chip" data-f-disc="" aria-pressed="true">${esc(t.disc)}: ${esc(t.any)}<span class="n">${countTR(discN.all)}</span></button>` +
    `<button class="chip" data-f-disc="any" aria-pressed="false">${esc(t.discAny)}<span class="n">${countTR(discN.red)}</span></button>` +
    `<button class="chip" data-f-disc="card" aria-pressed="false">${esc(t.discCard)}<span class="n">${countTR(discN.card)}</span></button>` +
    [20, 30, 50].map((d) => `<button class="chip" data-f-disc="${d}" aria-pressed="false">${d}%+<span class="n">${countTR(discN['d' + d])}</span></button>`).join('');
  const priceChips = `<button class="chip" data-f-price="" aria-pressed="true">${esc(t.price)}: ${esc(t.any)}</button>` +
    ['u50', '50-100', '100-200', '200p'].map((k) => `<button class="chip" data-f-price="${k}" aria-pressed="false">${esc(t.priceBands[k])}</button>`).join('');
  // A numbered page is a slice of a list whose page 1 already lists the same offers: it
  // answers nothing a shopper searched for and it competes with page 1 for the same
  // words. Measured 28 Dec: 1,035 such pages across the four listing families, nine
  // languages each, every one of them index,follow and self-canonical. noindex,follow
  // keeps a crawler walking through them - on a store page 94.7% of the catalogue is
  // only reachable this way - while telling it not to keep the slice itself.
  const NOINDEX_LIST = route.kind === 'page';
  const first = sortOffers(offers).slice(0, 40);
  return `<!doctype html>
<html lang="${t.htmlLang}" dir="${t.dir}" data-lang="${lang}" data-generated="${BUILT_AT}" data-build="${ASSET_V}" data-commit="${BUILD_SHA}" data-offers-src="/data/page.json?v=${PAGE_V}" data-offer-base="${lang === 'ar' ? '/offer/' : '/' + lang + '/offer/'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(String(title).replace(/[\u2066-\u2069]/g, ''))}</title>
<meta name="description" content="${esc(desc)}">
${route.kind === 'search' || route.kind === 'searchIndex' || NOINDEX_LIST || EMPTY_STORE_PAGE ? '<meta name="robots" content="noindex,follow">' : ''}
<link rel="canonical" href="${esc(url(route, lang))}">
${pagerLinks}
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#103d2c">
${alts}
<link rel="alternate" hreflang="x-default" href="${esc(url(route, 'ar'))}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url(route, lang))}">
<meta property="og:locale" content="${lang === 'ar' ? 'ar_TR' : lang === 'tr' ? 'tr_TR' : lang === 'es' ? 'es_ES' : lang === 'ur' ? 'ur_PK' : lang === 'fa' ? 'fa_IR' : 'en_GB'}">
<meta property="og:site_name" content="${esc(BRAND[lang])}">
<meta property="og:image" content="${SITE}/assets/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${SITE}/assets/og.png">
${VERIFY_META}
<meta name="theme-color" content="#FAF6F0">
${(() => {
  // The first card's picture is the largest thing above the fold, so it is the LCP
  // element on every list page (Lighthouse mobile: 8.8s, and that image was the
  // element). Two hints cut the wait: the chain's host is connected to before the
  // stylesheet is parsed, and the file itself is preloaded, so it stops being
  // discovered only after the CSS and the header scripts have run.
  const head = (offers && offers[0]) || (allOffers && allOffers[0]);
  const th = head ? THUMBS.get(head.id) : null;
  // The picture we hold for the first card, at whatever widths this build made for it:
  // a set with only the 668px copy used to emit href="/assets/thumbs/undefined", a 404
  // that also competed with the real LCP image for the connection.
  const thWide = th ? (th.files[640] || th.files[668] || null) : null;
  if (thWide) {
    const thSmall = th.files[320] && th.files[320] !== thWide ? ` imagesrcset="/assets/thumbs/${th.files[320]} 320w, /assets/thumbs/${thWide} 640w" imagesizes="(max-width: 640px) 46vw, 210px"` : '';
    return `<link rel="preload" as="image" href="/assets/thumbs/${thWide}"${thSmall} fetchpriority="high">\n`;
  }
  const first = head ? imgOf(head) : '';
  if (!first || !/^https?:/.test(first)) return '';
  let host = '';
  try { host = new URL(first).origin; } catch (e) { return ''; }
  return `<link rel="preconnect" href="${esc(host)}" crossorigin>\n<link rel="preload" as="image" href="${esc(first)}" fetchpriority="high">\n`;
})()}
<link rel="preload" as="font" type="font/woff2" href="/assets/fonts/manrope-latin.woff2" crossorigin>
<link rel="stylesheet" href="${asset(MODERN ? 'vitrin.css' : 'app.css')}">
${isHome ? '<link rel="stylesheet" href="' + asset('chat.css') + '">' : ''}
${ICON_LINKS}
<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"${esc(BRAND[lang])}","url":"${esc(SITE)}","inLanguage":["ar","en","tr","ru"],"potentialAction":{"@type":"SearchAction","target":{"@type":"EntryPoint","urlTemplate":"${esc(SITE)}/search/{search_term_string}/"},"query-input":"required name=search_term_string"}}</script>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"${esc(BRAND[lang])}","url":"${esc(SITE)}","logo":"${esc(SITE)}/apple-touch-icon.png"}</script>
${ITEM_LIST}
${GA4_TAG}
${scope === 'searchIndex' || scope === 'search' ? `<script>(function(){var q='';try{q=(new URLSearchParams(location.search).get('q')||'').trim();}catch(e){}if(!q){var m=/\\/search\\/(.+)$/.exec(location.pathname.replace(/\\/+$/,''));if(m){try{q=decodeURIComponent(m[1]);}catch(e){q=m[1];}}}
if(!q)return;var f=function(v){return String(v==null?'':v).toLowerCase().replace(/\u0131/g,'i').replace(/\u0130/g,'i').replace(/\u015f/g,'s').replace(/\u011f/g,'g').replace(/\u00fc/g,'u').replace(/\u00f6/g,'o').replace(/\u00e7/g,'c').replace(/\u00e2/g,'a').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9\u0600-\u06FF\u0400-\u04FF]+/g,' ').trim();};
var t=f(q).split(' ')[0]||'_';var c=t.charAt(0)||'_';var cp=c.codePointAt(0);var b=/[a-z0-9]/.test(c)?c:(cp>=0x600&&cp<=0x6ff?'ar':(cp>=0x400&&cp<=0x4ff?'ru':'_'));
var url='/data/idx/w-'+encodeURIComponent(b)+'.json?v=${ASSET_V}';
window.__idxFetch=window.__idxFetch||{};window.__idxFetch[url]=fetch(url,{credentials:'omit'}).then(function(r){return r.ok?r.json():{};});
// The pictures are not preloaded here on purpose: an offer's picture sits in the file
// for the first letter of the offer's id (img-<letter><0-3>.json), not of the word that
// was typed, so the head has no way to know which one a result needs. This line used to
// ask for img-<letter>.json, a name the build never writes, and every search opened on a
// 404. The page asks for the right buckets as soon as it knows the result ids.
})();
</script>` : ''}
</head>
<body data-api="${CHAT_API}" data-lang="${lang}" data-design="${MODERN ? 'v2' : 'v1'}" data-stores='${esc(storeNamesJson())}'>
${cookieBar(lang)}
<a class="skip" href="#main">${esc(lang === 'ar' ? 'تخطَّ إلى المحتوى' : lang === 'tr' ? 'İçeriğe geç' : lang === 'ru' ? 'Перейти к содержимому' : lang === 'de' ? 'Zum Inhalt springen' : lang === 'fr' ? 'Aller au contenu' : lang === 'ur' ? 'مواد پر جائیں' : lang === 'fa' ? 'رفتن به محتوا' : 'Skip to content')}</a>
${MODERN ? `<header class="site-head"><div class="wrap site-head__in">
  <a class="brand" href="${esc(pathFor({ kind: 'home' }, lang))}"><span class="brand__mark">O</span>${esc(BRAND[lang] || 'Oferta')}</a>
  <div class="nav">${HEAD_NAV(lang, t)}</div>
  <div class="head-end"><div class="langs">${langLinks}</div>${NAV_TOGGLE(lang)}</div>
</div></header>` : `<header class="site-head"><div class="wrap head-in">
  <a class="brand" href="${esc(pathFor({ kind: 'home' }, lang))}"><span class="dot">₺</span>${esc(BRAND[lang] || 'Oferta')}</a>
  ${HEAD_NAV(lang, t)}
  <div class="lang">${langLinks}</div>
${NAV_TOGGLE(lang)}</div></header>`}
<main class="${MODERN ? 'wrap shell' : 'wrap'}" id="main">
  ${MODERN ? `<div class="page-head-wrap"><div class="page-head">
    <div>
      <div class="kicker">${esc(t.readLine.replace('{d}', readDate))}</div>
      <h1 class="h1">${esc(h1)}</h1>
      <div class="meta"><span><b class="num">${countTR(scope === 'best' ? bestRowCount() : (scope === 'stores' || scope === 'compareHub' ? data.offers.length : (allOffers || offers).length))}</b> ${esc(t.offers)}</span>${scope === 'store' ? `<span><b class="num">${countTR(topCats.length)}</b> ${esc(t.categories)}</span>` : scope === 'cat' || scope === 'search' ? '' : `<span><b class="num">${countTR(ACTIVE_STORES().length)}</b> ${esc(t.storeN || t.stores)}</span>`}<span class="week-m">${esc(updatedLabel(lang))}</span><i class="dot"></i></div>
      ${scope === 'store' ? storeReadBar(route.store, lang) : ''}
      ${scope === 'store' ? storeExpiredNote(route.store, lang) : ''}
    </div>
    <form class="search" role="search" action="${esc(pathFor({ kind: 'searchIndex' }, lang))}" method="get">
      <span class="search__ic" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></span>
      <input id="q" type="search" name="q" placeholder="${esc(t.search)}" aria-label="${esc(t.search)}">
      <button type="submit" aria-label="${esc(t.search)}"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></button>
    </form>
  </div></div>` : `  <section class="topbar">
    ${(scope === 'calendar' || scope === 'list' || scope === 'searchIndex' || scope === 'monthly' || scope === 'best' || scope === 'baskets' || OWN_LIST(scope)) ? '' : `<span class="weekline"><span class="live"></span>${scope === 'store' ? '' : `<span class="wk"><bdi dir="${t.dir}">${esc(t.readLine.replace('{d}', readDate))}</bdi></span> · `}<b id="topcount">${(scope === 'compare' ? (COMPARE_BY_SLUG.get(route.slug) || { offers: [] }).offers.length : (allOffers || offers).length)}</b> ${esc(t.offers)}</span>`}
    <h1 class="h1-compact">${esc(h1)}</h1>
    ${scope === 'store' ? storeReadBar(route.store, lang) : ''}
    ${scope === 'store' ? storeExpiredNote(route.store, lang) : ''}
    ${(() => {
      // A page nobody links to is a page nobody finds: the store page points at its
      // week archive, and each archive page points back at the store.
      if (route.kind === 'store') {
        const last = CATALOG.filter((c) => c.store === route.store).sort((a, b) => (a.week < b.week ? 1 : -1))[0];
        const lr = last && isoWeekRange(last.week);
        const lw = lr ? weekLabel(lr[0], lr[1], lang) : (last ? last.week : '');
        return last ? `<a class="archlink" href="${esc(pathFor(last, lang))}">${esc(t.archiveLink)} \u2066${esc(lw)}\u2069</a>` : '';
      }
      if (route.kind === 'catalog') return `<a class="archlink" href="${esc(pathFor({ kind: 'store', store: route.store }, lang))}">${esc(t.storeNow)}</a>`;
      return '';
    })()}
  </section>
`}
  ${MODERN ? `<aside class="rail">
    ${scope === 'store' ? `
    <div class="rail__h">${esc(t.categories)} <span>${countTR(topCats.length)}</span></div>
    <div class="chk" role="checkbox" aria-checked="true" data-f-cat=""><span class="chk__box"></span>${esc(t.allCats)}<span class="chk__n num">${countTR(offers.length)}</span></div>
    ${topCats.map((c) => `<div class="chk" role="checkbox" aria-checked="false" data-f-cat="${esc(c.slug)}"><span class="chk__box"></span><a class="chk__link" href="${esc(pathFor({ kind: 'cat', slug: c.slug }, lang))}">${esc(c[lang])}</a><span class="chk__n num">${countTR(catCounts[c.slug])}</span></div>`).join('')}` : `
    <div class="rail__h">${esc(t.stores)} <span>${countTR(ACTIVE_STORES().length)}</span></div>
    <div class="chk" role="checkbox" aria-checked="true" data-f-store=""><span class="chk__box"></span>${esc(t.allOffers)}<span class="chk__n num">${countTR(data.offers.length)}</span></div>
    ${ACTIVE_STORES().map((st) => `<div class="chk" role="checkbox" aria-checked="false" data-f-store="${esc(st.id)}"><span class="chk__box"></span>${esc(st.name)}<span class="chk__n num">${countTR(STORE_COUNT.get(st.id) || 0)}</span></div>`).join('')}
    <div class="rail__block" id="cats">
      <div class="rail__h">${esc(t.categories)} <span>${countTR(topCats.length)}</span></div>
      ${topCats.map((c) => `<div class="chk" role="checkbox" aria-checked="false" data-f-cat="${esc(c.slug)}"><span class="chk__box"></span><a class="chk__link" href="${esc(pathFor({ kind: 'cat', slug: c.slug }, lang))}">${esc(c[lang])}</a><span class="chk__n num">${countTR(catCounts[c.slug])}</span></div>`).join('')}
    </div>`}
    ${TOP_ONLY.includes(lang) ? '' : `<div class="rail__block">
      <div class="rail__h">${esc(DISC_T[lang] || DISC_T.en)}</div>
      ${[30, 40, 50].map((b) => `<a class="rail__link" href="${esc(dealsRailHref(lang, b))}">${esc(lang === 'ar' ? `\u2066${b}%\u2069+` : lang === 'de' ? `ab ${b} %` : lang === 'fr' ? `dès ${b} %` : lang === 'es' ? `${b}%+` : lang === 'ur' ? `\u2066${b}%\u2069+` : lang === 'fa' ? `\u2066${b}%\u2069+` : `%${b}+`)}<span class="num">${countTR(BAND_COUNT.get(b) || 0)}</span></a>`).join('')}
    </div>`}
    <div class="rubi">
      <div class="rubi__t"><span class="rubi__av"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/></svg></span>${esc(t.rubiStrip)}</div>
      <p>${esc(RUBI_T[lang] || RUBI_T.en)}</p>
      <a class="btn btn--lime btn--sm btn--block" href="${esc(pathFor({ kind: 'chat' }, lang))}" data-open="rubi"${isHome ? ' aria-controls="rubi-sheet"' : ''}>${esc(t.rubiCta)}</a>
    </div>
  </aside><div class="main-col">` : ''}
  ${MODERN && scope === 'store' ? storeFactsBlock(lang, route.store, offers, topCats, catCounts, isPriceRows(offers)) : ''}
  ${MODERN && scope === 'store' ? storeSeoBlock(lang, route.store, offers, topCats) : ''}
  ${body || ''}
  ${scope === 'searchIndex' ? searchIndexBlock(lang) : scope === 'baskets' ? basketsBlock(lang) : scope === 'brand' ? brandBlock(lang, route) : scope === 'best' ? bestBlock(lang) : scope === 'compare' ? compareBlock(lang, route) : scope === 'drops' ? dropsBlock(lang) : scope === 'monthly' ? monthlyBlock(lang) : scope === 'calendar' ? calendarTable(lang) : scope === 'list' ? `<section id="list-root" class="listpage"></section>` : scope === 'catalog' || scope === 'compare' || MODERN ? '' : `<section class="controls">
    <label class="search"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="q" type="search" placeholder="${esc(t.search)}" aria-label="${esc(t.search)}"></label>
    ${NO_GRID ? '' : `<button class="filterbtn" type="button" data-open="filter" aria-controls="filter-sheet"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M4 6h16M7 12h10M10 18h4"/></svg><span>${esc(t.filter)}</span><span class="fcount" id="fcount" hidden>0</span></button>`}
  </section>`}
  ${MODERN || (scope === 'store' || scope === 'catalog' || scope === 'calendar' || scope === 'list' || scope === 'searchIndex' || scope === 'monthly' || scope === 'best' || scope === 'brand' || scope === 'baskets' || scope === 'compare') ? '' : `<div class="chips storerow">${storeChips}</div>`}
  ${MODERN || !isHome ? '' : `<div class="chips dealrow">${[30, 40, 50].filter((b) => writesPage(lang, { kind: 'deals', band: b })).map((b) => `<a class="chip" href="${esc(pathFor({ kind: 'deals', band: b }, lang))}">${esc(lang === 'ar' ? `خصم \u2066${b}%\u2069 وأكثر` : lang === 'tr' ? `%${b} ve üzeri` : lang === 'ru' ? `скидка ${b}% и больше` : lang === 'de' ? `${b} % Rabatt und mehr` : lang === 'fr' ? `à partir de ${b} % de remise` : lang === 'es' ? `${b}% de descuento o más` : lang === 'ur' ? `\u2066${b}%\u2069 یا زیادہ رعایت` : lang === 'fa' ? `تخفیف \u2066${b}%\u2069 و بیشتر` : `${b}% off and more`)}</a>`).join('')}</div>`}
  ${MODERN || !isHome ? '' : `<a class="rubi-strip" href="${esc(pathFor({ kind: 'chat' }, lang))}" data-open="rubi"${isHome ? ' aria-controls="rubi-sheet"' : ''}><span class="rubi-badge" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/></svg></span><span class="rubi-copy"><b>Rubi</b><span>${esc(t.rubiStrip)}</span></span><span class="rubi-go" aria-hidden="true">\u203a</span></a>`}
  ${(BLOCKED_PAGE || scope === 'calendar' || scope === 'list' || scope === 'searchIndex' || scope === 'monthly' || scope === 'best' || scope === 'brand' || scope === 'baskets' || scope === 'stores' || scope === 'compareHub' || scope === 'compare' || OWN_LIST(scope)) || scope === 'catalog' ? '' : `<div class="${MODERN ? 'shead' : 'sectrow'}"><h2 class="${MODERN ? 'h2' : ''}">${esc(t.allOffers)}${MODERN ? ` <span class="shead__count num" id="topcount">${countTR((allOffers || offers).length)}</span>` : ''}</h2>${MODERN ? `<button class="filterbtn" type="button" data-open="filter" aria-controls="filter-sheet">${esc(t.filter)}</button><div class="sorts" role="group" aria-label="${esc(t.sortBy)}">${[['smart', t.sortSmart], ['disc', t.sortDisc], ['asc', t.sortAsc], ['desc', t.sortDesc]].map(([k, lab], i) => `<button type="button" data-sort="${k}"${i === 0 ? ' aria-current="true"' : ''}>${esc(lab)}</button>`).join('')}</div>` : `<span class="sortnote">${esc(t.sortSmart)}</span>`}</div>`}
  ${(NO_LIST || OWN_LIST(scope)) ? '' : (first.length ? `<div id="grid" class="grid" data-scope-store="${scope === 'store' ? route.store : ''}" data-scope-cat="${scope === 'cat' ? route.slug : ''}">${first.map((o) => (MODERN ? cardModern : cardHTML)(o, lang, { link: scope === 'catalog' ? OFFER_BY_ID.has(o.id) : true })).join('\n')}</div>` : `<div class="empty empty-page"><p><b>${esc(route.kind === 'store' ? storeEmptyLine(storeMeta(route.store).name, lang) : (t.noOffersHere || t.empty))}</b></p><p>${esc(t.noOffersHint || '')}</p><p><a class="chip" href="${esc(pathFor({ kind: 'home' }, lang) + '#cats')}">${esc(t.categories)}</a> <a class="chip" href="${esc(pathFor({ kind: 'home' }, lang))}">${esc(t.allOffers)}</a></p></div>`)}
  ${(NO_LIST || OWN_LIST(scope)) ? '' : `<div id="empty" class="empty" style="display:none"><p id="empty-msg">${esc(t.noResults)}</p><button class="chip" type="button" data-clear="all">${esc(t.clearAll)}</button></div>`}
  ${(BLOCKED_PAGE || scope === 'calendar' || scope === 'list' || scope === 'searchIndex' || scope === 'monthly' || scope === 'best' || scope === 'brand' || scope === 'baskets' || scope === 'stores' || scope === 'compareHub' || scope === 'compare' || OWN_LIST(scope)) || scope === 'catalog' ? '' : `<div class="count" id="count">${esc(t.shown.replace('{n}', countTR(Math.min(40, offers.length))).replace('{m}', countTR((allOffers || offers).length)))}</div>
  <div class="more"><button id="more-btn" type="button">${esc(t.loadMore)}</button>${moreRoute ? `<noscript><style>.morelink{display:inline-block}</style></noscript><a class="morelink" href="${esc(pathFor(moreRoute, lang))}" rel="next">${esc(t.loadMore)}</a>` : ''}</div>`}
  ${isHome ? chainsHTML(lang) : ''}
${MODERN ? '</div>' : ''}</main>
${MODERN ? FOOT_HTML(lang) : `<footer class="site-foot"><div class="wrap foot-in">
  <div><h2>${esc(t.sources)}</h2><ul>${ACTIVE_STORES().map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener nofollow">${esc(s.name)} — ${esc(s.catalogNote[lang])}</a></li>`).join('')}</ul><p class="small">${esc(t.sourcesNote)}</p></div>
  <div><h2>${esc(route.kind === 'store' ? (PRICE_CHECK_T[lang] || PRICE_CHECK_T.en) : t.updated)}</h2><p>${esc(route.kind === 'store' ? checkedLabel(route.store, lang) : updatedLabel(lang) + ' · ' + t.lastChecked)}</p><p class="small">${esc(t.disclaimer)}</p><p class="small">${esc(t.footNote)}</p></div>
${legalLinks(lang)}
</div></footer>`}
${isHome ? `<div class="sheet" id="rubi-sheet" hidden><div class="sheet-panel rubi-panel"><div class="sheet-head"><h2>Rubi</h2><button type="button" class="sheet-x" data-close>${esc(t.close)}</button></div><div class="sheet-body">${builderHTML(lang)}</div></div></div>` : ''}
${scope === 'catalog' || scope === 'compare' ? '' : `
<div class="sheet" id="filter-sheet" hidden><div class="sheet-panel"><div class="sheet-head"><h2>${esc(t.filter)}</h2><button type="button" class="sheet-x" data-close>${esc(t.close)}</button></div><div class="sheet-body">
${scope === 'store' ? '' : `<div class="chips">${storeChips}</div>`}
${scope === 'cat' ? '' : `<div class="chips">${catChips}</div>`}
<div class="chips">${discChips}</div>
<div class="chips">${priceChips}</div>
<label class="sortfield"><span>${esc(t.sortBy)}</span><select id="sort" class="sortsel"><option value="smart">${esc(t.sortSmart)}</option><option value="disc">${esc(t.sortDisc)}</option><option value="asc">${esc(t.sortAsc)}</option><option value="desc">${esc(t.sortDesc)}</option></select></label>
<div class="active" id="active-filters"></div>
</div><div class="sheet-foot"><button type="button" class="btn-primary" id="sheet-apply" data-close>${esc(t.showAll.replace('{n}', String(offers.length)))}</button></div></div></div>`}
<script id="ui-strings" type="application/json">${ui}</script>

<script src="${asset('lexicon.js')}" defer></script>
<script src="${asset('cardprice.js')}" defer></script>
<script type="module" src="${asset('unitprice.js')}"></script>
<script src="${asset('app.js')}" defer></script>
<script src="${asset('langpick.js')}" defer></script>
<script src="${asset('install.js')}" defer></script>
<script src="${asset('searchmatch.js')}" defer></script>
<script src="${asset('search.js')}" defer></script>
<script src="${asset('sheets.js')}" defer></script>
<script src="${asset('list.js')}" defer></script>
<div class="listbar" id="listbar" hidden><a href="${esc(pathFor({ kind: 'list' }, lang))}"><span class="listbar-n">0</span></a></div>
${isHome ? `<script id="ui" type="application/json">${chatUi(lang)}</script><script src="/assets/chat.js" defer></script>` : ''}
<script src="${asset('consent.js')}" defer></script>
</body>
</html>`;
}

// ---- compare groups ----
// The same product sold by two chains, found by an exact key and nothing else: the
// brand, the name with its size and pack numbers taken out, and the unit. No fuzzy
// matching - a key that does not match produces no group, because a comparison page
// that puts two different products side by side is worse than no page.
const cmpFold = (x) => String(x || '').toLowerCase()
  .replace(/ı/g, 'i').replace(/İ/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u')
  .replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/â/g, 'a')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const cmpSize = /\b\d+([.,]\d+)?\s*(g|gr|kg|ml|cl|l|lt|adet|li|lu|lü|ad|lı|x)\b/g;
const cmpStrip = (x) => cmpFold(x).replace(cmpSize, ' ').replace(/\b\d+([.,]\d+)?\b/g, ' ').replace(/\s+/g, ' ').trim();
const compareKeyOf = (o) => [cmpStrip(o.brand || ''), cmpStrip(o.title || ''), cmpFold(o.unit || '')].filter(Boolean).join('|');
const cmpSlug = (key) => {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) & 0xffffff;
  const base = cmpFold(key).replace(/ /g, '-').slice(0, 60).replace(/-+$/, '');
  return base + '-' + h.toString(36);
};
let COMPARE_REDIRECTS = {};
const COMPARE = new Map();
for (const o of data.offers) {
  const k = compareKeyOf(o);
  if (!k) continue;
  if (!COMPARE.has(k)) COMPARE.set(k, { key: k, slug: cmpSlug(k), offers: [], stores: new Set() });
  const g = COMPARE.get(k);
  if (!g.stores.has(o.store)) { g.offers.push(o); g.stores.add(o.store); }
}
// Two rules, and the page takes the union. The literal key above is exact and cheap but
// blind to word order, so "Dalin Kolay Tarama Bebek Şampuanı" and "Dalin Bebek Şampuanı
// Kolay Tarama" never met: 295 groups measured on 23 Dec. pipeline/match.mjs is the rule
// the ingest already uses - brand, two shared type words, no word on one side only, size
// within 3% - and it finds the same product written differently. It runs second and only
// on offers the exact key left ungrouped, so it can add a page and never move one.
const MATCH = matchAll(data.offers);
const CLUSTERS = [];
const assigned = new Set();
for (const g of COMPARE.values()) {
  if (g.stores.size < 2) continue;
  g.offers.sort((a, b) => Number(a.price) - Number(b.price));
  CLUSTERS.push({ slug: g.slug, offers: g.offers, stores: g.stores, source: 'key' });
  for (const o of g.offers) assigned.add(o.id);
}
let fromMatcher = 0;
for (const group of MATCH.groups) {
  const free = group.filter((o) => !assigned.has(o.id));
  if (free.length < 2) continue;
  const stores = new Set(free.map((o) => o.store));
  if (stores.size < 2) continue;
  free.sort((a, b) => Number(a.price) - Number(b.price));
  // The slug comes from the cheapest member's own words, not from the member ids: an id
  // list changes every time a chain drops a row, and every one of these pages is in the
  // sitemap now, so a churning URL costs an index entry each build.
  const slug = cmpSlug(`m|${cmpStrip(free[0].title)}|${cmpFold(free[0].unit || '')}`);
  if (CLUSTERS.some((c) => c.slug === slug)) continue;
  CLUSTERS.push({ slug, offers: free, stores, source: 'matcher' });
  for (const o of free) assigned.add(o.id);
  fromMatcher++;
}
// Only a group that is still sold by two chains gets a page: one that shrank to a
// single store after a catalogue update stops existing rather than showing a table
// with one row in it.
const COMPARE_BY_SLUG = new Map();
for (const c of CLUSTERS) {
  if (c.stores.size < 2) continue;
  // Which rows may show a shelf price. A member in a different pack size may only ever
  // show a per-unit price: 35 g beside 840 g reads as a bargain when it is not one.
  const ref = c.offers[0];
  c.tier = new Map();
  for (const o of c.offers) {
    if (o.id === ref.id) { c.tier.set(o.id, 1); continue; }
    const r = sameProduct(ref, o, MATCH.brandSet, MATCH.vocab);
    c.tier.set(o.id, r && r.tier === 1 ? 1 : 2);
  }
  COMPARE_BY_SLUG.set(c.slug, c);
}
console.log(`compare: ${COMPARE_BY_SLUG.size} groups sold by two or more chains (${fromMatcher} added by the matcher)`);

// A group's address is built from brand|title|unit, so filling a missing brand moves the
// URL of the same product, and a group that loses its second chain stops existing. Both
// get a 301 from data/compare-redirects.json, which this build extends and keeps, the way
// data/id-redirects.json keeps an offer's old id.
{
  // The map is generated here, from this build's own catalogue, and every pair is checked
  // against the same catalogue before it is written: a source that is a live page is
  // refused, and so is a target that does not resolve. The counts are printed, because a
  // refusal that only shows up in a commit message is a refusal nobody reads.
  const readJson = (f, fallback) => { try { return JSON.parse(readFileSync(f, 'utf8')) || fallback; } catch { return fallback; } };
  const prev = readJson('data/compare-keys.json', {});
  const map = readJson('data/compare-redirects.json', {});
  const live = {};
  const offerStore = {};
  for (const c of COMPARE_BY_SLUG.values()) live[c.slug] = c.offers.map((o) => o.id);
  for (const o of data.offers) offerStore[o.id] = o.store;
  const liveStores = Object.fromEntries(ACTIVE_STORES().map((x) => [x.id, 1]));
  const built = buildCompareRedirects({ prev, map, live, offers: offerStore, stores: liveStores });
  const keys = Object.keys(built.map);
  const kept = keys.length > 400 ? Object.fromEntries(keys.slice(keys.length - 400).map((k) => [k, built.map[k]])) : built.map;
  if (OWNS_SHARED) writeFileSync('data/compare-redirects.json', JSON.stringify(kept, null, 0));
  const nowKeys = {};
  for (const c of COMPARE_BY_SLUG.values()) nowKeys[c.slug] = { ids: c.offers.map((o) => o.id), stores: [...c.stores] };
  if (OWNS_SHARED) writeFileSync('data/compare-keys.json', JSON.stringify(nowKeys, null, 0));
  COMPARE_REDIRECTS = kept;
  console.log(`compare redirects: ${built.seen} old group address(es) seen, ${built.added} new pair(s) made, ${Object.keys(kept).length} answered, ${built.refused.length} refused`);
  for (const r of built.refused.slice(0, 20)) console.log(`  refused /compare/${r.slug}/ - ${r.why}`);
  if (built.refused.length > 20) console.log(`  ...and ${built.refused.length - 20} more refused`);
}
const COMPARE_T = {
  ar: { title: 'مقارنة بين المتاجر', store: 'المتجر', price: 'السعر', unit: 'سعر الوحدة', disc: 'الخصم', read: 'آخر تحقق', cheapest: 'الأرخص', save: 'أغلى من {s} بـ {d}', add: 'أضف للسلة', unitOnly: 'سعر الوحدة فقط (حجم مختلف)', none: 'مفيش منتج متطابق في أكتر من متجر دلوقتي.' },
  en: { title: 'Compare the shops', store: 'Shop', price: 'Price', unit: 'Unit price', disc: 'Discount', read: 'Last checked', cheapest: 'Cheapest', save: 'More than {s} by {d}', add: 'Add to basket', unitOnly: 'Unit price only (different size)', none: 'No product is sold by more than one shop right now.' },
  tr: { title: 'Marketleri karşılaştır', store: 'Market', price: 'Fiyat', unit: 'Birim fiyat', disc: 'İndirim', read: 'Son kontrol', cheapest: 'En ucuz', save: '{s} mağazasından {d} daha pahalı', add: 'Sepete ekle', unitOnly: 'Yalnızca birim fiyat (farklı boy)', none: 'Şu anda birden fazla markette satılan ürün yok.' },
  ru: { title: 'Сравнить магазины', store: 'Магазин', price: 'Цена', unit: 'Цена за единицу', disc: 'Скидка', read: 'Проверено', cheapest: 'Дешевле всего', save: 'Дороже, чем в {s}, на {d}', add: 'В корзину', unitOnly: 'Только цена за единицу (другой размер)', none: 'Сейчас нет товара, который продают больше одного магазина.' },
};
const compareGroupOf = (offer) => {
  const k = compareKeyOf(offer);
  const g = k ? COMPARE_BY_SLUG.get(cmpSlug(k)) : null;
  return g && g.offers.some((x) => x.id === offer.id) ? g : null;
};

// ---- routes ----
// The words the catalogue itself repeats. A static site cannot render a page for an
// arbitrary query, so these are the queries that get a real, server-rendered, linkable
// page: the ones the chains' own titles say people are buying.
const SEARCH_TERMS = topTerms(data.offers, { limit: 40 });
const routes = [{ kind: 'home' }, { kind: 'stores' }, ...(AKTUEL_READY() ? [{ kind: 'aktuel' }] : []), ...(cheapestRows().length ? [{ kind: 'cheapest' }] : []), ...fiyatGroups().map((g) => ({ kind: 'fiyat', slug: g.slug })), { kind: 'calendar' }, { kind: 'list' }, { kind: 'searchIndex' }, { kind: 'monthly' }, { kind: 'best' }, ...(dropsReady() ? [{ kind: 'drops' }] : []), { kind: 'baskets' }];
for (const lp of LEGAL_PAGES) routes.push({ kind: 'legal', slug: lp.slug });
for (const sp of INFO_PAGES) routes.push({ kind: 'legal', slug: sp.slug });
if (BLOG.length) {
  routes.push({ kind: 'blog' });
  for (const b of BLOG) routes.push({ kind: 'post', slug: b.slug });
}
const TR_MONTH_LONG = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const trDate = (iso) => {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(iso || '');
  return `${Number(m[3])} ${TR_MONTH_LONG[Number(m[2]) - 1]} ${m[1]}`;
};
const BLOG_T = {
  nav: 'Yazılar', title: 'Yazılar', lead: 'Oferta yayın ekibinin yazdığı rehberler ve haftalık fiyat yazıları. Kataloğun söylemediğini burada anlatıyoruz: ne alınır, ne beklenir, hangi market hangi üründe daha iyi.',
  desc: 'Oferta yayın ekibinden market rehberleri ve haftalık fiyat yazıları: hangi ürün ne zaman alınır, hangi market daha uygun.',
  readMore: 'Yazıyı oku', back: 'Bütün yazılar', sources: 'Kaynaklar', byline: 'Oferta Yayın Ekibi',
  related: 'Diğer yazılar', empty: 'Henüz yazı yok.',
};
function blogShell({ lang, title, desc, canonical, bodyHtml, jsonLd }) {
  const t = T[lang];
  return `<!doctype html>
<html lang="${t.htmlLang}" dir="${t.dir}" data-lang="${lang}" data-alt-langs="tr" data-build="${ASSET_V}" data-commit="${BUILD_SHA}" data-generated="${BUILT_AT}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="index,follow">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:site_name" content="${esc(BRAND[lang])}">
<meta property="og:image" content="${SITE}/assets/og.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${esc(canonical)}">
<link rel="alternate" hreflang="tr" href="${esc(canonical)}">
<link rel="alternate" hreflang="x-default" href="${esc(canonical)}">
${ICON_LINKS}
<link rel="preload" as="font" type="font/woff2" href="/assets/fonts/manrope-latin.woff2" crossorigin>
<link rel="stylesheet" href="${asset('app.css')}">
<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
</head>
<body data-lang="${lang}">
<header class="site-head"><div class="wrap head-in"><a class="brand" href="${esc(pathFor({ kind: 'home' }, lang))}"><span class="dot">₺</span>${esc(BRAND[lang])}</a>
${HEAD_NAV(lang, t)}${NAV_TOGGLE(lang)}</div></header>
<main class="wrap legal" id="main">
${bodyHtml}
<p class="backlink"><a href="${esc(pathFor({ kind: 'home' }, lang))}">Fırsatlara dön</a></p>
</main>
<footer class="site-foot"><div class="wrap foot-in">
  <div><h2>${esc(t.sources)}</h2><ul>${ACTIVE_STORES().map((st) => `<li><a href="${esc(st.url)}" target="_blank" rel="noopener nofollow">${esc(st.name)}</a></li>`).join('')}</ul></div>
  <div><h2>${esc(t.updated)}</h2><p>${esc(updatedLabel(lang))} · ${esc(t.lastChecked)}</p><p class="small">${esc(t.disclaimer)}</p></div>
  ${legalLinks(lang)}
</div></footer>
</body></html>`;
}
function pageBlogIndex() {
  const lang = 'tr';
  const canonical = SITE + '/tr/blog/';
  const items = BLOG.map((b) => `<li class="blogrow"><a href="/tr/blog/${esc(b.slug)}/"><b>${esc(b.title)}</b></a><span class="blogmeta">${esc(trDate(b.date))} · ${esc(b.author || BLOG_T.byline)}</span><span class="blogsum">${esc(b.description)}</span></li>`).join('');
  const body = `<h1>${esc(BLOG_T.title)}</h1>
<p class="bloglead">${esc(BLOG_T.lead)}</p>
${BLOG.length ? `<ul class="bloglist">${items}</ul>` : `<p>${esc(BLOG_T.empty)}</p>`}`;
  return blogShell({
    lang, title: `${BLOG_T.title} — ${BRAND[lang]}`, desc: BLOG_T.desc, canonical, bodyHtml: body,
    jsonLd: { '@context': 'https://schema.org', '@type': 'Blog', name: BLOG_T.title, description: BLOG_T.desc, url: canonical, inLanguage: 'tr', publisher: { '@type': 'Organization', name: 'M919 Group' }, blogPost: BLOG.slice(0, 20).map((b) => ({ '@type': 'BlogPosting', headline: b.title, url: SITE + '/tr/blog/' + b.slug + '/', datePublished: b.date })) },
  });
}
function pagePost(post) {
  const lang = 'tr';
  const canonical = SITE + '/tr/blog/' + post.slug + '/';
  const secs = (post.sections || []).map((sec) => `<section>
${sec.h ? `<h2>${esc(sec.h)}</h2>` : ''}
${(sec.p || []).map((x) => `<p>${esc(x)}</p>`).join('\n')}
${(sec.ul && sec.ul.length) ? `<ul>${sec.ul.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
</section>`).join('\n');
  const sources = (post.sources && post.sources.length)
    ? `<section><h2>${esc(BLOG_T.sources)}</h2><ul class="seolist">${post.sources.map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener nofollow">${esc(x.name)}</a></li>`).join('')}</ul></section>` : '';
  const others = BLOG.filter((b) => b.slug !== post.slug).slice(0, 5)
    .map((b) => `<li><a href="/tr/blog/${esc(b.slug)}/">${esc(b.title)}</a></li>`).join('');
  const body = `<h1>${esc(post.title)}</h1>
<p class="blogbyline">${esc(post.author || BLOG_T.byline)} · ${esc(trDate(post.date))}</p>
${post.lead ? `<p class="bloglead">${esc(post.lead)}</p>` : ''}
${secs}
${sources}
${others ? `<section><h2>${esc(BLOG_T.related)}</h2><ul class="seolist">${others}</ul></section>` : ''}`;
  return blogShell({
    lang, title: `${post.title} — ${BRAND[lang]}`, desc: post.description || post.lead || post.title, canonical, bodyHtml: body,
    jsonLd: { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: post.title, description: post.description || '', url: canonical, datePublished: post.date, dateModified: post.date, inLanguage: 'tr', author: { '@type': 'Organization', name: post.author || BLOG_T.byline }, publisher: { '@type': 'Organization', name: 'M919 Group', url: 'https://m919ltd.com/' }, mainEntityOfPage: { '@type': 'WebPage', '@id': canonical } },
  });
}
// A comparison page per group that two chains actually sell. Not in the sitemap:
// the site's index should not fill up with thin pages.
for (const g of COMPARE_BY_SLUG.values()) routes.push({ kind: 'compare', slug: g.slug });
if (COMPARE_BY_SLUG.size) routes.push({ kind: 'compareHub' });
// One page per staple query, in each language: the queries people actually type,
// answered without JavaScript. Anything else still needs the script.
const slugOf = (s) => String(s).toLowerCase()
  .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// A staple page carries its own language's word in the URL: a visitor who reads
// «حليب» should not be sent to /search/sut/. The Arabic letters survive as they
// are, because there is nothing to transliterate them into.
const langBase = (l) => (l === 'ar' ? '/' : `/${l}/`);
const slugFor = (st, l) => slugOf(st[l] || st.tr) || String(st[l] || st.tr);
const staplePath = (st, l) => `${langBase(l)}search/${slugFor(st, l)}/`;
for (const st of STAPLES) for (const l of LANGS) routes.push({ kind: 'search', slug: slugFor(st, l), q: st, lang: l });
// A term page is Turkish, because the term came out of a Turkish title. Only the
// staples have Arabic and English words, and those are translations a person wrote,
// not something the catalogue can tell us.
const TAKEN = new Set(routes.filter((r) => r.kind === 'search').map((r) => r.slug));
for (const term of SEARCH_TERMS) {
  const slug = termSlug(term.term);
  if (!slug || TAKEN.has(slug)) continue;
  TAKEN.add(slug);
  routes.push({ kind: 'search', slug, q: { tr: term.term }, lang: 'tr' });
}
// One page per brand we actually carry, from the catalogue itself: a brand with
// fewer than three offers this week is not a page, it is a row on someone else's.
const BRANDS = (() => {
  const m = new Map();
  for (const o of data.offers) {
    const name = String(o.brand || '').trim();
    if (!name) continue;
    const slug = slugOf(name);
    if (!slug) continue;
    if (!m.has(slug)) m.set(slug, { slug, name, offers: [] });
    m.get(slug).offers.push(o);
  }
  return [...m.values()].filter((b) => b.offers.length >= 3).sort((a, b) => b.offers.length - a.offers.length);
})();
const BRAND_BY_SLUG = new Map(BRANDS.map((b) => [b.slug, b]));
for (const b of BRANDS) routes.push({ kind: 'brand', slug: b.slug });
// Discount bands as pages, so the chips have a link behind them: 30%+, 40%+, 50%+.
// A discount threshold is a page a visitor can legitimately ask for, so every step
// exists whether or not this week's catalogue reaches it: /deals/60/ with "nothing at
// this discount this week, here is what is close" is a page, and a 404 is not. An
// out-of-range page number stays a 404 - an endless 200 lets a crawler walk forever.
for (const band of [10, 20, 30, 40, 50, 60, 70, 80, 90]) routes.push({ kind: 'deals', band });
// The catalogue decides which stores exist, not the curated list above. A chain we read
// but never listed (cagri, flormar) had a card on /stores/ and on every store menu, and
// no page behind it: /store/cagri/ was a 404 while cagri held 5,476 of the 17,792 offers.
for (const s of ACTIVE_STORES()) {
  // A paused or disabled chain keeps its rows in the catalogue but renders no cards, so
  // its store page would be a live page with nothing on it. Measured 24 Dec: /store/metro/
  // answered 200 with 0 cards after metro was paused, while /store/farmasi/, a chain that
  // was never published, answered 404. An empty page looks like a broken site; a 404 looks
  // like a shop we do not cover, which is the truth.
  const cfg = CHAINS_CFG[s.id] || {};
  if (cfg.paused === true || cfg.enabled === false) continue;
  routes.push({ kind: 'store', store: s.id });
}
// The chains we read and lost keep a page that says so, with both numbers on it.
const BLOCKED = BLOCKED_CHAINS();
for (const b of BLOCKED) routes.push({ kind: 'store', store: b.id, blocked: true });
console.log(`blocked store pages: ${BLOCKED.map((b) => b.id).join(', ') || 'none'}`);
console.log(`store routes: ${routes.filter((r) => r.kind === 'store').length} from ${ACTIVE_STORES().length} stores in the catalogue`);
// Real pages behind the "more" control, so the list is walkable with JavaScript off
// and every offer is reachable by a link from the page before it.
const PER_PAGE = 40;
const pageCountOf = (n) => Math.ceil(n / PER_PAGE);
for (const base of routes.slice()) {
  if (base.kind !== 'home' && base.kind !== 'store') continue;
  const total = base.kind === 'home' ? data.offers.length : data.offers.filter((o) => o.store === base.store).length;
  for (let n = 2; n <= pageCountOf(total); n++) routes.push({ kind: 'page', base: base.kind, store: base.store, n });
}
const catCountsAll = {};
data.offers.forEach((o) => { catCountsAll[o.category] = (catCountsAll[o.category] || 0) + 1; });
routes.push({ kind: 'catHub' });
for (const c of CATEGORIES) if ((catCountsAll[c.slug] || 0) >= 3) routes.push({ kind: 'cat', slug: c.slug });
// A category that holds more than one page of offers gets its own page 2, 3 and so
// on: the aisle is browsable to its end, not only through the client-side list.
for (const c of CATEGORIES) {
  const n = catCountsAll[c.slug] || 0;
  for (let p = 2; p <= Math.ceil(n / PER_PAGE); p++) routes.push({ kind: 'page', base: 'cat', slug: c.slug, n: p });
}

// One page per chain per week, built from the weekly snapshots in data/history.
// The snapshot is the only record of that week's prices, so a week that was never
// stored never gets a page: nothing is reconstructed after the fact.
const HISTORY = (() => {
  const dir = 'data/history';
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^\d{4}-W\d{2}\.json$/.test(f)).map((f) => {
    const j = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
    return { week: j.week || f.replace('.json', ''), rows: j.rows || [] };
  });
})();
// Older snapshots hold [id, store, price, day]; the product is recovered from the
// current offer of the same id. When the product is gone from the current week the
// row cannot be shown and is left out rather than shown without a title.
const OFFER_BY_ID = new Map(data.offers.map((o) => [o.id, o]));
// Every price we have recorded for a product, week by week. A product shows a
// history block only when there are two points to compare: one point is not a trend.
const PRICE_HISTORY = (() => {
  const m = new Map();
  for (const h of HISTORY) {
    for (const r of h.rows) {
      const row = Array.isArray(r) ? { id: r[0], price: r[2] } : r;
      if (!row || !row.id) continue;
      if (!m.has(row.id)) m.set(row.id, []);
      m.get(row.id).push({ week: h.week, price: row.price });
    }
  }
  for (const list of m.values()) list.sort((a, b) => (a.week < b.week ? -1 : 1));
  return m;
})();

const normRow = (r) => {
  if (!Array.isArray(r)) return { ...r };
  const o = OFFER_BY_ID.get(r[0]);
  if (!o) return null;
  return { id: r[0], store: r[1], price: r[2], title: o.title, unit: o.unit || '', image: o.image || '', category: o.category || '', old_price: o.old_price ?? null, discount_pct: o.discount_pct ?? null, valid: o.valid || null };
};
const CATALOG = [];
for (const h of HISTORY) {
  for (const st of STORES) {
    const rows = h.rows.map(normRow).filter((r) => r && r.store === st.id && r.title);
    if (rows.length >= 3) CATALOG.push({ kind: 'catalog', store: st.id, week: h.week, rows });
  }
}
for (const c of CATALOG) routes.push(c);
// ROUTES=1 prints what this build would write, per language, and writes nothing. The
// page budget, the sitemap and the cache's scope table all read this list; a run that
// only wants its shape should not have to render it, and a reviewer asking "how many
// pages of each kind" should get the answer from the build rather than from a grep.
// COMPARE_DUMP=1 writes the cross-shop groups this build would make pages of, one row
// per group with the shops in it, and exits. A store's newsletter re-renders the groups
// its own rows are in, so this is the number that decides how much of the site one
// chain's read has to touch.
if (process.env.COMPARE_DUMP) {
  const rows = [...COMPARE_BY_SLUG.values()].map((g) => ({ slug: g.slug, stores: [...g.stores].sort(), offers: g.offers.length }));
  writeFileSync('compare-groups.json', JSON.stringify(rows));
  console.log(`compare groups: ${rows.length} (${rows.filter((r) => r.stores.length > 1).length} with two shops or more)`);
  process.exit(0);
}
if (process.env.ROUTES) {
  const perLang = {};
  for (const lang of LANGS) {
    perLang[lang] = {};
    for (const route of routes) {
      if (!writesPage(lang, route)) continue;
      perLang[lang][route.kind] = (perLang[lang][route.kind] || 0) + 1;
    }
  }
  const totals = {};
  for (const lang of Object.keys(perLang)) for (const [k, n] of Object.entries(perLang[lang])) totals[k] = (totals[k] || 0) + n;
  console.log(JSON.stringify({ routes: routes.length, perLang, totals }, null, 1));
  process.exit(0);
}

// The whole list a paginated page belongs to. A store page and a category page are
// the same idea: page 2 of the fruit aisle shows the fruit aisle, not page 2 of
// everything. Without this a large category stopped at its first forty offers and
// the rest were reachable only through the client-side list.
const pagePool = (route) => (route.base === 'store' ? data.offers.filter((o) => o.store === route.store)
  : route.base === 'cat' ? data.offers.filter((o) => o.category === route.slug)
  : data.offers);
const offersFor = (route, lang) => {
  if (route.kind === 'catalog') return route.rows;
  if (route.kind === 'calendar') return [];
  // The list page needs every offer on the page: the visitor's items can come from
  // any chain, and the per-chain totals compare all of them.
  if (route.kind === 'list') return data.offers;
  if (route.kind === 'searchIndex') return [];
  // A discount needs a basis: an offer with no old price has no percentage to rank.
  if (route.kind === 'deals') return data.offers.filter((o) => (o.discount_pct || 0) >= route.band && o.old_price);
  if (route.kind === 'search') {
    const q = route.q[lang] || route.q.tr;
    const scored = data.offers
      .map((o) => ({ o, s: LEX.scoreOffer(q, o, o.category) }))
      .filter((x) => x.s > 0)
      // A pictureless offer still answers the question; it just never outranks one
      // with a picture at the same relevance.
      .sort((a, b) => (hasImage(b.o) ? 1 : 0) - (hasImage(a.o) ? 1 : 0) || b.s - a.s)
      .slice(0, 60)
      .map((x) => x.o);
    return scored;
  }
  if (route.kind === 'page') {
    const all = sortOffers(pagePool(route));
    return all.slice((route.n - 1) * PER_PAGE, route.n * PER_PAGE);
  }
  // A brand page lists the offers that carry that brand, so its header count and
  // its grid come from the same set.
  if (route.kind === 'brand') return data.offers.filter((o) => slugOf(o.brand) === route.slug);
  // The home list is the whole catalogue. It used to drop the electronics shelf, and
  // the header then counted 9,124 offers while /data/offers.json and the filter rail
  // counted 9,448: two numbers on one page, and the smaller one was the one a phone
  // saw. A count a visitor reads has to be the number of offers the site publishes.
  if (route.kind === 'home') return data.offers;
  if (route.kind === 'store') return data.offers.filter((o) => o.store === route.store);
  return data.offers.filter((o) => o.category === route.slug);
};

// Cloudflare Pages serves /404.html with a real 404 status for unknown paths.
// Without it every junk URL answered 200 with the homepage, which is a soft 404.
// The API and the pages must agree, so the exact set the pages show is written
// out here and pushed to KV by scripts/publish.sh.
const published = dropExpired(data.offers);
// One total, computed from the offers themselves, and per-chain status derived from
// what each chain actually contributed to this snapshot - never from a flag that
// survived an error, and never a chain that returned nothing.
const countsByStore = {};
for (const o of published) countsByStore[o.store] = (countsByStore[o.store] || 0) + 1;
const sources = (data.sources || []).map((s) => {
  const n = countsByStore[s.store] || 0;
  const failed = n === 0;
  return {
    ...s,
    offers: n,
    status: failed ? (s.status === 'failed' ? 'failed' : 'empty') : 'ok',
    note: failed ? 'no offers in this snapshot; the last good catalogue is the one shown' : s.note,
  };
});
// A chain that is in the catalogue but not in sources (or the other way round) is a
// contradiction the file must not carry.
for (const store of Object.keys(countsByStore)) {
  if (!sources.some((s) => s.store === store)) sources.push({ store, status: 'ok', offers: countsByStore[store] });
}
if (OWNS_SHARED) writeFileSync('data/published.json', JSON.stringify({
  // The build stamp, not the catalogue's: /api/meta.json is written from this file, and
  // it lagged two hours behind the pages it described (02:55 in meta, 05:04 on the page).
  generated_at: BUILT_AT,
  // Recomputed from this build's own stamp. It used to be data.week_label, copied forward
  // by a spread, and it had been frozen at 14-20 Aralık since 18 December while /tr/aktuel/
  // showed it to visitors.
  week_label: isoWeekLabel(new Date(BUILT_AT)),
  sources,
  counts: { total: published.length, ...countsByStore },
  // Per-chain read age against its own cadence: the status endpoint and the alert
  // path read this instead of guessing from a date on a page.
  freshness: FRESH,
  degraded: FRESH.some((f) => f.stale),
  // Only errors that explain a missing chain are carried: a 503 on one URL of a
  // chain that still produced 97 offers is noise, not a contradiction.
  errors: (data.errors || []).filter((e) => {
    if (!e || !e.url) return false;
    const host = String(e.url).replace(/^https?:\/\//, '').split('/')[0];
    const store = Object.keys(countsByStore).sort((a, b) => b.length - a.length).find((st) => host.includes(st));
    return !store || !countsByStore[store];
  }).slice(0, 20),
  offers: published,
}));
if (CLEAN) rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/assets', { recursive: true });
mkdirSync('dist/data', { recursive: true });
// Cloudflare Pages serves the closest 404.html it can find for a path it cannot
// match: /en/whatever/ looks for /en/404.html before it looks at /404.html. One
// Arabic page at the root answered every language's missing URL in Arabic, in the
// wrong direction, with the wrong links, so each language gets its own. The page is
// noindex and carries no canonical: a 404 that claims to be another page is a soft
// 404, and one Arabic page used to answer every language's missing URL.
function notFoundPage(lang) {
  const t = T[lang];
  const home = pathFor({ kind: 'home' }, lang);
  return `<!doctype html>
<html lang="${t.htmlLang}" dir="${t.dir}" data-lang="${lang}" data-build="${ASSET_V}" data-commit="${BUILD_SHA}" data-generated="${BUILT_AT}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(t.notFoundTitle)} — ${esc(BRAND[lang])}</title>
<meta name="robots" content="noindex">
${ICON_LINKS}
<link rel="stylesheet" href="${asset('app.css')}">
</head>
<body data-lang="${lang}">
<header class="site-head"><div class="wrap head-in"><a class="brand" href="${esc(home)}"><span class="dot">₺</span>${esc(BRAND[lang])}</a>
${HEAD_NAV(lang, t)}${NAV_TOGGLE(lang)}</div></header>
<main class="wrap" id="main">
<h1>${esc(t.notFoundTitle)}</h1>
<p class="lead">${esc(t.notFoundLead)}</p>
<form class="search404" action="${esc(pathFor({ kind: 'searchIndex' }, lang))}" method="get" role="search"><input type="search" name="q" placeholder="${esc(t.search)}" aria-label="${esc(t.search)}"><button type="submit">${esc(t.searchWord)}</button></form>
<h2 class="lh2">${esc(t.categories)}</h2>
<ul class="chains404">${CATEGORIES.slice(0, 16).map((c) => `<li><a href="${esc(pathFor({ kind: 'cat', slug: c.slug }, lang))}">${esc(c[lang] || c.tr || c.slug)}</a></li>`).join('')}</ul>
<h2 class="lh2">${esc(t.allStores)}</h2>
<ul class="chains404">${ACTIVE_STORES().map((s) => `<li><a href="${esc(pathFor({ kind: 'store', store: s.id }, lang))}">${esc(s.name)}</a></li>`).join('')}</ul>
<p><a class="btn-primary" style="display:inline-block;padding:12px 18px;border-radius:12px;background:#103D2C;color:#fff;text-decoration:none;font-weight:700" href="${esc(home)}">${esc(t.allOffers)}</a></p>
</main></body></html>`;
}
// A legal page is the approved text, set in the site's own shell: same header, same
// footer, same type. Nothing is composed here. Every sentence comes from
// data/legal.json, and a page that is not in the manifest is not written and not
// linked. It is an indexable page, so it carries what the SEO gate requires: title,
// description, canonical, the three hreflang alternates, and one JSON-LD block.
// ---- the shelf question pages ---------------------------------------------
// One page per shelf question in data/qa-pages.json, built from the same catalogue as
// everything else and rebuilt with every run: "cheapest water", "cheapest eggs" and the
// eight beside them. The question is the search query ("yunus market su fiyatları" is a
// real one in Search Console), and the answer is the cheapest products that answer it,
// with the store, the price, the unit price and the date the prices were read.
//
// The words that decide which product answers a question live in the contract, not here:
// a shelf keyword alone put a chocolate egg at the head of the eggs page. The aisle comes
// from the chat's own shelf table (worker/basket.js), so a page cannot name a product the
// chat would refuse.
const QA_PAGES = (() => {
  try {
    const list = JSON.parse(readFileSync('data/qa-pages.json', 'utf8'));
    return Array.isArray(list) ? list.filter((p) => p && p.slug && p.question) : [];
  } catch (e) {
    console.error('data/qa-pages.json could not be read (' + e.message + '): no question page is built');
    return [];
  }
})();
const QA_T = {
  ar: { cheapest: 'الأرخص', store: 'المتجر', price: 'السعر', unit: 'سعر الوحدة', read: 'آخر قراءة', more: 'أسئلة تانية', all: 'كل العروض', lead: (v) => `${v.n} منتج يجاوب على السؤال ده من كتالوج هذا الأسبوع، أرخصها أولاً${v.date ? `، والأسعار مقروءة في ${v.date}` : ''}.` },
  en: { cheapest: 'Cheapest', store: 'Store', price: 'Price', unit: 'Unit price', read: 'Last read', more: 'More questions', all: 'All offers', lead: (v) => `${v.n} products answer this question in this week's catalogue, cheapest first${v.date ? `, prices read on ${v.date}` : ''}.` },
  tr: { cheapest: 'En ucuz', store: 'Mağaza', price: 'Fiyat', unit: 'Birim fiyat', read: 'Son okuma', more: 'Diğer sorular', all: 'Tüm fırsatlar', lead: (v) => `Bu haftanın kataloğunda bu soruyu ${v.n} ürün yanıtlıyor, en ucuzu başta${v.date ? `, fiyatlar ${v.date} tarihinde okundu` : ''}.` },
  ru: { cheapest: 'Самое дешёвое', store: 'Магазин', price: 'Цена', unit: 'Цена за единицу', read: 'Последнее чтение', more: 'Другие вопросы', all: 'Все предложения', lead: (v) => `В каталоге этой недели на этот вопрос отвечают ${v.n} товаров, самые дешёвые сверху${v.date ? `, цены прочитаны ${v.date}` : ''}.` },
  de: { cheapest: 'Am günstigsten', store: 'Markt', price: 'Preis', unit: 'Grundpreis', read: 'Letzte Lesung', more: 'Weitere Fragen', all: 'Alle Angebote', lead: (v) => `Im Katalog dieser Woche beantworten ${v.n} Produkte diese Frage, das günstigste zuerst${v.date ? `, Preise gelesen am ${v.date}` : ''}.` },
  fr: { cheapest: 'Le moins cher', store: 'Magasin', price: 'Prix', unit: 'Prix au kilo', read: 'Dernière lecture', more: 'Autres questions', all: 'Toutes les offres', lead: (v) => `Dans le catalogue de cette semaine, ${v.n} produits répondent à cette question, le moins cher d'abord${v.date ? `, prix lus le ${v.date}` : ''}.` },
  es: { cheapest: 'Lo más barato', store: 'Tienda', price: 'Precio', unit: 'Precio por unidad', read: 'Última lectura', more: 'Más preguntas', all: 'Todas las ofertas', lead: (v) => `En el catálogo de esta semana ${v.n} productos responden a esta pregunta, el más barato primero${v.date ? `, precios leídos el ${v.date}` : ''}.` },
  fa: { cheapest: 'ارزان‌ترین', store: 'فروشگاه', price: 'قیمت', unit: 'قیمت واحد', read: 'آخرین خوانش', more: 'پرسش‌های دیگر', all: 'همه پیشنهادها', lead: (v) => `در کاتالوگ این هفته ${v.n} محصول به این پرسش پاسخ می‌دهند، ارزان‌ترین اول${v.date ? `، قیمت‌ها در ${v.date} خوانده شد` : ''}.` },
  ur: { cheapest: 'سب سے سستا', store: 'دکان', price: 'قیمت', unit: 'فی وحدت قیمت', read: 'آخری قراءت', more: 'مزید سوالات', all: 'تمام پیشکشیں', lead: (v) => `اس ہفتے کے کیٹلاگ میں ${v.n} مصنوعات اس سوال کا جواب دیتی ہیں، سب سے سستا پہلے${v.date ? `، قیمتیں ${v.date} کو پڑھی گئیں` : ''}۔` },
};
const qaUrl = (lang, slug) => SITE + '/' + (lang === 'ar' ? '' : lang + '/') + 'qa/' + slug + '/';
// The pool is the shelf and nothing else: the same groups the chat answers from, so a
// page cannot count a biscuit as milk. Written after the shelf index is built, because
// the index is what names the pool.
function qaRows(page, group) {
  if (!group || !Array.isArray(group.ids) || !group.ids.length) return null;
  const pool = group.ids.map((id) => OFFER_BY_ID.get(id)).filter(Boolean);
  const answers = (o) => matchesShelf(page, o);
  return { rows: pickCheapest(pool, page, 24, null, answers), matching: shelfCounts(pool, page, null, answers).matching, shelf: pool.length };
}
function pageQa(lang, page, shelfRows) {
  // offerPath2 is declared below the file-writing loop, so a call to it from here would
  // read a const before it exists. The address it returns is the plain one.
  const offerHref = (id) => '/offer/' + id + '/';
  const t = T[lang];
  const T2 = QA_T[lang] || QA_T.en;
  const here = qaUrl(lang, page.slug);
  const { rows, matching } = shelfRows;
  const at = readAtOf(rows[0] && rows[0].store);
  const date = at ? fmtDate(String(at).slice(0, 10), lang) : '';
  const question = page.question[lang] || page.question.en || page.slug;
  const lead = T2.lead({ n: countTR(matching), date });
  const alts = LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${esc(qaUrl(l, page.slug))}">`).join('\n')
    + `\n<link rel="alternate" hreflang="x-default" href="${esc(qaUrl('ar', page.slug))}">`;
  const list = rows.map((o, i) => {
    const per = perUnitOf(o);
    const st = storeMeta(o.store);
    return `<tr><td class="num">${countTR(i + 1)}</td><td><a href="${esc(offerHref(o.id))}">${esc(o.title)}</a></td><td><a href="${esc(pathFor({ kind: 'store', store: o.store }, lang))}">${esc(st.name)}</a></td><td class="num">${esc(money(o.price, lang))}</td><td class="num">${per ? esc(unitLine(per, lang)) : '-'}</td></tr>`;
  }).join('');
  const others = QA_PAGES.filter((q) => q.slug !== page.slug)
    .map((q) => `<li><a href="${esc(qaUrl(lang, q.slug))}">${esc(q.question[lang] || q.question.en || q.slug)}</a></li>`).join('');
  const body = `<p>${esc(lead)}</p>
<table class="qatable"><thead><tr><th>#</th><th>${esc(t.allOffers)}</th><th>${esc(T2.store)}</th><th>${esc(T2.price)}</th><th>${esc(T2.unit)}</th></tr></thead><tbody>${list}</tbody></table>
<section><h2>${esc(T2.more)}</h2><ul class="seolist">${others}</ul></section>`;
  return `<!doctype html>
<html lang="${t.htmlLang}" dir="${t.dir}" data-lang="${lang}" data-build="${ASSET_V}" data-commit="${BUILD_SHA}" data-generated="${BUILT_AT}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(question)} — ${esc(BRAND[lang])}</title>
<meta name="description" content="${esc(lead)}">
<meta name="robots" content="index,follow">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(question)} — ${esc(BRAND[lang])}">
<meta property="og:description" content="${esc(lead)}">
<meta property="og:url" content="${esc(here)}">
<meta property="og:site_name" content="${esc(BRAND[lang])}">
<meta property="og:image" content="${SITE}/assets/og.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${esc(here)}">
${alts}
${ICON_LINKS}
<link rel="stylesheet" href="${asset('app.css')}">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'ItemList', name: question, url: here, inLanguage: lang, numberOfItems: rows.length, itemListElement: rows.slice(0, 20).map((o, i) => ({ '@type': 'ListItem', position: i + 1, name: o.title, url: SITE + offerHref(o.id) })) })}</script>
</head>
<body data-lang="${lang}">
<header class="site-head"><div class="wrap head-in"><a class="brand" href="${esc(pathFor({ kind: 'home' }, lang))}"><span class="dot">₺</span>${esc(BRAND[lang])}</a>
${HEAD_NAV(lang, t)}${NAV_TOGGLE(lang)}</div></header>
<main class="wrap legal" id="main">
<h1>${esc(question)}</h1>
${body}
<p class="backlink"><a href="${esc(pathFor({ kind: 'home' }, lang))}">${esc(T2.all)}</a></p>
</main>
<footer class="site-foot"><div class="wrap foot-in">
  <div><h2>${esc(t.sources)}</h2><ul>${ACTIVE_STORES().map((st) => `<li><a href="${esc(st.url)}" target="_blank" rel="noopener nofollow">${esc(st.name)}</a></li>`).join('')}</ul></div>
  <div><h2>${esc(t.updated)}</h2><p>${esc(updatedLabel(lang))} · ${esc(t.lastChecked)}</p><p class="small">${esc(t.disclaimer)}</p></div>
  ${legalLinks(lang)}
</div></footer>
</body></html>`;
}

function pageLegal(lang, page) {
  const t = T[lang];
  const route = { kind: 'legal', slug: page.slug };
  const here = url(route, lang);
  const pick = (v) => (v && (v[lang] || v.en)) || '';
  const title = pick(page.title);
  const desc = pick(page.description);
  const alts = LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${esc(url(route, l))}">`).join('\n');
  // The manifest is already per language: a section's heading and its paragraphs are
  // the approved words for this language, not a map to pick from.
  // Two counts such a page may name, filled from this build's own catalogue so a page can
  // never print a number the site does not have: {stores} and {offers}.
  const fill = (v) => String(v)
    .replace(/\{stores\}/g, countTR(ACTIVE_STORES().length))
    .replace(/\{offers\}/g, countTR(data.offers.length));
  const block = (b) => {
    if (!b) return '';
    if (b.type === 'ul') {
      return `<ul>${(b.items || []).map((it) => `<li>${esc(fill(it))}</li>`).join('')}</ul>`;
    }
    return `<p>${esc(fill(b.text))}</p>`;
  };
  const sections = (page.sections_by_lang && page.sections_by_lang[lang]) || [];
  const body = sections.map((sec) => `<section>
${sec.heading ? `<h2>${esc(sec.heading)}</h2>` : ''}
${(sec.body || []).map(block).join('\n')}
</section>`).join('\n');
  // The approved text carries its own date line ("last updated: 17 December 2026")
  // and its own sentence saying the date is written above the text, so the line is
  // set at the top of the page, in the words the file gives, not reformatted.
  const updated = (page.updated_line && page.updated_line[lang])
    ? `<p class="legal-updated">${esc(page.updated_line[lang])}</p>`
    : '';
  return `<!doctype html>
<html lang="${t.htmlLang}" dir="${t.dir}" data-lang="${lang}" data-build="${ASSET_V}" data-commit="${BUILD_SHA}" data-generated="${BUILT_AT}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} — ${esc(BRAND[lang])}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="index,follow">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)} — ${esc(BRAND[lang])}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(here)}">
<meta property="og:site_name" content="${esc(BRAND[lang])}">
<meta property="og:locale" content="${lang === 'ar' ? 'ar_TR' : lang === 'tr' ? 'tr_TR' : lang === 'ru' ? 'ru_RU' : lang === 'es' ? 'es_ES' : lang === 'ur' ? 'ur_PK' : lang === 'fa' ? 'fa_IR' : 'en_GB'}">
<meta property="og:image" content="${SITE}/assets/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)} — ${esc(BRAND[lang])}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${SITE}/assets/og.png">
<link rel="canonical" href="${esc(here)}">
${alts}
${ICON_LINKS}
<link rel="preload" as="font" type="font/woff2" href="/assets/fonts/manrope-latin.woff2" crossorigin>
<link rel="stylesheet" href="${asset('app.css')}">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebPage', name: title, description: desc, url: here, inLanguage: lang, isPartOf: { '@type': 'WebSite', name: BRAND[lang], url: SITE } })}</script>
</head>
<body data-lang="${lang}">
<header class="site-head"><div class="wrap head-in"><a class="brand" href="${esc(pathFor({ kind: 'home' }, lang))}"><span class="dot">₺</span>${esc(BRAND[lang])}</a>
${HEAD_NAV(lang, t)}${NAV_TOGGLE(lang)}</div></header>
<main class="wrap legal" id="main">
<h1>${esc(title)}</h1>
${updated}
${body}
<p class="backlink"><a href="${esc(pathFor({ kind: 'home' }, lang))}"><svg class="icon-back" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg> ${esc(lang === 'ar' ? 'العودة إلى العروض' : lang === 'tr' ? 'Fırsatlara dön' : lang === 'de' ? 'Zurück zu den Angeboten' : lang === 'fr' ? 'Retour aux offres' : lang === 'es' ? 'Volver a las ofertas' : lang === 'ur' ? 'آفرز پر واپس' : lang === 'fa' ? 'بازگشت به پیشنهادها' : 'Back to the deals')}</a></p>
</main>
<footer class="site-foot"><div class="wrap foot-in">
  <div><h2>${esc(t.sources)}</h2><ul>${ACTIVE_STORES().map((st) => `<li><a href="${esc(st.url)}" target="_blank" rel="noopener nofollow">${esc(st.name)}</a></li>`).join('')}</ul></div>
  <div><h2>${esc(t.updated)}</h2><p>${esc(updatedLabel(lang))} · ${esc(t.lastChecked)}</p><p class="small">${esc(t.disclaimer)}</p></div>
  ${legalLinks(lang)}
</div></footer>
</body></html>`;
}


// ---- the category index -----------------------------------------------------
// /category/ answered 404 in every language on 26 Dec. The site had 84 category pages and
// no page that listed them, so a visitor reached a category only through a filter chip and
// a crawler reached it only through the same chips. One page per language, nine files.
const CAT_HUB_T = {
  ar: ['التصنيفات', 'كل تصنيفات العروض في الموقع، بعدد العروض الحيّة في كل واحد منها.'],
  en: ['Categories', 'Every offer category on the site, with the number of live offers in each.'],
  tr: ['Kategoriler', 'Sitedeki tüm fırsat kategorileri ve her birindeki canlı fırsat sayısı.'],
  ru: ['Категории', 'Все категории предложений на сайте с числом живых предложений в каждой.'],
  de: ['Kategorien', 'Alle Angebotskategorien der Seite mit der Zahl der aktuell gültigen Angebote.'],
  fr: ['Catégories', 'Toutes les catégories d’offres du site, avec le nombre d’offres en cours.'],
  es: ['Categorías', 'Todas las categorías de ofertas del sitio, con el número de ofertas vigentes.'],
  fa: ['دسته‌بندی‌ها', 'همه دسته‌های پیشنهاد در سایت، با شمار پیشنهادهای فعال در هر کدام.'],
  ur: ['زمرے', 'سائٹ کی تمام آفر کیٹیگریاں، ہر ایک میں فعال آفرز کی تعداد کے ساتھ۔'],
};
function pageCatHub(lang) {
  const t = T[lang];
  if (!t) return null;   // an unknown language has no page to write; the caller skips it
  const route = { kind: 'catHub' };
  const here = url(route, lang);
  const [title, desc] = CAT_HUB_T[lang] || CAT_HUB_T.en;
  const alts = LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${esc(url(route, l))}">`).join('\n')
    + `\n<link rel="alternate" hreflang="x-default" href="${esc(url(route, 'ar'))}">`;
  const cats = CATEGORIES.filter((c) => (catCountsAll[c.slug] || 0) > 0)
    .sort((a, b) => (catCountsAll[b.slug] || 0) - (catCountsAll[a.slug] || 0));
  const body = `<ul class="catlist">${cats.map((c) => `<li><a href="${esc(pathFor({ kind: 'cat', slug: c.slug }, lang))}">${esc(c[lang] || c.en || c.slug)}</a> <span class="num">${countTR(catCountsAll[c.slug])}</span></li>`).join('')}</ul>`;
  return `<!doctype html>
<html lang="${t.htmlLang}" dir="${t.dir}" data-lang="${lang}" data-build="${ASSET_V}" data-commit="${BUILD_SHA}" data-generated="${BUILT_AT}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} — ${esc(BRAND[lang])}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="index,follow">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)} — ${esc(BRAND[lang])}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(here)}">
<meta property="og:site_name" content="${esc(BRAND[lang])}">
<meta property="og:image" content="${SITE}/assets/og.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${esc(here)}">
${alts}
${ICON_LINKS}
<link rel="preload" as="font" type="font/woff2" href="/assets/fonts/manrope-latin.woff2" crossorigin>
<link rel="stylesheet" href="${asset('app.css')}">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'CollectionPage', name: title, description: desc, url: here, inLanguage: lang, isPartOf: { '@type': 'WebSite', name: BRAND[lang], url: SITE } })}</script>
</head>
<body data-lang="${lang}">
<header class="site-head"><div class="wrap head-in"><a class="brand" href="${esc(pathFor({ kind: 'home' }, lang))}"><span class="dot">₺</span>${esc(BRAND[lang])}</a>
${HEAD_NAV(lang, t)}${NAV_TOGGLE(lang)}</div></header>
<main class="wrap legal" id="main">
<h1>${esc(title)}</h1>
<p>${esc(desc)}</p>
${body}
</main>
<footer class="site-foot"><div class="wrap foot-in">
  <div><h2>${esc(t.sources)}</h2><ul>${ACTIVE_STORES().map((st) => `<li><a href="${esc(st.url)}" target="_blank" rel="noopener nofollow">${esc(st.name)}</a></li>`).join('')}</ul></div>
  <div><h2>${esc(t.updated)}</h2><p>${esc(updatedLabel(lang))} · ${esc(t.lastChecked)}</p><p class="small">${esc(t.disclaimer)}</p></div>
  ${legalLinks(lang)}
</div></footer>
</body></html>`;
}

// Every per-language table is complete before a page reads it. These assignments used to
// sit further down the file, after the loops that generate the pages, so a language added
// to LANGS was built while its table was still undefined and the run died in chainsHTML.
// WD.de and WD.fr were missing outright; the two weekday tables are the ones the calendar
// page reads.
PD_T.fa = {
 "up": "گران شد",
 "down": "ارزان شد",
 "same": "قیمت تغییری نکرد",
 "low": "کمترین قیمتی که دیده‌ایم",
 "since": "از {d}",
 "history": "تاریخچه قیمت",
 "none": "اولین باری است که این محصول را ثبت می‌کنیم."
};
PD_T.de = {
  up: 'gestiegen',
  down: 'gesunken',
  same: 'Preis unverändert',
  low: 'niedrigster bisher erfasster Preis',
  since: 'seit {d}',
  history: 'Preisverlauf',
  none: 'Erstes Mal, dass wir dieses Produkt erfassen.',
};
STALE_T.fa = {
 "bar": "این فروشگاه آخرین بار در {d} خوانده شد. کاتالوگ بعدی هنوز خوانده نشده، پس قیمت را در فروشگاه بررسی کنید.",
 "never": "این فروشگاه هرگز با موفقیت خوانده نشده است. قیمت را در فروشگاه بررسی کنید.",
 "mark": "خواندن کهنه"
};
STALE_T.de = {
  bar: 'Dieser Markt wurde zuletzt am {d} gelesen. Der nächste Katalog wurde noch nicht gelesen. Prüfen Sie den Preis im Markt.',
  never: 'Der Katalog dieses Markts wurde noch nie erfolgreich gelesen. Prüfen Sie den Preis im Markt.',
  mark: 'veralteter Stand',
};
CHAIN_T.fa = {
 "h": "همه فروشگاه‌ها",
 "note": "همه زنجیره‌های ترکیه یک‌جا. کارت‌هایی که «صفحه‌های پیشنهاد ما» را دارند صفحه‌های پیشنهادی را باز می‌کنند که اینجا منتشر می‌کنیم. بقیه به‌زودی می‌آیند.",
 "coming": "به‌زودی",
 "open": "کاتالوگ فروشگاه",
 "ours": "صفحه‌های پیشنهاد ما",
 "offer": "پیشنهاد",
 "all": "همه فروشگاه‌ها"
};
CHAIN_T.de = {
  h: 'Alle Märkte',
  note: 'Alle türkischen Ketten an einem Ort. Karten mit der Kennzeichnung „Unsere Angebotsseiten“ öffnen die Angebotsseiten, die wir hier veröffentlichen. Die übrigen folgen in Kürze.',
  coming: 'Demnächst',
  open: 'Katalog des Markts',
  ours: 'Unsere Angebotsseiten',
  offer: 'Angebote',
  all: 'Alle Märkte',
};
CHAT_T.fa = {
 "h": "بودجه‌ات را بگو، از پیشنهادهای این هفته برایت سبد می‌بندم",
 "lead": "بودجه و بازه را بگذار و سبدی از پیشنهادهای واقعی همین سایت می‌گیری. بعد بگو «ارزان‌تر»، «بدون نوشیدنی» یا «فقط Şok» و همان سبد با تو عوض می‌شود.",
 "budget": "بودجه (₺)",
 "period": "بازه",
 "day": "روز",
 "week": "هفته",
 "month": "ماه",
 "placeholder": "مثلاً ۵۰۰ لیر برای یک هفته، بدون گوشت",
 "send": "سبد را بساز",
 "thinking": "در حال ساختن…",
 "total": "جمع",
 "budgetWord": "بودجه",
 "left": "باقی‌مانده",
 "items": "قلم",
 "leftOut": "جا نشد",
 "empty": "هیچ چیزی در آن بودجه جا نمی‌شود.",
 "needBudget": "اول بودجه را وارد کنید.",
 "retry": "دوباره امتحان کن",
 "suggestions": ['یک هفته با ۵۰۰ لیر', 'ارزان‌ترین سبد یک‌روزه با ۲۰۰ لیر', 'یک ماه با ۲۰۰۰ لیر، بدون لبنیات'],
 "err": "مشکلی پیش آمد، دوباره امتحان کنید.",
 "cheaperAt": "ارزان‌تر در",
 "alsoAt": "همچنین در",
 "alternatives": "جایگزین‌های ارزان‌تر",
 "fits": "در بودجه جا می‌شود",
 "stillOver": "هنوز بالای بودجه",
 "restored": "این آخرین سبد توست، از همین ادامه بده.",
 "askPh": "از روبی بپرس…",
 "askSend": "بپرس",
 "askThink": "در حال فکر کردن…",
 "askErr": "همین حالا نتوانستم جواب بدهم، دوباره امتحان کنید.",
 "askHint": "مثلاً ارزان‌ترین جایگزین قهوه چیست؟",
 "answer": "روبی"
};
CHAT_T.de = {
  h: 'Sagen Sie mir Ihr Budget, und ich baue einen Korb aus den Angeboten dieser Woche',
  lead: 'Legen Sie ein Budget und einen Zeitraum fest, und Sie bekommen einen Korb aus echten Angeboten dieser Seite. Sagen Sie dann „günstiger“, „ohne Getränke“ oder „nur Şok“, und derselbe Korb passt sich Ihnen an.',
  budget: 'Budget (₺)',
  period: 'Zeitraum',
  day: 'Tag',
  week: 'Woche',
  month: 'Monat',
  placeholder: 'z. B. 500 Lira für eine Woche, ohne Fleisch',
  send: 'Korb bauen',
  thinking: 'Baue…',
  total: 'Summe',
  budgetWord: 'Budget',
  left: 'Übrig',
  items: 'Produkte',
  leftOut: 'Passt nicht',
  empty: 'Für dieses Budget passt nichts.',
  needBudget: 'Geben Sie zuerst ein Budget ein.',
  retry: 'Erneut versuchen',
  suggestions: [
    'Eine Woche für 500 Lira',
    'Günstigster Tageskorb für 200 Lira',
    'Ein Monat für 2000 Lira, ohne Milchprodukte',
  ],
  err: 'Etwas ist schiefgelaufen, versuchen Sie es erneut.',
  cheaperAt: 'Günstiger bei',
  alsoAt: 'Auch bei',
  alternatives: 'Günstigere Alternativen',
  fits: 'passt ins Budget',
  stillOver: 'noch über dem Budget',
  restored: 'Das ist Ihr letzter Korb, machen Sie damit weiter.',
  askPh: 'Rubi fragen…',
  askSend: 'Senden',
  askThink: 'Denke nach…',
  askErr: 'Ich konnte gerade nicht antworten, versuchen Sie es erneut.',
  askHint: 'z. B. was ist die günstigste Kaffee-Alternative?',
  answer: 'Rubi',
};
CT.fa = {
 "h": "کوکی‌ها و حافظه مرورگر",
 "p": "فهرست خرید شما و آخرین فیلتری که استفاده کردید را نگه می‌داریم، به‌همراه یک نسخه آفلاین از صفحه‌ها (چند مگابایت) تا سایت بدون اینترنت باز شود. نه تبلیغی و نه ردیابی، و سایت چه بپذیرید چه رد کنید کار می‌کند.",
 "yes": "می‌پذیرم",
 "no": "رد می‌کنم",
 "more": "دقیقاً چه چیزی نگه می‌داریم",
 "settings": "تنظیمات کوکی"
};
CT.de = {
  h: 'Cookies und Speicher',
  p: 'Wir speichern auf Ihrem Gerät Ihre Einkaufsliste und den zuletzt verwendeten Filter sowie eine Offline-Kopie der Seiten (einige Megabyte), damit sich die Seite auch ohne Verbindung öffnet. Keine Werbung und kein Tracking, und die Seite funktioniert, ob Sie zustimmen oder ablehnen.',
  yes: 'Zustimmen',
  no: 'Ablehnen',
  more: 'Was wir im Einzelnen speichern',
  settings: 'Cookie-Einstellungen',
};
DROPS_T.fa = {
 "name": "قیمت‌های کاهش‌یافته",
 "lead": "محصولاتی که قیمتشان از آخرین خواندن ما پایین آمده. عدد از خواندن‌های خودمان می‌آید، نه برآورد.",
 "empty": "از آخرین خواندن، قیمت هیچ محصولی پایین نیامده.",
 "note": "نمایش {n} محصولی که ارزان شده‌اند، بیشترین کاهش اول.",
 "read": "آخرین خواندن قیمت‌ها: {d}"
};
DROPS_T.de = {
  name: 'Preissenkungen',
  lead: 'Produkte, deren Preis seit unserer letzten Lesung gefallen ist. Die Zahl stammt aus unseren eigenen Lesungen, nicht aus einer Schätzung.',
  empty: 'Seit der letzten Lesung ist kein Produkt günstiger geworden.',
  note: 'Angezeigt werden {n} Produkte, deren Preis gefallen ist, der stärkste Rückgang zuerst.',
  read: 'Preise zuletzt gelesen: {d}',
};
COMPARE_T.fa = {
 "title": "مقایسه فروشگاه‌ها",
 "store": "فروشگاه",
 "price": "قیمت",
 "unit": "قیمت واحد",
 "disc": "تخفیف",
 "read": "آخرین خواندن",
 "cheapest": "ارزان‌ترین",
 "save": "ارزان‌تر از {s} به اندازه {d}",
 "add": "افزودن به سبد",
 "none": "الان هیچ محصولی در بیش از یک فروشگاه فروخته نمی‌شود."
};
COMPARE_T.de = {
  title: 'Märkte vergleichen',
  store: 'Markt',
  price: 'Preis',
  unit: 'Stückpreis',
  disc: 'Rabatt',
  read: 'Zuletzt gelesen',
  cheapest: 'Am günstigsten',
  save: 'Günstiger als {s} um {d}',
  add: 'In den Korb',
  none: 'Derzeit wird kein Produkt in mehr als einem Markt verkauft.',
};
STALE_T.ur = {
 "bar": "یہ اسٹور آخری بار {d} کو پڑھا گیا۔ اگلا کیٹلاگ ابھی نہیں پڑھا گیا، اس لیے قیمت اسٹور میں دیکھ لیں۔",
 "never": "اس اسٹور کا کیٹلاگ کبھی کامیابی سے نہیں پڑھا گیا۔ قیمت اسٹور میں دیکھ لیں۔",
 "mark": "پرانی قرأت"
};
CHAIN_T.ur = {
 "h": "تمام اسٹورز",
 "note": "ترکیہ کی تمام زنجیریں ایک جگہ۔ جن کارڈز پر «ہمارے آفر صفحات» لکھا ہے وہ یہاں شائع ہونے والے آفر صفحات کھولتے ہیں۔ باقی جلد آ رہے ہیں۔",
 "coming": "جلد آ رہا ہے",
 "open": "اسٹور کا کیٹلاگ",
 "ours": "ہمارے آفر صفحات",
 "offer": "آفرز",
 "all": "تمام اسٹورز"
};
CHAT_T.ur = {
 "h": "اپنا بجٹ بتائیں، میں اس ہفتے کی آفرز سے ٹوکری بنا دوں گا",
 "lead": "بجٹ اور مدت مقرر کریں اور آپ کو اسی سائٹ کی حقیقی آفرز سے ٹوکری ملے گی۔ پھر «سستا»، «مشروبات نہیں» یا «صرف Şok» لکھیں اور وہی ٹوکری آپ کے ساتھ بدل جائے گی۔",
 "budget": "بجٹ (₺)",
 "period": "مدت",
 "day": "دن",
 "week": "ہفتہ",
 "month": "مہینہ",
 "placeholder": "مثلاً ایک ہفتے کے لیے 500 لیرا، گوشت کے بغیر",
 "send": "ٹوکری بنائیں",
 "thinking": "بن رہی ہے…",
 "total": "مجموعہ",
 "budgetWord": "بجٹ",
 "left": "باقی",
 "items": "اشیاء",
 "leftOut": "جگہ نہیں بنی",
 "empty": "اس بجٹ میں کچھ نہیں آتا۔",
 "needBudget": "پہلے بجٹ لکھیں۔",
 "retry": "دوبارہ کوشش کریں",
 "suggestions": ['500 لیرا میں ایک ہفتہ', '200 لیرا میں ایک دن کی سب سے سستی ٹوکری', '2000 لیرا میں ایک مہینہ، ڈیری کے بغیر'],
 "err": "کچھ غلط ہو گیا، دوبارہ کوشش کریں۔",
 "cheaperAt": "سستا یہاں",
 "alsoAt": "یہاں بھی",
 "alternatives": "سستے متبادل",
 "fits": "بجٹ میں آتا ہے",
 "stillOver": "اب بھی بجٹ سے زیادہ",
 "restored": "یہ آپ کی آخری ٹوکری ہے، اسی سے آگے بڑھیں۔",
 "askPh": "روبی سے پوچھیں…",
 "askSend": "پوچھیں",
 "askThink": "سوچ رہا ہوں…",
 "askErr": "ابھی جواب نہیں دے سکا، دوبارہ کوشش کریں۔",
 "askHint": "مثلاً کافی کا سب سے سستا متبادل کیا ہے؟",
 "answer": "روبی"
};
CT.ur = {
 "h": "کوکیز اور اسٹوریج",
 "p": "ہم آپ کی خریداری کی فہرست اور آخری استعمال شدہ فلٹر رکھتے ہیں، ساتھ صفحات کی ایک آف لائن کاپی (چند میگا بائٹ) تاکہ سائٹ بغیر انٹرنیٹ کھلے۔ نہ اشتہار اور نہ ٹریکنگ، اور سائٹ قبول کریں یا مسترد، دونوں صورتوں میں چلتی ہے۔",
 "yes": "قبول کریں",
 "no": "مسترد کریں",
 "more": "ہم کیا رکھتے ہیں، تفصیل سے",
 "settings": "کوکی کی ترتیبات"
};
DROPS_T.ur = {
 "name": "قیمتیں گرنے والے",
 "lead": "وہ پروڈکٹس جن کی قیمت آخری بار پڑھنے کے بعد گری۔ یہ عدد ہماری اپنی قرأت سے ہے، اندازے سے نہیں۔",
 "empty": "آخری قرأت کے بعد کسی پروڈکٹ کی قیمت نہیں گری۔",
 "note": "{n} ایسے پروڈکٹس دکھائے جا رہے ہیں جن کی قیمت گری، سب سے بڑی کمی پہلے۔",
 "read": "قیمتیں آخری بار پڑھی گئیں: {d}"
};
COMPARE_T.ur = {
 "title": "اسٹورز کا موازنہ",
 "store": "اسٹور",
 "price": "قیمت",
 "unit": "فی اکائی قیمت",
 "disc": "رعایت",
 "read": "آخری قرأت",
 "cheapest": "سب سے سستا",
 "save": "{s} سے {d} سستا",
 "add": "ٹوکری میں شامل کریں",
 "none": "ابھی کوئی پروڈکٹ ایک سے زیادہ اسٹور پر نہیں بکتا۔"
};
MONTHS.ur = ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'];
WD.ur = ['اتوار', 'پیر', 'منگل', 'بدھ', 'جمعرات', 'جمعہ', 'ہفتہ'];
PD_T.es = {
 "up": "subió",
 "down": "bajó",
 "same": "Precio sin cambios",
 "low": "el más bajo que hemos visto",
 "since": "desde el {d}",
 "history": "Historial de precio",
 "none": "Primera vez que registramos este producto."
};
STALE_T.es = {
 "bar": "Esta tienda se leyó por última vez el {d}. El catálogo siguiente aún no se ha leído, así que compruebe el precio en la tienda.",
 "never": "El catálogo de esta tienda nunca se ha leído correctamente. Compruebe el precio en la tienda.",
 "mark": "lectura antigua"
};
CHAIN_T.es = {
 "h": "Todas las tiendas",
 "note": "Todas las cadenas de Turquía en un solo lugar. Las tarjetas marcadas «Nuestras páginas de ofertas» abren las páginas de ofertas que publicamos aquí. El resto llega pronto.",
 "coming": "Próximamente",
 "open": "Catálogo de la tienda",
 "ours": "Nuestras páginas de ofertas",
 "offer": "ofertas",
 "all": "Todas las tiendas"
};
CHAT_T.es = {
 "h": "Dime tu presupuesto y te armo una cesta con las ofertas de esta semana",
 "lead": "Pon un presupuesto y un periodo y recibes una cesta con ofertas reales de este sitio. Luego di «más barato», «sin bebidas» o «solo Şok» y la misma cesta cambia contigo.",
 "budget": "Presupuesto (₺)",
 "period": "Periodo",
 "day": "Día",
 "week": "Semana",
 "month": "Mes",
 "placeholder": "p. ej. 500 liras para una semana, sin carne",
 "send": "Armar la cesta",
 "thinking": "Armando…",
 "total": "Total",
 "budgetWord": "Presupuesto",
 "left": "Queda",
 "items": "artículos",
 "leftOut": "No cupo",
 "empty": "Nada cabe en ese presupuesto.",
 "needBudget": "Escriba primero un presupuesto.",
 "retry": "Intentar otra vez",
 "suggestions": ['Una semana por 500 liras', 'La cesta de un día más barata por 200 liras', 'Un mes por 2000 liras, sin lácteos'],
 "err": "Algo salió mal, inténtelo otra vez.",
 "cheaperAt": "Más barato en",
 "alsoAt": "También en",
 "alternatives": "Alternativas más baratas",
 "fits": "cabe en el presupuesto",
 "stillOver": "sigue por encima del presupuesto",
 "restored": "Esta es tu última cesta, sigue desde aquí.",
 "askPh": "Pregunta a Rubi…",
 "askSend": "Preguntar",
 "askThink": "Pensando…",
 "askErr": "Ahora mismo no he podido responder, inténtelo otra vez.",
 "askHint": "p. ej. ¿cuál es la alternativa más barata al café?",
 "answer": "Rubi"
};
CT.es = {
 "h": "Cookies y almacenamiento",
 "p": "Guardamos su lista de la compra y el último filtro que usó, además de una copia sin conexión de las páginas (unos pocos megabytes) para que el sitio abra sin internet. Sin anuncios y sin rastreo, y el sitio funciona tanto si acepta como si rechaza.",
 "yes": "Aceptar",
 "no": "Rechazar",
 "more": "Qué guardamos, en detalle",
 "settings": "Ajustes de cookies"
};
DROPS_T.es = {
 "name": "Precios que bajan",
 "lead": "Productos cuyo precio ha bajado desde la última vez que los leímos. El dato sale de nuestras propias lecturas, no de una estimación.",
 "empty": "Ningún producto ha bajado desde la última lectura.",
 "note": "Mostrando {n} productos que bajaron, la mayor bajada primero.",
 "read": "Precios leídos por última vez: {d}"
};
COMPARE_T.es = {
 "title": "Comparar las tiendas",
 "store": "Tienda",
 "price": "Precio",
 "unit": "Precio por unidad",
 "disc": "Descuento",
 "read": "Última lectura",
 "cheapest": "Más barato",
 "save": "Más barato que en {s} por {d}",
 "add": "Añadir a la cesta",
 "none": "Ahora mismo ningún producto se vende en más de una tienda."
};
MONTHS.es = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
WD.es = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
MONTHS.fa = ['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن', 'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر'];
WD.fa = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];

PD_T.fr = {
  up: 'en hausse',
  down: 'en baisse',
  same: 'Prix inchangé',
  low: 'le plus bas que nous ayons relevé',
  since: 'depuis le {d}',
  history: 'Historique du prix',
  none: 'Première fois que nous enregistrons ce produit.',
};
STALE_T.fr = {
  bar: 'Ce magasin a été lu pour la dernière fois le {d}. Le catalogue suivant n’a pas encore été lu. Vérifiez le prix en magasin.',
  never: 'Le catalogue de ce magasin n’a jamais pu être lu. Vérifiez le prix en magasin.',
  mark: 'relevé ancien',
};
CHAIN_T.fr = {
  h: 'Tous les magasins',
  note: 'Toutes les enseignes turques au même endroit. Les cartes marquées « Nos pages d’offres » ouvrent les pages d’offres que nous publions ici. Les autres arrivent bientôt.',
  coming: 'Bientôt',
  open: 'Catalogue du magasin',
  ours: 'Nos pages d’offres',
  offer: 'offres',
  all: 'Tous les magasins',
};
CHAT_T.fr = {
  h: 'Dites-moi votre budget, et je compose un panier avec les offres de cette semaine',
  lead: 'Indiquez un budget et une durée, et vous obtenez un panier d’offres réelles de ce site. Dites ensuite « moins cher », « sans boissons » ou « seulement Şok », et le même panier s’adapte.',
  budget: 'Budget (₺)',
  period: 'Durée',
  day: 'Jour',
  week: 'Semaine',
  month: 'Mois',
  placeholder: 'ex. 500 lires pour une semaine, sans viande',
  send: 'Composer le panier',
  thinking: 'Je compose…',
  total: 'Total',
  budgetWord: 'Budget',
  left: 'Restant',
  items: 'articles',
  leftOut: 'Pas retenus',
  empty: 'Rien ne tient dans ce budget.',
  needBudget: 'Indiquez d’abord un budget.',
  retry: 'Réessayer',
  suggestions: [
    'Une semaine pour 500 lires',
    'Panier du jour le moins cher pour 200 lires',
    'Un mois pour 2000 lires, sans produits laitiers',
  ],
  err: 'Une erreur est survenue, réessayez.',
  cheaperAt: 'Moins cher chez',
  alsoAt: 'Aussi chez',
  alternatives: 'Alternatives moins chères',
  fits: 'tient dans le budget',
  stillOver: 'toujours au-dessus du budget',
  restored: 'C’est votre dernier panier, reprenez-le.',
  askPh: 'Demander à Rubi…',
  askSend: 'Demander',
  askThink: 'Je réfléchis…',
  askErr: 'Je n’ai pas pu répondre à l’instant, réessayez.',
  askHint: 'ex. quelle est l’alternative la moins chère au café ?',
  answer: 'Rubi',
};
CT.fr = {
  h: 'Cookies et stockage',
  p: 'Nous stockons sur votre appareil votre liste de courses et le dernier filtre utilisé, ainsi qu’une copie hors ligne des pages (quelques mégaoctets) pour que le site s’ouvre sans connexion. Aucune publicité et aucun suivi, et le site fonctionne que vous acceptiez ou refusiez.',
  yes: 'Accepter',
  no: 'Refuser',
  more: 'Ce que nous stockons en détail',
  settings: 'Paramètres des cookies',
};
DROPS_T.fr = {
  name: 'Prix en baisse',
  lead: 'Des produits dont le prix a baissé depuis notre dernière lecture. Le chiffre vient de nos propres relevés, pas d’une estimation.',
  empty: 'Aucun produit n’a baissé depuis la dernière lecture.',
  note: 'Affichage de {n} produits en baisse, la plus forte baisse en premier.',
  read: 'Prix lus pour la dernière fois : {d}',
};
COMPARE_T.fr = {
  title: 'Comparer les magasins',
  store: 'Magasin',
  price: 'Prix',
  unit: 'Prix à l’unité',
  disc: 'Remise',
  read: 'Dernière lecture',
  cheapest: 'Le moins cher',
  save: 'Moins cher que chez {s} de {d}',
  add: 'Ajouter au panier',
  none: 'Aucun produit n’est vendu par plus d’un magasin en ce moment.',
};
PD_T.ur = {
 "up": "مہنگا ہوا",
 "down": "سستا ہوا",
 "same": "قیمت میں تبدیلی نہیں",
 "low": "اب تک کی سب سے کم قیمت",
 "since": "{d} سے",
 "history": "قیمت کی تاریخ",
 "none": "یہ پہلا موقع ہے کہ ہم یہ پروڈکٹ ریکارڈ کر رہے ہیں۔"
};

const CTA = { ar: 'اذهب إلى صفحة المنتج عند المتجر', en: "Open the product page at the store", tr: 'Ürün sayfasını mağazada aç' }
CTA.ru = "Открыть страницу товара в магазине";
;
const CTA_NOTE = {
  ar: 'يفتح موقع المتجر الرسمي في نافذة جديدة. السعر النهائي عند الكاشير.',
  en: "Opens the store's own site in a new tab. The price at the till is final.",
  tr: 'Mağazanın kendi sitesini yeni sekmede açar. Kasada geçerli fiyat esastır.',
}
CTA_NOTE.ru = "Открывает сайт магазина в новой вкладке. Окончательная цена — на кассе.";
;
const LBL = {
  ar: { price: 'السعر', was: 'قبل الخصم', save: 'الخصم', brand: 'الماركة', size: 'العبوة', store: 'المتجر', cat: 'القسم', cat2: 'الكتالوج', valid: 'ساري', read: 'قُرئ في', unitPrice: 'سعر الوحدة', related: 'عروض مشابهة', back: 'كل العروض', source: 'صفحة المصدر' },
  en: { price: 'Price', was: 'Was', save: 'Discount', brand: 'Brand', size: 'Pack size', store: 'Store', cat: 'Category', cat2: 'Catalogue', valid: 'Valid', read: 'Read on', unitPrice: 'Unit price', related: 'Similar offers', back: 'All offers', source: 'Source page' },
  tr: { price: 'Fiyat', was: 'Eski fiyat', save: 'İndirim', brand: 'Marka', size: 'Gramaj', store: 'Market', cat: 'Kategori', cat2: 'Katalog', valid: 'Geçerlilik', read: 'Okunma', unitPrice: 'Birim fiyat', related: 'Benzer fırsatlar', back: 'Tüm fırsatlar', source: 'Kaynak sayfa' },
}
LBL.ru = {
 "price": "Цена",
 "was": "Было",
 "save": "Скидка",
 "brand": "Бренд",
 "size": "Упаковка",
 "store": "Магазин",
 "cat": "Категория",
 "cat2": "Каталог",
 "valid": "Действует",
 "read": "Прочитано",
 "unitPrice": "Цена за единицу",
 "related": "Похожие акции",
 "back": "Все акции",
 "source": "Страница источника"
};





















LBL.fa = {
 "price": "قیمت",
 "was": "قبلاً",
 "save": "تخفیف",
 "brand": "برند",
 "size": "حجم بسته",
 "store": "فروشگاه",
 "cat": "دسته",
 "cat2": "کاتالوگ",
 "valid": "اعتبار",
 "read": "خوانده‌شده در",
 "unitPrice": "قیمت واحد",
 "related": "پیشنهادهای مشابه",
 "back": "همه پیشنهادها",
 "source": "صفحه منبع"
};






LBL.ur = {
 "price": "قیمت",
 "was": "پہلے",
 "save": "رعایت",
 "brand": "برانڈ",
 "size": "پیکنگ کا حجم",
 "store": "اسٹور",
 "cat": "زمرہ",
 "cat2": "کیٹلاگ",
 "valid": "دوران",
 "read": "پڑھا گیا",
 "unitPrice": "فی اکائی قیمت",
 "related": "ملتی جلتی آفرز",
 "back": "تمام آفرز",
 "source": "ماخذ صفحہ"
};
PRICE_CHECK_T.ur = 'قیمت آخری بار جانچی گئی';
SAVE_T.ur = 'بچت';
CHEAP_T.ur = 'سستا یہاں';
DISC_T.ur = 'رعایت';
RUBI_T.ur = 'اپنا بجٹ بتائیں، اس ہفتے کی آفرز سے ٹوکری بن جائے گی۔';
SIZE_NOTE.ur = 'حجم اسٹور سے';
PER_KG.ur = 'فی کلو قیمت';
CTA.ur = 'اسٹور پر پروڈکٹ کا صفحہ کھولیں';
CTA_NOTE.ur = 'اسٹور کی اپنی ویب سائٹ نئی ٹیب میں کھولتا ہے۔ حتمی قیمت کاؤنٹر پر ہے۔';









LBL.es = {
 "price": "Precio",
 "was": "Antes",
 "save": "Descuento",
 "brand": "Marca",
 "size": "Tamaño del envase",
 "store": "Tienda",
 "cat": "Categoría",
 "cat2": "Catálogo",
 "valid": "Vigencia",
 "read": "Leído el",
 "unitPrice": "Precio por unidad",
 "related": "Ofertas parecidas",
 "back": "Todas las ofertas",
 "source": "Página de origen"
};
PRICE_CHECK_T.es = 'Precio comprobado por última vez';
SAVE_T.es = 'Ahorro';
CHEAP_T.es = 'Más barato en';
DISC_T.es = 'Descuento';
RUBI_T.es = 'Di tu presupuesto y arma una cesta con las ofertas de esta semana.';
SIZE_NOTE.es = 'tamaño de la tienda';
PER_KG.es = 'precio por kilo';
CTA.es = 'Abrir la página del producto en la tienda';
CTA_NOTE.es = 'Abre la web de la tienda en una pestaña nueva. El precio final es el de la caja.';


LBL.fr = {
  price: 'Prix',
  was: 'Avant',
  save: 'Remise',
  brand: 'Marque',
  size: 'Conditionnement',
  store: 'Magasin',
  cat: 'Catégorie',
  cat2: 'Catalogue',
  valid: 'Valable',
  read: 'Lu le',
  unitPrice: 'Prix à l’unité',
  related: 'Offres similaires',
  back: 'Toutes les offres',
  source: 'Page source',
};
LBL.de = {
  price: 'Preis',
  was: 'Vorher',
  save: 'Rabatt',
  brand: 'Marke',
  size: 'Packungsgröße',
  store: 'Markt',
  cat: 'Kategorie',
  cat2: 'Katalog',
  valid: 'Gültig',
  read: 'Gelesen am',
  unitPrice: 'Stückpreis',
  related: 'Ähnliche Angebote',
  back: 'Alle Angebote',
  source: 'Quellseite',
};

PRICE_CHECK_T.fa = 'آخرین بررسی قیمت';
PRICE_CHECK_T.fr = 'Prix vérifié pour la dernière fois';
PRICE_CHECK_T.de = 'Preis zuletzt geprüft';
SAVE_T.fa = 'صرفه‌جویی';
SAVE_T.fr = 'Économie';
SAVE_T.de = 'Ersparnis';
CHEAP_T.fa = 'ارزان‌تر در';
CHEAP_T.fr = 'Moins cher chez';
CHEAP_T.de = 'Günstiger bei';
DISC_T.fa = 'تخفیف';
DISC_T.fr = 'Remise';
DISC_T.de = 'Rabatt';
RUBI_T.fa = 'بودجه‌ات را بگو تا از پیشنهادهای این هفته سبد بسازد.';
RUBI_T.fr = 'Dites votre budget, et il compose un panier avec les offres de cette semaine.';
RUBI_T.de = 'Sagen Sie Ihr Budget, und es baut einen Korb aus den Angeboten dieser Woche.';
SIZE_NOTE.fa = 'حجم از فروشگاه';
SIZE_NOTE.fr = 'taille indiquée par le magasin';
SIZE_NOTE.de = 'Größe vom Markt';
PER_KG.fa = 'قیمت هر کیلو';
PER_KG.fr = 'au kilo';
PER_KG.de = 'pro Kilo';
CTA.fa = 'صفحه محصول را در فروشگاه باز کن';
CTA.fr = 'Ouvrir la page du produit chez le magasin';
CTA.de = 'Produktseite im Markt öffnen';
CTA_NOTE.fa = 'سایت خود فروشگاه را در پنجره تازه باز می‌کند. قیمت نهایی پای صندوق است.';
CTA_NOTE.fr = 'Ouvre le site du magasin dans un nouvel onglet. Le prix en caisse fait foi.';
CTA_NOTE.de = 'Öffnet die eigene Seite des Markts in einem neuen Tab. Der Preis an der Kasse gilt.';

// The legal pages and the per-language 404 are a handful of static files per language,
// and they were built only for the languages in this build pass. The pass runs ar, en, tr
// and ru, so /de/privacy/, /es/privacy/, /fa/privacy/, /fr/privacy/ and /ur/privacy/ were
// never written - while every one of those pages' footer linked to them and the German
// cookie banner pointed its consent link at /de/storage/. A consent banner whose notice
// answers 404 is worse than no banner: consent needs the notice to be reachable. These
// pages are cheap and identical in every pass, so they are written for every language.
for (const lang of LANGS) {
  const file = 'dist/' + (lang === 'ar' ? '' : lang + '/') + '404.html';
  if (lang !== 'ar') mkdirSync('dist/' + lang, { recursive: true });
  writeFileSync(file, notFoundPage(lang));
  for (const lp of LEGAL_PAGES) {
    const target = 'dist/' + (lang === 'ar' ? '' : lang + '/') + lp.slug + '/index.html';
    mkdirSync('dist/' + (lang === 'ar' ? '' : lang + '/') + lp.slug, { recursive: true });
    writeFileSync(target, pageLegal(lang, lp));
  }
  for (const sp of INFO_PAGES) {
    const target = 'dist/' + (lang === 'ar' ? '' : lang + '/') + sp.slug + '/index.html';
    mkdirSync('dist/' + (lang === 'ar' ? '' : lang + '/') + sp.slug, { recursive: true });
    writeFileSync(target, pageLegal(lang, sp));
  }

}

copyFileSync('site/_headers', 'dist/_headers');
// Which requests run a Function, said out loud instead of left to Pages to generate.
//
// Pages writes this file itself when it finds a functions directory, and what it writes
// excludes the static assets - which is right until a picture stops being a static asset and
// has to be answered from R2 by functions/assets/[[path]].js. Whether the generated file
// excludes a directory or lists the files decides whether that fallback ever runs, and it is
// not a question a deploy should be the experiment for. include /* asks the Functions for
// every request; the middleware already runs on the pages, the picture handler falls through
// to the static file with next() when the bucket has nothing, and a request that costs one
// invocation is cheaper than a site whose pictures 404.
copyFileSync('site/_routes.json', 'dist/_routes.json');
// llms.txt: what the site is and how to read an offer page, written for answer engines.
// A static file in the publish root, served as text/plain, next to robots.txt.
copyFileSync('site/llms.txt', 'dist/llms.txt');
  // Same short path for the two read-only API endpoints the health checks name.
  copyFileSync('site/_redirects', 'dist/_redirects');
// Deep links: a link shared from the site should open the app when it is installed.
// Android reads /.well-known/assetlinks.json and iOS reads
// /.well-known/apple-app-site-association; both were 404, which is why neither
// platform could verify the domain. The files ship now with honest empty content
// (no app, no certificate fingerprint, no Apple team id yet) so the paths answer 200
// and the real entries drop in when the app is built.
mkdirSync('dist/.well-known', { recursive: true });
for (const f of ['assetlinks.json', 'apple-app-site-association']) {
  copyFileSync('site/.well-known/' + f, 'dist/.well-known/' + f);
}
// PWA: a manifest, two icons and a service worker. The worker file lives at the
// site root so its scope covers every page.
// The cache name carries the build, so a deploy always retires the previous
// cache instead of leaving visitors on the assets of their first visit.
{
  writeFileSync('dist/sw.js', readFileSync('site/sw.js', 'utf8').replace(/__BUILD__/g, ASSET_V));
}
copyFileSync('site/icon-192.png', 'dist/icon-192.png');
copyFileSync('site/favicon.ico', 'dist/favicon.ico');
copyFileSync('site/apple-touch-icon.png', 'dist/apple-touch-icon.png');
copyFileSync('site/icon-512.png', 'dist/icon-512.png');
writeFileSync('dist/manifest.webmanifest', JSON.stringify({
  name: BRAND.ar + ' — ' + BRAND.en,
  short_name: BRAND.en,
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: '#ffffff',
  theme_color: '#103d2c',
  lang: 'ar',
  dir: 'rtl',
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}, null, 2) + '\n');
copyFileSync('site/ph.svg', 'dist/assets/ph.svg');
copyFileSync('site/app.css', 'dist/assets/app.css');
copyFileSync('site/vitrin.css', 'dist/assets/vitrin.css');
copyFileSync('site/app.js', 'dist/assets/app.js');
copyFileSync('site/langpick.js', 'dist/assets/langpick.js');
copyFileSync('site/install.js', 'dist/assets/install.js');
copyFileSync('site/lexicon.js', 'dist/assets/lexicon.js');
// The card-price renderer, so the card and the offer page read one table of labels
// instead of a copy each.
copyFileSync('site/cardprice.js', 'dist/assets/cardprice.js');
copyFileSync('site/list.js', 'dist/assets/list.js');
copyFileSync('site/consent.js', 'dist/assets/consent.js');
// The search page's own script. The page referenced it before the build copied it,
// so /assets/search.js answered 404 and the results never painted.
copyFileSync('site/searchmatch.js', 'dist/assets/searchmatch.js');
copyFileSync('site/search.js', 'dist/assets/search.js');
// Scripts the middleware injects are not static files: `wrangler pages deploy dist` serves
// only dist/, so a tag pointing at /assets/x.js answered 404 while the file sat in
// functions/assets/ - the alert button and the header control both did. Copy them to where
// the tag points, from the one directory that is the source of truth for both.
//
// But a file in functions/assets/ is one of two things, and only one of them may be copied.
// A plain browser script (header.js, rubi-fab.js, alert-button.js) has to be copied or the
// tag 404s. A Pages Function module - a String.raw template plus `export async function
// onRequestGet`, which is what alert-button.js used to be - must not be: Pages serves a
// static file ahead of the Function, and the module's own `export` is a SyntaxError in a
// classic script, so the browser received the wrapper instead of the body, failed to parse
// it, and the button silently never appeared. A Function also matches the bare pathname
// only, so a versioned tag (/assets/x.js?v=build) fell through to the 404 page. The rule
// is the file's own shape, not a list of names that would go stale.
for (const f of readdirSync('functions/assets')) {
  if (!f.endsWith('.js')) continue;
  if (/^[ \t]*export[ \t]/m.test(readFileSync('functions/assets/' + f, 'utf8'))) continue;
  copyFileSync('functions/assets/' + f, 'dist/assets/' + f);
}
// The same-product rule, served to the browser so the list compares prices with
// the rule the build used, not with a second copy that can drift from it.
copyFileSync('scripts/unitprice.mjs', 'dist/assets/unitprice.js');
copyFileSync('site/og.png', 'dist/assets/og.png');
// The fonts the site renders with, served from our own origin and covered by the
// same content hash as every other asset.
if (VATAN_IMAGES && VATAN_IMAGES.images) {
  mkdirSync('dist/assets/vatan', { recursive: true });
  let n = 0;
  for (const [p, rec] of Object.entries(VATAN_IMAGES.images)) {
    if (!rec || !rec.b64) continue;
    writeFileSync('dist/assets/vatan/' + p.replace(/\//g, '_'), Buffer.from(rec.b64, 'base64'));
    n++;
  }
  console.log(`vatan pictures: ${n} written from data/vatan-images.json`);
}
// Flyer chains whose pictures are cropped locally by their readers: the file names
// the picture on each offer (/assets/<chain>/<name>.jpg) and data/<chain>-images.json
// carries the bytes. Written here so a picture and the offer that points at it are
// always published together.
// Every local picture this build actually wrote, so an offer is never pointed at one
// that did not arrive. The onurmarket insert read produced 9 names whose bytes never came
// back (HTTP 403/404/timeout) and the build still named them on 9 offers: the pages
// carried <img src="/assets/onurmarket/..."> for files that were not in dist, which the
// asset-gate caught after the whole build. A missing picture is a card with its named
// tile, not a broken image.
const LOCAL_PICS = new Set();
for (const chain of ['metro', 'hakmarexpress', 'onurmarket']) {
  let pack = null;
  try { pack = JSON.parse(readFileSync(`data/${chain}-images.json`, 'utf8')); } catch (e) { console.error(`data/${chain}-images.json could not be read (${e.message}): ${chain} pictures are missing`); pack = null; }
  if (!pack || !pack.images) continue;
  mkdirSync(`dist/assets/${chain}`, { recursive: true });
  let n = 0;
  for (const [name, rec] of Object.entries(pack.images)) {
    if (!rec || !rec.b64) continue;
    writeFileSync(`dist/assets/${chain}/${name}.jpg`, Buffer.from(rec.b64, 'base64'));
    LOCAL_PICS.add(`/assets/${chain}/${name}.jpg`);
    n++;
  }
  console.log(`${chain} pictures: ${n} written from data/${chain}-images.json`);
}
{
  const named = data.offers.filter((o) => /^\/assets\/(metro|hakmarexpress|onurmarket)\//.test(String(o.image || '')));
  const lost = named.filter((o) => !LOCAL_PICS.has(String(o.image)));
  for (const o of lost) o.image = '';
  if (lost.length) console.log(`pictures: ${lost.length} offer(s) kept a picture name this build did not write, and now show their named tile`);
}
if (KIM_IMAGES && KIM_IMAGES.images) {
  mkdirSync('dist/assets/kim', { recursive: true });
  let n = 0;
  for (const [id, rec] of Object.entries(KIM_IMAGES.images)) {
    if (!rec || !rec.b64) continue;
    writeFileSync('dist/assets/kim/' + id + '.jpg', Buffer.from(rec.b64, 'base64'));
    n++;
  }
  console.log(`kim pictures: ${n} written from data/kim-images.json`);
}
mkdirSync('dist/assets/fonts', { recursive: true });
for (const f of readdirSync('site/fonts')) if (f.endsWith('.woff2')) copyFileSync('site/fonts/' + f, 'dist/assets/fonts/' + f);

// The pictures in the first row of the pages people land on: the home page and every
// store page. These are the cards whose image is the LCP element, so they get our own
// small WebP copy (see scripts/thumbs.mjs); every other card keeps the chain's URL.
// The picture cache. actions/cache keeps .cache/thumbs between runs; the build writes
// its pictures into dist, which is wiped at the start of every build, so the cache has
// to be copied in before the step and copied back after it. Until this existed the
// cache held nothing and every run started with an empty manifest.
const THUMB_CACHE = '.cache/thumbs';
const THUMB_OUT = 'dist/assets/thumbs';
// One width is built now (480), and the cache still holds the 320/640 files from
// before that change: copying them in spends files on pictures nothing asks for, and
// the deployment is 749 files from its stop line. They are skipped on the way in, and
// their width keys are dropped from the manifest too, because a manifest that still
// names a 640 file makes a card ask for a picture nobody writes.
const OLD_WIDTHS = /-(320|640)\.webp$/;
const thumbCacheIn = () => {
  // The cache and the site publish two different sets. A picture is made once for an
  // offer and kept for ever, but an offer that leaves its chain's listing stops being
  // published - and its picture was still copied into every deployment. Of the 6,697
  // pictures in the cache on 23 Dec, 566 entries (492 files: some entries share one
  // picture) belonged to offers the site no longer has. The record stays: data/offers.json
  // keeps a row while the chain lists it, price history keeps it after that, and an
  // archived offer's URL still 301s to its store page from the edge. What stops is
  // shipping the file.
  const live = new Set(data.offers.map((o) => o.id));
  let man = null;
  let manFromCache = false;
  try { man = JSON.parse(readFileSync(THUMB_CACHE + '/manifest.json', 'utf8')); manFromCache = true; }
  catch { try { man = JSON.parse(readFileSync(THUMB_OUT + '/manifest.json', 'utf8')); } catch { man = null; } }
  // A picture the manifest names but the cache does not hold is a picture this build cannot
  // ship, and a card that names it is a broken picture - 558 of them on 1 Jan, every one of
  // them a file the 30 Dec deployment served. Nothing re-fetches a file the budget has no
  // room for, so the entry goes and the card keeps the chain's own URL, which paints. The
  // manifest is only trusted to describe files that are really here: one that names a
  // picture nobody ships is a manifest that keeps naming it for ever.
  const present = new Set();
  if (manFromCache) {
    try { for (const f of readdirSync(THUMB_CACHE)) if (f !== 'manifest.json' && !OLD_WIDTHS.test(f)) present.add(f); } catch { /* no cache yet */ }
  }
  const { keep, archived, unsent } = pruneManifest(man, { live, present, trustPresent: manFromCache });
  try {
    mkdirSync(THUMB_OUT, { recursive: true });
    for (const f of readdirSync(THUMB_CACHE)) {
      if (f === 'manifest.json') continue;
      if (OLD_WIDTHS.test(f)) continue;
      // No manifest means no way to tell a live picture from an archived one, and
      // copying nothing would empty every card: copy everything, and the next run -
      // which will have a manifest - prunes.
      if (man && !keep.has(f)) continue;
      try { copyFileSync(THUMB_CACHE + '/' + f, THUMB_OUT + '/' + f); } catch { /* one bad file */ }
    }
  } catch { /* no cache yet */ }
  if (man) {
    try { writeFileSync(THUMB_OUT + '/manifest.json', JSON.stringify(man)); } catch { /* one file */ }
    THUMB_MANIFEST = man;
  }
  if (archived) console.log(`thumbs: ${archived} archived with their offer, ${keep.size} picture(s) shipped`);
  if (unsent) console.log(`thumbs: ${unsent} named a picture the cache does not hold - the entry is dropped and the card keeps the chain's URL (${keep.size} picture(s) shipped)`);
};
const thumbCacheOut = () => {
  try {
    mkdirSync(THUMB_CACHE, { recursive: true });
    for (const f of readdirSync(THUMB_OUT)) {
      try { copyFileSync(THUMB_OUT + '/' + f, THUMB_CACHE + '/' + f); } catch { /* one bad file */ }
    }
    // The superseded widths leave the cache here, so the next run does not read them
    // again: 320 and 640 are files the site no longer asks for.
    for (const f of readdirSync(THUMB_CACHE)) {
      if (OLD_WIDTHS.test(f)) { try { rmSync(THUMB_CACHE + '/' + f, { force: true }); } catch { /* one file */ } }
    }
  } catch { /* a cache that cannot be written costs time, never correctness */ }
};
// One width is built now (480), so a lookup for the old 640 file has to find it: the
// cards ask for 640/668/320 by name and would fall back to the chain's own full-size
// picture if that name were missing.
const aliasThumbWidths = (map) => {
  for (const v of map.values()) {
    if (v && v.files && v.files[480] && !v.files[640]) v.files[640] = v.files[480];
  }
  return map;
};
thumbCacheIn();
// Every cached picture is a picture the site already owns: seed the map from the
// manifest first, then let the step below overwrite the entries it refreshes.
THUMB_MAP = aliasThumbWidths(new Map(Object.entries(THUMB_MANIFEST)));
const THUMBS = await (async () => {
  const seen = new Set();
  const items = [];
  const add1 = (o) => {
    if (seen.has(o.id)) return;
    seen.add(o.id);
    items.push({ id: o.id, url: imgOf(o) });
  };
  const add = (list) => { for (const o of list.slice(0, 6)) add1(o); };
  add(sortOffers(data.offers));
  for (const st of STORES) add(sortOffers(data.offers.filter((o) => o.store === st.id)));
  // Two chains refuse a browser request for their own pictures, so every card past
  // the first row had no image at all. Their whole catalogue is copied here instead:
  // the step runs six at a time with a five-second timeout and a hard budget, and a
  // picture that will not come is simply not a thumb - the card keeps the placeholder.
  // Watsons refuses every client but a browser, so its pictures only ever arrive
  // from this step. Vatan's pictures are already local (data/vatan-images.json),
  // and a local path must never be handed to the downloader.
  const BLOCKED = new Set(['watsons']);
  // Two thousand pictures is the whole picture budget: the deployment has room for
  // 4,169 more files and one 480w file per offer spends 2,000 of them.
  const PICTURE_CAP = 2000;
  for (const o of data.offers) {
    if (items.length >= PICTURE_CAP) break;
    if (!BLOCKED.has(o.store)) continue;
    if (String(o.image || '').startsWith('/')) continue;
    add1(o);
  }
  // One width, 480: a card is drawn at 210 CSS px, so 480 covers a 2x phone screen and
  // the desktop card without a second file. The deployment has room for 4,169 more
  // files, and one width for 2,000 pictures is 2,000 files (18,715 of 20,000); a
  // second width would pass the line. If the measurement says 480 is not enough for a
  // card, the width goes up - a second size does not come back.
  const thumbStart = Date.now();
  // One picture budget for the whole run, not one per language pass. The pipeline builds
  // each language in its own process, and each of those processes fetched pictures with
  // its own ten-minute budget: nine passes, ninety minutes of fetching. On 26 Dec a
  // chain whose CDN answered 403 to every thumbnail kept the build step running past the
  // job's hour and run 51988725787 died at "build.mjs (PAGES=ru) exited null" with
  // nothing deployed. The first pass writes the deadline, the rest spend what is left,
  // and a pass with none left draws from the cache and says so instead of waiting.
  const WIDE_DEADLINE = '/tmp/aktuel-wide-deadline';
  const WIDE_BUDGET_MS = 10 * 60 * 1000;
  let wideDeadline = 0;
  try { wideDeadline = Number(readFileSync(WIDE_DEADLINE, 'utf8')) || 0; } catch (e) { wideDeadline = 0; }
  if (!wideDeadline) {
    wideDeadline = Date.now() + WIDE_BUDGET_MS;
    try { writeFileSync(WIDE_DEADLINE, String(wideDeadline)); } catch (e) { /* a read-only box just gets the old behaviour */ }
  }
  // The first pass spends what the run has left; the wide pass below spends the rest.
  const firstLeft = Math.max(0, wideDeadline - Date.now());
  const { map, stats } = await buildThumbs(items, THUMB_OUT, [480], firstLeft > 5000 ? { budgetMs: firstLeft } : { budgetMs: 0 });
  for (const [id, v] of aliasThumbWidths(map)) THUMB_MAP.set(id, v);
  if (stats) {
    console.log(`thumbs: ${stats.ok} of ${stats.attempted} pictures copied, ${stats.cached || 0} already on disk (not fetched), ${stats.local || 0} already ours, ${stats.noPicture || 0} without a picture, ${stats.failed} failed${stats.codes ? ' (' + Object.entries(stats.codes).map(([c, n]) => 'HTTP ' + c + ' x' + n).join(', ') + ')' : ''}, ${(stats.bytes / 1048576).toFixed(1)} MB downloaded, ${Math.round((Date.now() - thumbStart) / 1000)}s${stats.reasons ? ' (' + Object.entries(stats.reasons).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([r, n]) => r + ' x' + n).join(', ') + ')' : ''}${stats.budgetHit ? ' (budget reached)' : ''}`);
  }
  // The picture on a product page is the LCP element there, and a measured one was
  // a 188 KB 600x600 PNG on a chain's own slow host taking 6.7 s of an 8 s LCP. The
  // chains below either ship a full-size PNG or answer slowly, so every one of their
  // pictures is copied at the width the page actually draws it at (668 CSS px, the
  // 2x case) instead of only the first row. One width, one file each: the deployment
  // stays under its file stop line, and every other chain keeps its own URL.
  const SLOW_IMAGE_HOST = /(^|\.)(happycenter\.com\.tr|ceptesok\.com|tkkoop\.com\.tr|cloudfront\.net|b-cdn\.net)$/i;
  // Only the offers the site shows first get a copy, not the whole catalogue: the
  // deployment has room for a few hundred pictures, not for nine thousand, and a
  // picture nobody scrolls to is a file spent for nothing. Until visit data exists to
  // rank the real top 500 by weekly visits, this is that list: the first offers of
  // every store, taken a store at a time so one big chain cannot take the whole budget.
  // Which offers a search actually puts on screen: every word's cheapest twelve, which
  // is exactly what the index shows. An offer that appears under twelve words is seen
  // far more often than one that appears under none, and the pictures go where they are
  // seen. The order used to be a store-at-a-time round robin, which spent the budget on
  // rows nobody searches for.
  const searchRank = (() => {
    const byWord = new Map();
    const tok = (o) => String(o.title || '').toLowerCase().split(/[^\p{L}\p{N}%]+/u).filter((w) => w.length >= 2);
    for (const o of data.offers) {
      for (const w of new Set(tok(o))) {
        const a = byWord.get(w);
        if (a) a.push(o); else byWord.set(w, [o]);
      }
    }
    const count = new Map();
    for (const arr of byWord.values()) {
      arr.sort((a, b) => Number(a.price) - Number(b.price));
      for (const o of arr.slice(0, 12)) count.set(o.id, (count.get(o.id) || 0) + 1);
    }
    return count;
  })();
  const rankOf = (o) => searchRank.get(o.id) || 0;
  // The cap is the deployment's own room, not a fixed number: the pictures take every
  // file the pages leave, and the room is computed below from data/file-budget.json.
  const TOP_OFFERS_FOR_PICTURES = 12000;
  const slowHost = (o) => {
    const u = String(o.image || '');
    if (!/^https?:/.test(u)) return false;
    try { return SLOW_IMAGE_HOST.test(new URL(u).hostname); } catch { return false; }
  };
  // The order is the order people arrive in: the home page's own grid first, then the
  // first page of every store, then the rest of the catalogue a store at a time so one
  // big chain cannot take the whole budget.
  const HOME_CARDS = 40;
  const FIRST_PAGE = 40;
  const ordered = [];
  const taken = new Set();
  // Any offer with a picture is a candidate now, not only the slow hosts: a local copy
  // is what makes a search result show the product instead of waiting on a shop's CDN,
  // and the ranking decides who gets one. A slow host still wins a tie, because its
  // picture is the one that costs the visitor the most to wait for.
  const push = (o) => {
    if (!o || taken.has(o.id) || !/^https?:/.test(String(o.image || ''))) return;
    if (DEAD_PICS.has(String(o.image))) return;
    taken.add(o.id);
    ordered.push(o);
  };
  // The first cards the home page draws, in the same order it draws them.
  for (const o of sortOffers(data.offers).slice(0, HOME_CARDS)) push(o);
  for (const st of STORES) for (const o of sortOffers(data.offers.filter((o) => o.store === st.id)).slice(0, FIRST_PAGE)) push(o);
  // The first screen of every heavy brand page, in the same order brandBlock draws it. A
  // brand page now shows 24 cards and hides the rest, so those 24 are the pictures a
  // visitor actually pays for: stored at the size the layout draws (480 wide, about 15 KB)
  // instead of hotlinking a 150 KB original each. 193 brands have more than 24 offers, so
  // this is 4,632 candidates - inside the same 12,000 budget, ahead of the rank fill.
  for (const b of [...BRANDS].filter((x) => x.offers.length > BRAND_FIRST).sort((x, y) => y.offers.length - x.offers.length)) {
    const sorted = b.offers.slice().sort((x, y) => (Number(y.discount_pct || 0) - Number(x.discount_pct || 0)) || (Number(x.price) - Number(y.price)));
    for (const o of sorted.slice(0, BRAND_FIRST)) push(o);
  }
  // Everything else by how often search shows it, cheapest first on a tie.
  let restAll = data.offers.filter((o) => !taken.has(o.id))
    .sort((a, b) => rankOf(b) - rankOf(a) || (slowHost(b) - slowHost(a)) || Number(a.price) - Number(b.price));
  // Weight before visibility, once per run (not once per language pass): the copies stop
  // at the deployment's own room, so the order decides who gets one, and the heaviest
  // pictures are the ones costing a phone the most. A HEAD for Content-Length, bounded in
  // count and in time, and anything over 300 KB moves to the front of its band. A picture
  // we cannot weigh keeps its place in the visibility order rather than being guessed at.
  // Only when something is actually going to be left out, and never on a box that cannot
  // make a thumbnail at all (AV_NO_SHARP): weighing pictures nobody will store is work
  // spent on a decision that is not being made.
  if (OWNS_SHARED && !process.env.AV_NO_SHARP && restAll.length > TOP_OFFERS_FOR_PICTURES) {
    const PROBE_N = 600, PROBE_MS = 15000;
    const probe = restAll.slice(0, PROBE_N);
    const weights = new Map();
    const t0 = Date.now();
    let pi = 0;
    const lane = async () => {
      for (;;) {
        if (Date.now() - t0 > PROBE_MS) return;
        const k = pi++;
        if (k >= probe.length) return;
        const o = probe[k];
        try {
          const r = await fetch(o.image, {
            method: 'HEAD',
            signal: AbortSignal.timeout(2500),
            headers: {
              'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
              accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
              'accept-language': 'tr-TR,tr;q=0.9,en;q=0.8',
              referer: (() => { try { return new URL(o.image).origin + '/'; } catch { return ''; } })(),
            },
          });
          const len = Number(r.headers.get('content-length') || 0);
          if (r.ok && Number.isFinite(len) && len > 0) weights.set(o.id, len);
        } catch { /* a picture we cannot weigh keeps its place in the order */ }
      }
    };
    await Promise.all(Array.from({ length: 8 }, lane));
    const heavy = [...weights.entries()].filter(([, n]) => n > HEAVY_BYTES).length;
    console.log(`pictures: weighed ${weights.size} of the first ${probe.length} candidates, ${heavy} over ${Math.round(HEAVY_BYTES / 1024)} KB - they go first`);
    restAll = heavyFirst(restAll, weights);
  }
  for (const o of restAll) { if (ordered.length >= TOP_OFFERS_FOR_PICTURES) break; push(o); }
  console.log(`pictures: ${searchRank.size} offers are shown by search, ${ordered.length} candidates for a local copy`);
  const wide = ordered.slice(0, TOP_OFFERS_FOR_PICTURES).map((o) => ({ id: o.id, url: o.image }));
  // Pictures are the only part of the deployment that grows a file at a time, and
  // Cloudflare Pages refuses a deploy past 20,000 files. The pages' cost comes from the
  // last build's record (data/file-budget.json); the two lines come from
  // scripts/budget.mjs, so the build and the run that judges it use the same numbers.
  const budget = (() => { try { return JSON.parse(readFileSync('data/file-budget.json', 'utf8')); } catch (e) { console.error('data/file-budget.json could not be read (' + e.message + '): the picture planner is working from today\'s pages alone'); return null; } })();
  // The cap is a constant, not a value read back from the last build's record: a cap that
  // is written after the build it governs cannot govern that build. scripts/budget.mjs
  // holds it, pipeline.mjs records the same number, and this build plans against it today.
  const countFiles = (dir) => { try { return readdirSync(dir, { withFileTypes: true }).reduce((n, d) => n + (d.isDirectory() ? countFiles(dir + '/' + d.name) : 1), 0); } catch (e) { console.error(dir + ' could not be counted (' + e.message + '): the deployment is planned from a short count'); return 0; } };
  const alreadyPics = countFiles('dist/assets/thumbs') + countFiles('dist/assets/vatan') + countFiles('dist/assets/kim');
  // The pages, not the last build's total: a chain that arrives with 5,050 more offers
  // makes today's base bigger than the one on record, and the pictures have to fit in
  // what today's pages leave. plannedBaseFiles keeps the recorded non-page files and
  // swaps in today's offer count.
  // The pages no longer grow with the catalogue: an offer page is rendered by a function
  // now, not written as a file. So today's page count is last build's page count, and the
  // recorded base is today's base. This passed the offer count until 23 Dec 2026, which
  // compared two different units - 15,954 offers against 8,087 page files - and told the
  // picture step the deployment had no room while it had about 7,500 files of it. That is
  // why 6,356 offers read on 22-23 Dec were left without a local thumb.
  // Today's page documents, counted from the route list by the same predicate the page
  // loop writes them by, so a build that adds pages plans for them before it writes one.
  // The loop skips the pagination routes (`if (route.kind === 'page') continue;`): a
  // store's page 2..N is drawn at the edge from data/idx/store-<id>-<n>.json and no file
  // is written for it. writesPage() accepts them, so counting by writesPage() alone
  // planned 13,473 page files for a build that writes 7,099 - 6,374 files of room that
  // did not exist, which is why the picture step was told there was room for nothing and
  // 12,000 pictures were left out of every run from 24 Dec.
  const pagesToday = LANGS.reduce((n, l) => n + routes.filter((r) => writesPage(l, r) && r.kind !== 'page').length, 0)
    + LANGS.length * LEGAL_PAGES.length;
  const baseFiles = plannedBaseFiles(budget, pagesToday);
  // Say the number before refusing. A run that dies at the deploy wall after twenty
  // minutes of pictures costs an hour of diagnosis; the projected total on one line
  // says whether the catalogue fits before anything is written.
  const FILE_STOP = FILE_CAP;
  if (baseFiles) {
    const pictureLine = Math.min(IMAGE_CAP, Math.max(0, FILE_STOP - baseFiles));
    console.log(`file budget: projected ${baseFiles} page files + up to ${Math.max(0, pictureLine - alreadyPics)} pictures (${alreadyPics} already on disk, line ${pictureLine} = min(${IMAGE_CAP}, ${FILE_STOP} - ${baseFiles})), stop line ${FILE_STOP}`);
    if (baseFiles > FILE_STOP) {
      console.log(`file budget: projected ${baseFiles} > ${FILE_STOP}, refusing to build (Cloudflare Pages refuses a deployment past 20,000 files)`);
      process.exit(1);
    }
  }
  // Two lines that were read as one: IMAGE_CAP is what the pictures may spend, FILE_CAP is
  // what the deployment may hold, and the pictures' real share is the smaller of the two.
  // On 31 Dec the build planned against 16,000 pictures on top of 12,430 page files, wrote
  // 20,226 files, and the post-build gate stopped a run that had already spent 84 minutes.
  const pictureLine = Math.min(IMAGE_CAP, Math.max(0, FILE_STOP - baseFiles));
  const room = baseFiles ? Math.max(0, pictureLine - alreadyPics) : wide.length;
  if (wide.length > room) {
    console.log(`wide pictures: ${wide.length - room} left out, the deployment is at its ${pictureLine}-file picture line (base ${baseFiles} files + ${alreadyPics} pictures, of ${FILE_STOP})`);
    wide.length = room;
  }
  const wideLeft = Math.max(0, wideDeadline - Date.now());
  if (wide.length && wideLeft < 5000) {
    console.log(`wide pictures: ${wide.length} skipped, the run's shared picture budget is spent (${Math.round((Date.now() - wideDeadline) / 1000)}s over) - cards keep the chain's own URL`);
    wide.length = 0;
  }
  if (wide.length) {
    const t0 = Date.now();
    const res = await buildThumbs(wide, THUMB_OUT, [480], { concurrency: 8, budgetMs: wideLeft });
    for (const [id, v] of res.map) map.set(id, v);
    // Merge, do not replace: THUMB_MAP was seeded from the cache manifest before this
    // block ran, and assigning the local map here threw away every cached picture on
    // any run that had wide pictures to fetch, which is every normal run.
    for (const [id, v] of aliasThumbWidths(map)) THUMB_MAP.set(id, v);
    if (res.stats) console.log(`wide pictures: ${res.stats.ok} of ${res.stats.attempted} copied at 480px, ${res.stats.cached || 0} already on disk, ${res.stats.failed} failed, ${(res.stats.bytes / 1048576).toFixed(1)} MB downloaded, ${Math.round((Date.now() - t0) / 1000)}s${res.stats.budgetHit ? ' (budget reached)' : ''}`);
    // Which picture failed and why, not only how many: a failure count cannot be acted
    // on, and the ones that answer 200 are the ones worth looking at.
    for (const f of (res.stats.failures || [])) console.log(`wide picture failed: ${f.id} ${f.why} ${f.url}`);
    // A chain whose pictures mostly failed is a fact about the chain, not about the run:
    // its page is real and its prices are real, only the thumbnails are missing, and the
    // card keeps the chain's own URL. It is named here and written to a report the run
    // carries, so the next reader sees "vatan pictures: 41 of 60 failed" instead of a red
    // build with no reason. A single failed picture never stops a build.
    // Which chains this step stored a picture for, and which it did not. The totals were
    // never enough: on 30 Dec the step said "tried 308, ok 0, failed 5" while thousands
    // of pictures had failed to store, and no line named a chain. The failure list is
    // bounded to 40 entries on purpose (a chain that fails wholesale must not fill the
    // log), which is exactly why the count cannot come from it - thumbs.mjs counts per
    // chain as it goes, and this prints the table.
    try {
      const per = res.stats.byStore || {};
      const rows = Object.entries(per)
        .map(([store, v]) => ({ store, tried: v.tried, stored: v.ok, cached: v.cached, local: v.local, none: v.noPicture, failed: v.failed, bytes: v.bytes }))
        .sort((a, b) => b.failed - a.failed || b.tried - a.tried);
      const touched = rows.filter((r) => r.tried > 0);
      const failing = touched.filter((r) => r.failed > 0);
      for (const r of touched) {
        if (!r.failed) continue;
        console.log(`pictures ${r.store}: tried ${r.tried}, stored ${r.stored}, cached ${r.cached}, already ours ${r.local}, no picture ${r.none}, FAILED ${r.failed}`);
      }
      console.log(`pictures by chain: ${touched.length} chains tried, ${failing.length} with failures, ${touched.reduce((n, r) => n + r.stored, 0)} stored, ${touched.reduce((n, r) => n + r.failed, 0)} failed`);
      // Half a chain's pictures failing is a fact about the chain: its page and its
      // prices are real, only the copies are missing, and the card keeps the chain's own
      // URL - which a visitor's browser may well load even when ours cannot. Named, so
      // the next person reads "avon pictures: 127 of 807 failed" instead of nothing.
      const bad = touched.filter((r) => r.tried >= 5 && r.failed / r.tried > 0.5)
        .map((r) => ({ store: r.store, tried: r.tried, failed: r.failed, pct: Math.round((r.failed / r.tried) * 100) }));
      for (const b of bad) console.log(`pictures DEGRADED: ${b.store} ${b.failed} of ${b.tried} failed (${b.pct}%) - the cards keep the chain's own URL`);
      // Remember the 404s so the next build does not ask for them and their cards render
      // the tile instead of an <img> that cannot load.
      if (OWNS_SHARED && (res.stats.dead || []).length) {
        const prev = (() => { try { return JSON.parse(readFileSync('data/dead-images.json', 'utf8')) || {}; } catch { return {}; } })();
        const dead = { ...(prev.dead || {}) };
        const today = new Date().toISOString().slice(0, 10);
        for (const u of res.stats.dead) dead[u] = today;
        if (Object.keys(dead).length > 5000) {
          // Keep the newest: a URL that came back to life is re-checked the day its entry
          // ages out, and an unbounded file would grow with every read for ever.
          const kept = Object.entries(dead).sort((a, b) => String(b[1]).localeCompare(String(a[1]))).slice(0, 5000);
          writeFileSync('data/dead-images.json', JSON.stringify({ at: new Date().toISOString(), dead: Object.fromEntries(kept) }));
        } else {
          writeFileSync('data/dead-images.json', JSON.stringify({ at: new Date().toISOString(), dead }));
        }
        console.log(`pictures: ${res.stats.dead.length} URL(s) answered 404 and are remembered, ${Object.keys(dead).length} in total`);
      }
      if (OWNS_SHARED) writeFileSync('data/picture-report.json', JSON.stringify({
        at: new Date().toISOString(),
        tried: res.stats.attempted, ok: res.stats.ok, failed: res.stats.failed,
        codes: res.stats.codes || {}, degraded: bad, by_store: rows,
        failures: (res.stats.failures || []).slice(0, 40),
      }, null, 2));
    } catch (e) { console.log('picture report: ' + (e && e.message)); }
  }
  thumbCacheOut();
  return map;
})();


// A page's inline script is code this build writes and nothing else reads before a
// browser does. On 22 December the search page shipped `(function(){` with no `})();`:
// the prefetch never ran, the only sign was a console SyntaxError, and it had been that
// way since the line was written. Every unique inline script is compiled here, once,
// before its page is written, and a page that would ship code that does not parse stops
// the build instead of reaching a reader.
const inlineChecked = new Set();
function checkInlineScripts(html, where) {
  const re = /<script([^>]*)>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[1] || '';
    if (/\bsrc=/.test(attrs)) continue;
    if (/type="application\/(ld\+json|json)"/.test(attrs)) continue;
    const body = m[2];
    if (!body.trim() || inlineChecked.has(body)) continue;
    inlineChecked.add(body);
    try { new vm.Script(body); }
    catch (e) { throw new Error('inline script does not parse in ' + where + ': ' + e.message); }
  }
}

// The build is 92% of the pipeline step and the run log only ever said how long the
// whole thing took, so a slow build could not be attributed. These four lines print the
// phases as they end: pictures, pages, data, sitemap. Nothing here changes what is
// written, and each number is wall clock in seconds.
// The footer's operator line, declared here because the page loop below renders the
// footer for the modern layout and a const declared after that loop is still in its
// temporal dead zone when the first page is written: the build died on it on 26 Dec.
const OPS_LINE = {
  en: 'Owned and operated by M919 Group',
  ar: 'مملوكة ومُدارة بواسطة M919 Group',
  tr: "M919 Group'a aittir ve M919 Group tarafından işletilir",
  ru: 'Принадлежит и управляется M919 Group',
  fa: 'متعلق به M919 Group و توسط آن اداره می‌شود',
  de: 'Im Besitz der M919 Group und von ihr betrieben',
  fr: 'Détenu et exploité par M919 Group',
  es: 'Propiedad y gestión de M919 Group',
  ur: 'M919 Group کی ملکیت اور اس کے زیرِ انتظام',
};

const PHASE0 = Date.now();
// Each phase prints the time it took as well as the total: a run that is killed inside
// the page phase prints nothing until the phase ends, so a log that only carried the
// total could not say which phase the minutes went to. That is exactly what happened on
// 28 Dec - "phase pictures: 0s" and then ten silent minutes until the job was killed.
let PHASE_AT = PHASE0;
const phase = (name) => {
  const now = Date.now();
  const total = Math.round((now - PHASE0) / 1000);
  console.log(`phase ${name}: ${total}s total, ${Math.round((now - PHASE_AT) / 1000)}s in the phase`);
  PHASE_AT = now;
};
phase('pictures');
// Whether a route becomes a file in a language. The page loop writes by this and the file
// budget plans by this; while the two were separate the planner counted a different thing
// from the build and told the picture step there was no room while there was.
function writesPage(lang, route) {
  if (route.lang && route.lang !== lang) return false;
  if (route.kind === 'legal' || route.kind === 'blog' || route.kind === 'post') return false;
  // Category pages are rendered at the edge (functions/_proto.js, protoCategory) from
  // data/idx/cat-<slug>-<n>.json for every language, so the files are not written any
  // more. The routes stay in the list: the sitemap and the internal links read them.
  if (route.kind === 'cat' || (route.kind === 'page' && route.base === 'cat')) return false;
  // The category index is written once, later, by pageCatHub; the route stays in the list
  // so the sitemap and the internal links find it.
  if (route.kind === 'catHub') return false;
  // fa, de, fr, es and ur carry the pages a visitor lands on, plus one page per store and
  // its pagination. Everything deeper still goes to English in pageShell.
  if (TOP_ONLY.includes(lang) && !TOP_KINDS.has(route.kind) && !STORE_KIND(route)) return false;
  return true;
}
// "Which supermarket is cheapest" is a question about a category, not about the whole
// catalogue: the average price of everything a chain sells says nothing to someone
// buying milk. This page answers it per aisle and it compares like with like - per kilo
// for a weight, per litre for a drink, per piece for a count - because the raw price of a
// 200 ml bottle and a 1 l bottle is not a comparison. A category needs five chains before
// it is answered; three chains is a shop list, not a comparison.
// /best/ already lists the week's highest percentage discounts, so a second page called
// "market indirimleri" would be the same page twice. The query goes into this page's own
// title and description instead, which is what the word means here anyway.
// A price page for one product, not for a word. "çay fiyatı" mixes loose tea with tea
// bags and answers nobody; "Doğuş 1 kg çay" is one product at four chains, and the
// comparison is real. The identity is brand + size + category, never a text match: the
// chains write the same product differently ("Çaykur Rize Turist Çay 1 Kg" against
// "Çaykur Rize Turist Çayı 1000 g") and a title match finds none of them.
//
// The page never says "the cheapest in Turkey": it says among the chains we read, which
// is 31 today, and it names them.
const FIYAT_T = {
  tr: {
    nav: 'Ürün fiyatı',
    h1: (b, sz, w) => `${b} ${sz} ${w} fiyatı`,
    title: (b, sz, w, n) => `${b} ${sz} ${w} fiyatı — ${n} markette karşılaştırma | Oferta`,
    desc: (b, sz, w, n) => `${b} ${sz} ${w} için okuduğumuz ${n} marketteki fiyat, birim fiyat ve en ucuz market. Fiyatlar kataloglardan; "Türkiye'nin en ucuzu" değil, okuduğumuz marketler arasında.`,
    lead: (n) => `Bu ürünü okuduğumuz ${n} markette bulduk. Fiyatlar katalogdan okunduğu gibidir; en ucuzu, okuduğumuz marketler arasındadır - Türkiye'nin tamamı değil.`,
    cols: ['Market', 'Ürün', 'Fiyat', 'Birim fiyat'],
    cheapest: 'En ucuz', range: (lo, hi, d) => `En ucuz ${lo}, en pahalı ${hi}: arada ${d}.`,
    pcs: 'adet',
  },
  en: {
    nav: 'Product price',
    h1: (b, sz, w) => `${b} ${sz} ${w} price`,
    title: (b, sz, w, n) => `${b} ${sz} ${w} price — compared at ${n} stores | Oferta`,
    desc: (b, sz, w, n) => `Price and unit price for ${b} ${sz} ${w} at the ${n} stores we read, and which one is cheapest. Catalogue prices, and cheapest among the stores we read, not the whole country.`,
    lead: (n) => `We found this product at ${n} of the stores we read. The prices are as read from the catalogues; the cheapest is the cheapest among those stores, not in Turkey as a whole.`,
    cols: ['Store', 'Product', 'Price', 'Unit price'],
    cheapest: 'Cheapest', range: (lo, hi, d) => `Cheapest ${lo}, dearest ${hi}: ${d} apart.`,
    pcs: 'pcs',
  },
  ar: {
    nav: 'سعر منتج',
    h1: (b, sz, w) => `سعر ${b} ${sz} ${w}`,
    title: (b, sz, w, n) => `سعر ${b} ${sz} ${w} — مقارنة في ${n} متاجر | Oferta`,
    desc: (b, sz, w, n) => `سعر ${b} ${sz} ${w} وسعر الوحدة في ${n} متجراً نقرأها، وأيها الأرخص. أسعار كتالوج، والأرخص بين المتاجر التي نقرأها لا في تركيا كلها.`,
    lead: (n) => `وجدنا هذا المنتج في ${n} من المتاجر التي نقرأها. الأسعار كما قرأناها من الكتالوجات، والأرخص بين هذه المتاجر وليس في تركيا كلها.`,
    cols: ['المتجر', 'المنتج', 'السعر', 'سعر الوحدة'],
    cheapest: 'الأرخص', range: (lo, hi, d) => `الأرخص ${lo} والأغلى ${hi}: الفرق ${d}.`,
    pcs: 'قطعة',
  },
  ru: {
    nav: 'Цена товара',
    h1: (b, sz, w) => `${b} ${sz} ${w} — цена`,
    title: (b, sz, w, n) => `${b} ${sz} ${w}: сравнение цен в ${n} магазинах | Oferta`,
    desc: (b, sz, w, n) => `Цена и цена за единицу для ${b} ${sz} ${w} в ${n} магазинах, которые мы читаем, и где дешевле. Цены из каталогов; дешевле - среди этих магазинов, а не по всей Турции.`,
    lead: (n) => `Мы нашли этот товар в ${n} магазинах из тех, что читаем. Цены такие, какими мы их прочитали в каталогах; дешевле - среди этих магазинов, а не по всей стране.`,
    cols: ['Магазин', 'Товар', 'Цена', 'Цена за единицу'],
    cheapest: 'Дешевле всего', range: (lo, hi, d) => `Дешевле всего ${lo}, дороже всего ${hi}: разница ${d}.`,
    pcs: 'шт',
  },
  de: {
    nav: 'Produktpreis',
    h1: (b, sz, w) => `${b} ${sz} ${w} Preis`,
    title: (b, sz, w, n) => `${b} ${sz} ${w} Preis — Vergleich in ${n} Märkten | Oferta`,
    desc: (b, sz, w, n) => `Preis und Grundpreis für ${b} ${sz} ${w} in den ${n} Märkten, die wir lesen, und welcher am günstigsten ist. Katalogpreise; am günstigsten unter diesen Märkten, nicht in der ganzen Türkei.`,
    lead: (n) => `Wir haben dieses Produkt in ${n} der Märkte gefunden, die wir lesen. Die Preise sind so, wie wir sie aus den Katalogen gelesen haben; am günstigsten heißt: unter diesen Märkten, nicht in der ganzen Türkei.`,
    cols: ['Markt', 'Produkt', 'Preis', 'Grundpreis'],
    cheapest: 'Am günstigsten', range: (lo, hi, d) => `Am günstigsten ${lo}, am teuersten ${hi}: ${d} Unterschied.`,
    pcs: 'Stück',
  },
  fr: {
    nav: 'Prix produit',
    h1: (b, sz, w) => `prix ${b} ${sz} ${w}`,
    title: (b, sz, w, n) => `Prix ${b} ${sz} ${w} — comparaison dans ${n} magasins | Oferta`,
    desc: (b, sz, w, n) => `Prix et prix unitaire de ${b} ${sz} ${w} dans les ${n} magasins que nous lisons, et lequel est le moins cher. Prix de catalogue ; le moins cher parmi ces magasins, pas dans toute la Turquie.`,
    lead: (n) => `Nous avons trouvé ce produit dans ${n} des magasins que nous lisons. Les prix sont ceux lus dans les catalogues ; le moins cher l\u2019est parmi ces magasins, pas dans toute la Turquie.`,
    cols: ['Enseigne', 'Produit', 'Prix', 'Prix unitaire'],
    cheapest: 'Le moins cher', range: (lo, hi, d) => `Le moins cher ${lo}, le plus cher ${hi} : ${d} d\u2019écart.`,
    pcs: 'pièce',
  },
  es: {
    nav: 'Precio de producto',
    h1: (b, sz, w) => `precio de ${b} ${sz} ${w}`,
    title: (b, sz, w, n) => `Precio de ${b} ${sz} ${w} — comparado en ${n} tiendas | Oferta`,
    desc: (b, sz, w, n) => `Precio y precio por unidad de ${b} ${sz} ${w} en las ${n} tiendas que leemos, y cuál es la más barata. Precios de catálogo; la más barata entre estas tiendas, no en toda Turquía.`,
    lead: (n) => `Hemos encontrado este producto en ${n} de las tiendas que leemos. Los precios son los leídos en los catálogos; el más barato lo es entre estas tiendas, no en toda Turquía.`,
    cols: ['Tienda', 'Producto', 'Precio', 'Precio por unidad'],
    cheapest: 'Más barato', range: (lo, hi, d) => `Más barato ${lo}, más caro ${hi}: ${d} de diferencia.`,
    pcs: 'unidad',
  },
  fa: {
    nav: 'قیمت محصول',
    h1: (b, sz, w) => `قیمت ${b} ${sz} ${w}`,
    title: (b, sz, w, n) => `قیمت ${b} ${sz} ${w} — مقایسه در ${n} فروشگاه | Oferta`,
    desc: (b, sz, w, n) => `قیمت و قیمت واحد ${b} ${sz} ${w} در ${n} فروشگاهی که می‌خوانیم، و کدام ارزان‌تر است. قیمت کاتالوگ؛ ارزان‌ترین میان همین فروشگاه‌ها، نه در تمام ترکیه.`,
    lead: (n) => `این محصول را در ${n} فروشگاه از فروشگاه‌هایی که می‌خوانیم پیدا کردیم. قیمت‌ها همان‌طور که از کاتالوگ خواندیم؛ ارزان‌ترین یعنی میان همین فروشگاه‌ها، نه در تمام ترکیه.`,
    cols: ['فروشگاه', 'محصول', 'قیمت', 'قیمت واحد'],
    cheapest: 'ارزان‌ترین', range: (lo, hi, d) => `ارزان‌ترین ${lo}، گران‌ترین ${hi}: اختلاف ${d}.`,
    pcs: 'عدد',
  },
  ur: {
    nav: 'مصنوعات کی قیمت',
    h1: (b, sz, w) => `${b} ${sz} ${w} کی قیمت`,
    title: (b, sz, w, n) => `${b} ${sz} ${w} کی قیمت — ${n} اسٹورز میں موازنہ | Oferta`,
    desc: (b, sz, w, n) => `${b} ${sz} ${w} کی قیمت اور فی یونٹ قیمت اُن ${n} اسٹورز میں جو ہم پڑھتے ہیں، اور کون سا سستا ہے۔ کیٹلاگ کی قیمتیں؛ سستا اِنہی اسٹورز میں، پورے ترکی میں نہیں۔`,
    lead: (n) => `یہ مصنوعات ہمیں اُن ${n} اسٹورز میں ملی جو ہم پڑھتے ہیں۔ قیمتیں ویسی ہی ہیں جیسی کیٹلاگ سے پڑھیں؛ سستا اِنہی اسٹورز میں ہے، پورے ترکی میں نہیں۔`,
    cols: ['اسٹور', 'مصنوعات', 'قیمت', 'فی یونٹ قیمت'],
    cheapest: 'سب سے سستا', range: (lo, hi, d) => `سب سے سستا ${lo}، سب سے مہنگا ${hi}: فرق ${d}۔`,
    pcs: 'عدد',
  },
};

const BEST_PAGE = {
  tr: { title: 'Market indirimleri — bu haftanın en yüksek indirimleri | Oferta', desc: 'Bu haftanın market kataloglarındaki en yüksek yüzde indirimleri, birim fiyatıyla birlikte. Küçük pakette büyük yüzde her zaman daha ucuz demek değildir.' },
  en: { title: 'Supermarket discounts — this week\u2019s biggest reductions | Oferta', desc: 'The largest percentage discounts in this week\u2019s supermarket catalogues, each with its unit price, because a big percentage on a small pack is not always the cheaper buy.' },
  ar: { title: 'خصومات المتاجر — أعلى التخفيضات هذا الأسبوع | Oferta', desc: 'أعلى نسب الخصم في كتالوجات المتاجر هذا الأسبوع، ومعها سعر الوحدة، لأن نسبة كبيرة على عبوة صغيرة ليست دائماً الأرخص.' },
  ru: { title: 'Скидки в супермаркетах — самые большие за неделю | Oferta', desc: 'Самые большие скидки в каталогах супермаркетов на этой неделе, с ценой за единицу: большой процент на маленькой упаковке не всегда дешевле.' },
  de: { title: 'Supermarkt-Rabatte — die höchsten dieser Woche | Oferta', desc: 'Die höchsten Rabatte in den Supermarktkatalogen dieser Woche, jeweils mit Grundpreis - ein großer Rabatt auf einer kleinen Packung ist nicht immer der günstigere Kauf.' },
  fr: { title: 'Remises en supermarché — les plus fortes de la semaine | Oferta', desc: 'Les plus fortes remises des catalogues de supermarché de cette semaine, avec leur prix unitaire : un gros pourcentage sur un petit paquet n\u2019est pas toujours l\u2019achat le moins cher.' },
  es: { title: 'Descuentos de supermercado — los mayores de la semana | Oferta', desc: 'Los mayores descuentos de los catálogos de supermercado de esta semana, con su precio por unidad: un gran porcentaje en un paquete pequeño no siempre es la compra más barata.' },
  fa: { title: 'تخفیف‌های سوپرمارکت — بیشترین‌های این هفته | Oferta', desc: 'بیشترین درصدهای تخفیف در کاتالوگ‌های سوپرمارکت این هفته، همراه با قیمت واحد؛ درصد بالا روی بسته کوچک همیشه خرید ارزان‌تر نیست.' },
  ur: { title: 'سپر مارکیٹ رعایتیں — اس ہفتے کی سب سے بڑی | Oferta', desc: 'اس ہفتے کے سپر مارکیٹ کیٹلاگ میں سب سے بڑی فیصد رعایتیں، فی یونٹ قیمت کے ساتھ؛ چھوٹی پیک پر بڑی رعایت ہمیشہ سستا سودا نہیں ہوتا۔' },
};

const CHEAP_COLS = {
  tr: ['Kategori', 'Market', 'Birim fiyat'], en: ['Category', 'Store', 'Unit price'],
  ar: ['القسم', 'المتجر', 'سعر الوحدة'], ru: ['Категория', 'Магазин', 'Цена за единицу'],
  de: ['Kategorie', 'Markt', 'Grundpreis'], fr: ['Rayon', 'Enseigne', 'Prix unitaire'],
  es: ['Sección', 'Cadena', 'Precio unitario'], fa: ['دسته', 'فروشگاه', 'قیمت واحد'],
  ur: ['شعبہ', 'اسٹور', 'فی یونٹ قیمت'],
};
const CHEAP_PAGE = {
  tr: {
    nav: 'En ucuz market',
    h1: 'En ucuz market — hangi kategoride kim daha ucuz',
    title: 'En ucuz market — kategorilere göre karşılaştırma | Oferta',
    lead: 'Her kategoride birim fiyatı en düşük olan market: kilo, litre veya adet başına ortalama. Ortalama o marketin o kategorideki ürünlerinden; en az beş marketin bulunduğu kategoriler gösterilir. Fiyatlar katalogdan, bugünün rafı değil.',
    desc: 'Hangi market hangi kategoride daha ucuz: kilo, litre ve adet başına ortalama birim fiyatla kategorilere göre market karşılaştırması.',
    units: { kg: 'kilo', L: 'litre', adet: 'adet' }, products: 'ürün',
  },
  en: {
    nav: 'Cheapest supermarket',
    h1: 'Cheapest supermarket — which chain is cheaper in each aisle',
    title: 'Cheapest supermarket by category — unit price comparison | Oferta',
    lead: 'The chain with the lowest unit price in each aisle: the average per kilo, per litre or per piece. The average comes from that chain\u2019s own products in that aisle, and only aisles with at least five chains are shown. Catalogue prices, not today\u2019s shelf.',
    desc: 'Which supermarket is cheaper in each aisle: chains compared by average unit price per kilo, per litre and per piece.',
    units: { kg: 'kilo', L: 'litre', adet: 'item' }, products: 'products',
  },
  ar: {
    nav: 'أرخص متجر',
    h1: 'أرخص متجر — من الأرخص في كل قسم',
    title: 'أرخص متجر لكل قسم — مقارنة سعر الوحدة | Oferta',
    lead: 'المتجر صاحب أقل سعر وحدة في كل قسم: المتوسط لكل كيلو أو لتر أو قطعة. المتوسط من منتجات المتجر نفسه في ذلك القسم، ولا نعرض إلا الأقسام التي فيها خمسة متاجر على الأقل. أسعار كتالوج، لا رف اليوم.',
    desc: 'أي متجر أرخص في كل قسم: مقارنة السلاسل بمتوسط سعر الوحدة لكل كيلو ولتر وقطعة.',
    units: { kg: 'كيلو', L: 'لتر', adet: 'قطعة' }, products: 'منتجاً',
  },
  ru: {
    nav: 'Самый дешёвый магазин',
    h1: 'Самый дешёвый магазин — где дешевле в каждой категории',
    title: 'Самый дешёвый магазин по категориям — цена за единицу | Oferta',
    lead: 'В каждой категории — сеть с самой низкой ценой за единицу: в среднем за килограмм, литр или штуку. Среднее считается по товарам этой сети в этой категории; показаны только категории, где есть не меньше пяти сетей. Цены из каталога, не с полки сегодня.',
    desc: 'Где дешевле в каждой категории: сети сравниваются по средней цене за килограмм, литр и штуку.',
    units: { kg: 'кг', L: 'л', adet: 'шт' }, products: 'товаров',
  },
  de: {
    nav: 'Günstigster Supermarkt',
    h1: 'Günstigster Supermarkt — wer ist in welcher Kategorie billiger',
    title: 'Günstigster Supermarkt je Kategorie — Grundpreisvergleich | Oferta',
    lead: 'Die Kette mit dem niedrigsten Grundpreis in jeder Kategorie: im Schnitt pro Kilo, pro Liter oder pro Stück. Der Schnitt kommt aus den eigenen Produkten dieser Kette in dieser Kategorie; gezeigt werden nur Kategorien mit mindestens fünf Ketten. Katalogpreise, nicht das Regal von heute.',
    desc: 'Welcher Supermarkt in welcher Kategorie günstiger ist: Ketten im Vergleich nach durchschnittlichem Grundpreis pro Kilo, Liter und Stück.',
    units: { kg: 'Kilo', L: 'Liter', adet: 'Stück' }, products: 'Produkte',
  },
  fr: {
    nav: 'Supermarché le moins cher',
    h1: 'Supermarché le moins cher — qui est moins cher dans chaque rayon',
    title: 'Supermarché le moins cher par rayon — comparaison au prix unitaire | Oferta',
    lead: 'L\u2019enseigne au prix unitaire le plus bas dans chaque rayon : en moyenne au kilo, au litre ou à la pièce. La moyenne vient des produits de cette enseigne dans ce rayon, et seuls les rayons avec au moins cinq enseignes sont affichés. Prix de catalogue, pas le rayon d\u2019aujourd\u2019hui.',
    desc: 'Quelle enseigne est la moins chère dans chaque rayon : comparaison au prix unitaire moyen au kilo, au litre et à la pièce.',
    units: { kg: 'kilo', L: 'litre', adet: 'pièce' }, products: 'produits',
  },
  es: {
    nav: 'Supermercado más barato',
    h1: 'Supermercado más barato — quién es más barato en cada sección',
    title: 'Supermercado más barato por sección — comparación por precio unitario | Oferta',
    lead: 'La cadena con el precio unitario más bajo en cada sección: la media por kilo, por litro o por unidad. La media sale de los productos de esa cadena en esa sección, y solo se muestran secciones con al menos cinco cadenas. Precios de catálogo, no la estantería de hoy.',
    desc: 'Qué supermercado es más barato en cada sección: cadenas comparadas por precio unitario medio por kilo, litro y unidad.',
    units: { kg: 'kilo', L: 'litro', adet: 'unidad' }, products: 'productos',
  },
  fa: {
    nav: 'ارزان‌ترین فروشگاه',
    h1: 'ارزان‌ترین فروشگاه — در هر دسته کدام ارزان‌تر است',
    title: 'ارزان‌ترین فروشگاه در هر دسته — مقایسه قیمت واحد | Oferta',
    lead: 'در هر دسته، زنجیره‌ای با کمترین قیمت واحد: میانگین برای هر کیلو، هر لیتر یا هر عدد. میانگین از محصولات همان زنجیره در همان دسته گرفته می‌شود و فقط دسته‌هایی نشان داده می‌شود که دست‌کم پنج زنجیره دارند. قیمت کاتالوگ، نه قفسه امروز.',
    desc: 'کدام فروشگاه در هر دسته ارزان‌تر است: مقایسه زنجیره‌ها با میانگین قیمت واحد برای هر کیلو، لیتر و عدد.',
    units: { kg: 'کیلو', L: 'لیتر', adet: 'عدد' }, products: 'محصول',
  },
  ur: {
    nav: 'سب سے سستا اسٹور',
    h1: 'سب سے سستا اسٹور — کس شعبے میں کون سستا ہے',
    title: 'ہر شعبے میں سب سے سستا اسٹور — فی یونٹ قیمت کا موازنہ | Oferta',
    lead: 'ہر شعبے میں سب سے کم فی یونٹ قیمت والی زنجیر: فی کلو، فی لیٹر یا فی عدد اوسط۔ اوسط اُسی زنجیر کی اُس شعبے کی مصنوعات سے، اور صرف وہ شعبے دکھائے جاتے ہیں جن میں کم از کم پانچ زنجیریں ہوں۔ کیٹلاگ کی قیمتیں، آج کا شیلف نہیں۔',
    desc: 'کون سا اسٹور کس شعبے میں سستا ہے: فی کلو، فی لیٹر اور فی عدد اوسط قیمت سے زنجیروں کا موازنہ۔',
    units: { kg: 'کلو', L: 'لیٹر', adet: 'عدد' }, products: 'مصنوعات',
  },
};

// The week's catalogues, one page that is about this week and nothing else: which
// store, the catalogue's own name, how many products, when we read it, and the biggest
// discounts of the week. /stores/ is the standing index of stores; this page moves with
// the week, which is why it is not a copy of it.
// The link from the catalogue hub into the list chain, in the page's language.
const ALL_OFFERS = {
  tr: 'Tüm fırsatlar — hepsi tek listede',
  en: 'All offers, in one list',
  ar: 'كل العروض في قائمة واحدة',
  ru: 'Все акции одним списком',
  de: 'Alle Angebote in einer Liste',
  fr: 'Toutes les offres, en une liste',
  es: 'Todas las ofertas, en una lista',
  fa: 'همه پیشنهادها در یک فهرست',
  ur: 'تمام آفرز ایک فہرست میں',
};
const AKTUEL_T = {
  tr: {
    nav: 'Aktüel kataloglar',
    h1: (w) => `Aktüel kataloglar — ${w}`,
    title: (w) => `Aktüel kataloglar — ${w} | Oferta`,
    lead: 'Bu hafta okuduğumuz kataloglar: hangi market, kataloğun kendi adı, kaç ürün ve ne zaman okundu. Her satır o marketin sayfasına gider; aşağıda haftanın en yüksek indirimleri var.',
    desc: (w) => `Bu haftanın (${w}) aktüel katalogları: marketler, katalog adları, ürün sayıları ve okunma zamanı.`,
    note: (c, d) => `${c} · okundu ${d}`,
    topTitle: 'Haftanın en yüksek indirimleri',
  },
  en: {
    nav: 'Weekly catalogues',
    h1: (w) => `This week's catalogues — ${w}`,
    title: (w) => `This week's catalogues — ${w} | Oferta`,
    lead: 'The catalogues we read this week: which store, the catalogue\u2019s own name, how many products and when we read it. Each row leads to that store\u2019s page; the biggest discounts of the week are below.',
    desc: (w) => `This week's catalogues (${w}): stores, catalogue names, product counts and when we read them.`,
    note: (c, d) => `${c} · read ${d}`,
    topTitle: 'Biggest discounts this week',
  },
  ar: {
    nav: 'كتالوجات الأسبوع',
    h1: (w) => `كتالوجات الأسبوع — ${w}`,
    title: (w) => `كتالوجات الأسبوع — ${w} | Oferta`,
    lead: 'الكتالوجات التي قرأناها هذا الأسبوع: أي متجر، اسم الكتالوج، عدد المنتجات، ووقت القراءة. كل سطر يذهب إلى صفحة المتجر، وأسفل الصفحة أعلى الخصومات.',
    desc: (w) => `كتالوجات هذا الأسبوع (${w}): المتاجر وأسماء الكتالوجات وعدد المنتجات ووقت القراءة.`,
    note: (c, d) => `${c} · قُرئ ${d}`,
    topTitle: 'أعلى الخصومات هذا الأسبوع',
  },
  ru: {
    nav: 'Каталоги недели',
    h1: (w) => `Каталоги этой недели — ${w}`,
    title: (w) => `Каталоги этой недели — ${w} | Oferta`,
    lead: 'Каталоги, которые мы прочитали на этой неделе: какой магазин, название каталога, сколько товаров и когда прочитано. Каждая строка ведёт на страницу магазина; ниже самые большие скидки недели.',
    desc: (w) => `Каталоги этой недели (${w}): магазины, названия каталогов, число товаров и время чтения.`,
    note: (c, d) => `${c} · прочитано ${d}`,
    topTitle: 'Самые большие скидки недели',
  },
  de: {
    nav: 'Wochenkataloge',
    h1: (w) => `Kataloge dieser Woche — ${w}`,
    title: (w) => `Kataloge dieser Woche — ${w} | Oferta`,
    lead: 'Die Kataloge, die wir diese Woche gelesen haben: welcher Markt, der eigene Name des Katalogs, wie viele Produkte und wann gelesen. Jede Zeile führt zur Seite des Marktes; unten stehen die höchsten Rabatte der Woche.',
    desc: (w) => `Die Kataloge dieser Woche (${w}): Märkte, Katalognamen, Produktzahlen und Lesezeitpunkt.`,
    note: (c, d) => `${c} · gelesen ${d}`,
    topTitle: 'Höchste Rabatte dieser Woche',
  },
  fr: {
    nav: 'Catalogues de la semaine',
    h1: (w) => `Catalogues de la semaine — ${w}`,
    title: (w) => `Catalogues de la semaine — ${w} | Oferta`,
    lead: 'Les catalogues que nous avons lus cette semaine : quelle enseigne, le nom du catalogue, combien de produits et quand nous l\u2019avons lu. Chaque ligne mène à la page de l\u2019enseigne ; plus bas, les plus fortes remises de la semaine.',
    desc: (w) => `Les catalogues de cette semaine (${w}) : enseignes, noms des catalogues, nombre de produits et date de lecture.`,
    note: (c, d) => `${c} · lu ${d}`,
    topTitle: 'Plus fortes remises de la semaine',
  },
  es: {
    nav: 'Catálogos de la semana',
    h1: (w) => `Catálogos de la semana — ${w}`,
    title: (w) => `Catálogos de la semana — ${w} | Oferta`,
    lead: 'Los catálogos que hemos leído esta semana: qué tienda, el nombre del catálogo, cuántos productos y cuándo lo leímos. Cada fila lleva a la página de la tienda; abajo están los mayores descuentos de la semana.',
    desc: (w) => `Los catálogos de esta semana (${w}): tiendas, nombres de catálogo, número de productos y fecha de lectura.`,
    note: (c, d) => `${c} · leído ${d}`,
    topTitle: 'Mayores descuentos de la semana',
  },
  fa: {
    nav: 'کاتالوگ‌های هفته',
    h1: (w) => `کاتالوگ‌های این هفته — ${w}`,
    title: (w) => `کاتالوگ‌های این هفته — ${w} | Oferta`,
    lead: 'کاتالوگ‌هایی که این هفته خواندیم: کدام فروشگاه، نام خود کاتالوگ، چند محصول و چه زمانی خوانده شد. هر سطر به صفحه همان فروشگاه می‌رود؛ پایین‌تر بیشترین تخفیف‌های هفته است.',
    desc: (w) => `کاتالوگ‌های این هفته (${w}): فروشگاه‌ها، نام کاتالوگ‌ها، تعداد محصول و زمان خواندن.`,
    note: (c, d) => `${c} · خوانده‌شده ${d}`,
    topTitle: 'بیشترین تخفیف‌های این هفته',
  },
  ur: {
    nav: 'ہفتے کے کیٹلاگ',
    h1: (w) => `اس ہفتے کے کیٹلاگ — ${w}`,
    title: (w) => `اس ہفتے کے کیٹلاگ — ${w} | Oferta`,
    lead: 'وہ کیٹلاگ جو ہم نے اس ہفتے پڑھے: کون سا اسٹور، کیٹلاگ کا اپنا نام، کتنی مصنوعات اور کب پڑھا۔ ہر سطر اُس اسٹور کے صفحے پر جاتی ہے؛ نیچے ہفتے کی سب سے بڑی رعایتیں ہیں۔',
    desc: (w) => `اس ہفتے کے کیٹلاگ (${w}): اسٹور، کیٹلاگ کے نام، مصنوعات کی تعداد اور پڑھنے کا وقت۔`,
    note: (c, d) => `${c} · پڑھا گیا ${d}`,
    topTitle: 'اس ہفتے کی سب سے بڑی رعایتیں',
  },
};

// A store page's title, H1 and description, in the words a shopper actually uses.
// "Aktüel" is how a Turkish shopper searches for a chain's weekly catalogue ("bim
// aktüel", 32 of the queries we rank for), and this page shows exactly that catalogue
// with its prices, so the word is earned rather than sprinkled. It is deliberately not
// used on a price store (shelf prices, no catalogue at all) or on a blocked store (we
// could not read the catalogue this week, so we do not claim to have it). Each language
// says it in its own words: the Turkish keyword helps nobody on /de/.
// The price index page answers "hangi market daha ucuz" - which chain is cheaper - and
// its old title said only "Fiyat endeksi", a term nobody searches. The H1 now says what
// the page does (compare the chains' weekly averages) and the description carries the
// count question the old one left out.
const PRICE_CAT = {
  tr: { h1: 'Market fiyatları karşılaştırma', title: 'Market fiyatları karşılaştırma — fiyat endeksi | Oferta', desc: 'Zincir marketlerin haftalık ortalama fiyatları: hangi market daha ucuz, kaç ürünün ortalaması ve son kaydedilen hafta. Kataloglardan okunur, tahmin eklemeyiz.' },
  en: { h1: 'Supermarket price comparison', title: 'Supermarket price comparison — price index | Oferta', desc: 'Weekly average prices by chain: which supermarket is cheaper, how many products the average covers, and the last recorded week. Read from the catalogues, with no estimates.' },
  ar: { h1: 'مقارنة أسعار المتاجر', title: 'مقارنة أسعار المتاجر — مؤشر الأسعار | Oferta', desc: 'متوسط أسعار السلاسل أسبوعياً: أي متجر أرخص، وكم منتجاً يدخل في المتوسط، وآخر أسبوع مسجّل. مقروءة من الكتالوجات بلا تقديرات.' },
  ru: { h1: 'Сравнение цен в супермаркетах', title: 'Сравнение цен в супермаркетах — индекс цен | Oferta', desc: 'Средние цены сетей за неделю: где дешевле, сколько товаров входит в среднее и последняя записанная неделя. По каталогам, без оценок.' },
  de: { h1: 'Supermarkt-Preisvergleich', title: 'Supermarkt-Preisvergleich — Preisindex | Oferta', desc: 'Wochendurchschnittspreise je Kette: welcher Markt günstiger ist, wie viele Produkte darin stecken und die letzte erfasste Woche. Aus den Katalogen, ohne Schätzungen.' },
  fr: { h1: 'Comparaison des prix en supermarché', title: 'Comparaison des prix en supermarché — indice des prix | Oferta', desc: 'Prix moyens hebdomadaires par enseigne : laquelle est la moins chère, combien de produits entrent dans la moyenne et la dernière semaine enregistrée. Lus dans les catalogues, sans estimation.' },
  es: { h1: 'Comparación de precios de supermercados', title: 'Comparación de precios de supermercados — índice de precios | Oferta', desc: 'Precios medios semanales por cadena: cuál es más barata, cuántos productos entran en la media y la última semana registrada. Leídos de los catálogos, sin estimaciones.' },
  fa: { h1: 'مقایسه قیمت سوپرمارکت‌ها', title: 'مقایسه قیمت سوپرمارکت‌ها — شاخص قیمت | Oferta', desc: 'میانگین قیمت هفتگی هر زنجیره: کدام فروشگاه ارزان‌تر است، میانگین از چند محصول است و آخرین هفته ثبت‌شده. خوانده‌شده از کاتالوگ‌ها، بدون برآورد.' },
  ur: { h1: 'سپر مارکیٹ قیمتوں کا موازنہ', title: 'سپر مارکیٹ قیمتوں کا موازنہ — قیمت کا اشاریہ | Oferta', desc: 'ہر زنجیر کی ہفتہ وار اوسط قیمت: کون سا اسٹور سستا ہے، اوسط کتنی مصنوعات کی ہے اور آخری ریکارڈ شدہ ہفتہ۔ کیٹلاگ سے پڑھی گئی، کوئی اندازہ نہیں۔' },
};

const STORE_CAT = {
  tr: {
    h1: (n) => `${n} aktüel — bu haftanın fırsatları`,
    title: (n, c) => `${n} aktüel katalog — ${c} ürünün fiyatı | Oferta`,
    desc: (n, c, d, plain) => (plain ? `${n} kataloğundaki ${c} ürünün fiyatı ve birim fiyatı; katalog indirim oranı yayınlamıyor. ` : `${n} aktüel kataloğundaki ${c} ürünün fiyatı, indirim oranı ve birim fiyatı. `) + (d ? `Katalog ${d} tarihinde okundu; fiyat o an rafta görünen fiyattır.` : 'Fiyat, kataloğun okunduğu andaki raf fiyatıdır.'),
  },
  en: {
    h1: (n) => `${n} weekly catalogue — this week's deals`,
    title: (n, c) => `${n} weekly catalogue — ${c} products priced | Oferta`,
    desc: (n, c, d, plain) => (plain ? `Price and unit price for ${c} products in ${n}'s catalogue; it publishes no discount rate` : `Price, discount and unit price for ${c} products in ${n}'s weekly catalogue`) + (d ? `, read on ${d}` : '') + `. The price is what the shelf showed when we read it.`,
  },
  ar: {
    h1: (n) => `كتالوج ${n} الأسبوعي — عروض هذا الأسبوع`,
    title: (n, c) => `كتالوج ${n} الأسبوعي — ${c} منتجاً بسعرها | Oferta`,
    desc: (n, c, d, plain) => (plain ? `سعر ${c} منتجاً من كتالوج ${n} مع سعر الوحدة؛ الكتالوج لا ينشر نسبة خصم` : `سعر ${c} منتجاً من كتالوج ${n} الأسبوعي مع نسبة الخصم وسعر الوحدة`) + (d ? `، مقروءة في ${d}` : '') + `. السعر هو ما كان على الرف وقت القراءة.`,
  },
  ru: {
    h1: (n) => `Каталог ${n} на этой неделе — акции недели`,
    title: (n, c) => `Каталог ${n} на этой неделе — цены ${c} товаров | Oferta`,
    desc: (n, c, d, plain) => (plain ? `Цены и цена за единицу для ${c} товаров из каталога ${n}; скидок каталог не публикует` : `Цены, скидки и цена за единицу для ${c} товаров из каталога ${n}`) + (d ? `, прочитано ${d}` : '') + `. Цена та, что была на полке в момент чтения.`,
  },
  de: {
    h1: (n) => `${n}: Wochenkatalog — die Angebote dieser Woche`,
    title: (n, c) => `${n} Wochenkatalog — ${c} Produkte mit Preis | Oferta`,
    desc: (n, c, d, plain) => (plain ? `Preis und Grundpreis für ${c} Produkte aus dem Katalog von ${n}; einen Rabatt weist der Katalog nicht aus` : `Preis, Rabatt und Grundpreis für ${c} Produkte aus dem Wochenkatalog von ${n}`) + (d ? `, gelesen am ${d}` : '') + `. Der Preis ist der, den das Regal beim Lesen zeigte.`,
  },
  fr: {
    h1: (n) => `${n} : catalogue de la semaine — les promos`,
    title: (n, c) => `Catalogue ${n} de la semaine — ${c} produits avec prix | Oferta`,
    desc: (n, c, d, plain) => (plain ? `Prix et prix au kilo ou au litre pour ${c} produits du catalogue de ${n} ; le catalogue n’affiche pas de remise` : `Prix, remise et prix au kilo ou au litre pour ${c} produits du catalogue de la semaine de ${n}`) + (d ? `, lu le ${d}` : '') + `. Le prix est celui affiché en rayon au moment de la lecture.`,
  },
  es: {
    h1: (n) => `${n}: catálogo de la semana — las ofertas`,
    title: (n, c) => `Catálogo de ${n} de la semana — ${c} productos con precio | Oferta`,
    desc: (n, c, d, plain) => (plain ? `Precio y precio por unidad de ${c} productos del catálogo de ${n}; el catálogo no publica descuento` : `Precio, descuento y precio por unidad de ${c} productos del catálogo semanal de ${n}`) + (d ? `, leído el ${d}` : '') + `. El precio es el que mostraba la estantería al leerlo.`,
  },
  fa: {
    h1: (n) => `کاتالوگ هفتگی ${n} — پیشنهادهای این هفته`,
    title: (n, c) => `کاتالوگ هفتگی ${n} — قیمت ${c} محصول | Oferta`,
    desc: (n, c, d, plain) => (plain ? `قیمت و قیمت واحد ${c} محصول از کاتالوگ ${n}؛ کاتالوگ درصد تخفیف منتشر نمی‌کند` : `قیمت، درصد تخفیف و قیمت واحد ${c} محصول از کاتالوگ هفتگی ${n}`) + (d ? `، خوانده‌شده در ${d}` : '') + `. قیمت همان است که هنگام خواندن روی قفسه بود.`,
  },
  ur: {
    h1: (n) => `${n} کا ہفتہ وار کیٹلاگ — اس ہفتے کی آفرز`,
    title: (n, c) => `${n} کا ہفتہ وار کیٹلاگ — ${c} مصنوعات کی قیمت | Oferta`,
    desc: (n, c, d, plain) => (plain ? `${n} کے کیٹلاگ کی ${c} مصنوعات کی قیمت اور فی یونٹ قیمت؛ کیٹلاگ رعایت جاری نہیں کرتا` : `${n} کے ہفتہ وار کیٹلاگ کی ${c} مصنوعات کی قیمت، رعایت اور فی یونٹ قیمت`) + (d ? `، ${d} کو پڑھی گئی` : '') + `۔ قیمت وہی ہے جو پڑھتے وقت شیلف پر تھی۔`,
  },
};

// The same page for a manufacturer's own catalogue: no "weekly" and no "offers", because
// the price is a list price that does not change with a catalogue week. The count and the
// store name are the same two facts the other store pages carry.
const MAKER_STORE = {
  ar: { h1: (n) => `كتالوج ${n} — أسعار قائمة المصنع`, title: (n, c) => `كتالوج ${n} — ${c} منتجاً بسعر قائمة المصنع | Oferta` },
  tr: { h1: (n) => `${n} kataloğu — üretici liste fiyatları`, title: (n, c) => `${n} kataloğu — ${c} ürünün üretici liste fiyatı | Oferta` },
  en: { h1: (n) => `${n} catalogue — manufacturer list prices`, title: (n, c) => `${n} catalogue — ${c} products at manufacturer list price | Oferta` },
  ru: { h1: (n) => `Каталог ${n} — цены производителя`, title: (n, c) => `Каталог ${n} — цены ${c} товаров по прайсу производителя | Oferta` },
  de: { h1: (n) => `${n}: Herstellerkatalog — Listenpreise`, title: (n, c) => `${n} Herstellerkatalog — ${c} Produkte zum Listenpreis | Oferta` },
  fr: { h1: (n) => `${n} : catalogue fabricant — prix catalogue`, title: (n, c) => `Catalogue fabricant ${n} — ${c} produits au prix catalogue | Oferta` },
  es: { h1: (n) => `${n}: catálogo del fabricante — precios de lista`, title: (n, c) => `Catálogo de ${n} — ${c} productos a precio de lista | Oferta` },
  fa: { h1: (n) => `کاتالوگ ${n} — قیمت فهرست کارخانه`, title: (n, c) => `کاتالوگ ${n} — قیمت ${c} محصول به نرخ کارخانه | Oferta` },
  ur: { h1: (n) => `${n} کا کیٹلاگ — فیکٹری لسٹ قیمت`, title: (n, c) => `${n} کا کیٹلاگ — ${c} مصنوعات کی فیکٹری لسٹ قیمت | Oferta` },
};
const storeH1 = (lang, s) => (MAKER.has(s.id)
  ? (MAKER_STORE[lang] || MAKER_STORE.en).h1(s.name)
  : (STORE_CAT[lang] || STORE_CAT.en).h1(s.name));
const storeTitle = (lang, s, count) => (MAKER.has(s.id)
  ? (MAKER_STORE[lang] || MAKER_STORE.en).title(s.name, count)
  : (STORE_CAT[lang] || STORE_CAT.en).title(s.name, count));

// A page's filter rail printed the same thirty numbers on every page: one full pass
// over the catalogue per store, per page. On a 29,000-row catalogue and 4,000 pages
// that is a hundred million comparisons to print thirty integers that did not change
// between them. The values are the same values, computed once.
const STORE_COUNT = new Map(ACTIVE_STORES().map((s) => [s.id, data.offers.reduce((n, o) => n + (o.store === s.id ? 1 : 0), 0)]));
const BAND_COUNT = new Map([30, 40, 50].map((b) => [b, data.offers.reduce((n, o) => n + (Number(o.discount_pct) >= b ? 1 : 0), 0)]));
// ---- page cache ----
// Which pages this build has to render. scripts/pagecache.mjs owns the rules; this is
// what the renderer tells it about each page.
const CACHE_CODE = codeFingerprint();
const CACHE_CONFIG = configFingerprint();
const PAGECACHE = new PageCache({ code: CACHE_CODE.hash, config: CACHE_CONFIG, enabled: process.env.PAGE_CACHE !== '0' }).open();
const ROW_DIGEST = rowDigests(data.offers);
// A row's card says when its own store was last read, and whether that read is old.
// Those two values are per store, so a page's key carries them for the stores it shows
// and not for the ones it does not.
const STORE_STAMP = new Map(ACTIVE_STORES().map((s) => {
  const f = FRESH.find((x) => x.store === s.id) || {};
  return [s.id, (f.stale ? '1' : '0') + '|' + String(lastReadAtOf(s.id) || '')];
}));
// Values every page of the site prints and no row carries: the day the catalogue says
// it was read, the day this build treats as today, the week it covers, the shops that
// exist. They move once a day, not once a store, so they do not defeat reuse.
const DAY_FP = [istDayOf(data.generated_at) || '', TODAY, WEEK_END || '', data.week_label || '', ACTIVE_STORES().map((s) => s.id).join(',')].join('|');
// Counts of the whole catalogue, which the filter rail prints beside every store name.
const COUNTS_FP = [data.offers.length, [...STORE_COUNT].map(([k, v]) => k + ':' + v).join(','), [...BAND_COUNT].map(([k, v]) => k + ':' + v).join(',')].join('|');
// A page that lists the whole catalogue, or counts it, is a page of the catalogue and
// not of one shop: it is rendered every build. They are fifteen pages, and a wrong copy
// of one is the home page.
// scripts/pagecache.mjs names the scope of every page kind and says why. A kind that
// is not named there is rendered every build: a page kind added later cannot inherit a
// key that was never about what it reads.
const UNKNOWN_KINDS = new Set();
const UPDATED_LABEL = {};
const cacheTokens = (lang) => {
  if (!UPDATED_LABEL[lang]) UPDATED_LABEL[lang] = updatedLabel(lang);
  return { pageVersion: PAGE_V, buildStamp: BUILT_AT, updatedLabel: UPDATED_LABEL[lang] };
};
const cacheExtra = (route, offers) => {
  const scope = pageKindScope(route.kind);
  if (scope === 'whole') {
    if (!UNKNOWN_KINDS.has(route.kind)) { UNKNOWN_KINDS.add(route.kind); console.log(`page cache: no scope named for a "${route.kind}" page - it is rendered every build`); }
    return DAY_FP + '|' + COUNTS_FP + '|whole|' + BUILT_AT;
  }
  const stores = [...new Set(offers.map((o) => o.store).filter(Boolean))].sort();
  let extra = DAY_FP + '|' + stores.map((st) => st + '=' + (STORE_STAMP.get(st) || '')).join(',');
  // A page that prints the rail prints a count for every shop in the catalogue.
  if (scope === 'counts') extra += '|counts|' + COUNTS_FP;
  return extra;
};
let pages = 0, reused = 0;
for (const lang of LANGS) {
  const t = T[lang];
  // Every count on a page is written in that page's language from here on.
  setCountLang(lang);
  for (const route of routes) {
    IMG_SEQ = 0; CARD_SEQ = 0;
    if (!writesPage(lang, route)) continue;
    // A store's page 2..N is drawn at the edge from data/idx/store-<id>-<n>.json, the way
    // a category page already is: the rows are written in the order the build sorts them,
    // so the edge slices the same list the file used to hold. These pages were 5,599 of
    // the 19,258 files in the deployment, and they are the only block that grows with a
    // chain's catalogue - forty new offers, nine more files.
    if (route.kind === 'page') continue;
    // fa, de, fr, es and ur carry the pages a visitor lands on, plus one page per store
    // and its pagination: an offer page in those languages exists, so a store breadcrumb
    // that 404s is a dead link on every product. Everything deeper (brand, catalogue,
    // deals band, compare, search) still goes to English in pageShell, because a page
    // per brand and per band in five more languages is 1,381 files a language and that
    // does not fit.
    const offers = route.kind === 'search' ? offersFor(route, lang) : sortOffers(offersFor(route));
    // A page whose rows, store stamps and day are the ones it was rendered from is
    // copied rather than rendered. Nothing below this line can change a page that the
    // key above already covers; a key that misses one input is a stale page, so the
    // inputs are named here and nowhere else.
    const pagePath = pathFor(route, lang);
    // The route's whole identity, not only its path: two routes that write one file are
    // already a fault, and a key built from the path alone would quietly serve one of
    // them for the other instead of showing it.
    const routeId = [pagePath, route.kind, route.store || '', route.slug || '', route.base || '', route.band || '', route.week || '', route.blocked ? 'blocked' : ''].join('|');
    const pageKey = PAGECACHE.key({ lang, routeId, rows: rowsFingerprint(offers, ROW_DIGEST), extra: cacheExtra(route, offers) });
    const cached = PAGECACHE.take(pageKey, cacheTokens(lang));
    if (cached !== null) {
      const cdir = 'dist' + pagePath;
      mkdirSync(cdir, { recursive: true });
      writeFileSync(cdir + 'index.html', cached);
      pages++; reused++;
      if (pages % 5000 === 0) console.log(`pages: ${pages} written, ${Math.round((Date.now() - PHASE0) / 1000)}s`);
      continue;
    }
    let h1 = t.h1, lead = t.lead, title, desc, scope = 'all', body;
    if (route.kind === 'store' && route.blocked) {
      const b = BLOCKED.find((x) => x.id === route.store) || { name: route.store, read: null, stated: null };
      scope = 'store';
      h1 = t.h1store(b.name);
      const nums = b.read != null && b.stated != null;
      lead = lang === 'ar'
        ? (nums ? `قرأنا ${b.read} من ${b.stated} منتجاً ينشرها كتالوج ${b.name} هذا الأسبوع، وهذا لا يكفي لنشر الأسعار. المتجر موجود؛ نحن الذين لم نستطع قراءته هذه المرة.` : `لم نستطع قراءة كتالوج ${b.name} هذا الأسبوع، فلا نعرض له أسعاراً. المتجر موجود؛ نحن الذين لم نستطع قراءته هذه المرة.`)
        : lang === 'tr'
          ? (nums ? `${b.name} kataloğunun bu hafta yayınladığı ${b.stated} üründen ${b.read} tanesini okuyabildik; bu fiyat yayınlamak için yeterli değil. Mağaza yerinde; bu hafta onu okuyamayan biziz.` : `${b.name} kataloğunu bu hafta okuyamadık, bu yüzden fiyat yayınlamıyoruz. Mağaza yerinde; bu hafta onu okuyamayan biziz.`)
          : lang === 'ru'
            ? (nums ? `Мы прочитали ${b.read} из ${b.stated} товаров, которые каталог ${b.name} публикует на этой неделе; этого мало, чтобы публиковать цены. Магазин на месте - прочитать его не удалось нам.` : `Мы не смогли прочитать каталог ${b.name} на этой неделе, поэтому не публикуем его цены. Магазин на месте - прочитать его не удалось нам.`)
            : lang === 'de'
              ? (nums ? `Wir konnten ${b.read} der ${b.stated} Produkte lesen, die der Katalog von ${b.name} diese Woche nennt; das reicht nicht, um Preise zu veröffentlichen. Der Markt ist da - lesen konnten wir ihn nicht.` : `Wir konnten den Katalog von ${b.name} diese Woche nicht lesen und veröffentlichen deshalb keine Preise. Der Markt ist da - lesen konnten wir ihn nicht.`)
              : lang === 'fr'
                ? (nums ? `Nous avons pu lire ${b.read} des ${b.stated} produits annoncés par le catalogue de ${b.name} cette semaine ; ce n'est pas assez pour publier des prix. Le magasin existe - c'est nous qui n'avons pas pu le lire.` : `Nous n'avons pas pu lire le catalogue de ${b.name} cette semaine, donc nous ne publions pas ses prix. Le magasin existe - c'est nous qui n'avons pas pu le lire.`)
                : lang === 'es'
                  ? (nums ? `Pudimos leer ${b.read} de los ${b.stated} productos que anuncia el catálogo de ${b.name} esta semana; no basta para publicar precios. La tienda existe: no pudimos leerla nosotros.` : `No pudimos leer el catálogo de ${b.name} esta semana, así que no publicamos sus precios. La tienda existe: no pudimos leerla nosotros.`)
                  : lang === 'ur'
                    ? (nums ? `${b.name} کے کیٹلاگ نے اس ہفتے جو ${b.stated} پروڈکٹس بتائے ہیں اُن میں سے ${b.read} پڑھ سکے؛ یہ قیمتیں شائع کرنے کے لیے کافی نہیں۔ دکان موجود ہے، نہ پڑھ سکنے والے ہم ہیں۔` : `ہم اس ہفتے ${b.name} کا کیٹلاگ نہیں پڑھ سکے، اس لیے اُس کی قیمتیں شائع نہیں کر رہے۔ دکان موجود ہے، نہ پڑھ سکنے والے ہم ہیں۔`)
                    : lang === 'fa'
                      ? (nums ? `از ${b.stated} محصولی که کاتالوگ ${b.name} این هفته اعلام کرده، ${b.read} مورد را خواندیم؛ این برای انتشار قیمت کافی نیست. فروشگاه هست - ما نتوانستیم بخوانیم.` : `کاتالوگ ${b.name} را این هفته نتوانستیم بخوانیم، پس قیمتی منتشر نمی‌کنیم. فروشگاه هست - ما نتوانستیم بخوانیم.`)
                      : (nums ? `We read ${b.read} of the ${b.stated} products ${b.name}'s own catalogue states this week, which is not enough to publish prices. The shop is there; we are the ones who could not read it.` : `We could not read ${b.name}'s catalogue this week, so we are not publishing its prices. The shop is there; we are the ones who could not read it.`);
      title = `${h1} — ${BRAND[lang]}`;
      desc = lead;
      body = `<p class="lead">${esc(lead)}</p>`;
    } else if (route.kind === 'deals') {
      scope = 'deals';
      h1 = lang === 'ar' ? `خصومات \u2066${route.band}%\u2069 وأكثر` : lang === 'tr' ? `%${route.band} ve üzeri indirimler` : lang === 'ru' ? `Скидки ${route.band}% и больше` : lang === 'de' ? `${route.band} % Rabatt und mehr` : lang === 'fr' ? `À partir de ${route.band} % de remise` : lang === 'es' ? `${route.band}% de descuento o más` : lang === 'ur' ? `\u2066${route.band}%\u2069 یا زیادہ رعایت` : lang === 'fa' ? `تخفیف‌های \u2066${route.band}%\u2069 و بیشتر` : `${route.band}% off and more`;
      lead = lang === 'ar'
        ? `كل عرض هذا الأسبوع بخصم \u2066${route.band}%\u2069 أو أكثر، مرتباً بالأنسب. صفحة ثابتة تعمل بلا جافاسكربت.`
        : lang === 'tr'
          ? `Bu hafta %${route.band} ve üzeri indirimli tüm fırsatlar, öne çıkanlar önce. JavaScript gerekmeyen sabit sayfa.`
          : lang === 'es' ? `Todas las ofertas de esta semana con un ${route.band}% de descuento o más, la mejor coincidencia primero. Una página estática que funciona sin JavaScript.` : lang === 'ur' ? `اس ہفتے کی تمام آفرز جن پر \u2066${route.band}%\u2069 یا زیادہ رعایت ہے، بہترین مماثلت پہلے۔ ایسا صفحہ جو جاوا اسکرپٹ کے بغیر چلتا ہے۔` : lang === 'fa' ? `همه پیشنهادهای این هفته با تخفیف \u2066${route.band}%\u2069 یا بیشتر، بهترین تطابق اول. صفحه‌ای ثابت که بدون جاوااسکریپت کار می‌کند.` : `Every offer this week at ${route.band}% off or more, best matches first. A static page that works without JavaScript.`;
      title = `${h1} — ${BRAND[lang]}`;
      desc = lead;
    } else if (route.kind === 'searchIndex') {
      scope = 'searchIndex';
      h1 = lang === 'ar' ? 'ابحث في العروض' : lang === 'tr' ? 'Fırsatlarda ara' : lang === 'ru' ? 'Поиск по акциям' : lang === 'de' ? 'Die Angebote durchsuchen' : lang === 'fr' ? 'Rechercher dans les offres' : lang === 'es' ? 'Buscar en las ofertas' : lang === 'ur' ? 'آفرز میں تلاش' : lang === 'fa' ? 'جست‌وجو در پیشنهادها' : 'Search the offers';
      lead = lang === 'ar'
        ? 'ابحث باسم المنتج. الصفحات أدناه هي أكثر ما يُطلب، وكل واحدة منها صفحة كاملة تعمل بلا جافاسكربت.'
        : lang === 'tr'
          ? 'Ürün adıyla arayın. Aşağıdaki sayfalar en çok arananlar; her biri JavaScript olmadan da çalışan tam bir sayfa.'
          : lang === 'es' ? 'Busque por nombre de producto. Las páginas de abajo son las más pedidas, y cada una es una página completa que funciona sin JavaScript.' : lang === 'ur' ? 'پروڈکٹ کے نام سے تلاش کریں۔ نیچے کے صفحات سب سے زیادہ مانگے جانے والے ہیں، اور ہر ایک مکمل صفحہ ہے جو جاوا اسکرپٹ کے بغیر چلتا ہے۔' : lang === 'fa' ? 'با نام محصول جست‌وجو کنید. صفحه‌های زیر پرجست‌وجوترین‌ها هستند و هر کدام صفحه‌ای کامل است که بدون جاوااسکریپت کار می‌کند.' : 'Search by product name. The pages below are the most requested ones, and each is a full page that works without JavaScript.';
      title = `${h1} — ${BRAND[lang]}`;
      desc = lead;
    } else if (route.kind === 'search') {
      scope = 'search';
      const w = route.q[lang] || route.q.tr;
      h1 = lang === 'ar' ? `عروض «${w}»` : lang === 'tr' ? `«${w}» fırsatları` : lang === 'de' ? `Angebote für „${w}“` : lang === 'fr' ? `Offres « ${w} »` : lang === 'es' ? `Ofertas de «${w}»` : lang === 'ur' ? `«${w}» کی آفرز` : lang === 'fa' ? `پیشنهادهای «${w}»` : `“${w}” offers`;
      lead = lang === 'ar'
        ? `كل عرض هذا الأسبوع يطابق «${w}»، مرتباً بالأقرب. صفحة ثابتة تعمل بلا جافاسكربت.`
        : lang === 'tr'
          ? `Bu hafta «${w}» ile eşleşen tüm fırsatlar, en yakın eşleşme önce. JavaScript gerekmeyen sabit sayfa.`
          : lang === 'es' ? `Todas las ofertas de esta semana que coinciden con «${w}», la coincidencia más cercana primero. Una página estática que funciona sin JavaScript.` : lang === 'ur' ? `اس ہفتے کی وہ تمام آفرز جو «${w}» سے مماثل ہیں، قریب ترین مماثلت پہلے۔ ایسا صفحہ جو جاوا اسکرپٹ کے بغیر چلتا ہے۔` : lang === 'fa' ? `همه پیشنهادهای این هفته که با «${w}» مطابقت دارند، نزدیک‌ترین تطابق اول. صفحه‌ای ثابت که بدون جاوااسکریپت کار می‌کند.` : `Every offer this week matching “${w}”, closest match first. A static page that works without JavaScript.`;
      title = `${h1} — ${BRAND[lang]}`;
      desc = lead;
    } else if (route.kind === 'baskets') {
      scope = 'baskets';
      h1 = t.baskets;
      lead = t.basketsLead;
      title = `${h1} — ${BRAND[lang]}`;
      desc = lead;
    } else if (route.kind === 'brand') {
      scope = 'brand';
      const b = BRAND_BY_SLUG.get(route.slug);
      h1 = b ? b.name : route.slug;
      lead = lang === 'ar' ? `كل عروض ${h1} هذا الأسبوع (${b ? b.offers.length : 0}).` : lang === 'tr' ? `Bu hafta ${h1} ürünlerinin tüm fırsatları (${b ? b.offers.length : 0}).` : lang === 'de' ? `Alle Angebote von ${h1} dieser Woche (${b ? b.offers.length : 0}).` : lang === 'fr' ? `Toutes les offres ${h1} de cette semaine (${b ? b.offers.length : 0}).` : lang === 'es' ? `Todas las ofertas de ${h1} esta semana (${b ? b.offers.length : 0}).` : lang === 'ur' ? `اس ہفتے ${h1} کی تمام آفرز (${b ? b.offers.length : 0})۔` : lang === 'fa' ? `همه پیشنهادهای ${h1} در این هفته (${b ? b.offers.length : 0}).` : `Every ${h1} offer this week (${b ? b.offers.length : 0}).`;
      title = `${h1} — ${BRAND[lang]}`;
      desc = lead;
    } else if (route.kind === 'compareHub') {
      // One page that lists every product two or more chains are selling this week, and
      // links to its comparison page. The comparison pages existed but nothing linked
      // to them from one place: the only way in was the button on an offer page, so a
      // crawler found them only if it happened to land on that product first.
      scope = 'compareHub';
      const ct = COMPARE_T[lang] || COMPARE_T.en;
      h1 = ct.title;
      const groups = [...COMPARE_BY_SLUG.values()].sort((a, b) => b.stores.size - a.stores.size || a.offers[0].title.localeCompare(b.offers[0].title));
      lead = lang === 'ar'
        ? `${groups.length} منتج بيتباع في أكتر من متجر الأسبوع ده، وكل واحد بلينك لمقارنة أسعاره.`
        : lang === 'tr'
          ? `Bu hafta birden fazla markette satılan ${groups.length} ürün; her biri fiyat karşılaştırmasına bağlantılı.`
          : lang === 'ru'
            ? `${groups.length} товаров продаются более чем в одном магазине; у каждого ссылка на сравнение цен.`
            : lang === 'es' ? `${groups.length} productos se venden en más de una tienda esta semana, cada uno con un enlace a su comparación de precios.` : lang === 'ur' ? `اس ہفتے ${groups.length} پروڈکٹس ایک سے زیادہ اسٹور پر بکتے ہیں، ہر ایک قیمت کے موازنے کے لنک کے ساتھ۔` : lang === 'fa' ? `${groups.length} محصول این هفته در بیش از یک فروشگاه فروخته می‌شود، هر کدام با پیوندی به مقایسه قیمتش.` : `${groups.length} products are sold by more than one shop this week, each with a link to its price comparison.`;
      title = `${h1} — ${BRAND[lang]}`;
      desc = lead;
      body = groups.length
        ? `<ul class="store-list">${groups.map((g) => {
            const first = g.offers[0];
            const low = first.price;
            return `<li><a href="${esc(pathFor({ kind: 'compare', slug: g.slug }, lang))}"><b>${esc(first.title)}</b><span class="n">${g.stores.size}</span></a><p>${esc(money(low, lang))} · ${esc(String(g.stores.size))} ${lang === 'ar' ? 'متاجر' : lang === 'tr' ? 'market' : lang === 'ru' ? 'магазина' : lang === 'es' ? 'tiendas' : lang === 'ur' ? 'اسٹورز' : lang === 'fa' ? 'فروشگاه' : 'shops'}</p></li>`;
          }).join('')}</ul>`
        : `<p class="lead">${esc(ct.none)}</p>`;
    } else if (route.kind === 'compare') {
      scope = 'compare';
      const cg = COMPARE_BY_SLUG.get(route.slug);
      const ct = COMPARE_T[lang] || COMPARE_T.en;
      h1 = cg && cg.offers[0] ? cg.offers[0].title : ct.title;
      lead = ct.title + ' — ' + (cg ? cg.stores.size : 0) + ' ' + (lang === 'ar' ? 'متاجر' : lang === 'tr' ? 'market' : lang === 'ru' ? 'магазина' : lang === 'es' ? 'tiendas' : lang === 'ur' ? 'اسٹورز' : lang === 'fa' ? 'فروشگاه' : 'shops');
      title = `${h1} — ${BRAND[lang]}`;
      desc = lead;
    } else if (route.kind === 'stores') {
      // Every chain we read, as one page of plain HTML links. This is the crawl door:
      // a store's offers used to be reachable only from the home page's store row and
      // the More menu, and the audit on 21 Dec found ten pages indexed out of 15,449
      // with none of them from the sitemap. A list of links to every store, linked
      // from the header and the footer, gives a crawler a way in that does not depend
      // on JavaScript or on a menu that opens.
      scope = 'stores';
      h1 = t.allStores;
      const storeCount = ACTIVE_STORES().length;
      lead = lang === 'ar'
        ? `كل المتاجر اللي بنقرا كتالوجاتها (${storeCount})، وكل واحد بلينك لصفحة عروضه.`
        : lang === 'tr'
          ? `Kataloglarını okuduğumuz tüm marketler (${storeCount}), her biri fırsat sayfasına bağlantılı.`
          : lang === 'ru'
            ? `Все магазины, чьи каталоги мы читаем (${storeCount}), каждый со ссылкой на свои акции.`
            : lang === 'es' ? `Todas las tiendas cuyo catálogo leemos (${storeCount}), cada una con un enlace a sus propias ofertas.` : lang === 'ur' ? `وہ تمام اسٹورز جن کا کیٹلاگ ہم پڑھتے ہیں (${storeCount})، ہر ایک اپنی آفرز کے لنک کے ساتھ۔` : lang === 'fa' ? `همه فروشگاه‌هایی که کاتالوگشان را می‌خوانیم (${storeCount})، هر کدام با پیوندی به پیشنهادهای خودش.` : `Every store whose catalogue we read (${storeCount}), each with a link to its own offers.`;
      title = `${h1} — ${BRAND[lang]}`;
      desc = lead;
      const rows = ACTIVE_STORES().map((st) => {
        const n = data.offers.filter((o) => o.store === st.id).length;
        const note = (st.catalogNote && st.catalogNote[lang]) || '';
        return `<li><a href="${esc(pathFor({ kind: 'store', store: st.id }, lang))}"><b>${esc(st.name)}</b><span class="n">${n}</span></a><p>${esc(note)}</p></li>`;
      }).join('');
      // The crawl path into the catalogue: /<lang>/page/2/ is the second page of the one
      // ordered list every offer sits on, and the chain carries rel=next to the last page.
      // The hub that people land on linked none of it, so the list was 672 pages deep and
      // reachable only from the home page's next arrow.
      const listPage = (n) => `${lang === 'ar' ? '' : '/' + lang}/page/${n}/`;
      body = `<ul class="store-list">${rows}</ul>`
        + `<p class="backlink"><a href="${esc(listPage(2))}">${esc(ALL_OFFERS[lang] || ALL_OFFERS.en)}</a></p>`;
    } else if (route.kind === 'best') {
      scope = 'best';
      const bt = BEST_PAGE[lang] || BEST_PAGE.en;
      h1 = t.bestDeals;
      lead = t.bestLead;
      title = bt.title;
      desc = bt.desc.slice(0, 300);
    } else if (route.kind === 'drops') {
      scope = 'drops';
      const dt = DROPS_T[lang] || DROPS_T.en;
      h1 = dt.name;
      lead = dt.lead;
      title = `${h1} — ${BRAND[lang]}`;
      desc = lead;
    } else if (route.kind === 'monthly') {
      scope = 'monthly';
      const pc = PRICE_CAT[lang] || PRICE_CAT.en;
      h1 = pc.h1;
      lead = t.priceIndexLead;
      title = pc.title;
      desc = pc.desc.slice(0, 300);
    } else if (route.kind === 'page') {
      // A paginated page keeps the scope of the list it belongs to. Without the cat
      // case, page 2 of a category shipped with scope 'all': the grid carried no
      // data-scope-cat, so the client's own Load more and every chip on that page
      // rendered the first offers of the whole catalogue under a title and canonical
      // that said "Snacks page 2".
      scope = route.base === 'store' ? 'store' : route.base === 'cat' ? 'cat' : 'all';
      const st2 = route.base === 'store' ? storeMeta(route.store) : null;
      // Page 2 of a category names the category, not "all offers": it is the aisle's
      // own second page, and its title is what a searcher sees.
      const cat2 = route.base === 'cat' ? (CAT_BY_SLUG[route.slug] ? CAT_BY_SLUG[route.slug][lang] : route.slug) : null;
      const total2 = route.base === 'store' ? data.offers.filter((o) => o.store === route.store).length
        : route.base === 'cat' ? data.offers.filter((o) => o.category === route.slug).length
        : data.offers.length;
      const pages = pageCountOf(total2);
      h1 = st2
        ? (lang === 'ar' ? `عروض ${st2.name} - صفحة ${route.n}` : lang === 'tr' ? `${st2.name} fırsatları - sayfa ${route.n}` : lang === 'de' ? `Angebote von ${st2.name} - Seite ${route.n}` : lang === 'fr' ? `Offres de ${st2.name} - page ${route.n}` : lang === 'es' ? `Ofertas de ${st2.name} - página ${route.n}` : lang === 'ur' ? `${st2.name} کی آفرز - صفحہ ${route.n}` : lang === 'fa' ? `پیشنهادهای ${st2.name} - صفحه ${route.n}` : `${st2.name} offers - page ${route.n}`)
        : cat2
          ? (lang === 'ar' ? `عروض ${cat2} - صفحة ${route.n}` : lang === 'tr' ? `${cat2} fırsatları - sayfa ${route.n}` : lang === 'de' ? `Angebote in der Kategorie ${cat2} - Seite ${route.n}` : lang === 'fr' ? `Offres ${cat2} - page ${route.n}` : lang === 'es' ? `Ofertas de ${cat2} - página ${route.n}` : lang === 'ur' ? `${cat2} کی آفرز - صفحہ ${route.n}` : lang === 'fa' ? `پیشنهادهای ${cat2} - صفحه ${route.n}` : `${cat2} offers - page ${route.n}`)
          : (lang === 'ar' ? `كل العروض - صفحة ${route.n}` : lang === 'tr' ? `Tüm fırsatlar - sayfa ${route.n}` : lang === 'ru' ? `Все акции - страница ${route.n}` : lang === 'de' ? `Alle Angebote - Seite ${route.n}` : lang === 'fr' ? `Toutes les offres - page ${route.n}` : lang === 'es' ? `Todas las ofertas - página ${route.n}` : lang === 'ur' ? `تمام آفرز - صفحہ ${route.n}` : lang === 'fa' ? `همه پیشنهادها - صفحه ${route.n}` : `All offers - page ${route.n}`);
      lead = lang === 'ar'
        ? `الصفحة ${route.n} من ${pages}، بنفس ترتيب الصفحة الأولى. تعمل بلا جافاسكربت.`
        : lang === 'tr'
          ? `${pages} sayfanın ${route.n}. sayfası, ilk sayfayla aynı sırada. JavaScript gerekmez.`
          : lang === 'ru' ? `Страница ${route.n} из ${pages}, в том же порядке, что и первая. Работает без JavaScript.` : lang === 'es' ? `Página ${route.n} de ${pages}, en el mismo orden que la primera. Funciona sin JavaScript.` : lang === 'ur' ? `صفحہ ${route.n} از ${pages}، پہلے صفحے کی اسی ترتیب میں۔ جاوا اسکرپٹ کے بغیر چلتا ہے۔` : lang === 'fa' ? `صفحه ${route.n} از ${pages}، با همان ترتیب صفحه اول. بدون جاوااسکریپت کار می‌کند.` : `Page ${route.n} of ${pages}, in the same order as the first page. Works without JavaScript.`;
      title = `${h1} — ${BRAND[lang]}`;
      desc = lead;
    } else if (route.kind === 'list') {
      scope = 'list';
      h1 = t.listTitle;
      lead = t.listLead;
      title = `${h1} — ${BRAND[lang]}`;
      desc = lead;
    } else if (route.kind === 'fiyat') {
      // One product, the chains that sell it, cheapest first. The comparison is on the
      // unit price - the same pack at every chain, so the raw price is comparable too -
      // and the page says plainly that "cheapest" means among the chains we read.
      scope = 'fiyat';
      const ft = FIYAT_T[lang] || FIYAT_T.en;
      const g = fiyatGroups().find((x) => x.slug === route.slug);
      // A size a shopper recognises: 0.025 L is 25 ml, 1000 g is 1 kg.
      const sizeTxt = g.size.u === 'p' ? `${g.size.v} ${ft.pcs}`
        : g.size.u === 'L' ? (g.size.v < 1 ? `${Math.round(g.size.v * 1000)} ml` : `${g.size.v} L`)
        : (g.size.v >= 1000 ? `${Math.round(g.size.v / 100) / 10} kg` : `${g.size.v} g`);
      const word = g.type[lang] || g.type.tr;
      const brandTxt = g.offers[0] && g.offers[0].brand ? String(g.offers[0].brand) : g.brand;
      // One row per chain: the cheapest offer it has in this group.
      const perStore = new Map();
      for (const o of g.offers) {
        const cur = perStore.get(o.store);
        if (!cur || Number(o.price) < Number(cur.price)) perStore.set(o.store, o);
      }
      const rowsIn = [...perStore.values()].sort((a, b) => {
        const ua = a.unit_price && Number(a.unit_price.value) > 0 ? Number(a.unit_price.value) : Number(a.price);
        const ub = b.unit_price && Number(b.unit_price.value) > 0 ? Number(b.unit_price.value) : Number(b.price);
        return ua - ub;
      });
      const n = rowsIn.length;
      h1 = ft.h1(brandTxt, sizeTxt, word);
      title = ft.title(brandTxt, sizeTxt, word, n);
      desc = ft.desc(brandTxt, sizeTxt, word, n).slice(0, 300);
      lead = ft.lead(n);
      const unitOf = (o) => (o.unit_price && Number(o.unit_price.value) > 0
        ? `${money(Number(o.unit_price.value), lang)} / ${esc(String(o.unit_price.unit || ''))}` : '—');
      // One card per chain, not a four-column table: at 390px the table wrapped every
      // store name and pushed the cheapest badge into the price cell.
      const rows = rowsIn.map((o, i) => {
        const sm = storeMeta(o.store);
        const price = money(Number(o.price), lang);
        const badge = i === 0 ? ` <span class="badge-cheap">${esc(ft.cheapest)}</span>` : '';
        return `<li${i === 0 ? ' class="cheap"' : ''}><a href="${esc(pathFor({ kind: 'store', store: o.store }, lang))}"><b>${esc(sm.name)}</b><span class="n">${esc(price)}${badge}</span></a><p>${esc(String(o.title || ''))} · ${unitOf(o)}</p></li>`;
      }).join('');
      const lo = money(Number(rowsIn[0].price), lang);
      const hi = money(Number(rowsIn[n - 1].price), lang);
      const diff = money(Number(rowsIn[n - 1].price) - Number(rowsIn[0].price), lang);
      body = `<p class="lead">${esc(lead)}</p>`
        + `<ul class="store-list fiyat-list">${rows}</ul>`
        + `<p class="small">${esc(ft.range(lo, hi, diff))}</p>`;
    } else if (route.kind === 'cheapest') {
      // Cheapest chain per aisle, compared on the unit price and on one basis at a time.
      // The rows are computed once (cheapestRows) and the route only exists when there
      // is at least one aisle to answer, so this page is never written empty.
      scope = 'cheapest';
      const cp = CHEAP_PAGE[lang] || CHEAP_PAGE.en;
      h1 = cp.h1;
      lead = cp.lead;
      title = cp.title;
      desc = cp.desc.slice(0, 300);
      const cols = CHEAP_COLS[lang] || CHEAP_COLS.en;
      const lines = cheapestRows().map((row) => {
        const c = CAT_BY_SLUG[row.slug];
        const name = c ? c[lang] : row.slug;
        const sm = storeMeta(row.win.store);
        return `<tr><td>${esc(name)}</td><td><a href="${esc(pathFor({ kind: 'store', store: row.win.store }, lang))}"><b>${esc(sm.name)}</b></a></td><td class="num">${esc(money(row.win.avg, lang))} / ${esc(cp.units[row.basis] || row.basis)}</td><td class="num">${countTR(row.win.n)}</td></tr>`;
      });
      body = `<p class="lead">${esc(lead)}</p><table class="qatable"><thead><tr><th>${esc(cols[0])}</th><th>${esc(cols[1])}</th><th>${esc(cols[2])}</th><th>${esc(cp.products)}</th></tr></thead><tbody>${lines.join('')}</tbody></table>`;
    } else if (route.kind === 'aktuel') {
      // The week's catalogues. It counts only what we actually read this week (a source
      // that returned nothing is not a catalogue we can show) and it names the
      // catalogue's own identifier, so a reader can match it against the store's site.
      scope = 'aktuel';
      const at = AKTUEL_T[lang] || AKTUEL_T.en;
      const wk = data.week_label || '';
      h1 = at.h1(wk);
      lead = at.lead;
      title = at.title(wk);
      desc = at.desc(wk).slice(0, 300);
      const srcs = (data.sources || [])
        .filter((x) => x && (x.offers || 0) > 0 && x.status === 'ok')
        .sort((a, b) => (b.offers || 0) - (a.offers || 0));
      const rows = srcs.map((x) => {
        const meta = storeMeta(x.store);
        return `<li><a href="${esc(pathFor({ kind: 'store', store: x.store }, lang))}"><b>${esc(meta.name)}</b><span class="n">${countTR(x.offers)}</span></a><p>${esc(at.note(x.catalog || '', checkedLabel(x.store, lang)))}</p></li>`;
      }).join('');
      const top = data.offers
        .filter((o) => Number(o.discount_pct) > 0 && Number(o.price) > 0)
        .sort((a, b) => b.discount_pct - a.discount_pct)
        .slice(0, 10);
      // The crawl path into the catalogue: /<lang>/page/2/ is the second page of the one
      // ordered list every offer sits on, and the chain carries rel=next to the last page.
      // The hub that people land on linked none of it, so the list was 672 pages deep and
      // reachable only from the home page's next arrow.
      const listPage = (n) => `${lang === 'ar' ? '' : '/' + lang}/page/${n}/`;
      body = `<ul class="store-list">${rows}</ul>`
        + `<p class="backlink"><a href="${esc(listPage(2))}">${esc(ALL_OFFERS[lang] || ALL_OFFERS.en)}</a></p>`
        + (top.length ? `<h2 class="h2">${esc(at.topTitle)}</h2><div class="grid">${top.map((o) => cardHTML(o, lang)).join('\n')}</div>` : '');
    } else if (route.kind === 'calendar') {
      scope = 'calendar';
      h1 = t.calendar;
      lead = lang === 'ar'
        ? 'كل متجر وموعده: اليوم الذي ينزل فيه الكتالوج الجديد، وآخر مرة قرأناه، والعدد الذي وجدناه. المواعيد من جدول النشر الذي يشغّل الزحف، لا من قائمة نكتبها بيدنا.'
        : lang === 'tr'
          ? 'Her market ve takvimi: yeni kataloğun indiği günler, en son ne zaman okuduğumuz ve kaç ürün bulduğumuz. Günler elle tutulan bir liste değil, taramayı çalıştıran yayın takviminden geliyor.'
          : lang === 'es' ? 'Cada tienda y su calendario: los días en que llega su catálogo nuevo, cuándo lo leímos por última vez y cuántos productos encontramos. Los días salen del calendario de publicación con el que corre el rastreo, no de una lista hecha a mano.' : lang === 'ur' ? 'ہر اسٹور اور اُس کا شیڈول: وہ دن جن میں نیا کیٹلاگ آتا ہے، ہم نے آخری بار کب پڑھا، اور کتنے پروڈکٹس ملے۔ دن اُس اشاعت کے شیڈول سے آتے ہیں جس پر کرال چلتا ہے، ہاتھ سے لکھی فہرست سے نہیں۔' : lang === 'fa' ? 'هر فروشگاه و زمان‌بندی‌اش: روزهایی که کاتالوگ تازه می‌رسد، آخرین باری که خواندیم و چند محصول پیدا کردیم. روزها از زمان‌بندی انتشار که خزش روی آن اجرا می‌شود می‌آید، نه از فهرستی که دستی نگه داشته شود.' : 'Each store and its schedule: the days its new catalogue lands, when we last read it, and how many products we found. The days come from the publishing schedule the crawl runs on, not from a list kept by hand.';
      title = `${h1} — ${BRAND[lang]}`;
      desc = lead;
    } else if (route.kind === 'catalog') {
      const s2 = storeMeta(route.store);
      const range = isoWeekRange(route.week);
      const wl = range ? weekLabel(range[0], range[1], lang) : route.week;
      scope = 'catalog';
      h1 = lang === 'ar' ? `كتالوج ${s2.name} أسبوع ${wl}` : lang === 'tr' ? `${s2.name} kataloğu, ${wl} haftası` : lang === 'ru' ? `Каталог ${s2.name}, неделя ${wl}` : lang === 'de' ? `Katalog ${s2.name}, Woche ${wl}` : lang === 'fr' ? `Catalogue ${s2.name}, semaine ${wl}` : lang === 'es' ? `Catálogo de ${s2.name}, semana del ${wl}` : lang === 'ur' ? `${s2.name} کا کیٹلاگ، ${wl} کا ہفتہ` : lang === 'fa' ? `کاتالوگ ${s2.name}، هفته ${wl}` : `${s2.name} catalogue, week of ${wl}`;
      lead = lang === 'ar'
        ? `${route.rows.length} منتجاً سجّلناه من كتالوج ${s2.name} في هذا الأسبوع، بالسعر الذي كان معروضاً حينها. صفحة أرشيف: الأسعار لا تتحدث بعد الأسبوع.`
        : lang === 'tr'
          ? `${s2.name} kataloğundan o hafta kaydettiğimiz ${route.rows.length} ürün, o günkü raf fiyatıyla. Arşiv sayfası: fiyatlar hafta kapandıktan sonra güncellenmez.`
          : lang === 'es' ? `Los ${route.rows.length} productos que registramos del catálogo de ${s2.name} esa semana, al precio que se mostraba entonces. Página de archivo: los precios no cambian después de cerrarse la semana.` : lang === 'ur' ? `اُس ہفتے ہم نے ${s2.name} کے کیٹلاگ سے ${route.rows.length} پروڈکٹس ریکارڈ کیے، اُس وقت کی دکھائی گئی قیمت پر۔ آرکائیو صفحہ: ہفتہ بند ہونے کے بعد قیمتیں نہیں بدلتیں۔` : lang === 'fa' ? `${route.rows.length} محصولی که آن هفته از کاتالوگ ${s2.name} ثبت کردیم، با قیمتی که آن موقع نمایش داده می‌شد. صفحه آرشیو: قیمت‌ها بعد از بسته شدن هفته تغییر نمی‌کنند.` : `The ${route.rows.length} products we recorded from the ${s2.name} catalogue that week, at the price shown then. An archive page: prices do not change after the week closes.`;
      title = `${h1} — ${BRAND[lang]}`;
      desc = lead;
    } else if (route.kind === 'store') {
      const s = storeMeta(route.store);
      scope = 'store';
      const isPriceStore = data.offers.some((o) => o.store === s.id && o.source === 'marketfiyati');
      // The day we read the catalogue, when we know it: it goes into the description
      // beside the count, so the number a searcher sees carries its own date.
      let readDay = null;
      if (isPriceStore) {
        const d = liveStamp(lang);
        h1 = lang === 'ar' ? `أسعار ${s.name} اليوم` : lang === 'tr' ? `${s.name} güncel fiyatları` : lang === 'de' ? `Preise bei ${s.name} heute` : lang === 'fr' ? `Prix chez ${s.name} aujourd’hui` : lang === 'es' ? `Precios de ${s.name} hoy` : lang === 'ur' ? `آج ${s.name} کی قیمتیں` : lang === 'fa' ? `قیمت‌های امروز ${s.name}` : `${s.name} prices today`;
        lead = lang === 'ar'
          ? `أسعار الرف كما تنشرها ${s.name} على منصة وزارة التجارة «Market Fiyatı»، مقروءة في ${d}. ليست عروض كتالوج ولا خصومات معلنة.`
          : lang === 'tr'
            ? `${s.name} raf fiyatları, Ticaret Bakanlığı'nın Market Fiyatı platformunda yayınlandığı gibi, ${d} tarihinde okundu. Katalog fırsatı veya ilan edilmiş indirim değildir.`
            : lang === 'es' ? `Precios de estantería tal como ${s.name} los publica en la plataforma Market Fiyatı del Ministerio de Comercio, leídos el ${d}. No son ofertas de catálogo ni descuentos anunciados.` : lang === 'ur' ? `شیلف کی قیمتیں جیسے ${s.name} وزارت تجارت کے «Market Fiyatı» پلیٹ فارم پر شائع کرتا ہے، ${d} کو پڑھی گئیں۔ یہ کیٹلاگ آفر یا اعلان شدہ رعایت نہیں۔` : lang === 'fa' ? `قیمت‌های قفسه همان‌طور که ${s.name} در سامانه «Market Fiyatı» وزارت تجارت منتشر می‌کند، خوانده‌شده در ${d}. این‌ها پیشنهاد کاتالوگ یا تخفیف اعلام‌شده نیستند.` : `Shelf prices as ${s.name} publishes them on the Trade Ministry's Market Fiyatı platform, read on ${d}. These are not catalogue offers or advertised discounts.`;
      } else if (readAtOf(s.id)) {
        const d = fmtDate(String(readAtOf(s.id)).slice(0, 10), lang);
        readDay = d;
        h1 = storeH1(lang, s);
        lead = lang === 'ar'
          ? `كل عروض ${s.name} كما قرأناها من كتالوج المتجر في ${d}. السعر هو ما كان معروضاً في تلك اللحظة، وليس سعر اليوم.`
          : lang === 'tr'
            ? `${s.name} fırsatlarının tamamı, kataloğundan ${d} tarihinde okunduğu gibi. Fiyat o an rafta görünen fiyattır, bugünün fiyatı değildir.`
            : lang === 'es' ? `Todas las ofertas de ${s.name} tal como las leímos del catálogo de la tienda el ${d}. El precio es el que mostraba la estantería entonces, no el de hoy.` : lang === 'ur' ? `${s.name} کی تمام آفرز جیسے ہم نے ${d} کو اسٹور کے کیٹلاگ سے پڑھیں۔ قیمت وہی ہے جو اُس وقت شیلف پر تھی، آج کی نہیں۔` : lang === 'fa' ? `همه پیشنهادهای ${s.name} همان‌طور که در ${d} از کاتالوگ فروشگاه خواندیم. قیمت همان چیزی است که آن لحظه روی قفسه بود، نه قیمت امروز.` : `Every ${s.name} offer as we read it from the store catalogue on ${d}. The price is what the shelf showed then, not today's price.`;
      } else {
        h1 = storeH1(lang, s);
        lead = lang === 'ar' ? `كل عروض ${s.name} من الكتالوج الرسمي، مع السعر قبل الخصم ونسبة التخفيض.` : lang === 'tr' ? `${s.name} kataloğundaki tüm fırsatlar; indirimli fiyat, eski fiyat ve indirim oranıyla.` : lang === 'de' ? `Alle Angebote von ${s.name} aus seinem eigenen Katalog, mit dem alten Preis und dem angezeigten Rabatt.` : lang === 'fr' ? `Toutes les offres de ${s.name} de son propre catalogue, avec l’ancien prix et la remise affichés.` : lang === 'es' ? `Todas las ofertas de ${s.name} de su propio catálogo, con el precio anterior y el descuento.` : lang === 'ur' ? `${s.name} کی تمام آفرز اُس کے اپنے کیٹلاگ سے، پہلی قیمت اور رعایت کے ساتھ۔` : lang === 'fa' ? `همه پیشنهادهای ${s.name} از کاتالوگ رسمی، با قیمت پیش از تخفیف و درصد تخفیف.` : `Every ${s.name} offer from its own catalogue, with the old price and the discount shown.`;
      }
      // The title and the description answer the brand query with the number it is
      // asking about ("çağrı market" -> how much is on offer, where, and how fresh).
      // A price store counts shelf prices, not discounts; its lead already says so.
      const nStore = data.offers.filter((o) => o.store === route.store).length;
      const countWord = isPriceStore
        ? (lang === 'ar' ? 'بسعر رف' : lang === 'tr' ? 'raf fiyatlı ürün' : lang === 'ru' ? 'с полочной ценой' : lang === 'de' ? 'mit Regalpreis' : lang === 'fr' ? 'avec prix en rayon' : lang === 'es' ? 'con precio de estantería' : lang === 'fa' ? 'با قیمت قفسه' : lang === 'ur' ? 'شیلف قیمت والی مصنوعات' : 'with a shelf price')
        : (lang === 'ar' ? 'منتج مخفض' : lang === 'tr' ? 'indirimli ürün' : lang === 'ru' ? 'товаров со скидкой' : lang === 'de' ? 'reduzierte Produkte' : lang === 'fr' ? 'produits en promotion' : lang === 'es' ? 'productos rebajados' : lang === 'fa' ? 'محصول تخفیف‌دار' : lang === 'ur' ? 'رعایتی مصنوعات' : 'discounted products');
      if (isPriceStore) {
        // Shelf prices, not a catalogue: the count and the store's name are all this
        // page can honestly promise.
        title = `${h1} · ${countTR(nStore)} ${countWord} — ${BRAND[lang]}`;
        desc = `${lead} ${countTR(nStore)} ${countWord}.`.slice(0, 300);
      } else {
        const sc = STORE_CAT[lang] || STORE_CAT.en;
        // A store that publishes no old price gets a sentence that promises none: the
        // count of its own reduced rows is the answer, not the chain's reputation.
        const storeReduced = data.offers.filter((o) => o.store === s.id && Number(o.old_price) > Number(o.price)).length;
        title = storeTitle(lang, s, countTR(nStore));
        desc = sc.desc(s.name, countTR(nStore), readDay, storeReduced === 0).slice(0, 300);
      }
    } else if (route.kind === 'cat') {
      const c = CAT_BY_SLUG[route.slug];
      scope = 'cat';
      h1 = t.h1cat(c[lang]);
      lead = lang === 'ar'
        ? `كل عروض ${c.ar} في كتالوجات السوبرماركت التركية لهذا الأسبوع - BİM وŞok وBizim Toptan وHappy Center - بالسعر قبل الخصم ونسبته، مقروءة من مواقع المتاجر.`
        : lang === 'tr'
          ? `Bu hafta Türkiye market kataloglarındaki tüm ${c.tr} fırsatları - BİM, Şok, Bizim Toptan ve Happy Center - indirimli fiyat ve eski fiyatla, marketlerin kendi sitelerinden okundu.`
          : lang === 'es' ? `Todas las ofertas de ${c.es} en los catálogos de supermercados de Turquía de esta semana - BİM, Şok, Bizim Toptan y Happy Center - con el precio, el precio anterior y el descuento, leídos de las webs de las propias cadenas.` : lang === 'ur' ? `اس ہفتے ترکیہ کے سپر مارٹ کیٹلاگ میں ${c.ur} کی تمام آفرز - BİM، Şok، Bizim Toptan اور Happy Center - قیمت، پہلی قیمت اور رعایت کے ساتھ، خود زنجیروں کی ویب سائٹس سے پڑھی گئیں۔` : lang === 'fa' ? `همه پیشنهادهای ${c.fa} در کاتالوگ‌های سوپرمارکت ترکیه در این هفته - BİM، Şok، Bizim Toptan و Happy Center - با قیمت، قیمت پیش از تخفیف و تخفیف، خوانده‌شده از سایت خود زنجیره‌ها.` : `Every ${c.en.toLowerCase()} offer in this week's Turkish supermarket catalogues - BİM, Şok, Bizim Toptan and Happy Center - with the price, the old price and the discount, read from the chains' own sites.`;
      title = `${h1} — ${BRAND[lang]}`;
      desc = lead;
    } else {
      title = `${t.h1} — ${BRAND[lang]}`;
      desc = t.lead;
    }
    // A paginated page still knows how many offers the whole list holds, so its
    // chips and header count the list, not the forty cards in front of the reader.
    const allOffers = route.kind === 'page' ? pagePool(route) : undefined;
    const html = pageShell({ lang, route, title, desc, body, h1, lead, offers, allOffers, scope });
    const dir = 'dist' + pathFor(route, lang);
    mkdirSync(dir, { recursive: true });
    checkInlineScripts(html, dir + 'index.html');
    PAGECACHE.put(pageKey, html, cacheTokens(lang));
    writeFileSync(dir + 'index.html', html);
    pages++;
    // The page phase writes every language tree and prints nothing until it ends. A
    // line every 5,000 pages costs nothing and tells a killed run how far it got.
    if (pages % 5000 === 0) console.log(`pages: ${pages} written, ${Math.round((Date.now() - PHASE0) / 1000)}s`);
  }
}
PAGECACHE.save();
console.log(PAGECACHE.report() + (reused ? ` of ${pages}` : ''));
if (process.env.PAGE_CACHE_PRUNE !== '0') {
  const pruned = PAGECACHE.prune();
  if (pruned) console.log(`page cache: ${pruned} file(s) no longer named by this build were pruned`);
}
phase('pages');

// data + robots + sitemap
writeFileSync('dist/data/offers.json', JSON.stringify(data));
// Named so the threshold and the count cannot be confused: on 30 Dec the deploy record
// carried `unit_absurd: 1000` and it was read as a thousand absurd rows, when 1000 is the
// multiplier. Every number says what it measures.
writeFileSync('dist/data/unit-guard.json', JSON.stringify({
  unit_absurd_threshold: UNIT_ABSURD,
  per_100_cap: PER_100_CAP,
  unit_suppressed_rows: UNIT_SUPPRESSED,
  unit_suppressed_by_rule: UNIT_BY_RULE,
}));
if (UNIT_SUPPRESSED) console.log(`unit price: ${UNIT_SUPPRESSED} row(s) print no per-unit line (rule 1: ${UNIT_BY_RULE[1]}, rule 2: ${UNIT_BY_RULE[2]}, rule 3: ${UNIT_BY_RULE[3]}) - a weight or volume figure on a category that is not sold by weight, or above ${PER_100_CAP} per 100 g/ml, or above ${UNIT_ABSURD}x the item's price`);
// The offer pages are what make this deployment too big: one document per offer is
// 9,598 files today and 14,648 with the chains waiting, against a ceiling of 20,000.
// They are served from data instead - functions/_proto.js reads one shard per request -
// so the build writes the shards and stops writing the documents. The guard is the
// shard index on disk, not a flag: a build that cannot write its shards writes the
// documents as before, because a deployment with neither is a site with no offers.
// A picture that says "no picture" is not a picture, and one URL carried by a whole
// chain's offers is a campaign banner, not a product photo. On 24 Dec 478 of 19,118
// offers displayed one of those: tkkoop's yok.png on 70 offers, yunus's noimage2.png on
// 14, A101's two campaign banners on 144 between them. A substituted picture is worse
// than an absent one: the grid looks full and says nothing, which is why the related
// strip on a water page read as blank - six cards, one identical banner.
{
  const key = (o) => String(o.store || '') + '|' + String(o.image || '');
  const seen = new Map();
  for (const o of data.offers) if (o.image) seen.set(key(o), (seen.get(key(o)) || 0) + 1);
  const SHARED_MAX = 8;
  for (const o of data.offers) {
    if (!o.image) continue;
    if (isPlaceholderPic(o.image) || (seen.get(key(o)) || 0) > SHARED_MAX) BAD_PIC.add(String(o.id));
  }
  console.log(`pictures: ${BAD_PIC.size} offer(s) show a placeholder or a shared banner and get the neutral tile instead`);
}
// Two offers are neighbours when they are the same kind of thing, not when they share an
// aisle: on 24 Dec a Saka Su water page recommended six Nescafe coffees, because coffee
// and water are both "drinks". The type is the most common product noun in the offer's
// own title within its category - the word the shelf and the shopper both use. An offer
// whose title carries no such word gets no type, and a page with no type shows no strip
// rather than a wrong one.
const TYPE_STOP = new Set(['adet', 'paket', 'kutu', 'tane', 'gram', 'kilo', 'litre', 'ml', 'gr', 'lt', 'kg', 'cm', 'cl', 'mm', 'indirim', 'indirimli', 'kampanya', 'firsat', 'fırsat', 'bedava', 'ikinci', 'yeni', 'buyuk', 'büyük', 'kucuk', 'küçük', 'boy', 'super', 'süper', 'gurme', 'maxi', 'mega', 'mini', 'ekonomik', 'porsiyon', 'tam', 'yarim', 'yarım', 'sade', 'ozel', 'özel', 'hediye', 'avantaj', 'combo', 'set', 'li', 'lu', 'lü', 'lı', 'hazır', 'hazir', 'bütün', 'butun', 'çekilmiş', 'cekilmis', 'çekirdeği', 'cekirdegi', 'sıvı', 'sivi', 'parça', 'parca', 'seti', 'onlu', 'dokuzlu', 'sekizli', 'yedili', 'altılı', 'altili', 'beşli', 'besli', 'dörtlü', 'dortlu', 'üçlü', 'uclu', 'ikili', 'için', 'icin', 'ile', 've', 'bir', 'adetli', 'koli', 'marka', 'no', 'numara', 'beden']);
const TYPE_OF = (() => {
  const words = (o) => {
    const brand = String(o.brand || '').toLowerCase().split(/[^a-zçğıöşü0-9]+/i).filter(Boolean);
    return [...new Set(String(o.title || '').toLowerCase()
      .replace(/[’']/g, '')
      .split(/[^a-zçğıöşü0-9]+/i)
      .filter((w) => w.length >= 2 && !/^\d+$/.test(w) && !TYPE_STOP.has(w) && !brand.includes(w)))];
  };
  const freq = new Map();
  for (const o of data.offers) {
    const cat = String(o.category || 'other');
    if (!freq.has(cat)) freq.set(cat, new Map());
    const f = freq.get(cat);
    for (const w of words(o)) f.set(w, (f.get(w) || 0) + 1);
  }
  const out = new Map();
  for (const o of data.offers) {
    const f = freq.get(String(o.category || 'other')) || new Map();
    // A word shared by fewer than five offers in the category is not a shelf: it is
    // one product's own name, and grouping on it would make a strip of one.
    let best = ''; let bestN = 4;
    for (const w of words(o)) {
      const n = f.get(w) || 0;
      if (n > bestN || (n === bestN && n >= 5 && w.length > best.length)) { best = w; bestN = n; }
    }
    out.set(String(o.id), best);
  }
  return out;
})();
for (const id of BAD_PIC) THUMB_MAP.delete(String(id));
writeFileSync('dist/data/thumbs.json', JSON.stringify((() => {
  const out = {};
  // THUMB_MAP, not THUMBS: the edge-rendered offer and category pages read this file,
  // and the local map holds only the pictures this run fetched while the seeded map
  // holds every picture the deployment already owns.
  for (const [id, v] of THUMB_MAP) {
    if (BAD_PIC.has(String(id))) continue;
    const f = v && v.files ? (v.files[480] || v.files[640]) : null;
    if (f) out[id] = f;
  }
  return out;
})()));
// The shard row is what the offer page renders from, so it carries the two blocks a
// Pages Function cannot compute per request: what the price did (built from every file
// in data/history) and the cheaper offer in the same aisle (scans the catalogue).
// scripts/offerextras.mjs is the only copy of that work; the preview workflow calls it
// too, so the preview shows what production will publish.
const shardRows = enrichOfferRows(data.offers, { history: PRICE_FILES, today: PRICE_TODAY() });
{
  let typed = 0; let unpictured = 0;
  for (const r of shardRows.rows) {
    const k = String(r.id);
    const t = TYPE_OF.get(k);
    if (t) { r.t = t; typed++; }
    if (BAD_PIC.has(k)) { r.image = null; unpictured++; }
    // Vatan's CDN answers a bot challenge to every visitor, so a shard that carries the
    // chain's own URL gives the edge page a picture that never loads. The bytes are here
    // (data/vatan-images.json, captured through a browser); point the row at the local
    // file, the way imgOf() already does for the built pages.
    if (r.store === 'vatan') { const local = VATAN_FILE(r.image); if (local) r.image = local; }
  }
  console.log(`similar: ${typed} of ${shardRows.rows.length} rows carry a product type, ${unpictured} row(s) lose a substituted picture`);
}
writeFileSync('dist/data/shard-rows.json', JSON.stringify(shardRows.rows));
console.log(`offer extras: ${shardRows.withHist} rows with price history, ${shardRows.withAlt} with a cheaper alternative`);
execFileSync('node', ['scripts/shards.mjs', 'dist/data/shards', 'dist/data/shard-rows.json'], { stdio: 'inherit' });
// The two blocks under an offer page, selected once from the whole catalogue: the edge
// renders from one shard, and a strip chosen inside one shard found something for 83.5%
// of offers and nothing for the rest. Written in the pass that builds the offer pages,
// because the file is per shard and does not depend on the language.
if (ONLY.includes('ar')) {
  execFileSync('node', ['scripts/relblocks.mjs', 'dist/data/rel', 'dist/data/shards', 'dist/data/shard-rows.json'], { stdio: 'inherit' });
}
// The words on an offer page, written beside the shards instead of inside them: a shard
// is cut to 120 KB so a Function can parse one per request, and half a kilobyte of prose
// per row would double it. Each shard gets one text file per language, fetched only when
// an offer page in that language is rendered from that shard. The pack decides: a
// language with no pack writes nothing and its pages keep the short sentence they have.
try {
  const shardIndex = JSON.parse(readFileSync('dist/data/shards/index.json', 'utf8'));
  const cmp = (() => { try { return JSON.parse(readFileSync('data/compare-keys.json', 'utf8')); } catch (e) { return {}; } })();
  const idGroup = new Map();
  for (const [k, v] of Object.entries(cmp)) for (const id of (v.ids || [])) idGroup.set(String(id), k);
  const groupRows = new Map();
  for (const o of data.offers) {
    const g = idGroup.get(String(o.id)); if (!g) continue;
    if (!groupRows.has(g)) groupRows.set(g, []);
    groupRows.get(g).push(o);
  }
  const byStore = new Map();
  const byBrand = new Map();
  const catUnits = new Map();
  for (const o of data.offers) {
    byStore.set(o.store, (byStore.get(o.store) || 0) + 1);
    if (o.brand) { const k = o.store + '|' + o.brand; byBrand.set(k, (byBrand.get(k) || 0) + 1); }
    const u = o.unit_price && Number(o.unit_price.value);
    if (u) { if (!catUnits.has(o.category)) catUnits.set(o.category, new Map()); const m = catUnits.get(o.category); const unit = o.unit_price.unit; if (!m.has(unit)) m.set(unit, []); m.get(unit).push(u); }
  }
  const catMedian = new Map();
  for (const [c, units] of catUnits) {
    const best = [...units.entries()].sort((a, b) => b[1].length - a[1].length)[0];
    if (!best || best[1].length < 20) continue;
    const sorted = [...best[1]].sort((a, b) => a - b);
    catMedian.set(c, { unit: best[0], value: sorted[Math.floor(sorted.length / 2)] });
  }
  const hist = new Map();
  for (const f of PRICE_FILES) for (const r of (f.rows || [])) {
    const id = String(r.id || ''); if (!id) continue;
    if (!hist.has(id)) hist.set(id, []);
    hist.get(id).push({ date: r.day || f.day || '', price: Number(r.price) });
  }
  const storeNames = (() => { try { return JSON.parse(readFileSync('data/chains.json', 'utf8')); } catch (e) { return {}; } })();
  // Two counted facts, so an offer with no cross-chain comparison still answers "is this a
  // good price": how many products in the same store and category cost less, and where
  // this discount sits against the store's own median discount. Counts, not estimates: a
  // rank from four products is noise, so a group under 30 adds no sentence at all.
  const catPrices = new Map();
  const storeDisc = new Map();
  for (const o of data.offers) {
    const p = Number(o.price);
    if (!(p > 0)) continue;
    const k = o.store + '|' + o.category;
    if (!catPrices.has(k)) catPrices.set(k, []);
    catPrices.get(k).push(p);
    const d = Number(o.discount_pct);
    if (d > 0) { if (!storeDisc.has(o.store)) storeDisc.set(o.store, []); storeDisc.get(o.store).push(d); }
  }
  for (const arr of catPrices.values()) arr.sort((a, b) => a - b);
  const storeDiscMedian = new Map();
  for (const [st, arr] of storeDisc) {
    if (arr.length < 30) continue;
    const sorted = [...arr].sort((a, b) => a - b);
    storeDiscMedian.set(st, sorted[Math.floor(sorted.length / 2)]);
  }
  // A cheaper alternative in the same store: same brand and same product line, a
  // different (smaller or cheaper) pack, at a price actually below this one. The key is
  // the shared normalisation from scripts/unitprice.mjs, so "same product" means what it
  // means everywhere else on the site; where the key is empty the sentence never appears.
  const linePrices = new Map();
  for (const o of data.offers) {
    const p = Number(o.price);
    if (!(p > 0)) continue;
    const k = sameLineKey(o);
    if (!k) continue;
    const kk = o.store + '|' + k;
    if (!linePrices.has(kk)) linePrices.set(kk, []);
    linePrices.get(kk).push(p);
  }
  for (const arr of linePrices.values()) arr.sort((a, b) => a - b);
  const cheaperAlt = (o) => {
    const k = sameLineKey(o);
    const p = Number(o.price);
    if (!k || !(p > 0)) return null;
    const arr = linePrices.get(o.store + '|' + k);
    if (!arr || arr.length < 2) return null;
    // The cheapest pack of the same line below this price. Equal prices are not cheaper.
    let best = null;
    for (const x of arr) { if (x < p) { best = x; break; } }
    return best == null ? null : { price: best, count: arr.length };
  };
  const cheaperIn = (o) => {
    const arr = catPrices.get(o.store + '|' + o.category);
    const p = Number(o.price);
    if (!arr || !(p > 0)) return null;
    // Count of strictly cheaper products: equal prices are not cheaper, so the number
    // written on the page is true whatever the ties are.
    let lo = 0; let hi = arr.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] < p) lo = mid + 1; else hi = mid; }
    return { cheaper: lo, size: arr.length };
  };
  // Every pack is written by the pass that clears dist, not only the pass's own language.
  // The pipeline builds ar, en, tr and ru as files and renders fa, de, fr, es and ur at
  // the edge, so filtering by PAGES published a site where five of the nine languages
  // had no text file at all and their offer pages showed no section.
  const langs = CLEAN ? TEXTLANGS : TEXTLANGS.filter((l) => ONLY.includes(l));
  if (!langs.length) console.log(`offer text: no pack in this pass (PAGES=${ONLY.join(',')})`);
  for (const lang of langs) {
    const perShard = new Map();
    let written = 0; let words = 0;
    for (const o of data.offers) {
      const n = shardIndex[String(o.id)];
      if (n == null) continue;
      const group = idGroup.get(String(o.id));
      const others = group ? (groupRows.get(group) || []).filter((x) => x.store !== o.store && Number(x.price) > 0) : [];
      const med = catMedian.get(o.category);
      const ch = cheaperIn(o);
      const ca = cheaperAlt(o);
      const t = offerText(o, {
        lang,
        storeName: (storeNames[o.store] && storeNames[o.store].name) || o.store,
        catName: null,
        otherChains: others.map((x) => ({ store: (storeNames[x.store] && storeNames[x.store].name) || x.store, price: Number(x.price) })),
        othersCount: others.length,
        history: hist.get(String(o.id)) || [],
        catMedianUnit: med && (!o.unit_price || med.unit === o.unit_price.unit) ? med.value : null,
        brandCount: o.brand ? (byBrand.get(o.store + '|' + o.brand) || 0) : 0,
        catCount: byStore.get(o.store) || 0,
        readDate: o.read_at || data.generated_at,
        // Two fields the page already had and the text never used: the card price (a
        // price, not a saving) and the catalogue's own end date. Both are passed as they
        // are; the pack drops the sentence when the field is missing.
        cardPrice: o.card_price,
        validEnd: o.valid && o.valid.end,
        cheaperInCat: ch ? ch.cheaper : null,
        catSize: ch ? ch.size : null,
        storeDiscMedian: storeDiscMedian.has(o.store) ? storeDiscMedian.get(o.store) : null,
        altSamePrice: ca ? ca.price : null,
        altSameCount: ca ? ca.count : null,
      });
      if (!t.paragraphs.length) continue;
      if (!perShard.has(n)) perShard.set(n, {});
      perShard.get(n)[String(o.id)] = t.paragraphs;
      written++; words += t.words;
    }
    for (const [n, map] of perShard) writeFileSync(`dist/data/offertext-${lang}-${n}.json`, JSON.stringify(map));
    console.log(`offer text (${lang}): ${written} rows across ${perShard.size} shard file(s), ${Math.round(words / Math.max(1, written))} words on average`);
  }
} catch (e) {
  // Text is an addition to the page, not a reason to fail a build.
  console.log('offer text: skipped (' + (e && e.message) + ')');
}
const SHARDS_READY = existsSync('dist/data/shards/index.json');
if (!SHARDS_READY) console.log('offer pages: no shard set was written, writing the documents as before');

// The offers the pages filter over, as one cacheable file instead of inline in every
// page. Same fields the inline payload used to carry, so nothing downstream changes.
const PAGE_FIELDS = ['id', 'title', 'brand', 'unit', 'price', 'old_price', 'discount_pct', 'store', 'category', 'image', 'valid', 'source', 'price_stamped', 'unit_price', 'card_price'];
const slimAll = data.offers.map((o) => {
  const out = {};
  for (const k of PAGE_FIELDS) if (o[k] !== undefined && o[k] !== null) out[k] = o[k];
  // The size the pipeline parsed from the title, and only when it says something the
  // store's own unit field does not. The server-rendered cards have drawn it since 24 Dec
  // (sizeOf below), but the client that redraws the grid on a filter or a sort had only
  // unit: a card read "1 Adet" for a 300 g sausage, 1,923 of them measured on 25 Dec.
  // Repeating "25 ml" as both unit and size would be 4,484 rows of noise, so the field
  // travels only where it differs.
  const sizeText = String(o.size_text || '').trim();
  if (sizeText && sizeText !== String(o.unit || '').trim()) out.size_text = sizeText;
  // This file is what the listing and search pages draw from, so a picture that is a
  // placeholder or a chain-wide banner is dropped here too: the neutral tile is the
  // honest answer, and leaving the URL in one payload puts it back on the page.
  if (BAD_PIC.has(String(o.id))) delete out.image;
  return out;
});
writeFileSync('dist/data/page.json', JSON.stringify(slimAll).replace(/</g, '\\u003c'));
// The offer page is rendered at the edge (functions/_proto.js), so the group an offer
// belongs to has to be reachable from there: id -> [slug, chains]. 627 groups on 24 Dec,
// about 90 KB, fetched once per isolate. Without it the offer page can only link to the
// compare hub, and the reader has to find the product again - which is what shipped
// until 24 Dec while the built template's compare button went to pages nothing generates.
writeFileSync('dist/data/compare-of.json', JSON.stringify((() => {
  const m = {};
  for (const g of COMPARE_BY_SLUG.values()) for (const o of g.offers) m[o.id] = [g.slug, g.stores.size];
  return m;
})()).replace(/</g, '\\u003c'));

// The offers that expire today, by id. The build already leaves out anything that
// expired before today, so these are the only rows that can go dead between two
// builds: a build that runs late would keep showing them as live. The page reads this
// once and hides them before it paints, which keeps its counts honest too.
const expiresToday = data.offers.filter((o) => o.valid && o.valid.end === TODAY).map((o) => o.id);
writeFileSync('dist/data/expires.json', JSON.stringify({ day: TODAY, ids: expiresToday }).replace(/</g, '\\u003c'));
console.log(`expiring today: ${expiresToday.length} offers (${TODAY})`);
console.log(`offers file: ${Math.round(Buffer.byteLength(JSON.stringify(slimAll)) / 1024)} KB for ${slimAll.length} offers`);

// The chat Worker reads this catalogue on every question, and on the free plan it has
// 10ms of CPU for the whole request: parsing the 5.5MB snapshot there is what answered
// 503 (error 1102) to 20 of 34 questions. meta.json is the counts the chat and the
// status line ask for, with no catalogue inside it.
const byStore = {};
for (const o of data.offers) byStore[o.store] = (byStore[o.store] || 0) + 1;
// Does each chain's own source state a comparison price at all, and does its reader read
// one? A null old_price meant two different things - the chain publishes one price per
// product, or we never looked - and the catalogue could not tell them apart, so the
// discount rule counted unread rows as if they were full-price rows and the drop question
// rested on a guess. Declared per chain in data/chains.json:
//   read   the source carries a comparison price and the reader maps it, so a row without
//          one is the source saying there is no discount on that product;
//   none   the source publishes one price per product, so a row without one is a price;
//   unread the reader cannot see a comparison price, or the source is unverified - these
//          rows are a gap in the reading, never evidence of a full price;
//   card   the source states a card price instead of a list price (CarrefourSA: "Kartsız
//          249,90 / Kart ile 139,95"). A card price is a saving a shopper can get and the
//          card already says so, but it is not a list-price discount, so a row without one
//          is a row with no saving rather than a row we failed to read. Measured 25 Dec:
//          458 of its 728 rows carry one.
// Anything unset counts as unread: a chain is never assumed to have no discounts.
const COMPARISON = (() => {
  const out = {};
  try {
    const cfg = JSON.parse(readFileSync('data/chains.json', 'utf8')) || {};
    for (const [id, c] of Object.entries(cfg)) out[id] = (c && c.comparison) || 'unread';
  } catch (e) {
    console.error('data/chains.json could not be read for the comparison flags: ' + e.message);
  }
  return out;
})();

const meta = {
  // The build stamp: /api/meta.json is the freshness figure a visitor sees, and it was
  // reporting the catalogue's stamp two hours behind the pages it described.
  generated_at: BUILT_AT,
  offers: data.offers.length,
  stores: byStore,
  // The per-chain flag the site filters on: the catalogue cannot tell "no discount" from
  // "not read" without it, and both the store pages and the discount rule need the answer.
  comparison: COMPARISON,
  categories: data.offers.reduce((m, o) => { const k = o.category || 'other'; m[k] = (m[k] || 0) + 1; return m; }, {}),
  // The catalogue itself, not the build. Two builds over the same rows carry the same
  // sha, so "did the data change" is a string compare on this small file instead of a
  // hash of the whole page or an inference from the build stamp - and the build stamp
  // moves on every build, including one that reads no shop, so it proves nothing about
  // the data. data-build is ASSET_V, which is code and images; neither is a catalogue.
  sha: createHash('sha1').update(JSON.stringify(slimAll)).digest('hex').slice(0, 16),
};
writeFileSync('dist/data/meta.json', JSON.stringify(meta));
// One number, one source, and a build that fails rather than publish two answers. These
// two files are written from the same array a few lines apart, so a difference means
// something changed one of them without the other - and a visitor who reads 9,419 on the
// home page and 9,083 from the API stops believing both. The deploy stops here instead.
{
  const pageRows = slimAll.length;
  const pageChains = new Set(slimAll.map((o) => o.store)).size;
  const metaChains = Object.keys(byStore).length;
  const problems = [];
  if (pageRows !== meta.offers) problems.push(`page.json has ${pageRows} offers, meta.json says ${meta.offers}`);
  if (pageChains !== metaChains) problems.push(`page.json has ${pageChains} chains, meta.json says ${metaChains}`);
  for (const [st, n] of Object.entries(byStore)) {
    const inPage = slimAll.reduce((c, o) => c + (o.store === st ? 1 : 0), 0);
    if (inPage !== n) problems.push(`${st}: page.json ${inPage}, meta.json ${n}`);
  }
  if (problems.length) throw new Error('the two count files disagree: ' + problems.join('; '));
  console.log(`counts agree: ${meta.offers} offers in ${metaChains} chains in page.json and meta.json`);
}
console.log(`chat meta: ${Math.round(Buffer.byteLength(JSON.stringify(meta)) / 1024)} KB, ${data.offers.length} offers in ${Object.keys(byStore).length} chains`);

// The search page answers any word, so it cannot be a page per word: 7,771 words is
// more pages than the file budget allows and 96% of them would still 404. Instead the
// build writes one file per first letter of a word, and the page in the browser reads
// the one file its term needs: word -> [how many offers carry it, the five cheapest].
// A word's whole answer is in one file of at most ~170KB, which is why the first
// result can land inside a second on a slow connection.
const FOLD = (x) => String(x || '').toLowerCase()
  .replace(/ı/g, 'i').replace(/İ/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
  .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/â/g, 'a')
  // NFD splits "أ" into alef + a combining hamza, and that hamza is U+0654, not in
  // the Latin 0300-036F range: the index stored "أرز" as two codepoints while a shopper
  // types the precomposed "أرز", so 46 offers of rice were unreachable by their name.
  // Arabic marks go with the Latin ones.
  .normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '')
  // A shopper types "أرز" and the catalogue says "ارز": the hamza is a spelling
  // variant, not a different word. Fold the letter shapes, never the display text.
  .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
  .replace(/\u0629/g, '\u0647').replace(/\u0649/g, '\u064a')
  .replace(/[^a-z0-9\u0600-\u06FF\u0400-\u04FF]+/g, ' ').trim();
// One file per first letter, but Arabic and Cyrillic keys cannot be file names worth
// trusting on every host, so those words share one bucket each.
const bucketOf = (w) => {
  const c = w[0];
  if (/[a-z0-9]/.test(c)) return c;
  const cp = c.codePointAt(0);
  if (cp >= 0x600 && cp <= 0x6ff) return 'ar';
  if (cp >= 0x400 && cp <= 0x4ff) return 'ru';
  return 'xx';
};
// How many of a word's offers the index can carry at all. The first file ships twelve,
// the shard carries the rest up to this cap. It has to be the same number for a word
// the catalogue spells and for a word an alias points at: an Arabic name reaches the
// shelf through an alias, and a cap of 24 there made every Arabic search look like a
// 24-item shelf while the index said sixty-four.
//
// The cap is also a ceiling on every two-word query, because the page answers one by
// intersecting two of these lists: a word truncated at 200 can only ever meet the other
// word inside those 200. Measured on the live catalogue of 29,496 offers (29 Dec):
// "çikolata bitter" returned 31 while 59 offers carry both words, and the intersection
// of the two shipped lists is exactly 31 - "çikolata" has 429 offers and the index
// carried the 200 cheapest. 115 words carry more than 200 rows, 58,394 rows between them
// that no search could reach. At 600 the word shards grow from 20.1 MB to 22.6 MB
// (+12.6%), 22,748 rows become reachable, the capped words ship whole (çikolata 429) and
// the same query answers 59. 26 words are still over the cap, and they are the
// category-shaped ones ("personal", "care", "home") where nobody searches a phrase.
const MORE_CAP = 600;
const wordIndex = new Map();
for (const o of data.offers) {
  // Two letters are allowed now: su, et, un, ay. Units and bare numbers are not (see
  // scripts/searchterms.mjs, which owns the rule so the test can measure the same one).
  const words = new Set(indexWords(FOLD([o.title, o.brand, o.category].filter(Boolean).join(' '))));
  for (const w of words) {
    if (!wordIndex.has(w)) wordIndex.set(w, { n: 0, top: [] });
    const e = wordIndex.get(w);
    e.n++;
    // The picture does not travel with the row any more: the image index (img-*.json)
    // carries one URL per offer and is fetched once per page, which keeps this file
    // - the one that has to arrive before the first result - inside its budget.
    // A local thumbnail is the exception: it is a file name, not a URL, and the search
    // card already knows how to use it. Without it every result on the search page went
    // back to the chain's own CDN (measured: 0 of 116 cards local) while the home page
    // was fully local, so the fix only ever reached one page.
    // The row carried six fields and the store's old price was not one of them, so the
    // search card could not draw what the offer page draws: /search/milk/ rendered 108
    // cards with 29 crossed-out prices behind them and not one badge, and a discounted
    // row looked exactly like a full-price one in the one list where the difference is
    // the reason to click. The old price travels as a seventh field, 0 when the row has
    // none, and the card derives the same percentage the pipeline does.
    e.top.push([o.id, o.title, Math.round(o.price * 100) / 100, o.store, o.unit || '', thumbFileOf(o) || '',
      o.old_price && Number(o.old_price) > Number(o.price) ? Math.round(o.old_price * 100) / 100 : 0]);
  }
}
for (const e of wordIndex.values()) e.top.sort((a, b) => a[2] - b[2]);
// The same offer, reachable by its Arabic, English and Russian name too: a shopper who
// types "حليب" or "milk" or "молоко" gets the rows that "süt" already holds. Aliases
// only add a key; they never replace a word the catalogue itself carries, and a group
// with no offer behind it writes nothing.
let aliasGroups = 0, aliasKeys = 0, aliasMerged = 0, attributeGroups = 0;
// The keys that are a name for a shelf rather than a word a Turkish title happens to
// carry. The search page reads this to know that a phrase's word is the answer, not a
// filter on it.
const NAME_KEYS = {};
// The shelf's dominant category, per name key: the search uses it to tell a phrase that
// names two aisles from one that narrows a single aisle.
const CAT_OF = new Map(data.offers.map((o) => [o.id, o.category]));
const dominantCat = (ids) => {
  const c = new Map();
  for (const id of ids) { const k = CAT_OF.get(id); c.set(k, (c.get(k) || 0) + 1); }
  let best = '', n = -1;
  for (const [k, v] of c) if (v > n) { best = k; n = v; }
  return best;
};
const SHELVES = [];
try {
  const aliasFile = JSON.parse(readFileSync('data/aliases.json', 'utf8'));
  // The search index keeps words of three letters and up, so the Turkish names that are
  // shorter - "su" (water), "et" (meat), "un" (flour) - are not keys in it at all. The
  // water group therefore had no Turkish shelf and fell back to the English "water",
  // which is how the Arabic word for water opened on 7 cosmetics. This second map is
  // only for alias groups; the search index itself is unchanged.
  const catOf = new Map(data.offers.map((o) => [o.id, o.category]));
  let shortIndex = null;
  // A two-letter name is a word of its own ("su" water, "et" meat, "un" flour) and also
  // a word inside longer ones, so this index matched it anywhere in a title: "Su Nanesi"
  // shampoo, "Misel Su" micellar water and "Su Bazlı" cleaner each put themselves on the
  // water shelf, which is how the shelf carried rows that are not water. A Turkish
  // product name carries its head noun last - "Badem Pınarı Su", "Saka Su 0,5 L" - so a
  // short name counts only where the head is, and the ingredient and the adjective stop
  // reaching the shelf. Sizes and pack words are not the head.
  const SHORT_HEAD_STOP = new Set(['ml', 'cl', 'gr', 'g', 'kg', 'lt', 'l', 'adet', 'paket', 'kutu', 'li', 'lu', 'lü', 'lı', 'cm', 'mm', 'x', 'cc']);
  // A size travels glued to its number ("250g", "500ml", "950cc"), a multipack as "6x180"
  // or "2li", and a colour ends a title as often as a product does. In the head position
  // none of them is the product: without this, "Davidoff Filtre Kahve 250g" had the head
  // "250g" and left the coffee shelf, and 293 titles ending in "Beyaz" made a colour look
  // like the product. Measured on the catalogue of 29,496 offers, 29 Dec.
  const SIZE_GLUED = /^\d+([.,]\d+)?(ml|cl|gr|g|kg|lt|l|adet|li|lu|lü|lı|cm|mm|cc|x)$/;
  const MULTIPACK = /^\d+(x\d+)+[a-z]*$/;
  const NUMERIC = /^[\d.,x*/]+$/;
  const COLOURS = new Set(['beyaz', 'siyah', 'mavi', 'yesil', 'kirmizi', 'sari', 'pembe', 'mor', 'turuncu', 'kahverengi', 'gri', 'lacivert', 'bej', 'altin', 'gumus', 'seffaf', 'ekru']);
  // A closed, short list of words that must never open a shelf, by either route. A colour
  // ends a title and is never the product, and the same is true of the shapes and sizes
  // around it. Seven groups in the 29 Dec catalogue are blocked by this list: kirmizi,
  // beyaz, siyah, yesil, mavi, sari, seffaf.
  const ATTRIBUTE_NAMES = new Set([...COLOURS,
    // Shapes and sizes around a colour.
    'renkli', 'desenli', 'cizgili', 'buyuk', 'kucuk', 'orta', 'seti', 'paket', 'kutu',
    // English category words that reach a group through an alias: a shelf called "home"
    // held 1,338 offers, 46% of them in "other", and would have answered almost any
    // question with almost anything.
    'home', 'drinks', 'personal', 'pets', 'paper',
    // Adjectives and gerunds that describe a product rather than being one. Measured on
    // the containment shelves of 29 Dec: each of these was answering questions with the
    // whole aisle it sits in.
    'tam', 'tum', 'likit', 'kati', 'kablosuz', 'turk', 'yuksek', 'islak', 'derin', 'kalin',
    'dar', 'hizli', 'gunluk', 'gunduz', 'aninda', 'suzme', 'tahilli', 'domatesli', 'aroma',
    'leke', 'hacim', 'dokulme', 'kirisiklik', 'kirisik', 'pas', 'dolgu', 'kurulama',
    'temizleme', 'ten', 'tuy', 'kas', 'goz', 'dudak', 'oda', 'orman', 'evcil', 'yavru',
    'koyun', 'maden', 'dus', 'bulasik', 'okul', 'masaj', 'akne', 'odul', 'takviye',
    // The second pass, after the shelf rules shipped on 29 Dec: the containment shelves
    // that survived were read one by one and these are the ones that describe a property
    // or a place rather than a product. "roll" and "rulo" are a form, "gunes" and "bahce"
    // are places, "tat" is a taste, "premium" and "taze" and "kilitli" are adjectives, and
    // "kagit" is a material - the same reason "paper" was blocked in the first pass.
    'roll', 'rulo', 'gunes', 'yuzey', 'tat', 'alici', 'premium', 'taze', 'kilitli',
    'sebzeli', 'bahce', 'ucu', 'soganli', 'antibakteriyel', 'frozen', 'kagit',
    // And the ones the widened membership below would otherwise let back in: a head noun
    // that is a shelf name but describes the product rather than being it.
    'cesitleri', 'klasik', 'sade', 'meyveli', 'cam', 'set', 'bakim',
  ]);
  const headWordOf = (title) => {
    const toks = FOLD(title).split(' ').filter((t) => t && !NUMERIC.test(t) && !SIZE_GLUED.test(t) && !MULTIPACK.test(t) && !SHORT_HEAD_STOP.has(t) && !COLOURS.has(t));
    return toks.length ? toks[toks.length - 1] : '';
  };
  // Head nouns that name a device or a tool for the shelf's subject. A coffee grinder and
  // a water dispenser belong to coffee and to water; an apple cider vinegar does not
  // belong to apples. Taken from the catalogue, not from imagination: these are the heads
  // that appear on offers carrying a shelf name inside that shelf's own category.
  // "sirkesi" (vinegar) and "puresi" (puree) are deliberately absent - a form of the
  // product is not the product, which is the whole point of the rule.
  const DEVICE_HEADS = new Set(['makinesi', 'ekipmanlari', 'takimi', 'kapsul', 'cekirdegi', 'bardagi', 'sebili', 'sisesi', 'torbasi', 'serisi']);
  // A word opens a shelf only if it is a product rather than an attribute, and the test is
  // whether the catalogue ever uses it as a head noun. Measured on 29,496 offers, 29 Dec:
  // "elma" heads 20% of its titles, "sut" 59%, "cikolata" 51%, "limon" 35%, "portakal"
  // 34%, "somon" 38% - and "beyaz" and "siyah" head none at all, because a colour ends a
  // title and is never the thing being sold. That is a cleaner line than category
  // concentration, which put lemons (0.23) and whites (0.23) in the same place and would
  // have taken lemons, oranges, strawberries and salmon off the shelves to remove a colour.
  // This decides identity, never size: a shelf of two offers is a fine answer for an
  // assistant, and only ten of these shelves have a page at all.
  const titleOf = new Map(data.offers.map((o) => [o.id, o.title || '']));
  let headCounts = null;
  const headsAsProduct = (w) => {
    if (headCounts === null) {
      headCounts = new Map();
      for (const o of data.offers) {
        const h = headWordOf(o.title || '');
        if (h) headCounts.set(h, (headCounts.get(h) || 0) + 1);
      }
    }
    return headCounts.get(w) || 0;
  };
  const shortLookup = (w) => {
    const k = FOLD(w);
    if (!k) return null;
    if (shortIndex === null) {
      shortIndex = new Map();
      for (const o of data.offers) {
        const t = headWordOf(o.title);
        if (!t) continue;
        if (!shortIndex.has(t)) shortIndex.set(t, { n: 0, ids: [] });
        const e = shortIndex.get(t);
        e.n++;
        e.ids.push(o.id);
      }
    }
    // "İçme Suyu" is water and "meyve suyu" is juice, "çamaşır suyu" is bleach and "ağız
    // suyu" is mouthwash: the possessive of "su" is the head of 195 titles and almost none
    // of them is water, so this lookup stays on the bare head word. A water whose title
    // ends in a container ("Erikli Su Cam Şişe") is reached through the "içme suyu" shelf
    // and the search index, not through this one.
    const hit = shortIndex.get(k);
    return hit ? { n: hit.n, top: hit.ids.map((id) => { const o = data.offers.find((x) => x.id === id); return [id, o.title, o.price, o.store, o.unit || '', thumbFileOf(o) || '']; }) } : null;
  };
  for (const g of aliasFile.groups || []) {
    const rows = new Map();
    // The Turkish names own the shelf; a name in another language is only how a shopper
    // reaches it. "pasta" is the English word for this group and also a Turkish word for
    // cake, so when every key contributed its own offers the group held 28 cakes and the
    // Arabic معكرونة opened on them. Foreign keys still resolve, they never add a row.
    // A group with no Turkish name has nothing better to offer, so it keeps the old way.
    const own = (g.tr || []).length ? g.tr : [...(g.ar || []), ...(g.en || []), ...(g.ru || [])];
    const perName = [];
    for (const k of own) {
      const mine = new Map();
      // "bebek bezi" is two index keys, never one: looking up the phrase alone found
      // nothing, so the Arabic name for nappies pointed at an empty shelf. The rows a
      // phrase means are the offers that carry every one of its words.
      const full = wordIndex.get(FOLD(k)) || shortLookup(k);
      if (full) { for (const row of full.top) mine.set(row[0], row); }
      else {
        const parts = FOLD(k).split(' ').filter(Boolean);
        if (parts.length >= 2) {
          let shared = null;
          for (const w of parts) {
            const e = wordIndex.get(w) || shortLookup(w);
            if (!e) { shared = null; break; }
            const ids = new Set(e.top.map((r) => r[0]));
            shared = shared === null ? ids : new Set([...shared].filter((id) => ids.has(id)));
          }
          if (shared && shared.size) {
            for (const e of parts.map((w) => wordIndex.get(w) || shortLookup(w))) for (const row of e.top) if (shared.has(row[0])) mine.set(row[0], row);
          }
        }
      }
      if (mine.size) perName.push(mine);
      for (const row of mine.values()) rows.set(row[0], row);
    }
    // A name in another language reaches this shelf only if the offer it brings sits on
    // the same shelf the Turkish names already do. "pasta" is the English word for this
    // group and also a Turkish word for cake: unfiltered, it put 28 cakes on the shelf
    // معكرونة opens. "cookie" and "chips" are the same test and they pass, because Eti
    // Canga Cookie really is a biscuit and Şölen Greta Chips really is a crisp - the
    // rule keeps the loanwords and drops the wrong aisle, without a hand-kept list.
    let shelfCats = new Set();
    if (rows.size) {
      // The shelf is the part the group's Turkish names agree on. "zeytinyağı" is a
      // cooking oil and also a soap, and "yağ" is the word inside "yağ çözücü", so a
      // group named by any one of them carries that other meaning with it. A category
      // every Turkish name reaches is the product; one only a single name reaches is
      // that name's other trade. When the names share no category at all they keep the
      // union, because then there is nothing to agree on.
      const catSets = perName.map((mine) => new Set([...mine.keys()].map((id) => catOf.get(id))));
      shelfCats = catSets.length ? new Set(catSets[0]) : new Set();
      let shelf = catSets.length ? new Set(catSets[0]) : new Set();
      for (const s2 of catSets.slice(1)) shelf = new Set([...shelf].filter((c) => s2.has(c)));
      if (!shelf.size) for (const s2 of catSets) for (const c of s2) shelf.add(c);
      shelfCats = shelf;
      for (const id of [...rows.keys()]) if (!shelf.has(catOf.get(id))) rows.delete(id);
      // A group named by a single Turkish word has nothing to agree with itself: "su" is
      // water, and the rows it brought also sat in cosmetics, toys and clothes, so the
      // agreement above had nothing to remove and the water shelf kept rows that are not
      // water. The shelf keeps the categories that hold at least a fifth of its rows. A
      // group genuinely split across categories - napkins are paper and cleaning, close to
      // even - keeps them both, because no single meaning dominates it.
      const catRows = new Map();
      for (const id of rows.keys()) { const c = catOf.get(id); catRows.set(c, (catRows.get(c) || 0) + 1); }
      const dominant = new Set([...catRows].filter(([, n]) => n / rows.size >= 0.2).map(([c]) => c));
      if (dominant.size && dominant.size < catRows.size) {
        for (const id of [...rows.keys()]) if (!dominant.has(catOf.get(id))) rows.delete(id);
        shelfCats = dominant;
        shelf = dominant;
      }
      for (const k of [...(g.ar || []), ...(g.en || []), ...(g.ru || [])]) {
        const extra = wordIndex.get(FOLD(k)) || shortLookup(k);
        if (!extra) continue;
        for (const row of extra.top) if (shelf.has(catOf.get(row[0]))) rows.set(row[0], row);
      }
    }
    if (!rows.size) continue;
    // The shelf the chat reads. Rubi scored a question's words against product names in
    // any category, which is how an Egyptian "عندك ميه؟" came back with a shower gel and a
    // lip balm: the English "water" inside those names. The chat must not keep its own
    // copy of this rule, so the build publishes it - for each group, the names that open
    // it, the categories those names agree on, and the offers on the shelf.
    // Membership is the head noun, not the substring: an offer is on the shelf when the
    // last real word of its title is one of the group's names, or a device for them.
    // "Tarihi Odun Pazarı Elma Sirkesi" left the apple shelf and "Grundig Kahve Öğütücü"
    // stayed on the coffee shelf. The rows the group contributes to the search index are
    // left alone: this changes what the chat treats as a shelf, not what a search returns.
    const nameSet = new Set([...(g.tr || []), ...(g.ar || []), ...(g.en || []), ...(g.ru || [])].map((k) => FOLD(k)).filter(Boolean));
    const shelfRows = new Map();
    for (const [id, row] of rows) {
      const h = headWordOf(titleOf.get(id) || '');
      if (nameSet.has(h) || DEVICE_HEADS.has(h)) shelfRows.set(id, row);
    }
    // Widened membership: an offer whose head noun is one of the group's own names joins
    // the shelf even when its category sits outside the shelf's, because the head noun is
    // the product and the category agreement was only ever a way to guess at it. Measured
    // on the 29 Dec catalogue, the ceiling for this is 2,144 offers across 357 names, and
    // the descriptive heads above are what keep it from being a catch-all. The shelf's
    // identity is unchanged: only a group that already passed the head test reaches here.
    for (const k of nameSet) {
      if (ATTRIBUTE_NAMES.has(k)) continue;
      const e = wordIndex.get(k) || shortLookup(k);
      if (!e) continue;
      for (const row of e.top) {
        if (headWordOf(titleOf.get(row[0]) || '') === k) shelfRows.set(row[0], row);
      }
    }
    const nameHeads = [...nameSet].filter((w) => !w.includes(' ')).reduce((best, w) => Math.max(best, headsAsProduct(w)), 0);
    // The head rule can find nothing for a real product: "Marul Gobek", "Brokoli Demet",
    // "Pogaca 4'lu" all end in another word, so a lettuce shelf built from heads alone is
    // empty and the chat stops answering for lettuce at all. Dropping the name is worse
    // than keeping a slightly loose shelf, so a name with no head offers falls back to
    // containment - any title carrying the word - and is marked, because a loose shelf is
    // a fact to report, not to hide. The attribute list above is what keeps a colour from
    // coming back through this door.
    let via = 'head';
    if (!shelfRows.size && ![...nameSet].some((w) => ATTRIBUTE_NAMES.has(w))) {
      for (const [id, row] of rows) {
        if (FOLD(titleOf.get(id) || '').split(' ').some((t) => nameSet.has(t))) shelfRows.set(id, row);
      }
      if (shelfRows.size) via = 'containment';
    }
    if (shelfRows.size && (nameHeads > 0 || via === 'containment')) {
      SHELVES.push({
        keys: [...(g.tr || []), ...(g.ar || []), ...(g.en || []), ...(g.ru || [])],
        tr: g.tr || [],
        cats: [...new Set([...shelfRows.keys()].map((id) => catOf.get(id)))].sort(),
        ids: [...shelfRows.keys()],
        heads: nameHeads,
        via,
      });
    } else if (shelfRows.size || [...nameSet].some((w) => ATTRIBUTE_NAMES.has(w))) {
      attributeGroups++;
    }
    // Twenty-four, not five: an Arabic word reaches the catalogue through an alias, and
    // a five-row alias made every such word look like a five-item shelf.
    const top = [...rows.values()].sort((a, b) => a[2] - b[2]).slice(0, MORE_CAP);
    const n = rows.size;
    for (const k of [...(g.tr || []), ...(g.ar || []), ...(g.en || []), ...(g.ru || [])]) {
      for (const w of FOLD(k).split(' ').filter(Boolean)) {
        const have = wordIndex.get(w);
        if (have) {
          // The word is already a key because a Turkish title carries it, and it is also
          // this group's name in another language. Skipping it kept the accident: milk
          // held 23 rows of hair mask and never reached the 136 on the dairy shelf.
          if (have.n < n) {
            const merged = mergeShadowed(have, top, MORE_CAP);
            if (merged.n !== have.n) {
              wordIndex.set(w, { n: merged.n, top: merged.top });
              NAME_KEYS[w] = dominantCat(merged.top.map((r) => r[0]));
              aliasMerged++;
              aliasKeys++;
            }
          }
          continue;
        }
        wordIndex.set(w, { n, top: top.slice() });
        NAME_KEYS[w] = dominantCat(top.map((r) => r[0]));
        aliasKeys++;
      }
    }
    aliasGroups++;
  }
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}

// Words a shopper types that the catalogue never spells - a borrowed brand, a
// transliteration, a word for a shelf the Turkish titles name differently. The groups
// above only reach words the catalogue itself uses, so these are a list somebody can
// read and argue with: data/synonyms.json. A one-word row becomes an index key and a
// shelf of its own, so Rubi and the page answer the same thing; a phrase row is written
// to /data/idx/phrases.json, because a key is one word and a phrase is the search's job.
let synonymKeys = 0;
const SYN_SKIPPED = [];
try {
  const synFile = JSON.parse(readFileSync('data/synonyms.json', 'utf8'));
  const rowOf = new Map(data.offers.map((o) => [o.id, [o.id, o.title, Math.round(o.price * 100) / 100, o.store, o.unit || '', thumbFileOf(o) || '']]));
  const hay = new Map(data.offers.map((o) => [o.id, FOLD([o.title, o.brand, o.category].filter(Boolean).join(' '))]));
  const shelfByKey = new Map();
  for (const sh of SHELVES) for (const k of sh.keys) shelfByKey.set(FOLD(k), sh);
  const lookup = (key) => {
    const folded = FOLD(key).split(' ').filter(Boolean);
    let ids = null;
    if (folded.length > 1) {
      // A phrase target ("diş macunu") is not a key: it is the offers carrying every one
      // of its words, the same rule the search page uses for a two-word query.
      for (const w of folded) {
        const one = new Set((wordIndex.get(w) || { top: [] }).top.map((r) => r[0]));
        ids = ids === null ? one : new Set([...ids].filter((id) => one.has(id)));
      }
      ids = [...(ids || [])];
    } else {
      const sh = shelfByKey.get(folded[0]);
      ids = sh && sh.ids.length ? sh.ids : (wordIndex.get(folded[0]) || { top: [] }).top.map((r) => r[0]);
    }
    if (!ids || !ids.length) return null;
    return {
      ids,
      has: (id, word) => hay.has(id) && hay.get(id).split(' ').includes(FOLD(word)),
      row: (id) => rowOf.get(id),
    };
  };
  const { resolved, skipped } = resolveSynonyms(synFile.words, lookup, MORE_CAP);
  for (const s of skipped) SYN_SKIPPED.push(s.word + ': ' + s.why);
  const PHRASES = {};
  for (const s of resolved) {
    const words = FOLD(s.word).split(' ').filter(Boolean);
    if (words.length === 1) {
      wordIndex.set(words[0], { n: s.n, top: s.top });
      NAME_KEYS[words[0]] = dominantCat(s.top.map((r) => r[0]));
      // A curated shelf, and the only second source there is. Every other shelf is built
      // from the catalogue by the head-noun rule above; these come from data/synonyms.json,
      // a list a person wrote and can argue with, for words the catalogue never spells -
      // a borrowed brand, a transliteration, an Arabic name for a shelf Turkish titles name
      // differently. They carry no `via` field on purpose: they did not go through the
      // rule, and reading that as a missing field would be reading it wrong.
      SHELVES.push({ keys: [s.word], tr: [], cats: [], ids: s.ids });
      synonymKeys++;
    } else if (s.ids.length) {
      PHRASES[FOLD(s.word)] = { to: FOLD(s.to || ''), n: s.n, top: s.top };
    }
  }
  if (Object.keys(PHRASES).length) writeFileSync('dist/data/idx/phrases.json', JSON.stringify(PHRASES));
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}
console.log(`synonyms: ${synonymKeys} keys, ${SYN_SKIPPED.length} rows wrote nothing${SYN_SKIPPED.length ? ' (' + SYN_SKIPPED.join('; ') + ')' : ''}`);
console.log(`aliases: ${aliasGroups} groups, ${aliasKeys} extra keys, ${aliasMerged} shadowed keys merged onto their shelf`);
// dist/data/shelves.json - the chat's authority for which category a query may draw from.
// Written after the alias loop, so it carries the shelves the index actually built.
mkdirSync('dist/data', { recursive: true });
writeFileSync('dist/data/shelves.json', JSON.stringify({
  built: new Date().toISOString(),
  rule: "a group's shelf is the categories its Turkish names agree on; a name in another language only reaches offers already on it",
  groups: SHELVES,
}).replace(/</g, '\\u003c'));
console.log(`shelves: ${SHELVES.length} groups written to dist/data/shelves.json, ${attributeGroups} names dropped as attributes rather than products`);
// Size is reported, never acted on: a shelf of two offers answers "where is the cheapest
// X" as well as a shelf of two hundred, and only ten of these shelves have a page.
{
  const sizes = SHELVES.map((s) => s.ids.length).sort((a, b) => a - b);
  const bucket = { '1-3': 0, '4-9': 0, '10-19': 0, '20+': 0 };
  for (const n of sizes) bucket[n <= 3 ? '1-3' : n <= 9 ? '4-9' : n <= 19 ? '10-19' : '20+']++;
  console.log(`shelves: sizes 1-3 ${bucket['1-3']}, 4-9 ${bucket['4-9']}, 10-19 ${bucket['10-19']}, 20+ ${bucket['20+']}, median ${sizes.length ? sizes[Math.floor(sizes.length / 2)] : 0}`);
  // A shelf whose name is a head noun only once is one catalogue change away from being an
  // attribute, and the next build would drop it without a word. Naming them here is how
  // that stays visible instead of quiet.
  const contained = SHELVES.filter((s) => s.via === 'containment');
  console.log(`shelves: ${contained.length} opened by containment because the head rule found nothing, ${contained.reduce((n, s) => n + s.ids.length, 0)} offers between them${contained.length ? ' (' + contained.slice(0, 20).map((s) => (s.tr[0] || s.keys[0]) + ' ' + s.ids.length).join(', ') + ')' : ''}`);
  const fragile = SHELVES.filter((s) => s.heads <= 2);
  console.log(`shelves: ${fragile.length} rest on 1 or 2 head-noun offers${fragile.length ? ' (' + fragile.map((s) => (s.tr[0] || s.keys[0]) + ' ' + s.heads).slice(0, 15).join(', ') + ')' : ''}`);
}
// The shelf question pages, written here because the shelf index decides which products
// a page may draw from: the same groups the chat answers from, so a page cannot count a
// biscuit as milk. A question whose shelf is not in the index writes no page at all -
// a page with the wrong pool is worse than no page.
if (QA_PAGES.length) {
  const shelfByKey = new Map();
  for (const sh of SHELVES) for (const k of (sh.keys || [])) shelfByKey.set(String(k).toLocaleLowerCase('tr-TR'), sh);
  const groupFor = (qa) => {
    for (const k of [qa.shelf_key].concat(qa.shelf_keys || [])) {
      const g = shelfByKey.get(String(k || '').toLocaleLowerCase('tr-TR'));
      if (g && Array.isArray(g.ids) && g.ids.length) return g;
    }
    return null;
  };
  let written = 0;
  const missing = [];
  for (const qa of QA_PAGES) {
    const group = groupFor(qa);
    const shelfRows = qaRows(qa, group);
    if (!shelfRows || !shelfRows.rows.length) { missing.push(qa.slug); continue; }
    for (const lang of LANGS) {
      const dir = 'dist/' + (lang === 'ar' ? '' : lang + '/') + 'qa/' + qa.slug;
      mkdirSync(dir, { recursive: true });
      writeFileSync(dir + '/index.html', pageQa(lang, qa, shelfRows));
      written++;
    }
    console.log(`qa page: ${qa.slug} - ${shelfRows.matching} of ${shelfRows.shelf} on the shelf answer it`);
  }
  console.log(`qa pages: ${written} file(s) for ${QA_PAGES.length - missing.length} question(s)${missing.length ? ', no page for: ' + missing.join(', ') : ''}`);
}
mkdirSync('dist/data/idx', { recursive: true });
const byLetter = new Map();
const byMore = new Map();
// Two files per letter: the first ten of each word travel with the page (small enough
// that the first result lands fast), and the rest - up to forty - sit in a second file
// the page asks for only when someone presses "show more". A word with 856 offers
// used to answer with five and no way to reach the other 851.
// The rest of a word's shelf, in its own small file per first letter of the word.
// One file per language held every word and grew to half a megabyte, so the page could
// not load it and a shopper saw twelve results out of sixty-four. A shard is fetched
// only when someone searches a word in it, and a shard can hold a long tail: the cap is
// six hundred, not twenty-four. See MORE_CAP for why the number is what it is.
const shardOf = (w) => {
  const c = w[0] || '_';
  if (/[a-z0-9]/.test(c)) return c;
  // Arabic and Cyrillic letters are not safe as file names on every host, so the shard
  // is named by its code point instead: u62d for ح, unpadded, which is what the
  // worker's idxShard produces and what the deployed files are named.
  const cp = c.codePointAt(0);
  if ((cp >= 0x600 && cp <= 0x6ff) || (cp >= 0x400 && cp <= 0x4ff)) return 'u' + cp.toString(16);
  return 'xx';
};
for (const [w, e] of wordIndex) {
  const b = bucketOf(w);
  if (!byLetter.has(b)) byLetter.set(b, {});
  byLetter.get(b)[w] = [e.n, e.top.slice(0, 12)];
  if (e.top.length > 12) {
    const k = bucketOf(w) + '/' + shardOf(w);
    if (!byMore.has(k)) byMore.set(k, {});
    byMore.get(k)[w] = [e.n, e.top.slice(12, MORE_CAP)];
  }
}
// One index per category: every offer the category page lists, in the order it lists
// them, with the fields a card draws. The category page is rendered at the edge, and the
// shards are keyed by offer id - without this file one request would have to read all
// sixteen of them (3.7 MB) to find one aisle's rows. Twenty-one categories, one small
// file each; the paginated URLs (/category/<slug>/page/N/) are slices of the same file,
// which is why they cost no files at all.
// A category with 5,135 offers is 719 KB of JSON, and reading that on every request is
// the problem the shards were built to avoid (116 KB shard: 0.32 ms; the 3.1 MB file:
// 10.2 ms, the whole free-plan budget). So a category is written in chunks of 500 rows:
// a page of 40 lives inside one chunk of at most 75 KB, and twelve pages share it.
const CAT_CHUNK = 500;
const catCounts = {};
for (const slug of Object.keys(CAT_BY_SLUG)) {
  const rows = sortOffers(data.offers.filter((o) => o.category === slug))
    .map((o) => (chunkRow(o, thumbFileOf(o), isPlaceholderPic(o.image) || BAD_PIC.has(String(o.id)))));
  catCounts[slug] = rows.length;
  for (let i = 0; i * CAT_CHUNK < rows.length; i += 1) {
    writeFileSync(`dist/data/idx/cat-${slug}-${i}.json`, JSON.stringify(rows.slice(i * CAT_CHUNK, (i + 1) * CAT_CHUNK)));
  }
}
writeFileSync('dist/data/idx/cats.json', JSON.stringify(catCounts));

// One index per store, for the same reason a category has one: the paginated store URLs
// are slices of it, and a slice costs no file. Rows are written in the order the store
// page sorts them, so page 7 of a store holds the same products in the same order it
// held when that page was a file.
const STORE_CHUNK = 500;
const storeCounts = {};
for (const st of ACTIVE_STORES()) {
  const rows = sortOffers(data.offers.filter((o) => o.store === st.id))
    .map((o) => (chunkRow(o, thumbFileOf(o), isPlaceholderPic(o.image) || BAD_PIC.has(String(o.id)))));
  storeCounts[st.id] = rows.length;
  for (let i = 0; i * STORE_CHUNK < rows.length; i += 1) {
    writeFileSync(`dist/data/idx/store-${st.id}-${i}.json`, JSON.stringify(rows.slice(i * STORE_CHUNK, (i + 1) * STORE_CHUNK)));
  }
}
writeFileSync('dist/data/idx/stores.json', JSON.stringify(storeCounts));
// The brand index, for the five languages that are top-only: their brand pages are
// rendered at the edge from it, because 1,666 brands times five languages is 8,330 files
// on a site that already writes 7,847 pages. One file per brand would be 1,668 more files
// on top of that, and the file budget on 28 Dec was 18,235 of 19,600 - so the index is one
// ordered list of every offer grouped by brand, cut into 500-row files the way the
// catalogue list is, with each brand's offset in it. A brand's rows are contiguous, so an
// offset and a count are all the edge needs, and the whole index costs the files any other
// catalogue list costs. Without it /de/brand/pinar/ answered 404 while /tr/brand/pinar/
// was a page.
const BRAND_CHUNK = 500;
const brandCounts = {};
const brandNames = {};
const brandAt = {};
const brandSlugOf = (o) => slugOf(o.brand);
const brandRows = [];
for (const b of [...new Set(data.offers.map(brandSlugOf).filter(Boolean))].sort()) {
  const mine = data.offers.filter((o) => brandSlugOf(o) === b);
  const rows = sortOffers(mine)
    .map((o) => (chunkRow(o, thumbFileOf(o), isPlaceholderPic(o.image) || BAD_PIC.has(String(o.id)))));
  brandAt[b] = brandRows.length;
  brandCounts[b] = rows.length;
  // The heading is the brand as the chain wrote it, not the slug: "pinar" is a key,
  // "Pınar" is what a shopper reads.
  brandNames[b] = String((mine.find((o) => String(o.brand || '').trim()) || {}).brand || b).trim();
  for (const r of rows) brandRows.push(r);
}
for (let i = 0; i * BRAND_CHUNK < brandRows.length; i += 1) {
  writeFileSync(`dist/data/idx/brandrows-${i}.json`, JSON.stringify(brandRows.slice(i * BRAND_CHUNK, (i + 1) * BRAND_CHUNK)));
}
writeFileSync('dist/data/idx/brands.json', JSON.stringify(brandCounts));
writeFileSync('dist/data/idx/brand-at.json', JSON.stringify(brandAt));
writeFileSync('dist/data/idx/brand-names.json', JSON.stringify(brandNames));

// The global list paginates the same way: /page/2/ is a slice of one index, not a file.
const LIST_CHUNK = 500;
const listRows = sortOffers(data.offers)
  .map((o) => (chunkRow(o, thumbFileOf(o), isPlaceholderPic(o.image) || BAD_PIC.has(String(o.id)))));
for (let i = 0; i * LIST_CHUNK < listRows.length; i += 1) {
  writeFileSync(`dist/data/idx/all-${i}.json`, JSON.stringify(listRows.slice(i * LIST_CHUNK, (i + 1) * LIST_CHUNK)));
}
writeFileSync('dist/data/idx/list.json', JSON.stringify({ total: listRows.length }));
let idxBytes = 0, idxMax = 0;
for (const [b, obj] of [...byLetter.entries()].sort()) {
  const body = JSON.stringify(obj);
  writeFileSync(`dist/data/idx/w-${b}.json`, body);
  idxBytes += Buffer.byteLength(body);
  idxMax = Math.max(idxMax, Buffer.byteLength(body));
}
writeFileSync('dist/data/idx/names.json', JSON.stringify(NAME_KEYS));
phase('data');
console.log(`search index: ${byLetter.size} files, ${Math.round(idxBytes / 1024)} KB, largest ${Math.round(idxMax / 1024)} KB, ${wordIndex.size} words, ${Object.keys(NAME_KEYS).length} of them names for a shelf`);
let moreBytes = 0, moreMax = 0;
for (const [b, obj] of [...byMore.entries()].sort()) {
  const body = JSON.stringify(obj);
  mkdirSync(`dist/data/idx/more/${b.split('/')[0]}`, { recursive: true });
  writeFileSync(`dist/data/idx/more/${b}.json`, body);
  moreBytes += Buffer.byteLength(body);
  moreMax = Math.max(moreMax, Buffer.byteLength(body));
}
console.log(`search more: ${byMore.size} files, ${Math.round(moreBytes / 1024)} KB, largest ${Math.round(moreMax / 1024)} KB`);

// The picture for a result, in its own small file per first letter of the offer id.
// A word file already holds the five cheapest offers; this holds only where each
// product's picture lives, so the search page shows the product itself without the
// word file growing a URL per row. Products with no picture get no entry and keep the
// placeholder.
const imgBucketOf = (id) => {
  const t = String(id).toLowerCase();
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) & 0xffff;
  return (t[0] || 'x') + (h % 4);
};
const imgByLetter = new Map();
for (const o of data.offers) {
  const url = String(o.image || '').trim();
  if (!url || isPlaceholderPic(url)) continue;
  // One file per first letter would put Migros's 2,300 products in a single 383KB
  // file, past the size budget, so each letter is split four ways by a hash of the id.
  const b = imgBucketOf(o.id);
  if (!imgByLetter.has(b)) imgByLetter.set(b, {});
  imgByLetter.get(b)[o.id] = url;
}
let imgBytes = 0, imgMax = 0, imgN = 0;
for (const [b, obj] of [...imgByLetter.entries()].sort()) {
  const body = JSON.stringify(obj);
  writeFileSync(`dist/data/idx/img-${b}.json`, body);
  imgBytes += Buffer.byteLength(body);
  imgMax = Math.max(imgMax, Buffer.byteLength(body));
  imgN += Object.keys(obj).length;
}
console.log(`image index: ${imgByLetter.size} files, ${Math.round(imgBytes / 1024)} KB, largest ${Math.round(imgMax / 1024)} KB, ${imgN} offers with a picture`);
// The origin every page declares as itself, published for the Functions: an offer page
// rendered at the edge and a language page rewritten by the middleware both need the
// configured origin, not the host the request happened to arrive on. Without this a
// preview URL or a second host declares itself canonical and splits the index.
writeFileSync('dist/data/site.json', JSON.stringify({ origin: SITE }).replace(/</g, '\\u003c'));
// One wildcard line is enough for today's crawlers and says nothing about tomorrow's: a
// change to how a bot group is parsed, or a default that stops treating * as permission,
// silently locks the AI answer engines out. Named, the permission is a decision on record.
writeFileSync('dist/robots.txt', [
  'User-agent: *',
  'Allow: /',
  '',
  '# Search engines',
  'User-agent: Googlebot', 'Allow: /',
  'User-agent: Bingbot', 'Allow: /',
  'User-agent: YandexBot', 'Allow: /',
  '',
  '# AI answer engines - allowed on purpose',
  'User-agent: GPTBot', 'Allow: /',
  'User-agent: OAI-SearchBot', 'Allow: /',
  'User-agent: ChatGPT-User', 'Allow: /',
  'User-agent: PerplexityBot', 'Allow: /',
  'User-agent: Perplexity-User', 'Allow: /',
  'User-agent: ClaudeBot', 'Allow: /',
  'User-agent: Claude-User', 'Allow: /',
  'User-agent: Claude-SearchBot', 'Allow: /',
  'User-agent: Google-Extended', 'Allow: /',
  'User-agent: Applebot-Extended', 'Allow: /',
  'User-agent: CCBot', 'Allow: /',
  '',
  `Sitemap: ${SITE}/sitemap.xml`,
  '',
].join('\n'));
// IndexNow proves control of the host with a key file at the root, and the pipeline posts
// the URLs that changed to the engines that take it (scripts/indexnow.mjs). Written here,
// with robots.txt, so every build ships it - a site-only build included.
{
  const kf = keyFile();
  writeFileSync('dist/' + kf.path, kf.body);
}
const lastmodOf = (route) => {
  if (route && route.kind === 'store') return String(lastReadAtOf(route.store) || data.generated_at).slice(0, 10);
  return data.generated_at.slice(0, 10);
};
// ---- what the sitemap nominates ------------------------------------------------------
// Decided 29 Dec on the numbers the live sitemap measured: 30,659 URLs, of which 29,325
// were offer pages - a week's price, republished under a new id when the chain renumbers,
// and 710 of them sitting in Search Console as crawled and left out. An offer page is
// still built, still linked and still crawlable; it is simply not submitted any more.
// What is submitted is what stays: stores, categories, brands, catalogues and the standing
// pages, in every language the page exists in.
//
// The files are per language and per type so Search Console reports a language's coverage
// on its own, and so a brand layer that is thin in a language cannot hide inside a total.
const SITEMAP_TYPES = ['brands', 'stores', 'categories', 'catalogs', 'pages', 'offers'];
// The four languages that carry a catalogue, the shelf questions and a brand layer. The
// five top-only languages keep their stores and categories, which stand on their own; a
// 1,007-brand layer translated over a Turkish offer set is the thin layer this sitemap is
// meant to stop submitting.
const DEEP_LANGS = ['ar', 'en', 'tr', 'ru'];
const typeOf = (route) => (route.kind === 'brand' ? 'brands'
  : route.kind === 'store' ? 'stores'
    // The category index belongs with the categories in every language. It was counted
    // in pages for the four deep languages and in categories for the five top-only ones,
    // which is how 21 and 22 came out of the same site on 29 Dec.
    : route.kind === 'cat' || route.kind === 'catHub' ? 'categories'
      : route.kind === 'catalog' ? 'catalogs'
        : 'pages');
const langsForType = (type) => (type === 'brands' || type === 'catalogs' ? DEEP_LANGS : LANGS);
const byFile = new Map();
const pushEntry = (lang, type, entry) => {
  const key = `${lang}-${type}`;
  if (!byFile.has(key)) byFile.set(key, []);
  byFile.get(key).push(entry);
};
const urls = [];
for (const route of routes) {
  // A search result page is a way in, not a page to index: it was 83 of the sitemap's
  // 14,795 URLs and every one of them is a duplicate of the offers it lists.
  if (route.kind === 'search' || route.kind === 'searchIndex') continue;
  // A store page with nothing on it is noindex (scripts/storeempty.mjs). Submitting a
  // noindex URL is a contradiction Search Console reports back as an error, so it stays
  // reachable from the stores index and leaves the sitemap until it has offers again.
  if (route.kind === 'store' && isEmptyStorePage(route, offersFor(route), route.blocked === true)) continue;
  // A comparison page is built for four languages, so its alternates are those four.
  // The same list the page itself offers: a brand page's alternates named the five
  // top-only languages, whose URLs answer 404.
  const langs = (route.kind === 'compare' ? COMPARE_LANGS
    : route.kind === 'brand' || route.kind === 'catalog' ? LANGS.filter((l) => writesPage(l, route))
    : LANGS).filter((l) => SITEMAP_LANGS.includes(l));
  // A staple page in Arabic keeps its own word in the path (/search/حليب/), and a raw
  // Arabic path inside <loc> is not a URL a sitemap consumer will fetch: measured on
  // 24 Dec, 11 Arabic links in the sitemap returned 400 until they were encoded. The
  // path a browser builds is encoded for it, so the sitemap encodes the same way.
  // The languages this page is nominated in. A brand page is nominated only where the
  // brand layer is real, and its alternates name exactly the same languages: an alternate
  // that is not itself nominated is a one-way hreflang, which Search Console reports back.
  const listed = langs.filter((l) => langsForType(typeOf(route)).includes(l));
  const sitemapLink = (l) => encodeURI(route.kind === 'search' ? SITE + staplePath(route.q, l) : url(route, l));
  const alts = listed.map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${sitemapLink(l)}"/>`).join('\n')
    + `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${sitemapLink('ar')}"/>`;
  // Three kinds of URL leave the sitemap, decided 26 Dec on their own numbers: a search
  // page is noindex (88 URLs), a comparison page carries under 150 words (2,813), and a
  // paginated page is a slice of a list whose page 1 is already listed (10,216). Listing a
  // noindex URL is a contradiction Search Console reports back; listing a slice spends
  // crawl budget on a page that says nothing page 1 does not.
  if (route.kind === 'search' || route.kind === 'compare' || route.kind === 'page') continue;
  // A search result page is noindex,follow with a canonical to /search/ (see the page
  // itself), so submitting it can only earn "Submitted URL marked noindex" in Search
  // Console. Measured 26 Dec: 11 such URLs sat in the sitemap. The search index itself
  // (/search/) carries the same noindex tag, so it leaves with them - it was still in the
  // pages file on 29 Dec after the offers came out.
  if (route.kind === 'search' || route.kind === 'searchIndex') continue;
  for (const l of listed) {
    if (route.kind === 'search' && route.lang !== l) continue;
    urls.push(`  <url>\n    <loc>${sitemapLink(l)}</loc>\n    <lastmod>${lastmodOf(route)}</lastmod>\n${alts}\n  </url>`);
  }
}
writeFileSync('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`);
// The staple pages used to carry the Turkish slug in every language. Those URLs
// still exist in links and in what search engines indexed, so each one redirects
// to the page for the language it was serving.
const redir = [];
for (const st of STAPLES) {
  for (const l of LANGS) {
    const from = `${langBase(l)}search/${slugOf(st.tr)}/`;
    const to = staplePath(st, l);
    if (from !== to) redir.push(`${encodeURI(from)} ${encodeURI(to)} 301`);
  }
}
// The first offer-page shape wrote one page per offer per language, at
// /en/offer/<id>/ and /tr/offer/<id>/. Those URLs are in old links and in what
// search engines indexed, so they must not 404 now that a single page carries all
// three languages. Splat rules keep this to two lines: Cloudflare Pages allows
// 2,000 static rules but only 100 dynamic ones, and 6,840 offers x 2 static rules
// would have blown the static limit. The destination query string is read by the
// page's own boot script, which shows that language's section.
// /search/<any word>/ is answered by the search page itself, in the browser, from the
// letter file that word needs. Without this rule a word outside the fixed list was a
// 404; with it, every word is a real page at a real URL.
// A word is one path segment. The rule used to rewrite to /search/index.html, which
// Pages answers with a 308 to /search/ - a rewrite cannot follow that, so every word
// URL was a 404. The target is the directory itself, and :word keeps the rule from
// matching /search/ and looping.
redir.push('/search/:word /search/ 200');
redir.push('/search/:word/ /search/ 200');
// A word with a space arrives as two segments, so one placeholder is not enough.
redir.push('/search/:a/:b /search/ 200');
redir.push('/search/:a/:b/ /search/ 200');
redir.push('/en/search/:a/:b/ /en/search/ 200');
redir.push('/tr/search/:a/:b/ /tr/search/ 200');
redir.push('/ru/search/:a/:b/ /ru/search/ 200');
redir.push('/en/search/:word /en/search/ 200');
redir.push('/en/search/:word/ /en/search/ 200');
redir.push('/tr/search/:word /tr/search/ 200');
redir.push('/tr/search/:word/ /tr/search/ 200');
redir.push('/ru/search/:word /ru/search/ 200');
redir.push('/ru/search/:word/ /ru/search/ 200');
// Arabic is the site's default and its pages carry no prefix: the Arabic chat is
// /chat/, while the other eight languages are /en/chat/, /tr/chat/ and so on. A
// visitor or a link that follows that pattern and writes /ar/chat/ got the site's
// 404 page. The prefix is a real address for the other languages, so the Arabic one
// redirects to the page it names instead of 404ing. Only the chat: a blanket /ar/*
// rule would shadow anything the build ever writes under that prefix.
redir.push('/ar/chat/ /chat/ 301');
redir.push('/ar/chat /chat/ 301');
redir.push('/en/offer/* /offer/:splat?lang=en 301');
redir.push('/tr/offer/* /offer/:splat?lang=tr 301');
redir.push('/ru/offer/* /offer/:splat?lang=ru 301');
// An offer that was republished under a new id keeps the address a visitor already has.
// kimmarket and koctas renumbered every row on 21 December; these are those links.
// An offer republished under a new id keeps the address a visitor already has - but not
// as rules in this file. Each pair was five rules (the plain path and four languages), and
// the map grows with churn: it held 360 pairs on 28 Dec at 07:03 and 1,271 at 11:29, which
// is 6,355 rules on its own. That is how this file reached 6,435 rules and stopped being
// applied at all. The map is published as data and functions/_proto.js answers it when the
// id it was asked for is not in the catalogue, which is the only time it can matter.
{
  const map = (() => { try { return JSON.parse(readFileSync('data/id-redirects.json', 'utf8')); } catch (e) { console.error('data/id-redirects.json could not be read (' + e.message + '): no redirect will be written'); return {}; } })();
  const pairs = Object.fromEntries(Object.entries(map).filter(([from, to]) => from && to && from !== to));
  writeFileSync('dist/data/id-redirects.json', JSON.stringify(pairs));
  // Every ended offer the catalogue has dropped, with the day it ended. The edge answers 410
  // for an address in here and 301s to the store for one that is merely not in this week's
  // catalogue yet. Merged with the file on disk, and pruned after a year: an address that has
  // been gone for a year is not worth carrying, and the file is read on every miss.
  const gonePath = 'data/gone-offers.json';
  const gone = mergeGone((() => { try { return JSON.parse(readFileSync(gonePath, 'utf8')); } catch (e) { return {}; } })(), GONE_NOW, TODAY);
  writeFileSync(gonePath, JSON.stringify(gone));
  writeFileSync('dist/data/gone-offers.json', JSON.stringify(gone));
  if (Object.keys(gone).length) console.log(`gone offers: ${Object.keys(gone).length} ended addresses answer 410 (ended more than ${GONE_AFTER_DAYS} days ago)`);
  if (Object.keys(pairs).length) console.log(`id redirects: ${Object.keys(pairs).length} old offer addresses keep working, answered by the edge`);
}
// The comparison redirects are NOT rules in this file. A group's address moves whenever
// its key moves, and the map answers each old slug once and keeps answering it - but as
// rules it was 564 lines (141 slugs x 4 languages), which is what pushed this file over
// Cloudflare's 2,000-static-rule limit. Measured 28 Dec 2026: at 2,444 rules Pages applied
// none of them - /api/ingest-status.json, the first line in the file, answered 404, and so
// did all 141 comparison slugs, including the ones inside the first 2,000. The map is
// published as data instead and functions/_middleware.js answers it, so the file keeps the
// rules that must be static.
writeFileSync('dist/data/compare-redirects.json', JSON.stringify(COMPARE_REDIRECTS));
// site/_redirects carries the hand-written rules - the two read-only API paths the
// morning health check names. It was copied into dist/ above and then overwritten by this
// file's generated rules, so those two lines never shipped: /api/ingest-status.json
// answered 404 on the site's own domain, which is the exact failure the rule was written
// for, and the check read as "the file does not exist" every morning since.
{
  try {
    const hand = readFileSync('site/_redirects', 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    for (const l of hand) if (!redir.includes(l)) redir.unshift(l);
  } catch (e) {
    console.error('site/_redirects could not be read (' + e.message + '): the hand-written rules will not ship');
  }
}
// Arabic is the default language and is served at the root, so /ar/... was never built.
// The prefix is handled by the middleware (functions/_middleware.js), not here: two rules
// for it used to sit at the end of this file - /ar/ and /ar/* - and never shipped,
// because Pages keeps the first 2,000 static rules and drops the rest without saying so.
// Measured 27 Dec on build 644f8087: /ar/brand/pinar/, /ar/catalog/bim/2026-W51/,
// /ar/store/bim/ and /ar/ all answered 404 while /ar/offer/<id>/ redirected, which is the
// rule the middleware owned. Do not move the prefix back into this file.
writeFileSync('dist/_redirects', redir.join('\n') + '\n');
// Pages keeps 2,000 static rules and drops the tail silently, which is how the /ar/
// rules above stopped shipping. Say it out loud if the file grows past the limit again.
// A file over the limit is not a file with a trimmed tail: measured 28 Dec 2026, at 2,444
// rules Cloudflare applied none of them, and the first line of the file 404'd on the live
// domain. Deploying that silently is worse than not deploying, so the build stops here.
// The limit is 2,000 static rules plus 100 dynamic ones (Cloudflare Pages, _redirects).
if (redir.length > 2000) {
  throw new Error(`_redirects has ${redir.length} rules, over the 2,000 static rules Cloudflare Pages applies. A file past the limit is not trimmed, it is ignored: measured 28 Dec 2026, every rule in a 2,444-rule file answered 404 on the live domain. Move rules to the middleware or to the data the edge reads before publishing.`);
}
console.log(`redirects: ${redir.length}`);

console.log(`built ${pages} pages, ${data.offers.length} offers, week ${data.week_label}`);
// Appended to build.mjs: one page per offer in each language.
// Run after the listing pages are written (same process, end of build.mjs).

const CAT_LINE = {
  'fruits-vegetables': { ar: 'من قسم الخضار والفواكه', en: 'From the fruit and veg range', tr: 'Meyve sebze reyonundan' },
  'meat-deli': { ar: 'من قسم اللحوم ومصنّعاتها', en: 'From the meat and deli counter', tr: 'Et ve şarküteri reyonundan' },
  'dairy-breakfast': { ar: 'من قسم الألبان والإفطار', en: 'From the dairy and breakfast range', tr: 'Süt ve kahvaltılık reyonundan' },
  bakery: { ar: 'من المخبوزات', en: 'From the bakery', tr: 'Fırın reyonundan' },
  frozen: { ar: 'من المجمّدات', en: 'From the frozen range', tr: 'Dondurulmuş ürünlerden' },
  pantry: { ar: 'من المواد الأساسية للطبخ', en: 'From the pantry and cooking staples', tr: 'Temel gıda ürünlerinden' },
  snacks: { ar: 'من السناكس والحلويات', en: 'From the snacks and sweets range', tr: 'Atıştırmalık ve tatlılardan' },
  drinks: { ar: 'من المشروبات', en: 'From the drinks range', tr: 'İçecek reyonundan' },
  'personal-care': { ar: 'من العناية الشخصية', en: 'From the personal care range', tr: 'Kişisel bakım ürünlerinden' },
  'baby-kids': { ar: 'من قسم الأطفال', en: 'From the baby and kids range', tr: 'Anne bebek ürünlerinden' },
  cleaning: { ar: 'من مواد التنظيف', en: 'From the cleaning range', tr: 'Temizlik ürünlerinden' },
  paper: { ar: 'من الورقيات', en: 'From the paper and tissue range', tr: 'Kağıt ürünlerinden' },
  pets: { ar: 'من مستلزمات الحيوانات الأليفة', en: 'From the pet range', tr: 'Evcil hayvan ürünlerinden' },
  clothing: { ar: 'من الملابس', en: 'From the clothing range', tr: 'Giyim ürünlerinden' },
  'home-living': { ar: 'من أدوات المنزل', en: 'From the home range', tr: 'Ev ve yaşam ürünlerinden' },
  supplements: { ar: 'من المكمّلات الغذائية', en: 'From the supplements range', tr: 'Takviye ürünlerinden' },
  'ready-food': { ar: 'من الوجبات الجاهزة', en: 'From the ready food range', tr: 'Hazır yemeklerden' },
  other: { ar: 'من عروض المتجر', en: 'From the store catalogue', tr: 'Market kataloğundan' },
  electronics: { ar: 'من الإلكترونيات', en: 'From the electronics range', tr: 'Elektronik reyonundan' },
  toys: { ar: 'من قسم الألعاب', en: 'From the toys aisle', tr: 'Oyuncak reyonundan' },
  stationery: { ar: 'من القرطاسية', en: 'From the stationery range', tr: 'Kırtasiye reyonundan' },
}
// Keyed by category, then by language: CAT_LINE[slug][lang]. These lines were
// once stored as CAT_LINE.ru[slug], which no lookup ever read.
const CAT_LINE_RU = {
 "fruits-vegetables": "Из отдела овощей и фруктов",
 "meat-deli": "Из мясного отдела",
 "dairy-breakfast": "Из отдела молочного и завтраков",
 "bakery": "Из отдела хлеба и выпечки",
 "frozen": "Из отдела замороженных продуктов",
 "pantry": "Из отдела бакалеи",
 "drinks": "Из отдела напитков",
 "snacks": "Из отдела снеков",
 "personal-care": "Из отдела личной гигиены",
 "baby-kids": "Из детского отдела",
 "cleaning": "Из отдела уборки и бытовой химии",
 "paper": "Из отдела бумаги и салфеток",
 "pets": "Из отдела товаров для животных",
 "clothing": "Из отдела одежды",
 "home-living": "Из отдела товаров для дома",
 "supplements": "Из отдела витаминов и добавок",
 "ready-food": "Из отдела готовой еды",
 "other": "Из каталога магазина",
 "electronics": "Из отдела электроники",
 "toys": "Из отдела игрушек",
 "stationery": "Из отдела канцелярии"
};
for (const [slug, line] of Object.entries(CAT_LINE_RU)) CAT_LINE[slug] = { ...(CAT_LINE[slug] || {}), ru: line };
const CAT_LINE_FA = {
 "fruits-vegetables": "از بخش میوه و سبزیجات",
 "meat-deli": "از بخش گوشت و فرآورده‌های گوشتی",
 "dairy-breakfast": "از بخش لبنیات و صبحانه",
 "bakery": "از نانوایی",
 "frozen": "از بخش محصولات منجمد",
 "pantry": "از خواروبار و مواد اصلی پخت",
 "snacks": "از بخش تنقلات و شیرینی",
 "drinks": "از بخش نوشیدنی‌ها",
 "personal-care": "از بخش مراقبت شخصی",
 "baby-kids": "از بخش نوزاد و کودک",
 "cleaning": "از بخش مواد شوینده و نظافت",
 "paper": "از بخش دستمال کاغذی و کاغذ",
 "pets": "از بخش حیوانات خانگی",
 "clothing": "از بخش پوشاک",
 "home-living": "از بخش خانه و زندگی",
 "supplements": "از بخش مکمل‌های غذایی",
 "ready-food": "از بخش غذای آماده",
 "other": "از کاتالوگ فروشگاه",
 "electronics": "از بخش الکترونیک",
 "toys": "از بخش اسباب‌بازی",
 "stationery": "از بخش نوشت‌افزار"
};
for (const [slug, line] of Object.entries(CAT_LINE_FA)) CAT_LINE[slug] = { ...(CAT_LINE[slug] || {}), fa: line };
const CAT_LINE_UR = {
 "fruits-vegetables": "پھل اور سبزی کے زمرے سے",
 "meat-deli": "گوشت اور ڈیلی کے زمرے سے",
 "dairy-breakfast": "ڈیری اور ناشتے کے زمرے سے",
 "bakery": "بیکری سے",
 "frozen": "منجمد اشیاء کے زمرے سے",
 "pantry": "راشن اور پکائی کی بنیادی اشیاء سے",
 "snacks": "اسنیکس اور مٹھائی کے زمرے سے",
 "drinks": "مشروبات کے زمرے سے",
 "personal-care": "ذاتی نگہداشت کے زمرے سے",
 "baby-kids": "بچوں کے زمرے سے",
 "cleaning": "صفائی کے زمرے سے",
 "paper": "کاغذ اور ٹشو کے زمرے سے",
 "pets": "پالتو جانوروں کے زمرے سے",
 "clothing": "کپڑوں کے زمرے سے",
 "home-living": "گھر اور رہن سہن کے زمرے سے",
 "supplements": "غذائی سپلیمنٹس کے زمرے سے",
 "ready-food": "تیار کھانے کے زمرے سے",
 "other": "اسٹور کے کیٹلاگ سے",
 "electronics": "الیکٹرانکس کے زمرے سے",
 "toys": "کھلونوں کے زمرے سے",
 "stationery": "اسٹیشنری کے زمرے سے"
};
for (const [slug, line] of Object.entries(CAT_LINE_UR)) CAT_LINE[slug] = { ...(CAT_LINE[slug] || {}), ur: line };
const CAT_LINE_ES = {
 "fruits-vegetables": "De la sección de fruta y verdura",
 "meat-deli": "De la sección de carne y charcutería",
 "dairy-breakfast": "De la sección de lácteos y desayuno",
 "bakery": "De la panadería",
 "frozen": "De la sección de congelados",
 "pantry": "De la despensa y los básicos de cocina",
 "snacks": "De la sección de aperitivos y dulces",
 "drinks": "De la sección de bebidas",
 "personal-care": "De la sección de cuidado personal",
 "baby-kids": "De la sección de bebé y niños",
 "cleaning": "De la sección de limpieza",
 "paper": "De la sección de papel y celulosa",
 "pets": "De la sección de mascotas",
 "clothing": "De la sección de ropa",
 "home-living": "De la sección de hogar",
 "supplements": "De la sección de complementos alimenticios",
 "ready-food": "De la sección de comida preparada",
 "other": "Del catálogo de la tienda",
 "electronics": "De la sección de electrónica",
 "toys": "De la sección de juguetes",
 "stationery": "De la sección de papelería"
};
for (const [slug, line] of Object.entries(CAT_LINE_ES)) CAT_LINE[slug] = { ...(CAT_LINE[slug] || {}), es: line };
const CAT_LINE_FR = {
  'fruits-vegetables': 'Du rayon fruits et légumes',
  'meat-deli': 'Du rayon boucherie et charcuterie',
  'dairy-breakfast': 'Du rayon crémerie et petit-déjeuner',
  bakery: 'Du rayon boulangerie',
  frozen: 'Du rayon surgelés',
  pantry: 'Du rayon épicerie',
  snacks: 'Du rayon apéritif et confiserie',
  drinks: 'Du rayon boissons',
  'personal-care': 'Du rayon hygiène et beauté',
  'baby-kids': 'Du rayon bébé et enfants',
  cleaning: 'Du rayon entretien et produits ménagers',
  paper: 'Du rayon papier et mouchoirs',
  pets: 'Du rayon animaux',
  clothing: 'Du rayon vêtements',
  'home-living': 'Du rayon maison',
  supplements: 'Du rayon compléments alimentaires',
  'ready-food': 'Du rayon plats préparés',
  other: 'Du catalogue du magasin',
  electronics: 'Du rayon électronique',
  toys: 'Du rayon jouets',
  stationery: 'Du rayon papeterie',
};
const CAT_LINE_DE = {
  'fruits-vegetables': 'Aus der Obst- und Gemüseabteilung',
  'meat-deli': 'Aus der Fleisch- und Wurstabteilung',
  'dairy-breakfast': 'Aus der Molkerei- und Frühstücksabteilung',
  bakery: 'Aus der Backabteilung',
  frozen: 'Aus der Tiefkühlabteilung',
  pantry: 'Aus der Abteilung Grundnahrungsmittel',
  snacks: 'Aus der Snack- und Süßwarenabteilung',
  drinks: 'Aus der Getränkeabteilung',
  'personal-care': 'Aus der Körperpflegeabteilung',
  'baby-kids': 'Aus der Baby- und Kinderabteilung',
  cleaning: 'Aus der Reinigungsabteilung',
  paper: 'Aus der Abteilung Papier und Taschentücher',
  pets: 'Aus der Tierbedarfsabteilung',
  clothing: 'Aus der Bekleidungsabteilung',
  'home-living': 'Aus der Haushaltsabteilung',
  supplements: 'Aus der Abteilung Nahrungsergänzung',
  'ready-food': 'Aus der Abteilung Fertiggerichte',
  other: 'Aus dem Katalog des Markts',
  electronics: 'Aus der Elektronikabteilung',
  toys: 'Aus der Spielwarenabteilung',
  stationery: 'Aus der Schreibwarenabteilung',
};
// What a generated offer page needs beyond the offer itself: the site name, the store
// names, the category names and each category's opening line, in every language. The
// edge renderer (functions/_proto.js) reads this file instead of carrying a copy: a
// store or a category added here is on the generated page the same day, and the two
// can never disagree about a name. Written after CAT_LINE_RU is merged, so every line
// carries all four languages.
writeFileSync('dist/data/offer-ui.json', JSON.stringify({
  brand: BRAND,
  stores: Object.fromEntries(STORES.map((x) => [x.id, x.name])),
  // Every language the taxonomy names, not three of them: the edge renderer draws the
  // category page and the offer sentence from this file, and a category it had no name
  // for came out in English on de, es, fa, fr and ur.
  cats: Object.fromEntries(CATEGORIES.map((c) => [c.slug, Object.fromEntries(LANGS.filter((l) => c[l]).map((l) => [l, c[l]]))])),
  catLines: CAT_LINE,
  // The card-price sentence, per language, from the one table in site/cardprice.js. The
  // offer page is rendered by functions/_proto.js, whose bundle carries only functions/,
  // so it cannot import that file: the strings travel as data like every other string
  // the generated page needs.
  cardNote: Object.fromEntries(LANGS.map((l) => [l, AVCARD.sentence(l)])),
  // The manufacturer's list-price line, and the chains it belongs to. The offer page is
  // drawn at the edge, whose bundle carries only functions/, so the sentence travels as
  // data like every other string that page needs.
  listPrice: { stores: [...MAKER], text: MAKER_NOTE },
}).replace(/</g, '\\u003c'));
// The shell every built page carries, for the one page that is no longer built. The
// offer page is rendered at the edge now (functions/_proto.js), so the header, its
// store menu, the language switcher's labels and the build stamp have to reach the
// function as data. Written from the same tables the built pages use, so a store added
// to the menu is on the generated page without a second list to keep in step. The
// language links stay a placeholder: they point at the offer in each language, and only
// the function knows which offer it is rendering.
// The site footer, in one place, because two pages now need it: every built page, and
// the offer page the edge renders. The generated page had no footer at all - 9,598 pages
// with no way to a store, a legal page or the site itself - because shell.json carried the
// header and nothing else. The markup is the built pages' own, unchanged, so the two
// cannot drift: build.mjs writes it into shell.json from this one function.

function FOOT_HTML(lang) {
  const t = T[lang] || T.en;
  return `<footer class="foot"><div class="wrap">
  <div class="foot__in">
    <div>
      <a class="brand" href="${esc(pathFor({ kind: 'home' }, lang))}"><span class="brand__mark">O</span>${esc(BRAND[lang] || 'Oferta')}</a>
      <p class="note mt-3">${esc(t.sourcesNote)}</p>
      <p class="note mt-3">${esc(t.disclaimer)}</p>
    </div>
    <div><h2>${esc(t.stores)}</h2><ul>${ACTIVE_STORES().filter((st) => st.group !== 'diverse').slice(0, 7).map((st) => `<li><a href="${esc(pathFor({ kind: 'store', store: st.id }, lang))}">${esc(st.name)}</a></li>`).join('')}</ul>
      ${ACTIVE_STORES().some((st) => st.group === 'diverse') ? `<h2 class="foot__sub">${esc(lang === 'ar' ? 'متاجر متنوعة' : lang === 'tr' ? 'Diğer mağazalar' : lang === 'ru' ? 'Другие магазины' : lang === 'de' ? 'Andere Märkte' : lang === 'fr' ? 'Autres magasins' : lang === 'es' ? 'Otras tiendas' : lang === 'ur' ? 'دوسرے اسٹورز' : lang === 'fa' ? 'فروشگاه‌های دیگر' : 'Other shops')}</h2><ul>${ACTIVE_STORES().filter((st) => st.group === 'diverse').map((st) => `<li><a href="${esc(pathFor({ kind: 'store', store: st.id }, lang))}">${esc(st.name)}</a></li>`).join('')}</ul>` : ''}</div>
    <div><h2>${esc(t.pages)}</h2><ul>
      ${AKTUEL_READY() ? `<li><a href="${esc(pathFor({ kind: 'aktuel' }, lang))}">${esc((AKTUEL_T[lang] || AKTUEL_T.en).nav)}</a></li>` : ''}
      ${cheapestRows().length ? `<li><a href="${esc(pathFor({ kind: 'cheapest' }, lang))}">${esc((CHEAP_PAGE[lang] || CHEAP_PAGE.en).nav)}</a></li>` : ''}
      <li><a href="${esc(pathFor({ kind: 'best' }, lang))}">${esc(t.bestDeals)}</a></li>
      <li><a href="${esc(pathFor({ kind: 'monthly' }, lang))}">${esc(t.priceIndex)}</a></li>
      <li><a href="${esc(pathFor({ kind: 'calendar' }, lang))}">${esc(t.calendar)}</a></li>
      <li><a href="${esc(pathFor({ kind: 'list' }, lang))}">${esc(t.myList)}</a></li>
      <li><a href="${esc(pathFor({ kind: 'searchIndex' }, lang))}">${esc(t.searchWord)}</a></li>
      ${INFO_PAGES.map((sp) => `<li><a href="${esc(pathFor({ kind: 'legal', slug: sp.slug }, lang))}">${esc((sp.nav && (sp.nav[lang] || sp.nav.en)) || sp.slug)}</a></li>`).join('')}
      ${BLOG.length ? `<li><a href="/tr/blog/">Yazılar</a></li>` : ''}
    </ul></div>
    <div><h2>${esc(t.sources)}</h2><ul>${LEGAL_PAGES.slice(0, 5).map((lp) => `<li><a href="${esc(pathFor({ kind: 'legal', slug: lp.slug }, lang))}">${esc((lp.nav && (lp.nav[lang] || lp.nav.en)) || lp.slug)}</a></li>`).join('')}<li><button type="button" class="linklike" data-consent-open>${esc((CT[lang] || CT.en).settings)}</button></li></ul></div>
  </div>
  <div class="foot__bar"><span>${esc(updatedLabel(lang))} · ${esc(t.footNote)}</span><span><a href="https://m919ltd.com/" rel="noopener">${esc(OPS_LINE[lang] || OPS_LINE.en)}</a></span><span>\u00A9 2026 ${esc(BRAND[lang] || 'Oferta')}</span></div>
</div></footer>`;
}

const SHELL_HEADS = {};
for (const lang of LANGS) {
  SHELL_HEADS[lang] = `<header class="site-head"><div class="wrap site-head__in">
  <a class="brand" href="${esc(pathFor({ kind: 'home' }, lang))}"><span class="brand__mark">O</span>${esc(BRAND[lang] || 'Oferta')}</a>
  <div class="nav">${HEAD_NAV(lang, T[lang])}</div>
  <div class="head-end"><div class="langs">__LANGS__</div>${NAV_TOGGLE(lang)}</div>
</div></header>`;
}
// The category index: one page per language, nine files, and a page that lists what the
// site actually has instead of a 404. Written here, after the footer and the shell exist,
// because the page carries the site footer and the footer reads OPS_LINE.
// Every language, not only the ones this pass writes. The pipeline builds one language per
// process and cleans dist between passes, so a hub written only by the pass that owns its
// language can be missing from the dist that gets published: the visitor gate found
// /es/category/ and four others named by the hub page and the sitemap with no file behind
// them (run 52013735449). Nine small files written by every pass cannot go missing.
for (const lang of LANGS) {
  // PAGES carries what to build, and the pipeline passes PAGES=none for a pass that only
  // prepares data. "none" is not a language: T['none'] is undefined and pageCatHub read
  // .htmlLang off it, which took down a 66-minute run at the build step on 27 Dec. A
  // language the build does not know is skipped with a line saying so, never a crash.
  if (!T[lang]) { console.log(`category index: skipped ${lang} (not a language this build writes)`); continue; }
  const dir = 'dist/' + (lang === 'ar' ? '' : lang + '/') + 'category';
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + '/index.html', pageCatHub(lang));
}
writeFileSync('dist/data/shell.json', JSON.stringify({
  build: ASSET_V,
  generated: BUILT_AT,
  css: asset('vitrin.css'),
  switchNames: Object.fromEntries(LANGS.map((l) => [l, T[l].switchName])),
  heads: SHELL_HEADS,
  // The footer, same markup as the built pages. A generated offer page without it was a
  // dead end: no store link, no legal link, nothing.
  foots: Object.fromEntries(LANGS.map((l) => [l, FOOT_HTML(l)])),
}).replace(/</g, '\\u003c'));

;





;

const offerPath2 = (lang, id) => '/offer/' + id + '/';

// The line under the price: what the product is, in the visitor's language, built only
// from fields the catalogue itself gave us. The model-written sentences that used to sit
// here were free text with no check: one page said "500 g of minced beef" for a packet of
// pasta. A missing sentence costs a sentence; a wrong one costs the trust in the price
// next to it. Type, brand, size - nothing else.
function offerLine(o, lang) {
  const catLine = CAT_LINE[o.category];
  const cat = (catLine && catLine[lang]) || (CAT_BY_SLUG[o.category] ? CAT_BY_SLUG[o.category][lang] : '') || '';
  return [cat, o.brand || '', o.unit || ''].map((v) => String(v).trim()).filter(Boolean).join(' \u00b7 ');
}
function offerSentence(o, lang) {
  const t = T[lang], l = LBL[lang];
  // The label is what the sentence opens with, so a missing line here reads as
  // "undefined:" at the top of a product page. Every category has a line in every
  // language now, and when a new one is added without one the sentence opens with
  // the category's own translated name instead of the word undefined.
  const catLine = CAT_LINE[o.category];
  const cat = (catLine && catLine[lang]) || (CAT_BY_SLUG[o.category] ? CAT_BY_SLUG[o.category][lang] : '') || (catLine ? catLine.ar : '');
  const brand = o.brand ? (lang === 'tr' ? `${o.brand} ` : lang === 'ar' ? `من ${o.brand} ` : lang === 'ru' ? `от ${o.brand} ` : lang === 'de' ? `von ${o.brand} ` : lang === 'fr' ? `de ${o.brand} ` : lang === 'es' ? `de ${o.brand} ` : lang === 'ur' ? `${o.brand} کی طرف سے ` : lang === 'fa' ? `از ${o.brand} ` : `by ${o.brand} `) : '';
  const unit = o.unit ? ` (${o.unit})` : '';
  const price = money(o.price, lang);
  const was = o.old_price ? (lang === 'ar' ? ` بدل ${money(o.old_price, lang)}` : lang === 'tr' ? `, eski fiyat ${money(o.old_price, lang)}` : lang === 'ru' ? ` вместо ${money(o.old_price, lang)}` : lang === 'de' ? `, statt ${money(o.old_price, lang)}` : lang === 'fr' ? `, au lieu de ${money(o.old_price, lang)}` : lang === 'es' ? `, antes ${money(o.old_price, lang)}` : lang === 'ur' ? `، پہلے ${money(o.old_price, lang)}` : lang === 'fa' ? ` به‌جای ${money(o.old_price, lang)}` : `, down from ${money(o.old_price, lang)}`) : '';
  const storeName = storeMeta(o.store).name;
  const when = o.store === 'bim' && o.valid ? (lang === 'ar' ? ` في كتالوج ${rangeLabel(o.valid, lang)}` : lang === 'tr' ? `, ${rangeLabel(o.valid, lang)} kataloğunda` : lang === 'ru' ? ` в каталоге ${rangeLabel(o.valid, lang)}` : lang === 'de' ? `, im Katalog ${rangeLabel(o.valid, lang)}` : lang === 'fr' ? `, dans le catalogue ${rangeLabel(o.valid, lang)}` : lang === 'es' ? `, en el catálogo del ${rangeLabel(o.valid, lang)}` : lang === 'ur' ? `، ${rangeLabel(o.valid, lang)} کے کیٹلاگ میں` : lang === 'fa' ? ` در کاتالوگ ${rangeLabel(o.valid, lang)}` : `, in the ${rangeLabel(o.valid, lang)} catalogue`) : '';
  if (lang === 'ar') return `${cat}: ${o.title}${unit} ${brand}معروض في ${storeName} بسعر ${price}${was}${when}.`;
  if (lang === 'tr') return `${cat}: ${brand}${o.title}${unit}, ${storeName} marketlerinde ${price}${was}${when}.`;
  if (lang === 'ru') return `${cat}: ${brand}${o.title}${unit} в ${storeName} по цене ${price}${was}${when}.`;
  if (lang === 'fa') return `${cat}: ${brand}${o.title}${unit} در ${storeName} با قیمت ${price}${was}${when}.`;
  if (lang === 'de') return `${cat}: ${brand}${o.title}${unit} bei ${storeName} für ${price}${was}${when}.`;
  if (lang === 'fr') return `${cat} : ${brand}${o.title}${unit} chez ${storeName} à ${price}${was}${when}.`;
  if (lang === 'es') return `${cat}: ${brand}${o.title}${unit} en ${storeName} por ${price}${was}${when}.`;
  if (lang === 'ur') return `${cat}: ${brand}${o.title}${unit} ${storeName} پر ${price}${was}${when}۔`;
  return `${cat}: ${brand}${o.title}${unit} at ${storeName} for ${price}${was}${when}.`;
}

// A cheaper alternative is only shown when it is cheaper in a comparable way:
// per unit when both sides have a unit price, otherwise by the shelf price. Same
// product at another chain first, then the same aisle. Nothing is recommended on
// a guess, and when there is nothing cheaper the page says that instead.
const normTitle = (s2) => String(s2 || '').toLowerCase().replace(/[^a-z0-9\u00c0-\u024f\u0600-\u06ff]+/g, ' ').trim();
// Both sides of an aisle comparison have to be the same measurement. The catalogue's
// own unit price mixes per-100 g and per-kilo rows, so 5,54 ₺/100g beside 55,40 ₺/kg
// read as ten times cheaper when they are the same shelf. Compare per kilo or litre,
// and compare nothing when the pack is unknown.
const unitCost = (x) => { const u = perUnitOf(x); return u ? u.value : null; };
// Words that say nothing about what a product is, plus unit noise and the
// category names themselves, which every product in the aisle would share.
const ALT_STOP = new Set(['ve', 'ile', 'veya', 'icin', 'için', 'the', 'and', 'with', 'for', 'of', 'to', 'in', 'on', 'bir', 'adet', 'ml', 'kg', 'gr', 'lt', 'pk', 'cm', 'mm', 'li', 'lu', 'siz', 'suz', 'من', 'في', 'على', 'مع', 'أو', 'و', 'ال', 'هذا', 'هذه', 'عدد', 'كيلو', 'جرام']);
const CAT_TOKENS = (() => {
  const set = new Set();
  for (const c of CATEGORIES) for (const l of LANGS) String(c[l] || '').toLowerCase().split(/[^a-z0-9\u0600-\u06ff]+/).forEach((w) => { if (w.length >= 3) set.add(w); });
  return set;
})();
const altTokens = (s2) => normTitle(s2).split(' ').filter((w) => w.length >= 3 && !ALT_STOP.has(w) && !CAT_TOKENS.has(w) && !/^\d+$/.test(w));
// One shared word is often a brand or a colour ("kahve" in a hair dye and in a
// coffee glass). Two shared words, or one shared word when the shorter title has
// almost nothing else in it, is the line between a real alternative and a word
// that happens to appear twice.
// A brand is learned from the catalogue itself, never from a hand-written list: a
// word that leads five or more different products is a brand word, not a product
// type. The set is rebuilt on every build, so it follows the catalogue.
const BRAND_TOKENS = (() => {
  const lead = new Map();
  for (const o of data.offers) {
    const first = altTokens(o.title)[0];
    if (first) lead.set(first, (lead.get(first) || 0) + 1);
  }
  const set = new Set();
  for (const [w, n] of lead) if (n >= 5) set.add(w);
  return set;
})();
const sharesTypeWord = (a, b) => {
  const A = altTokens(a); const B = altTokens(b);
  const setB = new Set(B);
  const shared = A.filter((w) => setB.has(w));
  // Two shared non-brand words, full stop. One shared word kept producing pairs
  // that read as a joke (a face wash against a shaving foam, bananas against a
  // baby purée), and a missing line costs nothing while a silly one costs trust.
  const sharedType = shared.filter((w) => !BRAND_TOKENS.has(w));
  return sharedType.length >= 2;
};
const comparable = (o, x) => {
  const mine = Number(o.price); const theirs = Number(x.price);
  if (!(mine > 0) || !(theirs > 0) || theirs >= mine) return false;
  // A fifth of the price is a different product, not a cheaper one.
  if (theirs < mine * 0.35) return false;
  const mu = unitCost(o); const xu = unitCost(x);
  if (mu && xu && xu < mu * 0.35) return false;
  return sharesTypeWord(o.title, x.title);
};
function cheaperAlt(o) {
  const mine = unitCost(o);
  const pool = data.offers.filter((x) => x.id !== o.id && x.store !== o.store && Number(x.price) > 0);
  const cheaper = (x) => {
    const u = unitCost(x);
    if (mine && u) return u < mine;
    if (!mine && !u) return Number(x.price) < Number(o.price);
    return false;
  };
  const key = (x) => unitCost(x) || Number(x.price);
  const pick = (arr) => arr.slice().sort((a, b) => key(a) - key(b))[0] || null;
  const same = pick(pool.filter((x) => normTitle(x.title) === normTitle(o.title) && cheaper(x)));
  if (same) return { x: same, same: true };
  // The same aisle is not the same product: a wok pan is not cheaper because a
  // 49 lira dish sits in the same aisle. A fallback suggestion has to share a
  // product-type word with the original and be in the same price league, or it is
  // a different product and the page says nothing cheaper instead.
  const cat = pick(pool.filter((x) => x.category === o.category && cheaper(x) && comparable(o, x)));
  return cat ? { x: cat, same: false } : null;
}

// The same offer, three languages, one file. Each language's page is built by
// pageOffer exactly as before, then the bodies are stacked and only the chosen one
// is shown; its scripts run when it becomes visible, so the buttons in the language
// on screen are the ones bound. The URL does not change with the language: the
// canonical is the page, and the alternates are ?lang= variants of it.
function pageOfferAll(o, related, langs) {
  const built = {};
  for (const l of langs) built[l] = pageOffer(l, o, related);
  const first = langs[0];
  const headEnd = built[first].indexOf('</head>');
  let head = built[first].slice(0, headEnd);
  // The canonical is this address, not /ar/offer/<id>/: this is the URL every card,
  // every breadcrumb and the built page name, and the one the sitemap lists. The
  // prefixed Arabic address redirects here, so naming it canonical would point a search
  // engine at a redirect.
  const url = SITE + '/offer/' + o.id + '/';
  head = head
    .replace(/<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${url}">`)
    .replace(/<link rel="alternate"[^>]*>\n?/g, '')
    .replace(/<meta property="og:url"[^>]*>/, `<meta property="og:url" content="${url}">`);
  // One file, every language inside it, and the middleware serves each language at its
  // own address: /<lang>/offer/<id>/ with a canonical of its own and the same ten
  // alternates. This unprefixed address is the Arabic default (langBase('ar') is '/'),
  // and it declared no alternates at all - so the Arabic page existed twice, once here
  // with a self-canonical and once at /ar/ with ten alternates, and nothing said the two
  // were the same document in the same language.
  //
  // The alternates below are the ones the middleware writes, so the default address and
  // the nine language addresses agree. The Arabic one is this address: /ar/offer/<id>/
  // redirects here, and an alternate must not name a redirect.
  const alts = [
    ...LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${l === 'ar' ? SITE + '/offer/' + o.id + '/' : `${SITE}/${l}/offer/${o.id}/`}">`),
    `<link rel="alternate" hreflang="x-default" href="${SITE}/offer/${o.id}/">`,
  ].join('\n');
  const secs = [];
  const scripts = {};
  for (const l of langs) {
    const s2 = built[l];
    const b0 = s2.indexOf('<body');
    const b1 = s2.indexOf('>', b0) + 1;
    const b2 = s2.lastIndexOf('</body>');
    let inner = s2.slice(b1, b2);
    const found = [];
    inner = inner.replace(/<script[\s\S]*?<\/script>/g, (m) => { found.push(m); return ''; });
    // Every language body is in the file, but only one is on screen. The hidden ones
    // were asking for their pictures at high priority too: eight high-priority images
    // on a page with one visible picture, and the product shot waited behind them
    // (LCP 5.8s -> 8.7s). One high image per page, everything else lazy.
    let keptHigh = false;
    inner = inner.replace(/<img\b[^>]*>/g, (tag) => {
      // The one picture that is on screen keeps its priority; every other one waits.
      if (l === langs[0] && !keptHigh && /fetchpriority="high"/.test(tag)) { keptHigh = true; return tag; }
      let out = tag.replace(/ fetchpriority="high"/, '');
      out = / loading="(eager|lazy)"/.test(out)
        ? out.replace(/ loading="(eager|lazy)"/, ' loading="lazy"')
        : out.replace(/<img\b/, '<img loading="lazy"');
      return out;
    });
    scripts[l] = found.join('\n');
    // The first language is on before any script runs: the stylesheet hides every
    // section until one carries .on, so a visitor with scripts off used to get an
    // empty page where the product should be.
    // One h1 per document: the language sections share the page, so only the one
    // that is on by default keeps the h1 and the others step down to h2.
    if (l !== first) inner = inner.replace(/<h1>/g, '<h2>').replace(/<\/h1>/g, '</h2>');
    // Five of the offer languages have no static pages behind them: /de/stores/ is not
    // built, so a German reader who followed the header would land on a 404. Every
    // static link in that section now points at the English page, which does exist,
    // and the offer links stay in German because the middleware serves those. A page
    // in a language that works with a link that does not is worse than an English page.
    if (!LANGS.includes(l)) inner = inner.replace(new RegExp(`href="/${l}/(?!offer/)([a-z0-9-]+)`, 'g'), 'href="/en/$1');
    secs.push(`<div class="langsec${l === first ? ' on' : ''}" data-sec="${l}" lang="${l}">${inner}</div>`);
  }
  // What each language's page says about itself, kept for the edge: the document that
  // is served at /en/offer/<id>/ has to carry the English title and description, and
  // the head of the stacked file is the Arabic one. Written here, read by the function.
  const heads = {};
  for (const l of langs) {
    const src = built[l];
    const ti = (src.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '';
    const de = (src.match(/<meta name="description" content="([^"]*)">/) || [])[1] || '';
    heads[l] = { title: ti, desc: de };
  }
  const headJson = `<script type="application/json" id="offer-heads">${JSON.stringify(heads).replace(/</g, '\\u003c')}</script>`;
  const boot = `<script>(function(){var q=new URLSearchParams(location.search);var s=q.get('lang');var d=document.documentElement;if(${JSON.stringify(langs)}.indexOf(s)<0)s=d.getAttribute('data-lang');if(${JSON.stringify(langs)}.indexOf(s)<0)s=${JSON.stringify(first)};var M={ar:['ar','rtl'],tr:['tr','ltr'],en:['en','ltr'],ru:['ru','ltr'],fa:['fa','rtl'],de:['de','ltr'],fr:['fr','ltr'],es:['es','ltr'],ur:['ur','rtl']};function show(l){d.setAttribute('lang',M[l][0]);d.setAttribute('dir',M[l][1]);d.setAttribute('data-lang',l);var all=document.querySelectorAll('.langsec');for(var i=0;i<all.length;i++){all[i].classList.toggle('on',all[i].getAttribute('data-sec')===l);}var host=document.getElementById('langsec-scripts');if(host){host.innerHTML='';var sc=window.__OFFER_SCRIPTS[l];if(sc){var t=document.createElement('template');t.innerHTML=sc;var ns=t.content.querySelectorAll('script');for(var j=0;j<ns.length;j++){var e=document.createElement('script');if(ns[j].src)e.src=ns[j].src;else e.textContent=ns[j].textContent;document.body.appendChild(e);}}}var OID=document.body.getAttribute('data-offer')||'';var ls=document.querySelectorAll('[data-langswitch]');for(var k=0;k<ls.length;k++){var L=ls[k].getAttribute('data-langswitch');ls[k].setAttribute('href','/'+L+'/offer/'+OID+'/');if(L===l)ls[k].setAttribute('aria-current','true');}}window.__OFFER_SCRIPTS=${JSON.stringify(scripts).replace(/</g, '\\u003c')};show(s);})();</script>`;
  // The first language's own <body> attributes carry what the page scripts read
  // (the API base, the build stamp); only the language attribute is left to the
  // switcher.
  const bodyOpen = (() => {
    const s2 = built[first];
    const b0 = s2.indexOf('<body');
    return s2.slice(b0, s2.indexOf('>', b0) + 1).replace(/ data-lang="[a-z]{2}"/, '');
  })();
  return `${head}${alts}
<style>.langsec{display:none}.langsec.on{display:block}</style>
</head>
${bodyOpen.replace('<body', `<body data-offer="${esc(o.id)}"`)}
${secs.join('\n')}
<div id="langsec-scripts"></div>
${headJson}
${boot}
</body>
</html>`;
}

function pageOffer(lang, o, related) {
  IMG_SEQ = 0; CARD_SEQ = 0;
  const t = T[lang], l = LBL[lang];
  const isLive = o.source === 'marketfiyati';
  const liveIso = isLive && o.price_stamped ? trStampToIso(o.price_stamped) : null;
  const endIso = isLive ? null : ((o.valid && o.valid.end) || null);
  const storeName = storeMeta(o.store).name;
  // The chain's own page for this product, when it published one. The note under
  // the button says a store link opens in a new window, so there is one to open.
  const outUrl = (() => { const u = String(o.url || o.source_url || ''); return /^https?:\/\//.test(u) ? u : ''; })();
  const catName = CAT_BY_SLUG[o.category] ? CAT_BY_SLUG[o.category][lang] : '';
  const sentence = offerSentence(o, lang);
  const title = `${o.title}${o.brand ? ' · ' + o.brand : ''} — ${storeName} ${money(o.price, lang)} | ${BRAND[lang]}`;
  // A gated description, when this offer has one in this language. `o.desc` is feed copy
  // with literal translations and is deliberately not consulted; see scripts/offerdesc.mjs.
  const genDesc = offerDescOf(o, lang);
  const desc = (genDesc || sentence).slice(0, 300);
  const img = imgOf(o);
  // One address per language, and the Arabic one is the plain path this document is served
  // from. offerPath2 ignores its language argument, so every alternate used to name the
  // same URL ten times; /ar/offer/<id>/ now redirects here, so it must not be named as an
  // alternate either.
  const alts = OFFER_LANGS.map((x) => `<link rel="alternate" hreflang="${x}" href="${esc(SITE + (x === 'ar' ? offerPath2('ar', o.id) : `/${x}/offer/${encodeURIComponent(o.id)}/`))}">`).join('\n');
  // One document holds every language, so the switch is a query string, not a path.
  // Written into the href here: the link works before the boot script runs, and it
  // is the same URL the boot script would have set.
  // No hreflang on these: every language link points at the same document with a
  // query string, and telling a search engine those are four alternates of one offer
  // is a promise the pages do not keep. The canonical and the head alternates stay.
  // No language switcher on an offer page: the four ?lang= URLs serve the same HTML, so
  // the switcher promised a translation the page does not have. The head alternates and
  // the canonical stay; every other page keeps its switcher.
  // The offer page holds every language in one document and the boot script switches
  // between them in place, so the header can carry the same switcher the other pages
  // have. The links carry data-langswitch, which is the attribute the boot script
  // rewrites; ?lang= keeps them working before that script runs.
  const langLinks = OFFER_LANGS.map((l) => `<a href="?lang=${l}" data-langswitch="${l}" data-lang-link="1" lang="${l}" ${l === lang ? 'aria-current="true"' : ''}>${l.toUpperCase()}</a>`).join('');
  // The offer page's picture is its LCP element and it lived on the chain's CDN: a
  // 6.6s LCP measured on a phone. When the build already holds a local copy for this
  // offer, that copy is served from our own origin, already sized for the page; when
  // it does not, the remote host is preconnected so the first byte does not wait for
  // DNS and TLS. The picture itself stays the chain's, unmodified.
  const heroTh = THUMBS.get(o.id);
  const heroWide = heroTh ? (heroTh.files[640] || heroTh.files[668]) : null;
  const heroSrc = heroWide ? `/assets/thumbs/${heroWide}` : img;
  const heroHost = !heroWide && /^https?:/.test(String(img)) ? new URL(img).origin : '';
  const valid = o.valid ? rangeLabel(o.valid, lang) : '';
  const readOn = new Date(data.generated_at).toLocaleDateString(lang === 'ar' ? 'ar' : lang === 'tr' ? 'tr-TR' : lang === 'es' ? 'es-ES' : lang === 'ur' ? 'ur-PK' : lang === 'fa' ? 'fa-IR' : lang === 'de' ? 'de-DE' : lang === 'fr' ? 'fr-FR' : lang === 'ur' ? 'ur-PK' : 'en-GB', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric', numberingSystem: 'latn' });
  const jsonld = JSON.stringify({
    '@context': 'https://schema.org', '@type': 'Product',
    name: o.title, brand: o.brand ? { '@type': 'Brand', name: o.brand } : undefined,
    // Same rule as the edge renderer: an offer with no picture still names one image,
    // because a Product without an image is the field the audit found missing on 307 pages.
    image: img ? (/^https?:/.test(img) ? img : SITE + img) : SITE + '/assets/og.png', category: catName,
    offers: {
      '@type': 'Offer', price: o.price.toFixed(2), priceCurrency: 'TRY',
      availability: 'https://schema.org/InStock',
      validThrough: (o.valid && o.valid.end) ? `${o.valid.end}T23:59:59+03:00` : (liveIso ? `${liveIso}T23:59:59+03:00` : undefined),
      seller: { '@type': 'Organization', name: storeName }, url: SITE + offerPath2(lang, o.id),
    },
    // The trail is on the page as links already; this is the same trail for a
    // search engine, with the same three steps and the same destinations.
    mainEntityOfPage: SITE + offerPath2(lang, o.id),
  });
  const crumbs = JSON.stringify({
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: t.home, item: SITE + pathFor({ kind: 'home' }, lang) },
      { '@type': 'ListItem', position: 2, name: storeName, item: SITE + pathFor({ kind: 'store', store: o.store }, lang) },
      { '@type': 'ListItem', position: 3, name: catName, item: SITE + pathFor({ kind: 'cat', slug: o.category }, lang) },
      { '@type': 'ListItem', position: 4, name: o.title },
    ],
  });
  return `<!doctype html>
<html lang="${t.htmlLang}" dir="${t.dir}" data-lang="${lang}" data-generated="${BUILT_AT}" data-build="${ASSET_V}" data-commit="${BUILD_SHA}" data-offer-base="${lang === 'ar' ? '/offer/' : '/' + lang + '/offer/'}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(SITE + offerPath2(lang, o.id))}">${heroHost ? `<link rel="preconnect" href="${esc(heroHost)}" crossorigin>` : ''}
${alts}
<link rel="alternate" hreflang="x-default" href="${esc(SITE + '/offer/' + o.id + '/')}">
<meta property="og:type" content="product"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(img && img !== NO_PHOTO ? (/^https?:/.test(img) ? img : SITE + img) : SITE + '/assets/og.png')}"><meta property="og:url" content="${esc(SITE + offerPath2(lang, o.id))}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${esc(img && img !== NO_PHOTO ? (/^https?:/.test(img) ? img : SITE + img) : SITE + '/assets/og.png')}">
<meta name="theme-color" content="#FAF6F0">
<link rel="preload" as="font" type="font/woff2" href="/assets/fonts/manrope-latin.woff2" crossorigin>
<link rel="stylesheet" href="${asset('app.css')}">

<script type="application/ld+json">${jsonld.replace(/</g, '\\u003c')}</script>
<script type="application/ld+json">${crumbs.replace(/</g, '\\u003c')}</script>
</head>
<body data-api="${CHAT_API}" data-lang="${lang}">
<header class="site-head"><div class="wrap head-in">
  <a class="brand" href="${esc(pathFor({ kind: 'home' }, lang))}"><span class="dot">₺</span>${esc(BRAND[lang] || 'Oferta')}</a>
  ${HEAD_NAV(lang, t)}
  <div class="lang">${langLinks}</div>
${NAV_TOGGLE(lang)}</div></header>
<main class="wrap" id="main">
  <nav class="crumb"><a href="${esc(pathFor({ kind: 'home' }, lang))}">${esc(t.home)}</a> / <a href="${esc(pathFor({ kind: 'store', store: o.store }, lang))}">${esc(storeName)}</a> / <a href="${esc(pathFor({ kind: 'cat', slug: o.category }, lang))}">${esc(catName)}</a></nav>
  ${staleBar(o.store, lang)}
  <article class="offer">
    <div class="offer-media">
      <div class="offer-img"><span class="store ${o.store}"${badgeStyle(o.store)}>${esc(storeName)}</span><img src="${esc(heroSrc)}" alt="${esc((o.brand ? o.brand + ' ' : '') + o.title)}" width="600" height="600" fetchpriority="high" decoding="async"></div>
    </div>
    <div class="offer-body">
      <div class="row1"><span class="store ${o.store}"${badgeStyle(o.store)}>${esc(storeName)}</span><span class="cat">${esc(catName)}</span></div>
      <h1>${esc(o.title)}</h1>
      ${o.brand ? `<div class="brandline">${BRAND_BY_SLUG.has(slugOf(o.brand)) ? `<a href="${esc(pathFor({ kind: 'brand', slug: slugOf(o.brand) }, lang))}">${esc(o.brand)}</a>` : esc(o.brand)}</div>` : ''}
      <div class="offer-price"><span class="price-big"><span class="num">${esc(moneyParts(o.price, lang).num)}</span><span class="cur">₺</span></span>${o.old_price ? `<span class="old">${money(o.old_price, lang)}</span>` : ''}${o.discount_pct ? `<span class="save">−${o.discount_pct}%</span>` : ''}${o.old_price && Number(o.old_price) > Number(o.price) ? `<span class="savelira">${esc(SAVE_T[lang] || SAVE_T.en)} ${esc(money(Number(o.old_price) - Number(o.price), lang))}</span>` : ''}</div>
      ${o.store === 'bizimtoptan' ? `<div class="casenote">${esc(t.casePrice)}</div>` : ''}
      ${MAKER.has(o.store) ? `<div class="makernote">${esc(MAKER_NOTE[lang] || MAKER_NOTE.en)}</div>` : ''}
      ${isLive && liveIso ? `<div class="offer-end"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 11h18"/></svg>${esc(t.priceReadOn.replace('{d}', fmtDate(liveIso, lang)))}</div>` : ''}
      ${endIso ? `<div class="offer-end"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 11h18"/></svg>${esc(t.endsOn.replace('{d}', fmtDate(endIso, lang)))}</div>` : ''}
      <button class="btn-add" type="button" data-add="${esc(o.id)}"><span aria-hidden="true">+</span> ${esc(t.addToList)}</button>
      ${(() => { const g = compareGroupOf(o); return g ? `<a class="btn-compare" href="${esc(pathFor({ kind: 'compare', slug: g.slug }, lang))}">${esc((COMPARE_T[lang] || COMPARE_T.en).title)} \u2066${g.stores.size}\u2069</a>` : ''; })()}
      <a class="btn-share" href="${esc('https://wa.me/?text=' + encodeURIComponent(`${o.title} · ${money(o.price, lang)} · ${storeName} · ${SITE}${offerPath2(lang, o.id)}`))}" target="_blank" rel="noopener nofollow">${esc(t.shareWhats)}</a>
      <p class="offer-sentence">${esc(offerLine(o, lang) || sentence)}</p>
      ${genDesc ? `<p class="offer-desc">${esc(genDesc)}</p>` : ''}
      <dl class="facts">
        ${o.brand ? `<div><dt>${esc(l.brand)}</dt><dd>${esc(o.brand)}</dd></div>` : ''}
        ${o.unit ? `<div><dt>${esc(l.size)}</dt><dd>\u2066${esc(o.unit)}\u2069</dd></div>` : ''}
        <div><dt>${esc(l.unitPrice)}</dt><dd>${perUnitOf(o) ? esc(unitLine(perUnitOf(o), lang)) : `<span class="muted">${esc(t.noSize)}</span>`}</dd></div>
        <div><dt>${esc(l.store)}</dt><dd>${esc(storeName)}</dd></div>
        ${outUrl ? `<div><dt>${esc(l.source)}</dt><dd><a href="${esc(outUrl)}" target="_blank" rel="noopener nofollow">${esc(storeName)} \u2197</a></dd></div>` : ''}
        <div><dt>${esc(l.cat)}</dt><dd><a href="${esc(pathFor({ kind: 'cat', slug: o.category }, lang))}">${esc(catName)}</a></dd></div>
        <div><dt>${esc(l.cat2)}</dt><dd>${esc(catLabelOf(o, lang))}</dd></div>
        ${valid ? `<div><dt>${esc(l.valid)}</dt><dd>${esc(valid)}</dd></div>` : ''}
        <div><dt>${esc(l.read)}</dt><dd>${esc(isLive && liveIso ? fmtDate(liveIso, lang) : readOn)}</dd></div>
        ${isLive ? `<div><dt>${esc(l.source)}</dt><dd>Market Fiyatı</dd></div>` : ''}
      </dl>
      ${(() => {
        // The product's own price record, not the offer id's: an id belongs to one
        // catalogue, and the same product comes back next week under a new one.
        const ph = priceDeltaOf(o);
        if (!ph || !ph.points.length) return '';
        const t2 = PD_T[lang] || PD_T.en;
        // The table ends with today's price, the same number the page is about, so
        // the list reads as a series and not as "everything except the current one".
        const points = [...ph.points.slice(-7), { day: PRICE_TODAY() || '', price: Number(o.price), today: true }];
        const rows = points.map((pt) => {
          const mp = moneyParts(pt.price, lang);
          return `<li${pt.today ? ' class="today"' : ''}><span>${esc(pt.today ? (lang === 'ar' ? 'اليوم' : lang === 'tr' ? 'Bugün' : lang === 'de' ? 'Heute' : lang === 'fr' ? 'Aujourd’hui' : lang === 'es' ? 'Hoy' : lang === 'ur' ? 'آج' : lang === 'fa' ? 'امروز' : 'Today') : fmtDate(pt.day, lang))}</span><b><span class="num">${esc(mp.num)}</span> <span class="cur">${esc(mp.cur)}</span></b></li>`;
        }).join('');
        const when = ph.prev ? t2.since.replace('{d}', fmtDate(ph.prev.day, lang)) : '';
        let note;
        if (ph.delta === null) note = t2.none;
        else if (ph.delta === 0) note = `${t2.same} ${when}`;
        else {
          const amt = money(Math.abs(ph.delta), lang);
          const pct = ph.pct === null ? '' : ` (%${String(Math.abs(ph.pct)).replace('.', ',')})`;
          note = `${amt}${pct} ${ph.delta > 0 ? t2.up : t2.down} ${when}`;
        }
        const dir2 = ph.delta > 0 ? 'up' : ph.delta < 0 ? 'down' : 'flat';
        return `<section class="phist"><h2>${esc(t2.history)}</h2><ul>${rows}</ul><p class="phist-note ${dir2}">${esc(note)}${ph.lowest ? ` \u00b7 ${esc(t2.low)}` : ''}</p></section>`;
      })()}
      ${(() => {
        const others = sameProductElsewhere(o);
        if (!others.length) return '';
        const rows = others.map((x) => {
          const st5 = STORE_BY_ID[x.store];
          const xu = perUnitOf(x);
          const diff = Number(x.price) - Number(o.price);
          const pct = Number(o.price) > 0 ? (diff / Number(o.price)) * 100 : null;
          const cls = diff < 0 ? 'down' : diff > 0 ? 'up' : 'flat';
          const delta = diff === 0 ? t.xEqual : `${diff < 0 ? '\u2193' : '\u2191'} ${money(Math.abs(diff), lang)}${pct === null ? '' : ` (%${String(Math.abs(pct).toFixed(1)).replace('.', ',')})`}`;
          return `<li><a href="${esc(offerPath2(lang, x.id))}"><span class="store ${x.store}"${badgeStyle(x.store)}>${esc(STORE_BADGE[x.store] || storeMeta(x.store).name)}</span></a><b><span class="num">${esc(moneyParts(x.price, lang).num)}</span> <span class="cur">\u20BA</span></b>${xu ? `<span class="xunit">${esc(unitLine(xu, lang))}</span>` : ''}<span class="xdiff ${cls}">${esc(delta)}</span></li>`;
        }).join('');
        return `<section class="xchain"><h2>${esc(t.xTitle)}</h2><ul>${rows}</ul><p class="xchain-note">${esc(t.xNote)}</p></section>`;
      })()}
      ${(() => {
        const alt = cheaperAlt(o);
        // No line when no comparable offer was found. The old line said "nothing
        // cheaper this week", an absolute claim the check behind it cannot support:
        // on the live site 19 Dec, /offer/happy-1/ (potatoes, 62,45) said it while
        // nine cheaper potato offers existed, the cheapest at 34,50. The check only
        // compares offers whose titles share the type words, so silence is honest.
        if (!alt) return '';
        const label = (alt.same ? t.altSame : t.altCat).replace('{store}', storeMeta(alt.x.store).name).replace('{price}', money(alt.x.price, lang));
        return `<p class="altline"><a href="${esc(offerPath2(lang, alt.x.id))}">${esc(label)}</a>${perUnitOf(alt.x) ? ` <span class="muted">· ${esc(t.altUnitNote)} ${esc(unitLine(perUnitOf(alt.x), lang))}</span>` : ''}</p>`;
      })()}
      <p class="cta-note">${esc(CTA_NOTE[lang])}</p>
    </div>
  </article>
  ${related.length ? `<section class="related"><h2>${esc(l.related)}</h2><div class="grid">${related.map((r) => cardHTML(r, lang)).join('\n')}</div></section>` : ''}
  <p class="backlink"><a href="${esc(pathFor({ kind: 'store', store: o.store }, lang))}"><svg class="icon-back" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg> ${esc(storeMeta(o.store).name)} — ${esc(l.back)}</a> · <a href="${esc(pathFor({ kind: 'home' }, lang))}">${esc(t.home || l.home || 'Ana sayfa')}</a></p>
</main>
<footer class="site-foot"><div class="wrap foot-in">
  <div><h2>${esc(t.sources)}</h2><ul>${ACTIVE_STORES().map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener nofollow">${esc(s.name)} — ${esc(s.catalogNote[lang])}</a></li>`).join('')}</ul><p class="small">${esc(t.sourcesNote)}</p></div>
  <div><h2>${esc(t.updated)}</h2><p>${esc(updatedLabel(lang))} · ${esc(t.lastChecked)}</p><p class="small">${esc(t.disclaimer)}</p></div>
${legalLinks(lang)}
</div></footer>
<script src="${asset('lexicon.js')}" defer></script>
<script src="${asset('cardprice.js')}" defer></script>
<script src="${asset('app.js')}" defer></script>
<script src="${asset('langpick.js')}" defer></script>
<script src="${asset('install.js')}" defer></script>
<script src="${asset('sheets.js')}" defer></script>
<script src="${asset('list.js')}" defer></script>
<div class="listbar" id="listbar" hidden><a href="${esc(pathFor({ kind: 'list' }, lang))}"><span class="listbar-n">0</span></a></div>
</body></html>`;
}

// The related strip under an offer should stay on the same kind of thing: a milk
// offer used to end with a jar of honey because both sit in dairy-breakfast. The
// kind word in the title decides before the aisle does.
const KIND_WORDS = ['süt', 'peynir', 'yoğurt', 'ayran', 'yumurta', 'tereyağı', 'zeytin', 'bal', 'reçel', 'kahve', 'çay',
  'makarna', 'bulgur', 'pirinç', 'un', 'şeker', 'tuz', 'yağ', 'salça', 'ketçap', 'mayonez', 'hardal', 'turşu',
  'cips', 'kraker', 'bisküvi', 'çikolata', 'gofret', 'kek', 'gofret', 'deterjan', 'şampuan', 'sabun', 'çamaşır',
  'peçete', 'havlu', 'mama', 'konserve', 'mısır', 'bezelye', 'fasulye', 'nohut', 'mercimek', 'su', 'kola',
  'dondurma', 'et', 'tavuk', 'sucuk', 'salam', 'sosis', 'ekmek', 'irmik', 'nişasta'];
const kindOf = (title) => {
  const toks = new Set(String(title || '').toLowerCase().split(/[^a-zçğıöşü0-9]+/).filter(Boolean));
  return KIND_WORDS.filter((w) => toks.has(w));
};

const fsp = await import('node:fs/promises');
const byCat = {};
for (const o of data.offers) (byCat[o.category] = byCat[o.category] || []).push(o);
let offerPages = 0;
const jobs = [];
// The pipeline builds the site once per language (PAGES=ar, then tr, then en), and
// an offer page carries all three languages inside it. So the offer pages are built
// once, in the first pass, in every language: building them per pass would have each
// pass overwrite the same file with a single-language copy, and the last pass would
// win. Every other page stays per language, which is what PAGES means.
const OFFER_LANGS = [...LANGS, 'fa', 'de', 'fr', 'es', 'ur'];
if (ONLY.includes('ar') && !SHARDS_READY) {
  // Selecting a related strip used to filter the whole catalogue four times for every
  // offer, which is O(N²) over ~9,600 offers and was most of what this pass spent its
  // time on. The same four rules are now answered from per-kind, per-category and
  // per-store indexes and stop at six rows: same rows, same order, one pass of setup.
  const relOrd = new Map(data.offers.map((x, i) => [x.id, i]));
  const relByStore = new Map(); const relByCat = new Map(); const relByKind = new Map();
  const relPush = (m, k, v) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
  for (const x of data.offers) {
    relPush(relByStore, x.store, x);
    relPush(relByCat, x.category, x);
    for (const w of kindOf(x.title)) relPush(relByKind, w, x);
  }
  for (const o of data.offers) {
    const mineTokens = new Set(String(o.title || '').toLowerCase().split(/[^a-zçğıöşü0-9]+/).filter((w) => w.length >= 4));
    const shares = (x) => String(x.title || '').toLowerCase().split(/[^a-zçğıöşü0-9]+/).some((w) => w.length >= 4 && mineTokens.has(w));
    const mine = new Set(kindOf(o.title));
    // A related strip is read as "more of the same kind of thing", so a candidate
    // has to be in the same price league as well. The aisle alone is not enough: a
    // 62,45 TL kilo of potatoes was ending with an 869,96 TL Lego set, because the toy
    // ("Patates Kizartmasi Kamyonu") is filed under fruit and veg by the chain's own
    // catalogue and shares the word "patates". Four times up or down is the band
    // where a shopper still reads the two as alternatives; outside it the strip
    // shows the nearest real thing or nothing at all.
    const league = (x) => {
      const mine2 = Number(o.price); const theirs = Number(x.price);
      return mine2 > 0 && theirs > 0 && theirs <= mine2 * 4 && theirs >= mine2 * 0.25;
    };
    const related = []; const relSeen = new Set();
    const relTake = (x) => { if (!relSeen.has(x.id)) { relSeen.add(x.id); related.push(x); } return related.length >= 40; };
    const otherStore = (x) => x.id !== o.id && x.store !== o.store;
    // 1. same thing (a shared kind word, in the same price league)
    if (mine.size) {
      const candIds = new Set(); const cand = [];
      for (const w of mine) for (const x of (relByKind.get(w) || [])) { if (!candIds.has(x.id)) { candIds.add(x.id); cand.push(x); } }
      cand.sort((a, b) => relOrd.get(a.id) - relOrd.get(b.id));
      for (const x of cand) {
        if (otherStore(x) && kindOf(x.title).some((w) => mine.has(w)) && league(x) && relTake(x)) break;
      }
    }
    // 2. same kind, 3. same aisle, 4. same chain, each only if the strip is still short
    const relCat = relByCat.get(o.category) || [];
    if (related.length < 40) for (const x of relCat) { if (otherStore(x) && shares(x) && league(x) && relTake(x)) break; }
    if (related.length < 40) for (const x of relCat) { if (otherStore(x) && league(x) && relTake(x)) break; }
    if (related.length < 40) for (const x of (relByStore.get(o.store) || [])) { if (x.id !== o.id && x.category === o.category && league(x) && relTake(x)) break; }
    const dir = 'dist/offer/' + o.id + '/';
    const html = pageOfferAll(o, related, OFFER_LANGS);
    jobs.push({ dir, html });
  }
}
for (let i = 0; i < jobs.length; i += 40) {
  await Promise.all(jobs.slice(i, i + 40).map(async (j) => {
    await fsp.mkdir(j.dir, { recursive: true });
    await fsp.writeFile(j.dir + 'index.html', j.html);
  }));
  offerPages += Math.min(40, jobs.length - i);
}

// sitemap, now with every offer page  // The blog is Turkish and written once per build, not once per language pass.
  if (BLOG.length) {
    mkdirSync('dist/tr/blog', { recursive: true });
    writeFileSync('dist/tr/blog/index.html', pageBlogIndex());
    for (const post of BLOG) {
      mkdirSync('dist/tr/blog/' + post.slug, { recursive: true });
      writeFileSync('dist/tr/blog/' + post.slug + '/index.html', pagePost(post));
    }
  }

// A single lastmod for all 14,795 URLs told a search engine that every page changed
// on the same day, which is true of none of them. A store page changes when that
// chain was last read, an offer page when its own row was read, everything else when
// the build ran.
for (const route of routes) {
  // The blog is Turkish: one alternate per URL, and only the Turkish one.
  if (route.kind === 'blog' || route.kind === 'post') {
    const here = url(route, 'tr');
    const alts = `    <xhtml:link rel="alternate" hreflang="tr" href="${here}"/>\n    <xhtml:link rel="alternate" hreflang="x-default" href="${here}"/>`;
    pushEntry('tr', 'pages', `  <url>\n    <loc>${here}</loc>\n    <lastmod>${route.kind === 'post' ? (BLOG.find((b) => b.slug === route.slug) || {}).date || data.generated_at.slice(0, 10) : data.generated_at.slice(0, 10)}</lastmod>\n${alts}\n  </url>`);
    continue;
  }
  // Comparison pages used to stay out of the sitemap as "a utility, not content". They
  // are the only pages that answer "which chains carry this product, at what price",
  // the hub links every one of them, and a page nothing indexes is a page nobody
  // arrives at: measured 23 Dec, 0 of the sitemap's 256,743 URLs were a comparison.
  // The same list the page itself offers: a brand page's alternates named the five
  // top-only languages, whose URLs answer 404.
  const langs = route.kind === 'compare' ? COMPARE_LANGS
    : route.kind === 'brand' || route.kind === 'catalog' ? LANGS.filter((l) => writesPage(l, route))
    : LANGS;
  // A store page with nothing on it is noindex (scripts/storeempty.mjs). Submitting a
  // noindex URL is a contradiction Search Console reports back as an error, so it stays
  // reachable from the stores index and leaves the sitemap until it has offers again.
  if (route.kind === 'store' && isEmptyStorePage(route, offersFor(route), route.blocked === true)) continue;
  // A staple page in Arabic keeps its own word in the path (/search/حليب/), and a raw
  // Arabic path inside <loc> is not a URL a sitemap consumer will fetch: measured on
  // 24 Dec, 11 Arabic links in the sitemap returned 400 until they were encoded. The
  // path a browser builds is encoded for it, so the sitemap encodes the same way.
  // The languages this page is nominated in. A brand page is nominated only where the
  // brand layer is real, and its alternates name exactly the same languages: an alternate
  // that is not itself nominated is a one-way hreflang, which Search Console reports back.
  const listed = langs.filter((l) => langsForType(typeOf(route)).includes(l));
  const sitemapLink = (l) => encodeURI(route.kind === 'search' ? SITE + staplePath(route.q, l) : url(route, l));
  const alts = listed.map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${sitemapLink(l)}"/>`).join('\n')
    + `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${sitemapLink('ar')}"/>`;
  // Three kinds of URL leave the sitemap, decided 26 Dec on their own numbers: a search
  // page is noindex (88 URLs), a comparison page carries under 150 words (2,813), and a
  // paginated page is a slice of a list whose page 1 is already listed (10,216). Listing a
  // noindex URL is a contradiction Search Console reports back; listing a slice spends
  // crawl budget on a page that says nothing page 1 does not.
  // The search index carries the same noindex,follow tag as every generated search page,
  // so it leaves with them. It was still in the pages file on 29 Dec because the skip in
  // this writer named 'search' only - the earlier fix went into the fallback writer above,
  // which is not the one that ships a SITEMAP=1 build. Two writers, one rule: the test now
  // reads this file's shipping path.
  if (route.kind === 'search' || route.kind === 'searchIndex' || route.kind === 'compare' || route.kind === 'page') continue;
  for (const l of listed) {
    if (route.kind === 'search' && route.lang !== l) continue;
    // /de/compare/, /fr/compare/ and the other three top-only compare hubs answer 301 to
    // /en/compare/. A sitemap that lists a redirect asks a search engine to index a URL
    // that moves, so the hub stays out for those five languages even though the rest of
    // their top-level pages are real and stay in. It is a compareHub route, not a
    // compare page: the compare pages themselves are already limited to four languages.
    if (route.kind === 'compareHub' && TOP_ONLY.includes(l)) continue;
    // A category page is built for every language the site publishes (the edge renders it
    // from the same index), and /es/category/paper/ answers 200 while it was absent from
    // the sitemap. Categories are listed for the five top-only languages too; brand pages
    // are not, because those really are 404 there.
    if (TOP_ONLY.includes(l) && !TOP_KINDS.has(route.kind) && !STORE_KIND(route) && route.kind !== 'cat') continue;
    // One entry per language the page exists in, in that language's own file. The
    // sitemap used to list only the Arabic address and hang every other language off it
    // as an alternate, so the Turkish stores and the five top-only languages were never
    // submitted at all while 29,325 Turkish offer pages were.
    pushEntry(l, typeOf(route), `  <url>\n    <loc>${sitemapLink(l)}</loc>\n    <lastmod>${lastmodOf(route)}</lastmod>\n${alts}\n  </url>`);
  }
}
// The five top-only languages serve a category page for every category - the edge renders
// it from the same index, and /es/category/paper/ answers 200 - but the routes only exist
// for the four main languages, so the sitemap never named them. Listed here with the same
// ten alternates every other entry carries, and the category index beside them.
{
  const catUrl = (l, slug) => SITE + '/' + (l === 'ar' ? '' : l + '/') + 'category/' + (slug ? slug + '/' : '');
  // The same slugs the route list built, so the sitemap cannot name a category the rest of
  // the build does not treat as a page.
  const catSlugs = [...new Set(routes.filter((r) => r.kind === 'cat').map((r) => r.slug))];
  const lm = data.generated_at.slice(0, 10);
  for (const l of TOP_ONLY) {
    for (const slug of [''].concat(catSlugs)) {
      const alts = LANGS.map((x) => `    <xhtml:link rel="alternate" hreflang="${x}" href="${catUrl(x, slug)}"/>`).join('\n')
        + `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${catUrl('ar', slug)}"/>`;
      pushEntry(l, 'categories', `  <url>\n    <loc>${catUrl(l, slug)}</loc>\n    <lastmod>${lm}</lastmod>\n${alts}\n  </url>`);
    }
  }
}
// The shelf question pages: ten questions, the four languages the sitemap lists, each
// entry carrying the same nine alternates as every other page on the site.
{
  const lm = data.generated_at.slice(0, 10);
  for (const qa of QA_PAGES) {
    const alts = LANGS.map((x) => `    <xhtml:link rel="alternate" hreflang="${x}" href="${qaUrl(x, qa.slug)}"/>`).join('\n')
      + `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${qaUrl('ar', qa.slug)}"/>`;
    for (const l of DEEP_LANGS) {
      pushEntry(l, 'pages', `  <url>\n    <loc>${qaUrl(l, qa.slug)}</loc>\n    <lastmod>${lm}</lastmod>\n${alts}\n  </url>`);
    }
  }
}
// ---- the offer pages, submitted in every language (31 Dec) --------------------------
//
// Offer pages have never been submitted. The decision on 29 Dec was to build them, link them
// and leave them out of the sitemap; Search Console on 31 Dec says how that went: 4,545
// offer URLs crawled and left out (710 on 29 Dec), 100,712 discovered and never crawled, and
// none indexed. Leaving them out did not protect the crawl, it stopped it.
//
// One file per language, sitemap-<lang>-offers.xml, each naming that language's own address
// for every offer. The Arabic file names /offer/<id>/ with no prefix: Arabic is the language
// the site serves without one, /ar/offer/<id>/ answers 301, and the page names the plain path
// as its ar alternate. No xhtml alternates here: every page declares its own nine plus
// x-default, and repeating them costs 1,172 bytes an entry against 150 - 34.6 MB for one
// language's 29,495 offers, over the 25 MiB Cloudflare Pages serves a single file at.
//
// An address that died in the last week stays listed with the day it ended, so a crawler
// comes back and sees the 410 for itself (scripts/prune.mjs).
{
  const byId = (a, b) => String(a.id).localeCompare(String(b.id));
  const offerUrl = (l, id) => (l === 'ar' ? `${SITE}/offer/${encodeURIComponent(id)}/` : `${SITE}/${l}/offer/${encodeURIComponent(id)}/`);
  for (const o of data.offers.slice().sort(byId)) {
    const lm = String(o.read_at || data.generated_at).slice(0, 10);
    for (const l of LANGS) {
      pushEntry(l, 'offers', `  <url>\n    <loc>${offerUrl(l, o.id)}</loc>\n    <lastmod>${lm}</lastmod>\n  </url>`);
    }
  }
  for (const g of RECENTLY_GONE) {
    for (const l of LANGS) {
      pushEntry(l, 'offers', `  <url>\n    <loc>${offerUrl(l, g.id)}</loc>\n    <lastmod>${g.end}</lastmod>\n  </url>`);
    }
  }
}
// One entry per address per file. The route loop and the category/qa blocks can name the
// same address (a category route and the top-only list), and a duplicate is not a second
// page: it is crawl budget spent on nothing.
const files = [];
for (const type of SITEMAP_TYPES) {
  for (const lang of LANGS) {
    const key = `${lang}-${type}`;
    const entries = dedupeSitemapBlocks(byFile.get(key) || []);
    if (!entries.length) continue;
    files.push({ lang, type, entries });
  }
}
// The gate: every offer in every language, plus the week's dead addresses, and the Arabic
// file unprefixed. A sitemap that silently drops entries is the failure this ends.
{
  const offerFiles = files.filter((f) => f.type === 'offers');
  const expected = data.offers.length + RECENTLY_GONE.length;
  for (const f of offerFiles) {
    if (f.entries.length !== expected) {
      throw new Error(`sitemap: sitemap-${f.lang}-offers.xml carries ${f.entries.length} addresses, the catalogue has ${data.offers.length} offers plus ${RECENTLY_GONE.length} that died in the last week = ${expected}`);
    }
    const bytes = f.entries.reduce((n, e) => n + Buffer.byteLength(e), 0);
    if (bytes > 20 * 1024 * 1024) {
      throw new Error(`sitemap: sitemap-${f.lang}-offers.xml is ${Math.round(bytes / 1048576)} MB, over the 25 MiB Cloudflare Pages serves a single file at`);
    }
  }
  const ar = offerFiles.find((f) => f.lang === 'ar');
  if (ar && ar.entries.some((e) => e.includes('/ar/offer/'))) {
    throw new Error('sitemap: the Arabic offer file names /ar/offer/<id>/, which answers 301; Arabic is the unprefixed address');
  }
}

const xmlHead = '<?xml version="1.0" encoding="UTF-8"?>';
const urlsetNs = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml"';
if (process.env.SITEMAP === '1') {
  // One file per language and type, and /sitemap.xml stays the address robots.txt and
  // Search Console already know: an index that lists the parts, still a 200 XML answer.
  // The parts are far under the 50,000-URL and 50 MB limits - the largest is a language's
  // brand layer - so a part never needs splitting again by size.
  // A child of the index may hold 5,000 URLs: that is the split this sitemap promises and
  // the dist gate enforces, and an offer file with 29,406 of them is not a sitemap, it is a
  // wall. 31 Dec: the offer files went in whole and the gate stopped a run that had already
  // uploaded 7,535 pictures - so the offers are written in chunks of 5,000, each its own
  // child of the index, and no address is added or lost by the split.
  const CHUNK = 5000;
  const written = [];
  for (const f of files) {
    const parts = [];
    for (let i = 0; i < f.entries.length; i += CHUNK) parts.push(f.entries.slice(i, i + CHUNK));
    if (!parts.length) continue;
    for (let i = 0; i < parts.length; i += 1) {
      const name = parts.length === 1 ? `sitemap-${f.lang}-${f.type}.xml` : `sitemap-${f.lang}-${f.type}-${i + 1}.xml`;
      writeFileSync(`dist/${name}`, `${xmlHead}\n<urlset ${urlsetNs}>\n${parts[i].join('\n')}\n</urlset>\n`);
      written.push({ name, entries: parts[i].length });
    }
  }
  const lm = data.generated_at.slice(0, 10);
  const indexBody = written.map((f) => `  <sitemap>\n    <loc>${SITE}/${f.name}</loc>\n    <lastmod>${lm}</lastmod>\n  </sitemap>`).join('\n');
  writeFileSync('dist/sitemap.xml', `${xmlHead}\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${indexBody}\n</sitemapindex>\n`);
}
// The counts print on every build, not only the pass that writes the files: a structure
// whose shape nobody prints is a structure nobody can tell changed, and the cheap build
// the ci gate runs is where a wrong shape is caught first.
{
  const total = files.reduce((a, f) => a + f.entries.length, 0);
  console.log(`sitemap: ${files.length} files, ${total} urls`);
  const offerFilesOut = files.filter((f) => f.type === 'offers');
  console.log(`sitemap offers: ${offerFilesOut.length} files, ${offerFilesOut.reduce((a, f) => a + f.entries.length, 0)} urls (${offerFilesOut.map((f) => `${f.lang} ${f.entries.length}`).join(', ')}), ${RECENTLY_GONE.length} of them died in the last ${ADVERTISE_GONE_DAYS} days and are advertised once more`);
  for (const l of LANGS) {
    const mine = files.filter((f) => f.lang === l);
    if (!mine.length) continue;
    console.log(`  ${l}: ${mine.reduce((a, f) => a + f.entries.length, 0)} (${mine.map((f) => `${f.type} ${f.entries.length}`).join(', ')})`);
  }
}
phase('sitemap');
console.log(`built ${offerPages} offer pages (${ONLY.join(',')}), sitemap urls ${files.reduce((a, f) => a + f.entries.length, 0)}`);
phase('total');





