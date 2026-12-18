import { writeFileSync, mkdirSync } from 'node:fs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const TARGETS = [
  ['teknosa-cat-telefon', 'https://www.teknosa.com/telefon-c-100'],
  ['teknosa-cat-beyaz', 'https://www.teknosa.com/beyaz-esya-ankastre-c-103'],
  ['teknosa-sitemap', 'https://www.teknosa.com/siteharitasi.xml'],
  ['vatan-kampanya', 'https://www.vatanbilgisayar.com/kampanya'],
  ['watsons-kampanyalar', 'https://www.watsons.com.tr/kampanyalar'],
  ['watsons-cat-makyaj', 'https://www.watsons.com.tr/makyaj/c/100'],
  ['watsons-api-cat100', 'https://api.watsons.com.tr/api/v2/wtctr-spa/search?fields=FULL&searchType=PRODUCT&categoryCode=100&lang=tr_TR&curr=TRY'],
  ['watsons-api-cat203', 'https://api.watsons.com.tr/api/v2/wtctr-spa/search?fields=FULL&searchType=PRODUCT&categoryCode=203&lang=tr_TR&curr=TRY'],
];

mkdirSync('probe-tvw', { recursive: true });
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
    writeFileSync('probe-tvw/' + name + '.txt', body.slice(0, 200000));
    row.tl = (body.match(/TL/g) || []).length;
    row.priceish = (body.match(/\d{1,3}(\.\d{3})*,\d{2}/g) || []).length;
    row.json = body.trim().startsWith('[') || body.trim().startsWith('{');
    row.head = body.slice(0, 160).replace(/\s+/g, ' ');
  } catch (e) {
    row.error = String(e && e.message || e).slice(0, 200);
  }
  summary.push(row);
  console.log(JSON.stringify(row));
}
writeFileSync('probe-tvw/summary.json', JSON.stringify(summary, null, 2));
