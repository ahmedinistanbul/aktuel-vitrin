// Throwaway probe: can a GitHub runner read an A101 product page?
// Plain fetch first, then a real Chromium, and report what each one got.
import { chromium } from 'playwright';

const SM = 'https://www.a101.com.tr/sitemaps/products-kapida-1.xml';

const plain = await fetch(SM, { headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' } });
const smText = await plain.text();
const urls = [...smText.matchAll(/https:\/\/www\.a101\.com\.tr\/[^\s<]+/g)].map((m) => m[0]);
const target = urls.find((u) => u.includes('_p-')) || urls[0];
console.log('sitemap status', plain.status, 'urls', urls.length);
console.log('target', target);

const r1 = await fetch(target, { headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', accept: 'text/html' } });
const h1 = await r1.text();
console.log('plain fetch status', r1.status, 'len', h1.length, 'challenge', /Just a moment/.test(h1), 'flight', h1.includes('__next_f'), 'priceField', /"price":\{/.test(h1));

const browser = await chromium.launch();
const page = await browser.newPage({ locale: 'tr-TR' });
const resp = await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 60000 });
const html = await page.content();
const body = await page.evaluate(() => document.body.innerText);
const prices = body.match(/[0-9]{1,3}(\.[0-9]{3})*,[0-9]{2}/g) || [];
console.log('playwright status', resp && resp.status(), 'htmlLen', html.length, 'flight', html.includes('__next_f'), 'priceField', /"price":\{/.test(html));
console.log('rendered price tokens', prices.slice(0, 6));
const title = await page.title();
console.log('title', title);
await browser.close();
