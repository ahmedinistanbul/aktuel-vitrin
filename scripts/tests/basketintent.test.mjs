// A meal for a household is a basket, not a product search.
// "عايز أعمل فطار لعيلة ٤" was answered as a search for the phrase and returned 837
// offers, the first an ayran. A meal word alone is still a product search ("جبنة فطار"),
// so the router needs both sides of this: what must become a basket, and what must not.
import { looksLikeBasket, parsePeople } from '../../worker/basket.js';

const FOLD_W = (x) => String(x || '').toLowerCase()
  .replace(/ı/g, 'i').replace(/İ/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
  .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/â/g, 'a')
  .normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '')
  .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627').replace(/\u0629/g, '\u0647').replace(/\u0649/g, '\u064a')
  .replace(/[\u060c\u061b\u061f\u0640]/g, ' ')
  .replace(/[^a-z0-9\u0400-\u04FF\u0600-\u06FF]+/g, ' ').trim();
const W = ['sepet', 'basket', 'سلة', 'سلت', 'корзин', 'bütçe', 'butce', 'budget', 'ميزانية', 'бюджет'];

const cases = [
  ['عايز أعمل فطار لعيلة ٤', true, 4],
  ['فطار لعيلة 4 بـ500 ليرة', true, 4],
  ['فطور لشخصين', true, 2],
  ['breakfast for 4', true, 4],
  ['dinner for two', true, 2],
  ['kahvaltı 4 kişi', true, 4],
  ['سلة فطار لأربعة أفراد', true, 4],
  ['جبنة فطار', false, 1],
  ['فطار', false, 1],
  ['cheapest milk', false, 1],
  ['أرخص زيت زيتون', false, 1],
];
let pass = 0;
const fail = [];
for (const [q, wantBasket, wantPeople] of cases) {
  const basket = looksLikeBasket(q, W, FOLD_W);
  const people = parsePeople(q);
  if (basket === wantBasket && people === wantPeople) pass += 1;
  else fail.push(`${JSON.stringify(q)}: basket ${basket} (want ${wantBasket}), people ${people} (want ${wantPeople})`);
}
// A pack size is not a head count: "milk for 2 lt" must not become a basket for two.
if (parsePeople('milk for 2 lt') !== 1) fail.push('a pack size counted as people');
else pass += 1;
if (fail.length) {
  console.error(`basketintent: ${fail.length} failed`);
  for (const f of fail) console.error('  FAIL ' + f);
  process.exit(1);
}
console.log(`basketintent: ${pass} checks passed`);
