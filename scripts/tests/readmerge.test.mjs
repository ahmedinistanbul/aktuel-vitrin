// The merge that puts a chain's second page into the file the first page wrote.
//
// Written on 29 Dec 2026 after vatan published 951 rows with no comparison price at all:
// /kampanya prints one price per card and /firsat-urunler prints the price each is reduced
// from, and the capture took only the first. The chain's gate caught it and blocked the
// read, which is why this file exists: the merge is now a documented step with rules
// rather than something a reader does by hand.
import { mergeRows, normalizeUrl } from '../read/mergeRead.mjs';

let pass = 0;
let fail = 0;
const eq = (name, got, want) => {
  const same = JSON.stringify(got) === JSON.stringify(want);
  if (same) pass++; else { fail++; console.log(`FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); }
};
const ok = (name, cond) => { if (cond) pass++; else { fail++; console.log(`FAIL ${name}`); } };

const T = '2026-12-29T06:19:00.000Z';
const kampanya = [
  { title: 'iPhone 15 128 Gb Akıllı Telefon Mavi', price: 57999, url: 'https://www.vatanbilgisayar.com/iphone-15-128-gb-akilli-telefon-mavi.html', image: 'https://cdn/x.jpg', read_at: '2026-12-29T04:39:12.000Z' },
  { title: 'JBL GO ESSENTIAL 2', price: 2199, url: 'https://www.vatanbilgisayar.com/jbl-go-essential-2.html', read_at: '2026-12-29T04:39:12.000Z' },
];

// A url matches through a query string, a fragment and a trailing slash: the same product
// is linked three ways on the chain's own pages.
eq('normalizeUrl: query, fragment and trailing slash are not part of the product',
  [normalizeUrl('https://W.vatanbilgisayar.com/a/b.html/?x=1#y'), normalizeUrl('https://w.vatanbilgisayar.com/a/b.html')],
  ['https://w.vatanbilgisayar.com/a/b.html', 'https://w.vatanbilgisayar.com/a/b.html']);

// The firsat page carries the same product cheaper, with the price it is reduced from.
const both = mergeRows({ rows: [{ title: 'JBL GO ESSENTIAL 2 BLUETOOTH HOPARLÖR', price: 1999, was: 2290, url: 'https://www.vatanbilgisayar.com/jbl-go-essential-2.html?utm=1' }], into: kampanya, readAt: T });
eq('merge: a product on both pages keeps the lower price', [both.items.length, both.items.find((o) => /JBL/.test(o.title)).price], [2, 1999]);
eq('merge: and takes the old price that comes with it', both.items.find((o) => /JBL/.test(o.title)).was, 2290);
eq('merge: the match is counted, not added twice', [both.added, both.matched], [0, 1]);
eq('merge: a merged row is dated with the merge, because it was looked at then', both.items.find((o) => /JBL/.test(o.title)).read_at, T);

// A product only the second page lists is new to the file.
const added = mergeRows({ rows: [{ title: 'QU 950P ŞARJLI POMPA', price: 329, was: 339, url: 'https://www.vatanbilgisayar.com/qu-950p.html', image: 'https://cdn/y.jpg' }], into: kampanya, readAt: T });
eq('merge: a product the first page never listed is added', [added.items.length, added.added], [3, 1]);
eq('merge: the new row keeps its picture and its old price', [added.items[2].image, added.items[2].was], ['https://cdn/y.jpg', 339]);

// A "was" below the price is not a discount.
const low = mergeRows({ rows: [{ title: 'JBL GO ESSENTIAL 2', price: 1999, was: 1500, url: 'https://www.vatanbilgisayar.com/jbl-go-essential-2.html' }], into: kampanya, readAt: T });
ok('merge: an old price below the price to pay is not published', low.items.find((o) => /JBL/.test(o.title)).was === undefined);

// A matched product whose second-page price is higher keeps the price already published
// and still gains the old price, because that old price is above it.
const higher = mergeRows({ rows: [{ title: 'JBL GO ESSENTIAL 2', price: 2499, was: 2699, url: 'https://www.vatanbilgisayar.com/jbl-go-essential-2.html' }], into: kampanya, readAt: T });
eq('merge: a higher second-page price does not raise the published price', higher.items.find((o) => /JBL/.test(o.title)).price, 2199);
eq('merge: but its old price is kept when it is above the published price', higher.items.find((o) => /JBL/.test(o.title)).was, 2699);
eq('merge: a price that did not move is not counted as repriced', higher.repriced, 0);

// Junk is dropped, never repaired.
const junk = mergeRows({ rows: [{ title: '', price: 5, url: 'https://w.test/a' }, { title: 'Fiyatsız', price: null, url: 'https://w.test/b' }, { title: 'Linki yok', price: 9 }], into: kampanya, readAt: T });
eq('merge: rows without a title, a price or a link are dropped', [junk.items.length, junk.dropped.length], [2, 3]);

// The count the chain reads back is the number of rows that carry an old price.
const counted = mergeRows({ rows: [{ title: 'A', price: 10, was: 20, url: 'https://w.test/a' }, { title: 'B', price: 10, url: 'https://w.test/b' }], into: [], readAt: T });
eq('merge: only rows with an old price above the price are counted', [counted.items.length, counted.oldPrices], [2, 1]);

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
