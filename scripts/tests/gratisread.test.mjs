// Gratis states one shelf price and a card price under it. The reader wrote old_price null
// unconditionally, so a discount on the shelf price would have been invisible, and the
// catalogue could not tell "the store states no discount" from "nobody looked". These are
// the rules that decide which of the two prices becomes the offer, on fixtures.
// Measured 25 Dec on 168 products across seven categories: normalPrice equalled
// discountedPrice on every one, and every product carried a lower card price.
// Run: node scripts/tests/gratisread.test.mjs
import assert from 'node:assert/strict';
import { toOffer } from '../ingest/chains/gratis.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const product = (prices) => ({
  id: '1',
  prices,
  attributes: { displayName: 'Test Ürün 100 ml', brand: 'Test', categories: ['Makyaj'] },
  imageUrls: [{ fileUrl: 'https://example.invalid/i.jpg' }],
  shareLink: 'https://www.gratis.com/p/1',
  stockStatus: 'IN_STOCK',
  isActive: true,
});

// The ordinary case: one price, no discount, a card price under it.
{
  const o = toOffer(product({ normalPrice: 27600, discountedPrice: 27600, discountRate: 0, promotionPrice: 11000 }));
  check('the shelf price is the offer', o.price, 276);
  check('a card price is not an old price', o.old_price, null);
  check('and no discount is claimed', o.discount_pct, null);
  check('the card price is not published as a card price either', o.card_price, undefined);
}

// The store runs a discount on the shelf price: the shopper pays the lower one.
{
  const o = toOffer(product({ normalPrice: 30000, discountedPrice: 24000, discountRate: 20 }));
  check('the shopper pays the discounted price', o.price, 240);
  check('the price before it is the old price', o.old_price, 300);
  check('the rate the store printed is the discount', o.discount_pct, 20);
}

// Same discount, no rate printed: the percentage is derived, not invented.
{
  const o = toOffer(product({ normalPrice: 30000, discountedPrice: 24000, discountRate: 0 }));
  check('a discount with no printed rate still publishes the old price', o.old_price, 300);
  check('and a percentage derived from the two prices', o.discount_pct, 20);
}

// A missing normalPrice must not become NaN or a zero price.
{
  const o = toOffer(product({ discountedPrice: 19950, discountRate: 0 }));
  check('the one price there is becomes the offer', o.price, 199.5);
  check('and there is no old price', o.old_price, null);
}

console.log(`gratisread: ${pass} checks passed`);
