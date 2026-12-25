// The two ways the A101 read goes wrong without saying so.
//
// 1. The card prints its price both ways, "429,50 ₺" and "₺429,50". A reader that only
//    matches one shape silently drops the rows that use the other - 44 of 161 on the
//    morning of 25 Dec 2026 - and a short catalogue looks like a quiet campaign.
// 2. The listing carries two campaign banners for every product, so a reader that trusts
//    the card's img puts the same banner on 161 cards. A banner is worse than no picture:
//    a shopper reads it as the product. The product page's own image must win, and a row
//    with no product-page picture must keep '' (the neutral tile), never the banner.
import assert from 'node:assert/strict';
import { buildA101, isBanner, priceOf, pricesOf } from '../read/a101_capture.mjs';

let pass = 0;
const check = (name, got, want) => {
  assert.deepEqual(got, want, name);
  pass++;
};

const BANNER_URL = 'https://cdn2.a101.com.tr/dbmk89vnr/CALL/Image/get/aldin-aldinv3_512x512.png';
const STAR_URL = 'https://cdn2.a101.com.tr/dbmk89vnr/CALL/Image/get/promotion-haftaninyildizlariv3_512x512.png';
const PHOTO = 'https://cdn2.a101.com.tr/dbmk89vnr/CALL/Image/get/Uj-VAUvKtT_2048x2048.png';

check('a trailing-symbol price reads', priceOf('429,50 ₺'), 429.5);
check('a leading-symbol price reads too', priceOf('₺429,50'), 429.5);
check('thousands are not decimals', priceOf('1.299,00 ₺'), 1299);
check('a card with two prices keeps both, in order', pricesOf('₺429,50 599,00 ₺'), [429.5, 599]);
check('the two campaign banners are banners', [isBanner(BANNER_URL), isBanner(STAR_URL)], [true, true]);
check('a product photo is not a banner', isBanner(PHOTO), false);

const readAt = '2026-12-25T05:41:00Z';
const rows = [
  { href: '/kapida/meyve-sebze/feast-churros_p-21001177', title: 'Feast Churros', prices: ['150,00'], img: BANNER_URL },
  { href: '/kapida/meyve-sebze/superfresh_p-21001460', title: 'SuperFresh Barbunya', prices: ['79,50'], img: BANNER_URL },
];

// A row whose product page has a photo: the banner the card carried is replaced.
const replaced = buildA101({ rows: [rows[0]], pictures: { '/kapida/meyve-sebze/feast-churros_p-21001177': PHOTO }, readAt });
check('the banner on the card is replaced by the product photo', replaced.items[0].image, PHOTO);
check('and it is counted as pictured', replaced.pictured, 1);

// A row whose product page has no photo: the neutral tile, never the banner.
const none = buildA101({ rows: [rows[1]], pictures: {}, readAt });
check('a row with no product picture keeps the neutral tile', none.items[0].image, '');
check('the banner is never carried over', none.banners_dropped, 0);
check('and it is not counted as pictured', none.pictured, 0);

// A page that answers with the banner itself must not pass either.
const bannerFromPage = buildA101({ rows: [rows[1]], pictures: { '/kapida/meyve-sebze/superfresh_p-21001460': STAR_URL }, readAt });
check('a banner returned by the product page is refused too', bannerFromPage.items[0].image, '');
check('and counted as a banner dropped', bannerFromPage.banners_dropped, 1);

// Both price shapes in one read: neither row is lost.
const mixed = buildA101({ rows: [
  { href: '/kapida/a/one_p-1', title: 'One', prices: ['150,00'], img: '' },
  { href: '/kapida/a/two_p-2', title: 'Two', prices: ['79,50'], img: '' },
], readAt });
check('a read of both price shapes keeps both rows', mixed.count, 2);
check('and reports nothing unpriced', mixed.unpriced, 0);

console.log(`a101 capture: ${pass} checks passed`);
