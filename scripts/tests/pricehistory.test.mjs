// A price delta must be about the same product, and must never be invented.
import { normalizeTitle, productKey, buildPriceHistory, deltaFor } from '../pricehistory.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, got) => { if (cond) { pass++; return; } fail++; console.error('FAIL ' + name + '  got: ' + JSON.stringify(got)); };

ok('pack spacing does not split a product', normalizeTitle('Bizim Margarin Paket 250 g') === normalizeTitle('Bizim Margarin Paket 250g'),
  [normalizeTitle('Bizim Margarin Paket 250 g'), normalizeTitle('Bizim Margarin Paket 250g')]);
ok('two products stay apart', productKey({ store: 'bim', title: 'Süt 1 L', unit: '1 L' }) !== productKey({ store: 'bim', title: 'Süt 1 L', unit: '2 L' }), 'same key');
ok('different chains stay apart', productKey({ store: 'bim', title: 'Süt 1 L' }) !== productKey({ store: 'sok', title: 'Süt 1 L' }), 'same key');

const files = [
  { week: '2026-W49', rows: [
    { store: 'bim', title: 'Bizim Margarin Paket 250 g', unit: '250 g', price: 65, day: '2026-12-01' },
    { store: 'bim', title: 'Şafak Toz Şeker 1 kg', unit: '1 kg', price: 50, day: '2026-12-01' },
  ] },
  { week: '2026-W50', rows: [
    { store: 'bim', title: 'Bizim Margarin Paket 250g', unit: '250 g', price: 42, day: '2026-12-08' },
    { store: 'bim', title: 'Şafak Toz Şeker 1 kg', unit: '1 kg', price: 50, day: '2026-12-08' },
    { store: 'bim', title: 'Yeni Ürün 500 g', unit: '500 g', price: 20, day: '2026-12-08' },
  ] },
];
const tl = buildPriceHistory(files);

const margarin = deltaFor({ store: 'bim', title: 'Bizim Margarin Paket 250 g', unit: '250 g', price: 35, __day: '2026-12-15' }, tl);
ok('a cheaper repeat reports a negative delta', margarin && margarin.delta === -7, margarin && margarin.delta);
ok('the percent is against the previous price', margarin && margarin.pct === -16.7, margarin && margarin.pct);
ok('the previous observation is the most recent one before today', margarin && margarin.prev.day === '2026-12-08', margarin && margarin.prev);
ok('a price below every observation is flagged lowest', margarin && margarin.lowest === true, margarin && margarin.lowest);

const seker = deltaFor({ store: 'bim', title: 'Şafak Toz Şeker 1 kg', unit: '1 kg', price: 50, __day: '2026-12-15' }, tl);
ok('an unchanged price is a zero delta, not null', seker && seker.delta === 0, seker && seker.delta);

// Seen once before today: the comparison is still real (the price we last saw), so a
// zero delta is the answer, not silence. Silence is only for a product we have never
// recorded before today.
const once = deltaFor({ store: 'bim', title: 'Yeni Ürün 500 g', unit: '500 g', price: 20, __day: '2026-12-15' }, tl);
ok('one earlier observation still gives a delta against it', once && once.delta === 0 && once.prev.day === '2026-12-08', once);

// One recorded price is not a history: nothing can be "the lowest we have seen".
const single = deltaFor({ store: 'bim', title: 'Yeni Ürün 500 g', unit: '500 g', price: 15, __day: '2026-12-15' }, tl);
ok('a single earlier observation never claims a lowest price', single && single.lowest === false, single && single.lowest);

const onlyToday = deltaFor({ store: 'bim', title: 'Yeni Ürün 500 g', unit: '500 g', price: 20, __day: '2026-12-08' }, tl);
ok('a product whose only observation is today has no delta', onlyToday && onlyToday.delta === null, onlyToday && onlyToday.delta);

const unknown = deltaFor({ store: 'sok', title: 'Hiç görülmemiş', unit: '1 L', price: 10, __day: '2026-12-15' }, tl);
ok('an unseen product has no history at all', unknown === null, unknown);

const notLow = deltaFor({ store: 'bim', title: 'Bizim Margarin Paket 250 g', unit: '250 g', price: 60, __day: '2026-12-15' }, tl);
ok('a higher price is not flagged lowest', notLow && notLow.lowest === false, notLow && notLow.lowest);

const sameDay = deltaFor({ store: 'bim', title: 'Şafak Toz Şeker 1 kg', unit: '1 kg', price: 50, __day: '2026-12-08' }, tl);
ok('a same-day row is never used as the previous price', sameDay && sameDay.delta !== null && sameDay.prev.day === '2026-12-01', sameDay && sameDay.prev);

const tupleFile = [{ week: '2026-W40', rows: [['bim-1', 'bim', 10, '2026-10-01']] }];
ok('compact legacy rows are skipped, not guessed', buildPriceHistory(tupleFile).size === 0, buildPriceHistory(tupleFile).size);

console.log(`pricehistory: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
