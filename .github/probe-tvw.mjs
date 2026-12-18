import { writeFileSync, mkdirSync } from 'node:fs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const TARGETS = [
  ['robots-teknosa', 'https://www.teknosa.com/robots.txt'],
  ['robots-vatan', 'https://www.vatanbilgisayar.com/robots.txt'],
  ['teknosa-home', 'https://www.teknosa.com/'],
  ['teknosa-firsat', 'https://www.teknosa.com/tekno-firsat'],
  ['vatan-home', 'https://www.vatanbilgisayar.com/'],
  ['watsons-menu-100', 'https://api.watsons.com.tr/api/v2/wtctr-spa/catalogs/categories/100?mode=menu&lang=tr_TR&curr=TRY'],
  ['watsons-api-page2', 'https://api.watsons.com.tr/api/v2/wtctr-spa/search?fields=FULL&searchType=PRODUCT&categoryCode=100&page=1&lang=tr_TR&curr=TRY'],
  ['watsons-api-cat-cilt', 'https://api.watsons.com.tr/api/v2/wtctr-spa/search?fields=FULL&searchType=PRODUCT&categoryCode=200&lang=tr_TR&curr=TRY'],
];

mkdirSync('probe-tvw2', { recursive: true });
const summary = [];
for (const [name, url] of TARGETS) {
  const row = { name, url };
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'tr-TR,tr;q=0.9', Accept: url.includes('/api/') ? 'application/json' : 'text/html,application/xhtml+xml' },
      signal: AbortSignal.timeout(30000),
    });
    row.status = res.status;
    row.ct = res.headers.get('content-type');
    const body = await res.text();
    row.bytes = body.length;
    writeFileSync('probe-tvw2/' + name + '.txt', body.slice(0, 200000));
    row.head = body.slice(0, 140).replace(/\s+/g, ' ');
  } catch (e) { row.error = String((e && e.message) || e).slice(0, 200); }
  summary.push(row);
  console.log(JSON.stringify(row));
}
writeFileSync('probe-tvw2/summary.json', JSON.stringify(summary, null, 2));
