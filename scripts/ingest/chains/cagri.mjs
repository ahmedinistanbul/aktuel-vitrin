// Çağrı Market (cagri.com) is an online grocery whose shop is a Next.js app: the pages
// carry no products, but the app talks to its own JSON API, which answers without a
// login. One POST per 25 products walks the whole catalogue (7306 products on
// 2026-12-22), so the read is ~293 small requests instead of one per product page.
//
// Two prices come back and they are not the same thing:
//   selling_price   the pack price the shopper pays  -> price
//   purchase_price  the price per Kg / per Adet, which the site labels in unit_price_info
//                   -> unit_price, used as published (no arithmetic of our own)
// A row with no pack price is skipped and counted; nothing is published with a guess.
import { readFileSync, existsSync } from 'node:fs';
import { classifyBim } from '../../../pipeline/taxonomy.mjs';
import { parseSize } from '../../../pipeline/size.mjs';
import { decode } from '../../../pipeline/parse.mjs';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const API = 'https://api.cagri.com/product/product/all/WEB';
const IMAGE_BASE = 'https://images.cagri.com/';
// The listing API sends no brand; the product endpoint does. scripts/ingest/cagri-brands.mjs
// keeps those answers in this file so a run reads them instead of 5405 product pages.
// No file, no brands: the catalogue still publishes, just without them.
const BRANDS = 'data/cagri-brands.json';
const brandMap = (() => {
  try { return existsSync(BRANDS) ? (JSON.parse(readFileSync(BRANDS, 'utf8')).brands || {}) : {}; }
  catch { return {}; }
})();
// Pages are 1-based: page=0 and page=1 both answer the first page, and the last page is
// the only short one. Walking from 0 therefore repeats the first page and misses the end.
const PAGE = 25;          // the API's fixed page size
// Pages are walked one at a time: parallel requests against this API return overlapping
// pages (measured 2026-12-22: 4 at a time gave 1903 duplicates and ~1900 products that
// never appeared), while a sequential walk gives every product exactly once.
const GAP_MS = 60;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Throttled extends Error {}
// Unit labels the feed sent that this module does not recognise, counted per read so a
// new one shows up in the log instead of becoming a silent 'adet'.
const UNKNOWN_UNITS = {};

// Rounding to two decimals, at module scope: feedUnitPrice and perPieceFromCount both use
// it, and it used to live inside feedUnitPrice only, so perPieceFromCount threw
// "round2 is not defined" the first time a multi-piece row reached it. Measured 29 Dec
// 2026: that error stopped every Çağrı read for 42 hours, and a stale chain is what
// turned the pipeline's freshness gate red on run 52553163071.
const round2 = (n) => Math.round(n * 100) / 100;

// The unit price a row publishes, from the two numbers the feed sends and nothing else.
// Published as printed; hidden when the feed's number is above the pack price (that is
// not a unit price); nothing when the feed sends no number, because this API carries no
// pack count and a divisor guessed from the title is arithmetic of ours, not theirs.
export function feedUnitPrice({ per, price, feedPer, unknown = () => {} }) {
  // The labels this feed sends, read from the API on 26 Dec. 'Litre' used to fall through
  // to 'adet', which is the 1,092 rows whose number was per litre and whose label said
  // per piece; '100g' and '100ml' fell through to nothing at all.
  const unitOf = { kg: 'kg', kilo: 'kg', litre: 'L', lt: 'L', l: 'L', adet: 'adet', '100g': '100g', '100ml': '100ml' };
  const unit = unitOf[String(per || '').trim().toLowerCase()];
  if (!unit) {
    // A unit this module has not seen: the row keeps no unit price rather than a label it
    // cannot justify, and it is counted so the next read can look at it.
    if (per) unknown(per);
    return null;
  }
  if (!(feedPer > 0)) return null;
  // Per piece is the one label where a number above the pack price cannot be true: one
  // piece of a pack never costs more than the pack. Per kilo, per litre and per 100 g can
  // be above a small pack's price and still be right (a 50 g pack at 50 TL is 100 TL per
  // 100 g), so those are published as printed. Measured 26 Dec: all 60 hidden rows are
  // per-piece and no published row has a source number above its pack price.
  if (unit === 'adet' && feedPer > price) return null;
  return { value: round2(feedPer), unit };
}

// The one case where the feed's per-piece number is provably not a unit price: the pack
// holds several pieces and the feed states the whole pack as the price of one of them.
// Everything else is published as printed.
export function perPieceFromCount(price, pieces, unitPrice) {
  if (!unitPrice || unitPrice.unit !== 'adet') return unitPrice;
  if (!(pieces > 1)) return unitPrice;
  if (unitPrice.value < price) return unitPrice;
  return { value: round2(price / pieces), unit: 'adet' };
}

async function page(n, tries = 3) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${API}?page=${n}`, {
      method: 'POST',
      headers: { 'User-Agent': UA, 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(25000),
    });
    if (res.status === 403 || res.status === 405 || res.status === 429) throw new Throttled(`HTTP ${res.status} on page ${n}`);
    if (res.ok) return res.json();
    if (attempt >= tries) throw new Error(`HTTP ${res.status} on page ${n}`);
    await sleep(600 * attempt);
  }
}

function offerOf(p) {
  const price = Number(p.selling_price);
  const title = decode(String(p.name || '').trim());
  if (!title || !(price > 0)) return null;
  const img = (p.images && p.images[0] && p.images[0].path) || '';
  // The listing carries the discount as two fields and never as a price: discount_price
  // is the amount taken off, discount_rate the percentage. So the price before the
  // discount is selling + discount_price, and the rate is that amount over that sum.
  // Measured 24 Dec: 1,023 of 7,351 products carry a rate, and on every sample checked
  // discount_price / (selling_price + discount_price) matched discount_rate to a point.
  // A row whose two fields disagree is published without a discount rather than with a
  // percentage the store never printed.
  const off = Number(p.discount_price) || 0;
  const rate = Number(p.discount_rate) || 0;
  const listPrice = off > 0 ? Math.round((price + off) * 100) / 100 : null;
  const derived = listPrice ? Math.round((off / listPrice) * 100) : null;
  const discountOk = !!(listPrice && rate > 0 && Math.abs(derived - rate) <= 1);
  const per = String(p.unit_price_info || '').trim();
  // The feed's own purchase_price is right for a kilo or a litre and wrong for a
  // multipack: on "Pakmaya Şekerli Vanilin 5'li" at 12,50 it publishes 500,00 per adet,
  // and on "Davidoff 10'lu" at 349,95 it publishes 63.627,27. Measured on the live site
  // on 26 Dec: 43 rows like that. For a piece count the honest number is the price of
  // the pack divided by the pieces in it - 2,50 and 34,99 - so a multipack is divided
  // and a single item keeps the feed's number.
  const feedPer = Number(p.purchase_price);
  // A unit price the feed prints is published as printed. The header of this file has
  // said so since the first read, and the arithmetic that grew here contradicted it:
  // dividing by a piece count parsed out of the title replaced a number the store stands
  // behind with one of ours (Molped 30'lu states 2,81 per piece; the site showed 1,50),
  // and computing a stand-in for an impossible feed number hid the fact that the number
  // was impossible (Nescafe 10'lu states 631,90 on a 109,95 pack; the site showed 11).
  // Measured 26 Dec on the 144 rows that moved: 84 carry a usable feed number and are
  // published verbatim, 60 carry an impossible one and show no unit price at all.
  //
  // A feed number above the pack's own price is not a unit price, so the row shows none.
  // There is no piece count in this API, and a divisor guessed from the title is exactly
  // the arithmetic this removes: with no number from the feed there is no unit price.
  const unitPrice = feedUnitPrice({ per, price, feedPer, unknown: (u) => (UNKNOWN_UNITS[u] = (UNKNOWN_UNITS[u] || 0) + 1) });
  // A per-piece figure that equals or exceeds the pack's own price is not a per-piece
  // figure when the pack holds more than one: "Gedson Led Ampul 3'lü" at 79,95 carried
  // 79,95 per piece, and "Gondol Yumurta Kutusu 30lu" carried 119,95. The feed's number
  // is kept everywhere it can be true - a single item legitimately costs its own price
  // per piece, and every weight and volume figure stays as printed - so this touches
  // only multi-piece rows whose feed figure cannot be a unit price.
  const fixedUnit = perPieceFromCount(price, (parseSize(title, '') || {}).pieces, unitPrice);
  return {
    id: 'cagri-' + p.id,
    store: 'cagri',
    title,
    brand: brandMap[String(p.id)] || '',
    unit: '',
    price,
    old_price: discountOk ? listPrice : null,
    discount_pct: discountOk ? rate : null,
    unit_price: fixedUnit,
    image: img ? IMAGE_BASE + img : '',
    url: p.seo && p.seo.slug ? 'https://www.cagri.com/' + p.seo.slug : 'https://www.cagri.com/',
    source_url: API,
    category: classifyBim(title, ''),
    valid: null,
    catalog: 'Çağrı Online Market',
  };
}

export default {
  id: 'cagri',
  name: 'Çağrı Market',
  source: 'https://www.cagri.com/',
  days: [0, 1, 2, 3, 4, 5, 6],
  async fetchCatalogue() {
    let first;
    try { first = await page(1); }
    catch (e) { if (e instanceof Throttled) return { offers: [], blocker: 'cagri is throttling the reader: ' + e.message }; throw e; }
    const count = Number(first.count) || 0;
    const offers = [];
    const seen = new Set();
    let skipped = 0, duplicates = 0;
    const take = (p) => {
      const o = offerOf(p);
      if (!o) { skipped++; return; }
      // The catalogue can shift between pages while we walk it, so a product seen twice
      // is dropped by id and counted rather than published twice.
      if (seen.has(o.id)) { duplicates++; return; }
      seen.add(o.id);
      offers.push(o);
    };
    for (const p of first.data || []) take(p);
    const pages = Math.ceil(count / PAGE);
    for (let n = 2; n <= pages; n++) {
      let r = null;
      try { r = await page(n); }
      catch (e) {
        if (e instanceof Throttled) return { offers: [], blocker: 'cagri throttled the reader mid-crawl: ' + e.message };
        throw e;
      }
      for (const p of (r && r.data) || []) take(p);
      await sleep(GAP_MS);
    }
    if (!offers.length) throw new Error('no priced products read from ' + API);
    const unknownUnits = Object.entries(UNKNOWN_UNITS);
    if (unknownUnits.length) console.log(`cagri: unit labels this module does not know, published without a unit price: ${unknownUnits.map(([u, n]) => `${u || '(empty)'} x${n}`).join(', ')}`);
    return {
      catalogueId: 'cagri-online-market',
      unknown_units: unknownUnits.length ? Object.fromEntries(unknownUnits) : undefined,
      offers,
      cards: count,
      skipped,
      duplicates,
    };
  },
};
