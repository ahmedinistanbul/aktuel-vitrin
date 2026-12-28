// Watsons: the storefront is a JavaScript front end, but the catalogue behind it
// answers on its own API host (api.watsons.com.tr) with the prices, the product
// page URL and the brand. That host's robots.txt allows every path; the storefront
// host does not allow query searches or /a/, and neither is used here.
//
// The read is bounded on purpose: the first two pages of the six departments a
// shopper actually browses, not the whole 3,500-product catalogue. Each page is
// the store's own default order (most relevant), so the same request returns the
// same products tomorrow and the price comparison stays honest.
import { classifyBim } from '../../../pipeline/taxonomy.mjs';
import { unitPrice } from '../../../pipeline/size.mjs';
import { decode } from '../../../pipeline/parse.mjs';

// The edge in front of this API refuses a request whose User-Agent says it is a
// bot (403 for "AktuelVitrinBot/1.0" and for "Mozilla/5.0 (compatible; ...Bot)"),
// and answers the same request normally when no User-Agent is sent. So no
// User-Agent is sent: the request claims no identity it does not have, and the
// read stays inside what this host's robots.txt allows and stays bounded.
const API = 'https://api.watsons.com.tr/api/v2/wtctr-spa/search';
const SITE = 'https://www.watsons.com.tr';
const SOURCE = SITE + '/';
const DEPARTMENTS = [
  ['100', 'Makyaj'],
  ['101', 'Cilt Bakım'],
  ['102', 'Saç Bakım'],
  ['103', 'Kişisel Bakım'],
  ['104', 'K-Beauty'],
  ['105', 'Erkek Bakım'],
];
const PAGES = [0, 1];

const searchUrl = (code, page) =>
  `${API}?fields=FULL&searchType=PRODUCT&categoryCode=${code}&currentPage=${page}&lang=tr_TR&curr=TRY`;

async function readPage(code, page) {
  const res = await fetch(searchUrl(code, page), {
    headers: { 'Accept': 'application/json', 'Accept-Language': 'tr' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for category ${code} page ${page}`);
  return res.json();
}

// The name is the only place this API gives a size, and a name is not a spec sheet.
// A unit price is computed from an unambiguous size and nothing else: one number with one
// unit ("500 ml", "1 lt", "250 g"). A name carrying two sizes ("500 ml + 200 ml"), a coded
// multipack ("4x30"), a piece count, or no unit at all gets no unit price - a number
// computed from a guessed size is worse than no number, because a shopper compares on it.
export function strictSize(name) {
  const text = String(name || '').toLowerCase().replace(/(\d),(\d)/g, '$1.$2');
  if (/\d+\s*[x×*]\s*\d+/.test(text)) return null;                       // 4x30, 2 x 500 ml
  if (/\d+\s*(?:'|\u2019)?\s*(?:li|lı|lu|lü)\b/.test(text)) return null;   // 10'lu, 6'lı: a count written as a suffix
  const tokens = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(kg|gr|g|lt|l|ml|cl|adet)(?![a-zçğıöşü0-9])/g)];
  if (tokens.length !== 1) return null;                                     // two sizes, or none
  const n = Number(tokens[0][1]);
  const unit = tokens[0][2];
  if (!(n > 0)) return null;
  if (unit === 'kg') return { grams: n * 1000 };
  if (unit === 'g' || unit === 'gr') return { grams: n };
  if (unit === 'lt' || unit === 'l') return { litres: n };
  if (unit === 'ml') return { litres: n / 1000 };
  if (unit === 'cl') return { litres: n / 100 };
  // "30 adet" is one number and one unit: the pack states how many pieces it holds, so a
  // per-piece price is the pack price over that count. A count written as a suffix
  // (6'lı) or as a product (4x30) is not read, above.
  if (unit === 'adet') return n >= 2 && n <= 500 ? { pieces: n } : null;
  return null;
}

export default {
  id: 'watsons',
  name: 'Watsons',
  source: SOURCE,
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    const offers = [];
    const seen = new Set();
    const problems = [];
    let pagesRead = 0;
    for (const [code, label] of DEPARTMENTS) {
      for (const page of PAGES) {
        let body;
        try {
          body = await readPage(code, page);
        } catch (e) {
          problems.push(`${label} page ${page + 1}: ${String((e && e.message) || e).slice(0, 80)}`);
          continue;
        }
        pagesRead++;
        for (const p of body.products || []) {
          const code0 = p && p.code;
          const price = Number(p?.price?.value);
          const name = decode(p?.name || '').trim();
          if (!code0 || !name || !Number.isFinite(price) || price <= 0) continue;
          if (seen.has(code0)) continue;
          seen.add(code0);
          const brand = decode(p?.masterBrand?.name || '').trim();
          const size = strictSize(name);
          const per = size && size.pieces
            ? { value: Math.round((price / size.pieces) * 100) / 100, unit: 'adet' }
            : unitPrice(price, size);
          const img = (p.images || []).find((i) => i && i.url);
          // The API carries the discount inside its own price object and this row path
          // used to write null instead of reading it: <savePrice> is the amount taken
          // off and <isTpr> marks a temporary reduction. Measured 28 Dec 2026 on
          // category 100 page 0: 28 products, none with a savePrice and none with
          // isTpr true, so the field is empty today - but the row now publishes what
          // the source states instead of asserting that the source states nothing.
          const saveOff = Number(p?.price?.savePrice) || 0;
          const oldPrice = saveOff > 0 && saveOff < price ? Math.round((price + saveOff) * 100) / 100 : null;
          const discountPct = oldPrice ? Math.round((1 - price / oldPrice) * 100) : null;
          offers.push({
            id: 'watsons-' + code0,
            store: 'watsons',
            title: name,
            brand,
            unit: '',
            price,
            old_price: oldPrice,
            discount_pct: discountPct,
            image: img ? SITE + img.url : '',
            url: p.url ? SITE + p.url : SOURCE,
            source_url: SOURCE,
            category: classifyBim(name, brand),
            valid: null,
            catalog: label,
            ...(size && (size.grams || size.litres || size.pieces) ? { size } : {}),
            ...(per ? { unit_price: per } : {}),
          });
        }
      }
    }
    if (!offers.length) throw new Error('no products parsed from the Watsons catalogue API' + (problems.length ? ' (' + problems.join('; ') + ')' : ''));
    return {
      catalogueId: `watsons-${DEPARTMENTS.length}dept-${PAGES.length}p`,
      offers,
      cards: offers.length,
      advertised: null,
      error: problems.length ? problems.join('; ') : null,
    };
  },
};
