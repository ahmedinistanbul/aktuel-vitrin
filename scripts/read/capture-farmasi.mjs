// Farmasi's offers page, read page by page and written to data/farmasi.json.
//
// The page lists 62 offers twelve at a time. Its own "show more" calls the Next data
// route with a page number, so the whole catalogue is reachable without a browser:
//   https://www.farmasi.com.tr/_next/data/<buildId>/farmasi/product-list/fırsatlar.json
//     ?nickname=farmasi&cid=<category>&categoryName=fırsatlar&pageNumber=N
// Measured 25 Dec 2026: pages 1-5 return 12 rows each, page 6 returns 2, 62 rows in
// total and 62 unique product codes.
//
// Two things here exist because they fail quietly otherwise:
// - the buildId is read from the page on every run and the run fails loudly when the
//   page stops carrying one. A stale buildId does not error: it returns whatever the
//   old build still answers, which is how a reader publishes last week's catalogue.
// - the pages must not collapse. If two pages return the same codes, the count and the
//   unique count disagree and the run fails rather than publishing duplicates.
const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const BASE = 'https://www.farmasi.com.tr';
const PAGE = BASE + '/farmasi/product-list/f%C4%B1rsatlar?cid=52fd8666-b087-ee11-83bb-000d3a71539d';
const CID = '52fd8666-b087-ee11-83bb-000d3a71539d';
const CATEGORY_NAME = 'fırsatlar';
const MAX_PAGES = 40;

const get = async (url) => {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'tr', Accept: 'text/html,application/json' },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
  return res.text();
};

export const buildIdOf = (html) => {
  const m = String(html).match(/_next\/static\/([A-Za-z0-9_-]{8,})\//);
  return m ? m[1] : null;
};

const num = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v == null ? '' : v).replace(/\s/g, '').replace(/\./g, '').replace(',', '.').replace(/[^\d.]/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

// The picture. The offers page carries the product's own file in images[0], and the same
// file is addressable from the product code alone: content-tr.farmasi.com.tr/Product/
// <code>_250_1.webp. Measured 25 Dec 2026: all 62 rows carry images[0].imageUrl, and six
// codes fetched from that path answer 200 with a 9 to 19 KB webp. The payload's own URL
// wins; the constructed one is the fallback for a row that arrives without one; a row
// with neither stays empty rather than pointing at a picture nobody checked. Until now
// the reader kept no picture at all, which is why all 62 Farmasi cards showed the
// neutral tile.
const pictureOf = (p, code) => {
  const list = Array.isArray(p.images) ? p.images : [];
  const own = list.find((i) => i && (i.imageUrl || i.uri));
  if (own) return String(own.imageUrl || own.uri);
  return code ? `https://content-tr.farmasi.com.tr/Product/${code}_250_1.webp` : '';
};

export async function readFarmasi({ now = new Date(), log = console.log } = {}) {
  const html = await get(PAGE);
  const buildId = buildIdOf(html);
  if (!buildId) throw new Error('the offers page carries no Next buildId, so the data route cannot be addressed');

  const route = (page) => `${BASE}/_next/data/${buildId}/farmasi/product-list/${encodeURIComponent(CATEGORY_NAME)}.json`
    + `?nickname=farmasi&cid=${CID}&categoryName=${encodeURIComponent(CATEGORY_NAME)}&pageNumber=${page}`;

  const items = [];
  const seen = new Set();
  let stated = null;
  let pageSize = null;
  let page = 1, pagesRead = 0;
  for (; page <= MAX_PAGES; page++) {
    const raw = JSON.parse(await get(route(page)));
    pagesRead = page;
    const list = (((raw || {}).pageProps || {}).getProductListSSR || {}).products || {};
    const rows = Array.isArray(list.products) ? list.products : [];
    const pag = list.pagination || {};
    if (page === 1) {
      stated = Number.isFinite(Number(pag.totalCount)) ? Number(pag.totalCount) : null;
      pageSize = Number.isFinite(Number(pag.pageSize)) ? Number(pag.pageSize) : null;
    }
    for (const p of rows) {
      const code = String(p.code || p.id || '').trim();
      if (!code || seen.has(code)) continue;
      seen.add(code);
      items.push({
        id: code,
        code,
        title: String(p.name || '').trim(),
        price: num(p.price),
        old_price: num(p.retailPrice),
        url: p.baseUrl ? new URL(p.baseUrl, BASE).toString() : null,
        image: pictureOf(p, code),
        bundle: p.isBundle === true,
      });
    }
    if (!rows.length || (pageSize && rows.length < pageSize)) break;
  }

  if (!items.length) throw new Error('no products read from the offers page');
  if (stated !== null && items.length !== stated) {
    throw new Error(`the page states ${stated} offers and ${items.length} unique codes were read`
      + ` across ${pagesRead} pages: a stale buildId or a repeating page, so nothing is published`);
  }
  log(`farmasi: ${items.length} offers read over ${pagesRead} pages (build ${buildId})`);
  return {
    read_at: now.toISOString(),
    source: PAGE,
    build_id: buildId,
    stated_total: stated,
    partial: stated !== null && items.length !== stated,
    items,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { writeFileSync } = await import('node:fs');
  const out = await readFarmasi();
  writeFileSync('data/farmasi.json', JSON.stringify(out, null, 1) + '\n');
  console.log('wrote data/farmasi.json');
}
