// The Farmasi read has two ways to fail quietly, and this pins both.
//
// A stale buildId does not error: the old data route keeps answering, so a reader that
// does not re-read the buildId every run publishes last week's catalogue. And if two
// pages come back the same, the rows collapse - 62 becomes 12 - which looks like a short
// catalogue rather than a broken read. Both must throw, not publish.
import assert from 'node:assert/strict';
import { buildIdOf, readFarmasi } from '../read/capture-farmasi.mjs';

let pass = 0;
const check = (name, got, want) => {
  assert.deepEqual(got, want, name);
  pass++;
};

check('the buildId is read from the page', buildIdOf('<script src="/_next/static/5qBgW8cn6MGacPjt3rKWg/main.js">'), '5qBgW8cn6MGacPjt3rKWg');
check('a page without one says so', buildIdOf('<html><body>nothing</body></html>'), null);

// A page whose buildId has gone must fail rather than address an old route.
const realFetch = globalThis.fetch;
const page = (html) => ({ ok: true, status: 200, text: async () => html });
try {
  globalThis.fetch = async () => page('<html>no next here</html>');
  let threw = null;
  try { await readFarmasi({ log: () => {} }); } catch (e) { threw = String(e.message); }
  check('a page with no buildId fails loudly', /buildId/.test(threw || ''), true);
} finally { globalThis.fetch = realFetch; }

// Pages that repeat themselves collapse the catalogue: 4 stated, 2 unique, must throw.
const payload = (rows, total, pageSize) => JSON.stringify({
  pageProps: { getProductListSSR: { products: { products: rows, pagination: { totalCount: total, pageSize, currentPage: 1 } } } },
});
const row = (code) => ({ code, name: 'Product ' + code, price: 10, retailPrice: 12 });
try {
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (!u.includes('pageNumber')) return page('<html><script src="/_next/static/abc12345/main.js"></script></html>');
    if (u.includes('pageNumber=1')) return page(payload([row('a'), row('b')], 4, 2));
    return page(payload([row('a'), row('b')], 4, 2)); // the same two again
  };
  let threw = null;
  try { await readFarmasi({ log: () => {} }); } catch (e) { threw = String(e.message); }
  check('a repeating page fails instead of publishing duplicates', /stale buildId|unique codes/.test(threw || ''), true);
} finally { globalThis.fetch = realFetch; }

// And a clean read of two pages passes and counts what it read.
try {
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (!u.includes('pageNumber')) return page('<html><script src="/_next/static/abc12345/main.js"></script></html>');
    if (u.includes('pageNumber=1')) return page(payload([row('a'), row('b')], 3, 2));
    return page(payload([row('c')], 3, 2));
  };
  const out = await readFarmasi({ log: () => {} });
  check('a clean read carries every row', out.items.map((i) => i.code), ['a', 'b', 'c']);
  check('and says how many the page states', out.stated_total, 3);
  check('and is not marked partial', out.partial, false);
} finally { globalThis.fetch = realFetch; }


// The picture. The reader kept none until 25 Dec, so all 62 Farmasi cards showed the
// neutral tile while the page was carrying the product's own file all along.
try {
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (!u.includes('pageNumber')) return page('<html><script src="/_next/static/abc12345/main.js"></script></html>');
    if (u.includes('pageNumber=1')) {
      return page(payload([
        { code: '1002893', name: 'White Lily', price: 10, retailPrice: 12, images: [{ imageUrl: 'https://content-tr.farmasi.com.tr/Product/1002893_250_1.webp', uri: 'https://content-tr.farmasi.com.tr/Product/1002893_250_1.webp' }] },
        { code: 'PK65038', name: 'No picture row', price: 20, retailPrice: 25 },
      ], 2, 2));
    }
    return page(payload([], 2, 2));
  };
  const out = await readFarmasi({ log: () => {} });
  check('the picture the page carries is kept', out.items[0].image, 'https://content-tr.farmasi.com.tr/Product/1002893_250_1.webp');
  check('a row without one falls back to the code-addressed file', out.items[1].image, 'https://content-tr.farmasi.com.tr/Product/PK65038_250_1.webp');
} finally { globalThis.fetch = realFetch; }

console.log(`farmasi: ${pass} checks passed`);
