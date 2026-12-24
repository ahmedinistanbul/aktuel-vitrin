// Write data/carrefoursa.json from a browser read of the listing.
//
// The read happens in the cloud browser (the listing refuses a plain fetch), the rows
// come back as {title, href, image, badged, main, old}, and the parsing itself is done
// by parse-carrefoursa.mjs so there is one set of price rules, not two. The rows are
// rebuilt into the markup the parser expects: one article per product, the card label
// as text-price-card-label, the plain number as text-price-old and the card number as
// text-price-main, which is exactly how the page draws them.
import { writeFileSync } from 'node:fs';
import { parseCarrefoursa } from './parse-carrefoursa.mjs';

const [rowsPath, outPath, readAt, statedTotal, readBy] = process.argv.slice(2);
const rows = JSON.parse(rowsPath === '-' ? await new Response(process.stdin).text() : (await import('node:fs')).readFileSync(rowsPath, 'utf8'));

const attr = (s) => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const html = rows.map((r, i) => {
  const img = r.image ? `<img srcset="${attr(r.image)} 300w" src="${attr(r.image)}">` : '';
  const label = r.badged ? '<span class="text-price-card-label">CarrefourSA Kart ile</span>' : '';
  const old = r.old ? `<span class="text-price-old">${attr(r.old)}</span>` : '';
  const main = r.main ? `<span class="text-price-main">${attr(r.main)}</span>` : '';
  return `<article data-product-index="${i}"><a title="${attr(r.title)}" href="${attr(r.href)}">${img}</a><div>${label}${old}${main}</div></article>`;
}).join('\n');

const parsed = parseCarrefoursa(html);
const cards = rows.length;
const stated = Number(statedTotal) || cards;
const out = {
  chain: 'carrefoursa',
  source_url: 'https://www.carrefoursa.com/firsatlar/indirimli-urunlerr',
  read_at: readAt,
  read_by: readBy || 'cloud browser, full scroll to the end of the listing',
  stated_total: stated,
  partial: parsed.items.length < stated,
  cards,
  count: parsed.items.length,
  card_price_rows: parsed.card_price_rows,
  unpriced: parsed.unpriced,
  items: parsed.items,
  note: `read ${parsed.items.length} of the ${stated} products the page states, over ${cards} rendered cards; `
    + `${parsed.card_price_rows} of them carry a card price beside the price (the plain number is the price, the lower one needs the chain's card); `
    + `${parsed.unpriced} cards carry the card badge with no plain number and are not published.`,
};
writeFileSync(outPath, JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify({ cards, stated, published: parsed.items.length, card_price_rows: parsed.card_price_rows, unpriced: parsed.unpriced, partial: out.partial }));
