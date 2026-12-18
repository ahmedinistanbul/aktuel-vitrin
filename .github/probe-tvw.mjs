import { writeFileSync, mkdirSync } from 'node:fs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const TARGETS = [
  ['teknosa-m', 'https://m.teknosa.com/'],
  ['teknosa-api', 'https://api.teknosa.com/'],
  ['teknosa-com-tr', 'https://www.teknosa.com.tr/'],
  ['teknosa-plainua', 'https://www.teknosa.com/telefon-c-100'],
  ['vatan-m', 'https://m.vatanbilgisayar.com/'],
  ['vatan-api', 'https://api.vatanbilgisayar.com/'],
  ['vatan-http', 'http://www.vatanbilgisayar.com/kampanya'],
  ['watsons-api-cat101', 'https://api.watsons.com.tr/api/v2/wtctr-spa/search?fields=FULL&searchType=PRODUCT&categoryCode=101&lang=tr_TR&curr=TRY'],
  ['watsons-api-cat102', 'https://api.watsons.com.tr/api/v2/wtctr-spa/search?fields=FULL&searchType=PRODUCT&categoryCode=102&lang=tr_TR&curr=TRY'],
];

mkdirSync('probe-tvw3', { recursive: true });
const summary = [];
for (const [name, url] of TARGETS) {
  const row = { name, url };
  const headers = name === 'teknosa-plainua'
    ? { 'Accept-Language': 'tr-TR', Accept: 'text/html' }
    : { 'User-Agent': UA, 'Accept-Language': 'tr-TR,tr;q=0.9', Accept: url.includes('/api/') ? 'application/json' : 'text/html,application/xhtml+xml' };
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(25000), redirect: 'follow' });
    row.status = res.status;
    row.ct = res.headers.get('content-type');
    row.server = res.headers.get('server');
    const body = await res.text();
    row.bytes = body.length;
    writeFileSync('probe-tvw3/' + name + '.txt', body.slice(0, 120000));
    row.head = body.slice(0, 120).replace(/\s+/g, ' ');
  } catch (e) { row.error = String((e && e.message) || e).slice(0, 160); }
  summary.push(row);
  console.log(JSON.stringify(row));
}
writeFileSync('probe-tvw3/summary.json', JSON.stringify(summary, null, 2));
