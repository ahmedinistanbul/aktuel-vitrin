// Two ways the Karaca listing hides a card from the reader.
//
// 1. A card with a struck old price states it in one aria-label ("Eski fiyat 2.499 TL,
//    sepette %20 indirim, indirimli fiyat 1.999 TL"). A card with no old price states no
//    label at all - 11 of the 40 cards on page 5, measured 26 Dec - so a reader that only
//    matches the label loses them, and the chain reads as a fraction of itself.
// 2. One amount in the card is that price. Two or more is a card we cannot read with
//    certainty (an installment line, a basket-only price), and it has to stay out rather
//    than be guessed at.
import assert from 'node:assert/strict';
import { parseListing } from '../ingest/chains/karaca.mjs';

let checks = 0;
const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };

const card = (id, inner) => `<li data-product-id="${id}" class="x"><article>${inner}</article></li>`;
const labelled = card('111', '<a href="https://www.karaca.com/urun/a"><img alt="Tencere" src="https://cdn/a.jpg"></a>'
  + '<button aria-label="Eski fiyat 2.499 TL, sepette %20 indirim, indirimli fiyat 1.999 TL">x</button>');
const plain = card('222', '<a href="https://www.karaca.com/urun/b"><img alt="Fincan Takımı" src="https://cdn/b.jpg"></a>'
  + '<span class="sr-only">Fiyat</span> 999,99 TL');
const ambiguous = card('333', '<a href="https://www.karaca.com/urun/c"><img alt="Bıçak" src="https://cdn/c.jpg"></a>'
  + '<span>3 x 333,33 TL</span><span>999,99 TL</span>');

const cards = parseListing(labelled + plain + ambiguous);

eq(cards.length, 2, 'the labelled card and the single-price card are read, the ambiguous one is not');
eq(cards[0], {
  id: '111', name: 'Tencere', href: 'https://www.karaca.com/urun/a', image: 'https://cdn/a.jpg',
  price: 1999, old: 2499,
}, 'a labelled card keeps the discounted price and the struck one');
eq(cards[1].id, '222', 'a card with no label is still read');
eq(cards[1].price, 999.99, 'and its one amount is its price');
eq(cards[1].old, null, 'with no old price invented for it');
eq(parseListing(card('444', '<img alt="Tabak"><span>199,90 TL</span>'))[0].old, null,
  'no old price is not an error');
eq(parseListing('').length, 0, 'an empty listing reads as no cards');

// The category comes from the store's own category listings, not from the title. On
// 27 Dec this chain's 4,143 offers were classified by title and a kitchenware chain came
// out as 1,260 "other" plus 433 in food categories: a water glass ("Su Bardağı") landed
// in drinks and a blender set in snacks.
{
  const { readFileSync } = await import('node:fs');
  const cats = JSON.parse(readFileSync(new URL('../../data/karaca-cats.json', import.meta.url), 'utf8'));
  assert.equal(cats.map && typeof cats.map === 'object', true, 'the map is a file the reader can load');
  assert.ok(cats.at, 'the map says when it was read');
  assert.ok(cats.source.includes('karaca.com'), 'and where it came from');
  const values = Object.values(cats.map);
  const allowed = new Set(['kitchenware', 'electronics', 'textile', 'home-living']);
  assert.deepEqual([...new Set(values)].filter((v) => !allowed.has(v)), [], 'every mapped value is a category we publish');
  // The shapes that were wrong: a glass and a cup are kitchenware, never drinks.
  const glass = Object.entries(cats.map).find(([, v]) => v === 'kitchenware');
  assert.ok(glass, 'the tableware category maps to kitchenware');
  const textile = Object.values(cats.map).filter((v) => v === 'textile').length;
  assert.ok(textile > 1000, 'home textiles map to textile, and there are thousands of them');
  const src = readFileSync(new URL('../ingest/chains/karaca.mjs', import.meta.url), 'utf8');
  assert.match(src, /const catOf = \(id, name\) => CATS\[String\(id\)\] \|\| classifyBim\(name, ''\)/, 'an id outside the map falls back to the title classifier');
  assert.ok(!/category: classifyBim\(c\.name/.test(src), 'and the title classifier is no longer the only source');
}

console.log(`karacalisting: ${checks + 6} checks passed`);
