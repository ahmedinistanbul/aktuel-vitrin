// Fill the slot, and only the slot.
//
// The catalogue carries merchant feed copy in `desc` on 8,227 offers. Overwriting it would
// trade a description the merchant wrote for one we generated and call it coverage, so the
// rule is: a language that already has a `desc` is left alone, and gets no `descgen` at all.
import assert from 'node:assert/strict';
import { fillDescriptions, FILL_LANGS } from '../descfill.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const ok = (name, v) => { assert.ok(v, name); pass++; };

const cat = { ar: 'ألبان', en: 'Dairy', tr: 'Süt' };
const full = {
  id: 'a101-1', title: 'Pınar Süt 1 L', brand: 'Pınar', size_text: '1 L', category: 'dairy',
  price: 32.5, old_price: 39.9, discount_pct: 19, valid: { end: '2027-01-05' }, store: 'a101',
};
const opts = { catNamesFor: () => cat, storeNameFor: () => 'A101' };

check('three languages are filled', FILL_LANGS, ['ar', 'en', 'tr']);
{
  const offers = [{ ...full }];
  const c = fillDescriptions(offers, opts);
  check('a plain offer is filled in every language', [c.filled.ar, c.filled.en, c.filled.tr], [1, 1, 1]);
  ok('and the text lands in descgen', offers[0].descgen.tr.length > 20 && offers[0].descgen.ar.length > 10);
  check('each language gets its own text', offers[0].descgen.tr === offers[0].descgen.en, false);
  check('merchant copy is not created', offers[0].desc, undefined);
}
{
  // the real case: an offer whose English description came from the feed
  const offers = [{ ...full, desc: { ar: 'لبن', en: 'Kuşbaşı meat per kilogram', tr: 'Süt' } }];
  const c = fillDescriptions(offers, opts);
  check('a language that already has copy is left alone', [c.left.ar, c.left.en, c.left.tr], [1, 1, 1]);
  check('and gets no generated text', offers[0].descgen, undefined);
  check('the merchant copy is untouched', offers[0].desc.en, 'Kuşbaşı meat per kilogram');
}
{
  // one language has copy, the others do not
  const offers = [{ ...full, desc: { en: 'feed copy' } }];
  const c = fillDescriptions(offers, opts);
  check('the empty languages are still filled', [c.filled.ar, c.filled.en, c.filled.tr], [1, 0, 1]);
  check('and only those', Object.keys(offers[0].descgen).sort(), ['ar', 'tr']);
}
{
  const thin = { id: 'arcelik-9', title: 'Arçelik Buzdolabı', category: 'appliances', price: 18999, store: 'arcelik' };
  const c = fillDescriptions([thin], opts);
  check('a thin listing gets nothing', [c.none.ar, c.none.en, c.none.tr], [1, 1, 1]);
  check('and no field is created for it', thin.descgen, undefined);
}
{
  const offers = [{ ...full }, { ...full, id: 'a101-2', title: 'Sütaş Yoğurt 1 kg' }];
  fillDescriptions(offers, opts);
  const again = fillDescriptions(offers, opts);
  check('a second pass changes nothing', [again.filled.tr, again.none.tr], [0, 0]);
  ok('and two different products do not read the same', offers[0].descgen.tr !== offers[1].descgen.tr);
}

console.log(`${pass} passed, 0 failed`);
