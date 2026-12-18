// Parsers for Turkish supermarket weekly catalogues.
// Shared by the build-time fetch script and the Cloudflare Worker cron.
// No dependencies. Pure functions over HTML strings.
import { fixBrandUnit } from '../scripts/ingest/rowrules.mjs';

// Named entities the chains actually emit. A bare "&" is not one of them:
// "Head&Shoulders" is a brand, not a broken entity, so nothing here touches it.
const ENT = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ccedil: 'ç', Ccedil: 'Ç', uuml: 'ü', Uuml: 'Ü', ouml: 'ö', Ouml: 'Ö',
  gbreve: 'ğ', Gbreve: 'Ğ', scedil: 'ş', Scedil: 'Ş', idot: 'ı', Idot: 'İ',
  eacute: 'é', Eacute: 'É', aacute: 'á', agrave: 'à', egrave: 'è',
  ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
};
// Decode until stable. A title can arrive double-encoded ("&amp;#231;" is "ç"), and
// a single pass leaves "&#231;" behind - an entity in a product name, which nothing
// downstream can match and which reads as garbage on a page.
export function decode(s) {
  let out = String(s == null ? '' : s);
  for (let i = 0; i < 4; i++) {
    const next = out
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch { return _; } })
      .replace(/&#(\d+);/g, (_, d) => { try { return String.fromCodePoint(parseInt(d, 10)); } catch { return _; } })
      .replace(/&([a-z]+|#39);/gi, (m, e) => (ENT[e] !== undefined ? ENT[e] : m));
    if (next === out) break;
    out = next;
  }
  return out.replace(/\s+/g, ' ').trim();
}

// "1.299,50" / "1299,50" / "85,00" -> number
// Turkish prices are written "1.299,50", but the catalogues also emit "1299.50"
// and plain "1299". Deciding by the last separator is the only rule that reads
// all three correctly: stripping every dot turned 1299.50 into 129950.
export function trPrice(s) {
  if (s == null) return null;
  let t = String(s).replace(/[^\d.,]/g, '');
  if (!t) return null;
  const lastDot = t.lastIndexOf('.');
  const lastComma = t.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const dec = lastDot > lastComma ? '.' : ',';
    const thousands = dec === '.' ? ',' : '.';
    t = t.split(thousands).join('');
    if (dec === ',') t = t.replace(',', '.');
  } else if (lastComma >= 0) {
    const after = t.length - lastComma - 1;
    t = after === 1 || after === 2 ? t.replace(',', '.') : t.split(',').join('');
  } else if (lastDot >= 0) {
    const after = t.length - lastDot - 1;
    t = after === 1 || after === 2 ? t : t.split('.').join('');
  }
  const v = parseFloat(t);
  return Number.isFinite(v) ? v : null;
}
const intPart = (s) => {
  const t = String(s || '').replace(/[^\d]/g, '');
  return t === '' ? null : parseInt(t, 10);
};

const MONTHS = {
  ocak: 1, 'şubat': 2, subat: 2, mart: 3, nisan: 4, 'mayıs': 5, mayis: 5, haziran: 6,
  temmuz: 7, 'ağustos': 8, agustos: 8, 'eylül': 9, eylul: 9, ekim: 10, 'kasım': 11, kasim: 11, 'aralık': 12, aralik: 12,
};

// "15 Aralık Salı" -> {start,end:'2026-12-15'}
// "12-18 Aralık"   -> {start:'2026-12-12', end:'2026-12-18'}
// A kuruş amount is an integer of hundredths: 84950 is 849,50 lira. Two chain
// modules had grown their own copy of this division, which is exactly how a money
// rule drifts, so it lives here once and every chain imports it.
export const lira = (kurus) => Math.round(Number(kurus)) / 100;

export function parseTrDateLabel(label, refISO) {
  const ref = new Date(refISO + 'T12:00:00Z');
  const refYear = ref.getUTCFullYear();
  const s = String(label).toLowerCase();
  const pad = (n) => String(n).padStart(2, '0');
  // A label that carries its own years ("28 Aralık 2026 - 03 Ocak 2027") is read
  // literally. Without this the day "26" of the year 2026 was taken for a day
  // number and the range came out as 2027-01-26 to 2027-01-03.
  const explicit = s.match(/(\d{1,2})\s+([a-zçğıöşü]+)\s+(\d{4})\s*[-–]\s*(\d{1,2})\s+([a-zçğıöşü]+)\s+(\d{4})/);
  if (explicit) {
    const a = MONTHS[explicit[2]];
    const b = MONTHS[explicit[5]];
    if (a && b) return { start: `${explicit[3]}-${pad(a)}-${pad(+explicit[1])}`, end: `${explicit[6]}-${pad(b)}-${pad(+explicit[4])}` };
  }
  const oneYear = s.match(/(\d{1,2})\s+([a-zçğıöşü]+)\s+(\d{4})/);
  if (oneYear && MONTHS[oneYear[2]]) {
    const d = `${oneYear[3]}-${pad(MONTHS[oneYear[2]])}-${pad(+oneYear[1])}`;
    return { start: d, end: d };
  }
  // "20 Kasım-20 Aralık": two dates that do not share a month. Without this the
  // range collapsed onto the first month and the end date was a month early.
  const twoMonths = s.match(/(\d{1,2})\s+([a-zçğıöşü]+)\s*[-–]\s*(\d{1,2})\s+([a-zçğıöşü]+)/);
  if (twoMonths) {
    const m1 = MONTHS[twoMonths[2]];
    const m2 = MONTHS[twoMonths[4]];
    if (m1 && m2) {
      let y1 = refYear;
      let y2 = refYear;
      if (m1 < ref.getUTCMonth() + 1 - 6) y1 += 1;
      if (m2 < ref.getUTCMonth() + 1 - 6) y2 += 1;
      if (m2 < m1) y2 = y1 + 1;
      return { start: `${y1}-${pad(m1)}-${pad(+twoMonths[1])}`, end: `${y2}-${pad(m2)}-${pad(+twoMonths[3])}` };
    }
  }
  const m = s.match(/(?<!\d)(\d{1,2})\s*-\s*(\d{1,2})\s+([a-zçğıöşü]+)/);
  if (m) {
    const mo = MONTHS[m[3]];
    if (!mo) return null;
    let y = refYear;
    if (mo < ref.getUTCMonth() + 1 - 6) y += 1;
    return { start: `${y}-${pad(mo)}-${pad(+m[1])}`, end: `${y}-${pad(mo)}-${pad(+m[2])}` };
  }
  const m2 = s.match(/(\d{1,2})\s+([a-zçğıöşü]+)/);
  if (m2) {
    const mo = MONTHS[m2[2]];
    if (!mo) return null;
    let y = refYear;
    if (mo < ref.getUTCMonth() + 1 - 6) y += 1;
    const d = `${y}-${pad(mo)}-${pad(+m2[1])}`;
    return { start: d, end: d };
  }
  return null;
}

// ---------- BİM ----------
// The aktüel page carries a 3-column menu: AKTÜEL ÜRÜNLER | İNDİRİM | EVE TESLİM.
export function bimTabGroups(html) {
  const start = html.indexOf('AKT');
  if (start < 0) return [];
  const table = html.slice(start, html.indexOf('</table>', start));
  const groups = ['aktuel', 'indirim', 'eveteslim'];
  const out = [];
  const rows = table.split('<tr>').slice(1);
  for (const row of rows) {
    const cells = [...row.matchAll(/Bim_AktuelTarihKey=(\d+)"[^>]*>\s*(?:<span class="text">)?([^<]+)/g)];
    cells.forEach((c, idx) => {
      if (!c[1]) return;
      out.push({ key: c[1], label: decode(c[2]), group: groups[idx] || 'aktuel' });
    });
  }
  const seen = new Set();
  return out.filter((t) => (seen.has(t.key) ? false : (seen.add(t.key), true)));
}

export function parseBimCatalog(html, key, label, url, group) {
  const parts = html.split('<div class="product col-xl-3');
  const offers = [];
  for (let i = 1; i < parts.length; i++) {
    const b = parts[i];
    const href = (b.match(/<a href="(\/aktuel-urunler\/[^"]+)"/) || [])[1];
    const img = (b.match(/<img[^>]*?(?:xsrc|data-src|src)="([^"]+)"/) || [])[1];
    const brand = (b.match(/<h2 class="subTitle">\s*([^<]*?)\s*<\/h2>/) || [])[1] || '';
    const title = (b.match(/<h2 class="title">\s*([^<]*?)\s*<\/h2>/) || [])[1] || '';
    if (!href || !title) continue;
    const unit = (b.match(/<div class="gramajadet">\s*[•·]?\s*([^<]*)<\/div>/) || [])[1] || '';
    const oldPrice = trPrice((b.match(/class="CountButton strikethrough"><div class="text quantify">([\d.,]+)<\/div>/) || [])[1]);
    const pm = b.match(/<a class="gButton triangle" href="[^"]*">\s*<div class="text quantify">([\d.,]+)<\/div>\s*<div class="kusurArea">\s*<span class="number">(\d+)<\/span>/);
    const price = pm ? trPrice(String(pm[1]).replace(/[.,]\s*$/, '') + ',' + pm[2]) : null;
    const discM = (b.match(/class="DiscountButton[^"]*">\s*%\s*(\d+)/) || [])[1];
    const id = (b.match(/data-id="(\d+)"/) || [])[1] || href;
    if (price == null) continue;
    const pct = discM
      ? parseInt(discM, 10)
      : oldPrice && oldPrice > price
        ? Math.round((1 - price / oldPrice) * 100)
        : null;
    offers.push(fixBrandUnit({
      id: 'bim-' + id,
      store: 'bim',
      title: decode(title),
      brand: decode(brand),
      unit: decode(unit).replace(/^[•·]\s*/, ''),
      price,
      old_price: oldPrice && oldPrice > price ? oldPrice : null,
      discount_pct: pct,
      image: img || '',
      url: 'https://www.bim.com.tr' + href,
      catalog: label,
      catalog_group: group || 'aktuel',
      source_url: url,
    }));
  }
  return offers;
}

// ---------- Şok (sokmarket.com.tr / Cepte Şok) ----------
export function sokProductLinks(html) {
  const out = [];
  const re = /<a href="(\/[^"]+-p-\d+)"><div class="CProductCard-module_productCardWrapper/g;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}

export function parseSokList(html) {
  const offers = [];
  const re = /<a href="(\/[^"]+-p-\d+)"><div class="CProductCard-module_productCardWrapper([\s\S]*?)(?=<a href="\/[^"]+-p-\d+"><div class="CProductCard-module_productCardWrapper|$)/g;
  let m;
  while ((m = re.exec(html))) {
    const href = m[1];
    const b = m[2];
    const title = (b.match(/<h2 class="CProductCard-module_title[^"]*">([\s\S]*?)<\/h2>/) || [])[1];
    const img = (b.match(/<img[^>]*?(?:xsrc|data-src|src)="([^"]+)"/) || [])[1];
    if (!title) continue;
    const grab = (testid) => {
      const mm = b.match(new RegExp('data-testid="' + testid + '">([\\d.]+)(?:<span[^>]*>\\s*,?\\s*(?:<!-- -->)?(\\d{1,2}))?'));
      if (!mm) return null;
      return trPrice(String(mm[1]).replace(/\./g, '') + ',' + (mm[2] || '00'));
    };
    const price = grab('discountedPrice') ?? grab('price');
    const orig = grab('price');
    if (price == null) continue;
    const pid = (href.match(/-p-(\d+)$/) || [])[1] || href;
    offers.push({
      id: 'sok-' + pid,
      store: 'sok',
      title: decode(title),
      brand: '',
      unit: '',
      price,
      old_price: orig && orig > price ? orig : null,
      discount_pct: orig && orig > price ? Math.round((1 - price / orig) * 100) : null,
      image: img || '',
      url: 'https://www.sokmarket.com.tr' + href,
      catalog: 'Haftanın Fırsatları',
      catalog_group: 'hafta',
      source_url: 'https://www.sokmarket.com.tr/indirimli-urunler-cms-pl1',
    });
  }
  return offers;
}

// ---------- Bizim Toptan ----------
// Product cards carry a data-enhanced-productclick JSON blob with name, brand,
// price and category; the visible price is in <p class="product-price">.
export function parseBizimToptan(html, pageUrl) {
  const offers = [];
  const re = /data-enhanced-productclick='([^']+)'/g;
  let m;
  const seen = new Set();
  while ((m = re.exec(html))) {
    let j;
    try { j = JSON.parse(decode(m[1]).replace(/&quot;/g, '"')); } catch { continue; }
    const id = String(j.item_id || '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const raw = String(j.price || '').trim();
    const price = /^\d{1,7}[.,]\d{2}$/.test(raw) ? parseFloat(raw.replace(',', '.')) : trPrice(raw);
    if (price == null) continue;
    const slug = (html.slice(Math.max(0, m.index - 400), m.index).match(/href="(\/[^"]+)"/) || [])[1];
    const after = html.slice(m.index + m[0].length, m.index + m[0].length + 700);
    const img = (after.match(/(?:data-src|src)="([^"]+)"/) || [])[1] || '';
    offers.push({
      id: 'bt-' + id,
      store: 'bizimtoptan',
      title: decode(j.item_name),
      brand: decode(j.item_brand || ''),
      unit: '',
      price,
      old_price: null,
      discount_pct: null,
      image: img.replace('/mnresize/550/550/', '/mnresize/400/400/'),
      url: slug ? 'https://www.bizimtoptan.com.tr' + slug : 'https://www.bizimtoptan.com.tr/gorulmemis-firsatlar',
      catalog: 'Fırsat Ürünleri',
      catalog_group: 'firsat',
      source_url: pageUrl,
    });
  }
  return offers;
}
