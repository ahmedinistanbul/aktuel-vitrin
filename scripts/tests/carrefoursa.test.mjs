// CarrefourSA: the reader and the file source behind it, tested against markup that came
// from the chain's own rendered page.
//
// The fixture is scripts/tests/fixtures/carrefoursa-rendered.html - eight real
// <article data-product-index="N"> cards captured from the live rendered listing
// (/firsatlar/indirimli-urunlerr) on 29 Dec 2026, the same day this test was written.
// The old fixture was recorded on 26 Dec, before the reader was rewritten for the
// chain's rendered Next.js document: it parsed 0 cards of 0 and every assertion failed
// for a reason that said nothing about the parser. A test that fails every time teaches
// everyone to ignore the suite, so it was taken out of the gates until it could be
// re-recorded. This is that re-recording.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCarrefoursa } from '../read/parse-carrefoursa.mjs';
import { loadFileSource, ageHours, maxAgeHoursFor } from '../ingest/fileSource.mjs';

let pass = 0;
let fail = 0;
const eq = (name, got, want) => {
  const same = JSON.stringify(got) === JSON.stringify(want);
  if (same) pass++; else { fail++; console.log(`FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); }
};
const ok = (name, cond) => { if (cond) pass++; else { fail++; console.log(`FAIL ${name}`); } };

// ---- The rendered listing: eight cards, eight offers
const cf = parseCarrefoursa(readFileSync(new URL('./fixtures/carrefoursa-rendered.html', import.meta.url), 'utf8'));
eq('carrefoursa: eight cards, eight offers', [cf.cards, cf.items.length], [8, 8]);
ok('carrefoursa: every card carries a product id and a link on the chain own host',
  cf.items.every((o) => /^\d+$/.test(String(o.id)) && o.url.startsWith('https://www.carrefoursa.com/')));
ok('carrefoursa: every card carries a picture from the chain own image host',
  cf.items.every((o) => o.image.startsWith('https://cdn1.csfour.com/')));
ok('carrefoursa: no offer without a positive price', cf.items.every((o) => Number(o.price) > 0));
ok('carrefoursa: the title is the card name, not the badge or the code', cf.items.every((o) => o.title.length > 8 && !/^\d+$/.test(o.title)));

// The price is the clean number, and the pack size comes off the same card.
const sucuk = cf.items.find((o) => o.id === '30280214');
eq('carrefoursa: the price is a number, not the split text', [sucuk.price, sucuk.title], [199.95, 'Carrefour Isıl İşlem Görmüş Sucuk 200 g']);
eq('carrefoursa: the pack size comes off the card', sucuk.unit, '200 g');

// A card with no pack size in its name has none - the reader does not invent one.
eq('carrefoursa: a card with no size in its name has no unit', [cf.items.find((o) => o.id === '30429917').unit, cf.items.find((o) => o.id === '30416635').unit], ['', '']);
eq('carrefoursa: a weight and a volume both parse', [cf.items.find((o) => o.id === '30505857').unit, cf.items.find((o) => o.id === '30469064').unit], ['1 kg', '750 ml']);

// None of these eight cards prints a struck-through price, so no offer may claim one.
// This is the rule that matters most: a made-up old price is a false discount.
ok('carrefoursa: a card with no struck price does not invent an old price', cf.items.every((o) => o.was === null || o.was === undefined));

// ---- The file source: what is publishable, and what is withheld
const dir = mkdtempSync(join(tmpdir(), 'av-cf-source-'));
const now = new Date('2026-12-19T08:00:00Z');
const write = (name, doc) => { const p = join(dir, name); writeFileSync(p, JSON.stringify(doc)); return p; };
const row = { id: '1', title: 'Süt Tam Yağlı 1 L', price: 34.5, was: 39.9, url: 'https://example.test/p-1', image: 'https://example.test/1.jpg' };

const missing = loadFileSource({ id: 'carrefoursa', file: join(dir, 'nope.json'), now });
ok('file source: a missing read is a blocker, never an empty success', /no browser read yet/.test(missing.blocker) && missing.withhold === true);

const fresh = loadFileSource({ id: 'carrefoursa', file: write('fresh.json', { read_at: '2026-12-19T07:40:00Z', source_url: 'https://www.carrefoursa.com/firsatlar/indirimli-urunlerr', items: [row] }), now });
eq('file source: a fresh read publishes with the read time on the offer', [fresh.offers.length, fresh.offers[0].read_at], [1, '2026-12-19T07:40:00.000Z']);
eq('file source: the id is namespaced to the chain', fresh.offers[0].id, 'carrefoursa-1');
eq('file source: the old price is kept only when it is higher', [fresh.offers[0].price, fresh.offers[0].old_price, fresh.offers[0].discount_pct], [34.5, 39.9, 14]);

const old = loadFileSource({ id: 'carrefoursa', file: write('old.json', { read_at: '2026-12-09T08:00:00Z', items: [row] }), now });
// Rule set by the owner on 21 December: an old read is not a reason to take a shop off
// the site. The rows publish with the date they were read, marked as an old read.
ok('file source: a read past the limit still publishes, marked not updated', old.offers.length === 1 && old.stale === true && !old.withhold && old.blocker === null);
// The limit follows the chain's own schedule in data/chains.json, not a fixed number:
// CarrefourSA and IKEA publish once a week (one day in `days`), Macrocenter twice.
// (This assertion used to be written with ok(), so it never compared anything.)
eq('file source: the age limit follows the chain schedule', [maxAgeHoursFor('carrefoursa'), maxAgeHoursFor('ikea'), maxAgeHoursFor('macrocenter')], [192, 192, 108]);
eq('file source: past the limit is past it, inside the limit is not', [ageHours('2026-12-11T07:00:00Z', now) > 192, ageHours('2026-12-11T09:00:00Z', now) > 192], [true, false]);

const undated = loadFileSource({ id: 'carrefoursa', file: write('undated.json', { items: [row] }), now });
ok('file source: a file with no read time cannot be dated and is withheld', undated.offers.length === 0 && /no usable read_at/.test(undated.blocker));

const junk = loadFileSource({ id: 'carrefoursa', file: write('junk.json', { read_at: '2026-12-19T07:40:00Z', items: [row, { title: '', price: 5 }, { title: 'Fiyatsız Ürün', price: null }] }), now });
eq('file source: rows without a name or a price are dropped, not repaired', [junk.offers.length, junk.problems.length], [1, 2]);
ok('file source: a row with an old price below the price keeps no old price', loadFileSource({ id: 'carrefoursa', file: write('lower.json', { read_at: '2026-12-19T07:40:00Z', items: [{ ...row, was: 30 }] }), now }).offers[0].old_price === null);

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
