// Write the file a browser read produces: data/<chain>.json.
//
// The reader (an agent driving our own browser) hands this script either the page
// markup it captured or the rows it extracted in the page. Everything this script
// writes is dated: the file carries the read time, and so does every row, because a
// price without the moment it was read is a claim nobody can check.
//
//   node scripts/read/capture.mjs --chain carrefoursa --html /tmp/page.html
//   node scripts/read/capture.mjs --chain carrefoursa --rows /tmp/rows.json --read-at 2026-12-19T07:40:00Z
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { parseCarrefoursa } from './parse-carrefoursa.mjs';
import { parseVatan } from './parse-vatan.mjs';
import { mergeRows } from './mergeRead.mjs';

const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const chain = arg('chain');
const htmlPath = arg('html');
const rowsPath = arg('rows');
// A chain whose listing is two pages needs the second one merged into the file the first
// one wrote, or the chain publishes the half that has no comparison prices.
const mergePath = arg('merge-rows');
const readAt = new Date(arg('read-at', new Date().toISOString())).toISOString();
if (!chain || (!htmlPath && !rowsPath && !mergePath)) {
  console.error('usage: node scripts/read/capture.mjs --chain <carrefoursa> (--html FILE | --rows FILE | --merge-rows FILE) [--read-at ISO]');
  process.exit(2);
}

// Vatan's campaign page prints the price it is reduced from beside the price to pay, and a
// "Web'e Özel" card prints one price only: parse-vatan.mjs reads both cases from the
// markup, so the chain no longer depends on an extraction that takes one number per card.
const PARSERS = { carrefoursa: parseCarrefoursa, vatan: parseVatan };
const SOURCES = {
  carrefoursa: 'https://www.carrefoursa.com/firsatlar/indirimli-urunlerr',
  teknosa: 'https://www.teknosa.com/tekno-firsat',
  vatan: 'https://www.vatanbilgisayar.com/kampanya',
};
// The label the site groups a chain's rows under. A chain that is not named here
// gets an empty label, which is the honest answer for a read nobody has made yet.
const CATALOGS = {
  carrefoursa: 'İndirimli Ürünler',
  teknosa: 'Tekno Fırsat',
  vatan: 'Kampanyalar',
};
// Merge mode: a second page of the same chain's listing, folded into the file the first
// page already wrote. Nothing is re-parsed and no row is invented; the rules live in
// mergeRead.mjs and are tested in scripts/tests/readmerge.test.mjs.
if (mergePath) {
  const target = `data/${chain}.json`;
  let prev;
  try { prev = JSON.parse(readFileSync(target, 'utf8')); } catch (e) {
    console.error(`refusing to merge into ${target}: the file is missing or unreadable, and a merge is not a first read`);
    process.exit(4);
  }
  const rawMerge = JSON.parse(readFileSync(mergePath, 'utf8'));
  const incoming = Array.isArray(rawMerge) ? rawMerge : (rawMerge.items || []);
  const stringPrices = incoming.map((i, n) => ({ n, v: i && i.price })).filter((x) => typeof x.v === 'string');
  if (stringPrices.length) {
    console.error(`refusing to merge into ${target}: ${stringPrices.length} of ${incoming.length} rows carry the price as text, which is ambiguous ("15.999" is 15999 or 15.999). Convert them to numbers in the reader.`);
    for (const x of stringPrices.slice(0, 5)) console.error(`  row ${x.n}: ${JSON.stringify(x.v)}`);
    process.exit(3);
  }
  const m = mergeRows({ rows: incoming, into: prev.items || [], readAt, sourceUrl: arg('source-url', null) });
  const doc = {
    ...prev,
    read_at: readAt,
    count: m.items.length,
    items: m.items,
    merged: { source_url: m.sourceUrl, read_at: readAt, rows_read: incoming.length, added: m.added, matched: m.matched, repriced: m.repriced, with_old_price: m.oldPrices },
  };
  mkdirSync('data', { recursive: true });
  writeFileSync(target, JSON.stringify(doc, null, 1) + '\n');
  console.log(`${chain}: merged ${incoming.length} rows into ${target} - ${m.added} new, ${m.matched} already there (${m.repriced} repriced), ${m.oldPrices} of ${m.items.length} now carry the price they are reduced from`);
  if (m.dropped.length) console.log(`${chain}: ${m.dropped.length} merged row(s) dropped for having no title or no positive price`);
  process.exit(0);
}

let items = [];
let cards = null;
let unpriced = 0;
if (rowsPath) {
  const raw = JSON.parse(readFileSync(rowsPath, 'utf8'));
  items = Array.isArray(raw) ? raw : (raw.items || []);
  // A price arrives as a number or the file is not written. A formatted string is
  // ambiguous by nature: "15.999" is either 15999 or 15.999, and nothing in the row
  // says which. Guessing here is how a chain ends up published at a hundredth or a
  // thousandth of its real price, so the read fails loudly instead: the chain, the
  // row and the text, on the day it happens. Owner's rule, 24 Dec 2026.
  const stringPrices = items
    .map((i, n) => ({ n, v: i && i.price }))
    .filter((x) => typeof x.v === 'string');
  if (stringPrices.length) {
    console.error(`refusing to write data/${chain}.json: ${stringPrices.length} of ${items.length} rows carry the price as text, which is ambiguous ("15.999" is 15999 or 15.999). Convert them to numbers in the reader.`);
    for (const x of stringPrices.slice(0, 5)) console.error(`  row ${x.n}: ${JSON.stringify(x.v)}`);
    process.exit(3);
  }
} else {
  const parser = PARSERS[chain];
  if (!parser) { console.error(`no parser for ${chain}`); process.exit(2); }
  const out = parser(readFileSync(htmlPath, 'utf8'));
  items = out.items;
  cards = out.cards;
  unpriced = out.unpriced || items.filter((i) => !i.price).length;
}
// CarrefourSA prints two prices on most cards: the price with its own store card, and
// the shelf price struck through above it. The card price is not what a shopper pays,
// so a row is published at the shelf price and the card number is kept in card_price
// for the day the site can say "with the store card" beside it. Publishing the card
// number as the price would promise a price the shop will not honour at the till.
if (chain === 'carrefoursa') {
  let cardRows = 0;
  items = items.map((i) => {
    const price = Number(i.price);
    const shelf = Number(i.was);
    if (i.cardPrice && shelf > price) {
      cardRows++;
      return { ...i, price: shelf, was: null, card_price: price };
    }
    // A card with no badge prints one plain price, and when the chain strikes a price
    // through above it that price is a real old price. This used to be nulled on every
    // row, so no comparison price could ever reach the file even when the parser read one.
    return { ...i };
  });
  console.log(`carrefoursa: ${cardRows} rows priced with the store card, published at the shelf price`);
}
const priced = items.filter((i) => Number(i.price) > 0);
// A picture is part of a row, and a read that comes back without one is not proof the
// product has no picture. koctas lost all 48 of its pictures on 27 Dec: the daily read
// wrote fresh rows with no image, and the pictures had been added to the file by a
// separate commit, so every read wiped them. The reader should send image (and
// image_from) with each row; when it does not, the picture the previous file held for the
// same product id is kept, and the log says how many rows were carried.
const PIC_FIELDS = ['image', 'image_from'];
let carriedPics = 0;
try {
  const prev = JSON.parse(readFileSync(`data/${chain}.json`, 'utf8'));
  const had = new Map();
  for (const row of (prev.items || [])) {
    if (!row || row.id == null) continue;
    const pic = {};
    for (const k of PIC_FIELDS) if (row[k]) pic[k] = row[k];
    if (Object.keys(pic).length) had.set(String(row.id), pic);
  }
  if (had.size) {
    for (const row of priced) {
      if (row.id == null || PIC_FIELDS.some((k) => row[k])) continue;
      const pic = had.get(String(row.id));
      if (!pic) continue;
      Object.assign(row, pic);
      carriedPics++;
    }
  }
} catch (e) { /* no previous file, or it is unreadable: nothing to carry */ }
// The page's own product count, when the reader could see one. A read that comes back
// short of it is a partial read, and it says so in the file and in the log instead of
// looking like the whole catalogue. Rule set by the owner on 23 Dec 2026 after an IKEA
// read returned 384 of 1716 and nothing flagged it.
const stated = Number(arg('stated', '0')) || null;
const partial = stated !== null && priced.length < stated;
const doc = {
  chain,
  source_url: SOURCES[chain] || arg('source-url', ''),
  read_at: readAt,
  read_by: 'browser (our own session, the listing scrolled to the end, human pace)',
  catalog: CATALOGS[chain] || '',
  cards,
  unpriced,
  count: priced.length,
  stated_total: stated,
  partial,
  items: priced.map((i) => ({ ...i, read_at: readAt })),
};
mkdirSync('data', { recursive: true });
writeFileSync(`data/${chain}.json`, JSON.stringify(doc, null, 1) + '\n');
console.log(`${chain}: ${priced.length} priced of ${items.length} rows, read ${readAt}`);
if (carriedPics) console.log(`${chain}: ${carriedPics} row(s) kept the picture the previous read had for the same product id - the reader sent none`);
if (partial) console.log(`${chain}: PARTIAL READ - ${priced.length} of the ${stated} products the page states; the missing ${stated - priced.length} were not read`);
