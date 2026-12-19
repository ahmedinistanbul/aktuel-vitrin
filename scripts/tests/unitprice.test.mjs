// Unit price and the same-product match. Run: node scripts/tests/unitprice.test.mjs
import { perUnitOf, crossKey, sameProductElsewhere } from '../unitprice.mjs';

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) { pass++; return; }
  fail++;
  console.log(`FAIL ${name}\n  got  ${a}\n  want ${b}`);
};
const near = (name, got, want, tol) => {
  if (got !== null && Math.abs(got - want) <= tol) { pass++; return; }
  fail++;
  console.log(`FAIL ${name}\n  got  ${got}\n  want ${want}`);
};

const offer = (over) => ({ id: 'x', store: 'sok', title: '', brand: '', price: 0, size: { grams: null, litres: null, pieces: null }, ...over });

// ---- per kilo / per litre ----
near('100 g jar is priced per kilo', perUnitOf(offer({ price: 122.1, size: { grams: 100 } })).value, 1221, 0.001);
eq('100 g jar says kg', perUnitOf(offer({ price: 122.1, size: { grams: 100 } })).unit, 'kg');
near('1 kg pack is its own price', perUnitOf(offer({ price: 149, size: { grams: 1000 } })).value, 149, 0.001);
near('1 L carton is priced per litre', perUnitOf(offer({ price: 74.3, size: { litres: 1 } })).value, 74.3, 0.001);
eq('1 L carton says L', perUnitOf(offer({ price: 74.3, size: { litres: 1 } })).unit, 'L');
near('250 g pack', perUnitOf(offer({ price: 42, size: { grams: 250 } })).value, 168, 0.001);
eq('pieces only: no unit price', perUnitOf(offer({ price: 199, size: { pieces: 20 } })), null);
eq('no size at all: no unit price', perUnitOf(offer({ price: 199, size: {} })), null);
eq('missing size object: no unit price', perUnitOf(offer({ price: 199, size: undefined })), null);
eq('no price: no unit price', perUnitOf(offer({ price: 0, size: { grams: 500 } })), null);
eq('grams win over litres when both are set', perUnitOf(offer({ price: 100, size: { grams: 500, litres: 1 } })).unit, 'kg');

// ---- the same product at another chain ----
const sosisSok = offer({ id: 'sok-1', store: 'sok', brand: 'Banvit', title: 'Banvit Piliç Kokteyl Sosis 1 kg', price: 149, size: { grams: 1000 } });
const sosisMigros = offer({ id: 'migros-1', store: 'migros', brand: 'Banvit', title: 'Banvit Piliç Kokteyl Sosis 1000 G', price: 169.9, size: { grams: 1000 } });
eq('1 kg and 1000 G are the same pack', crossKey(sosisSok), crossKey(sosisMigros));
eq('a different pack is not the same product', crossKey(sosisSok) === crossKey(offer({ brand: 'Banvit', title: 'Banvit Piliç Kokteyl Sosis 500 g', size: { grams: 500 } })), false);
eq('a different variant is not the same product', crossKey(offer({ brand: 'Sütaş', title: 'Sütaş Süt %2.5 Yağlı 1 lt', size: { litres: 1 } })) === crossKey(offer({ brand: 'Sütaş', title: 'Sütaş Süt %3.5 Yağlı 1 lt', size: { litres: 1 } })), false);
eq('no size: no key', crossKey(offer({ title: 'Asperox Mavi Güç' })), '');
eq('a title of one short word: no key', crossKey(offer({ title: 'Süt 1 L', size: { litres: 1 } })), '');

const others = sameProductElsewhere([sosisSok, sosisMigros], sosisSok);
eq('one other chain', others.map((x) => x.id), ['migros-1']);
eq('the offer itself is not in its own list', others.some((x) => x.id === 'sok-1'), false);
eq('no size: nothing to compare', sameProductElsewhere([sosisSok, offer({ id: 'bim-1', store: 'bim', brand: 'Banvit', title: 'Banvit Piliç Kokteyl Sosis', price: 120 })], offer({ id: 'bim-1', store: 'bim', brand: 'Banvit', title: 'Banvit Piliç Kokteyl Sosis', price: 120 })), []);

// A shop that lists the same pack twice still gets one row.
const twice = sameProductElsewhere([sosisSok, sosisMigros, { ...sosisMigros, id: 'migros-2' }], sosisSok);
eq('one row per chain', twice.map((x) => x.id), ['migros-1']);

// Cheapest first.
const three = sameProductElsewhere([
  offer({ id: 'a101-1', store: 'a101', brand: 'Arbella', title: 'Arbella Çarliston Makarna 500 G', price: 23.5, size: { grams: 500 } }),
  offer({ id: 'mopas-1', store: 'mopas', brand: 'Arbella', title: 'Arbella Çarliston Makarna 500 gr', price: 19.95, size: { grams: 500 } }),
  offer({ id: 'bim-1', store: 'bim', brand: 'Arbella', title: 'Arbella Çarliston Makarna 500 g', price: 21, size: { grams: 500 } }),
], offer({ id: 'bim-1', store: 'bim', brand: 'Arbella', title: 'Arbella Çarliston Makarna 500 g', price: 21, size: { grams: 500 } }));
eq('cheapest first', three.map((x) => x.store), ['mopas', 'a101']);

console.log(`unitprice: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
