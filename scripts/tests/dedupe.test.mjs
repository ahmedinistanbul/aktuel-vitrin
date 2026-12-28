// The duplicate rule, tested against the rows that made it necessary and against
// the rows it must never touch. The seven BİM products an earlier merge cost are
// the second case here: same name, same price, two pictures, two brands - two
// products.
import { dedupeOffers } from '../ingest/dedupe.mjs';

let pass = 0;
let fail = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else { fail++; console.log(`FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); }
};
const row = (o) => ({ store: 'ikea', title: 'HEMNES/AFJALL divan, 80x200 cm beyaz', price: 26999, image: 'https://image-ikea.mncdn.com/urunler/500_500/PE896336.jpg', brand: '', ...o });

// IKEA: one product under two article numbers, one picture.
let r = dedupeOffers([
  row({ id: 'ikea-1', url: '/urun/hemnes-afjall-beyaz-80x200-cm-divan-99521497', read_at: '2026-12-19T15:16:08Z' }),
  row({ id: 'ikea-2', url: '/urun/hemnes-afjall-beyaz-80x200-cm-divan-09521500', read_at: '2026-12-19T15:16:08Z' }),
]);
check('IKEA pair collapses', [r.offers.length, r.removed.length], [1, 1]);
check('IKEA pair is logged per store', r.byStore, { ikea: 1 });

// Vatan: the same phone pulled from the campaign page and from the product page.
r = dedupeOffers([
  row({ store: 'vatan', title: 'iPhone 15 128 Gb Akıllı Telefon Mavi', price: 57999, image: 'https://cdn.vatanbilgisayar.com/Upload/PRODUCT/apple/thumb/0007-mtp43tu-a_small.jpg', id: 'vatan-iphone-15-128-gb-ak-ll-telefon-mavi', read_at: '2026-12-20T04:43:20Z' }),
  row({ store: 'vatan', title: 'iPhone 15 128 Gb Akıllı Telefon Mavi', price: 57999, image: 'https://cdn.vatanbilgisayar.com/Upload/PRODUCT/apple/thumb/0007-mtp43tu-a_small.jpg', id: 'vatan-iphone-15-128-gb-akilli-telefon-mavi', read_at: '2026-12-20T04:43:20Z' }),
]);
check('Vatan pair collapses', [r.offers.length, r.removed.length], [1, 1]);

// BİM: two cheeses, one name, one price, two pictures, two brands. Both stay.
r = dedupeOffers([
  row({ store: 'bim', title: 'Tam Yağlı Klasik İnek Peyniri', price: 259, brand: 'Altınkılıç', image: 'https://cdn.bim.com.tr/a.jpg', id: 'bim-74429' }),
  row({ store: 'bim', title: 'Tam Yağlı Klasik İnek Peyniri', price: 259, brand: 'Yelken', image: 'https://cdn.bim.com.tr/b.jpg', id: 'bim-74430' }),
]);
check('two brands, two pictures stay', [r.offers.length, r.removed.length], [2, 0]);

// Two brands under one picture are still two products: the brand is the evidence
// the picture is not.
r = dedupeOffers([
  row({ store: 'bim', title: 'Hidrofil Pamuk', price: 25, brand: 'İncisoft', image: 'https://cdn.bim.com.tr/c.jpg', id: 'bim-1' }),
  row({ store: 'bim', title: 'Hidrofil Pamuk', price: 25, brand: 'Luvina', image: 'https://cdn.bim.com.tr/c.jpg', id: 'bim-2' }),
]);
check('two brands, one picture stay', r.removed.length, 0);

// One picture, one name, two prices: a price change or a size variant, not a
// duplicate.
r = dedupeOffers([
  row({ id: 'a', price: 100 }),
  row({ id: 'b', price: 120 }),
]);
check('two prices stay', r.removed.length, 0);

// No picture at all is no evidence.
r = dedupeOffers([
  row({ id: 'a', image: '' }),
  row({ id: 'b', image: '' }),
]);
check('no picture, no merge', r.removed.length, 0);

// The same picture served over http and https is one picture.
r = dedupeOffers([
  row({ id: 'a', image: 'http://image-ikea.mncdn.com/x.jpg' }),
  row({ id: 'b', image: 'https://image-ikea.mncdn.com/x.jpg' }),
]);
check('scheme difference is one picture', r.removed.length, 1);

// The newest read is the one that stays.
r = dedupeOffers([
  row({ id: 'old', read_at: '2026-12-18T00:00:00Z' }),
  row({ id: 'new', read_at: '2026-12-20T00:00:00Z' }),
]);
check('newest read survives', r.offers.map((o) => o.id), ['new']);

// A row with no read time is the oldest, so a dated row beats it.
r = dedupeOffers([
  row({ id: 'undated' }),
  row({ id: 'dated', read_at: '2026-12-20T00:00:00Z' }),
]);
check('dated row survives an undated one', r.offers.map((o) => o.id), ['dated']);

// Running the rule twice removes nothing more.
const twice = dedupeOffers(dedupeOffers([row({ id: 'a' }), row({ id: 'b' })]).offers);
check('idempotent', twice.removed.length, 0);

// Whitespace and case in a title are not a difference.
r = dedupeOffers([
  row({ id: 'a', title: 'HEMNES/AFJALL  divan, 80x200 cm beyaz' }),
  row({ id: 'b', title: 'hemnes/afjall divan, 80x200 cm beyaz ' }),
]);
check('title whitespace and case ignored', r.removed.length, 1);

// One id is one page. Two rows carrying the same id are one product at two prices -
// on 28 Dec 2026 bim-74426 published "Tam Yağlı Beyaz Peynir" at 319 and at 223 - and
// the catalogue cannot hold both: /offer/<id>/ is a single address. The newest read
// stays; when the reads tie the cheaper row stays, and the drop is logged by name.
r = dedupeOffers([
  row({ store: 'bim', id: 'bim-74426', title: 'Tam Yağlı Beyaz Peynir', price: 319, image: 'https://cdn.bim.com.tr/x.jpg', read_at: '2026-12-28T04:00:00Z' }),
  row({ store: 'bim', id: 'bim-74426', title: 'Tam Yağlı Beyaz Peynir', price: 223, image: 'https://cdn.bim.com.tr/x.jpg', read_at: '2026-12-28T04:00:00Z' }),
]);
check('same id, same read time: the cheaper row stays', [r.offers.length, r.offers[0].price], [1, 223]);
r = dedupeOffers([
  row({ store: 'bim', id: 'bim-1', title: 'Ekmek', price: 12, image: 'https://cdn.bim.com.tr/a.jpg', read_at: '2026-12-27T04:00:00Z' }),
  row({ store: 'bim', id: 'bim-1', title: 'Ekmek', price: 10, image: 'https://cdn.bim.com.tr/a.jpg', read_at: '2026-12-28T04:00:00Z' }),
]);
check('same id, newer read wins even at a higher price', [r.offers.length, r.offers[0].price], [1, 10]);

console.log(`${pass} passed, ${fail} failed (duplicate rule)`);
process.exit(fail ? 1 : 0);
