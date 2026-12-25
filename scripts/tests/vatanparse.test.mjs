// The Vatan campaign page prints two prices on a campaign card and one on a "Web'e Özel"
// card, and the reader used to publish both as one price. These fixtures are the page's
// own markup, copied from the live DOM in our browser on 25 Dec 2026: the same three
// spans, once with the comparison number and once with that span empty.
// Run: node scripts/tests/vatanparse.test.mjs
import assert from 'node:assert/strict';
import { parseVatan } from '../read/parse-vatan.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const card = (name, href, img, price, dec, current) => `
<div class="product-list product-list--list-page"> <div class="product-list__image-safe"> <a class="product-list__image-safe-link sld" href="${href}" title=""> <div class="slider-img"> <img class="lazyimg" src="${img}" data-src="${img}"> </div> </a> </div> <div class="product-list__badge-bar opportunity_product"> <div class="in-wrapper-condition"> <span class="wrapper-condition__text">FIRSAT ÜRÜNÜ</span> </div> </div> <div class="product-list__content"> <a href="${href}" class="product-list__link"> <div class="product-list__product-code">TS3750i</div> <div class="product-list__product-name">${name}</div> <div class="product-list__cost"> <span class="product-list__price">${price}</span> <span class="product-list__decimals">${dec}</span> <span class="product-list__currency"> TL</span> <span class="product-list__current-price">${current}</span> <!--<span class="product-list__price">799</span>--> </div> </a> </div> </div>`;

const html = card('CANON PIXMA TS3750i ÇOK FONKSİYONLU KABLOSUZ YAZICI',
  '/canon-pixma-ts3750i-fotokopi-tarayici-wi-fi-yazici.html',
  'https://cdn.vatanbilgisayar.com/Upload/PRODUCT/canon/thumb/turkey-vatan-retail-web-page-ts3750_small.jpg',
  '2.999', ',90', ' <span>3.499,00 </span> ')
  + card('Seagate 2,5" 4TB Expansion USB3.0 / USB2.0 Taşınabilir Disk',
    '/seagate-2-5-4tb-expansion-usb3-0-usb2-0-tasinabilir-disk-129536.html',
    'https://cdn.vatanbilgisayar.com/Upload/PRODUCT/seagate/thumb/129548-5_small.jpg',
    '9.999', '', '');

const out = parseVatan(html);
check('both cards are read', out.items.length, 2);
check('a campaign card is published at the price to pay', out.items[0].price, 2999.9);
check('and carries the price it is reduced from', out.items[0].old_price, 3499);
check('the name is the card name', out.items[0].title, 'CANON PIXMA TS3750i ÇOK FONKSİYONLU KABLOSUZ YAZICI');
check('the url is absolute', out.items[0].url, 'https://www.vatanbilgisayar.com/canon-pixma-ts3750i-fotokopi-tarayici-wi-fi-yazici.html');
check('the picture is the card picture', out.items[0].image.includes('canon/thumb/turkey-vatan-retail-web-page-ts3750_small.jpg'), true);
check('a web-only card is published at its one price', out.items[1].price, 9999);
check('and gets no old price invented for it', out.items[1].old_price, null);
check('the decimals are read, not guessed', out.items[0].price, 2999.9);
check('one card of the two carries a comparison', out.withComparison, 1);

// A card whose comparison number is below the price is not a discount.
const odd = parseVatan(card('X Y', '/x.html', 'i.jpg', '1.000', ',00', ' <span>900,00 </span> '));
check('a comparison below the price is not an old price', odd.items[0].old_price, null);

// A card with no price is not a row.
const bare = parseVatan('<div class="product-list"><div class="product-list__product-name">Yok</div></div>');
check('a card with no price is dropped', bare.items.length, 0);

console.log(`vatan parse: ${pass} checks passed`);
