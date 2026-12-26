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

console.log(`karacalisting: ${checks} checks passed`);
