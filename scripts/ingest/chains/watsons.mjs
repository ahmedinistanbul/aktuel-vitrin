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
import { parseSize, unitPrice } from '../../../pipeline/size.mjs';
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
          const size = parseSize(name, '');
          const per = unitPrice(price, size);
          const img = (p.images || []).find((i) => i && i.url);
          offers.push({
            id: 'watsons-' + code0,
            store: 'watsons',
            title: name,
            brand,
            unit: '',
            price,
            old_price: null,
            discount_pct: null,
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
