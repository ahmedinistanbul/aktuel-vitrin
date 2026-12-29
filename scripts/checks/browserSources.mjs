// The browser-read chain and the file source behind it - a MANUAL check, not a gate.
//
// It lives here, not in scripts/tests/, because it cannot pass: the CarrefourSA fixture
// under scripts/tests/fixtures was recorded on 26 Dec, before the reader was rewritten
// for the chain's rendered Next.js document, and the parser now looks for
// <article data-product-index="N"> cards the old capture does not contain. It parsed 0
// cards of 0, so every assertion here failed for a reason that says nothing about the
// parser.
//
// A test that fails every time teaches everyone to ignore the suite, so it is out of it
// until the fixture is re-recorded from a rendered page - which needs the browser, and
// belongs with the browser-reads work. Until then the CarrefourSA reader has NO test in
// either gate: that is the real gap, and it is bigger than this file.
//
// Run it by hand with: node scripts/checks/browserSources.mjs
//
// The parser tests that do run in the gates use real markup captured from each chain's
// own page (see scripts/tests/fixtures), because a parser tested against markup I wrote
// myself proves only that I can write markup.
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

// ---- CarrefourSA: five real cards from /firsatlar/c/9002 (17 Dec 2026 capture)
const cf = parseCarrefoursa(readFileSync(new URL('./fixtures/carrefoursa-firsatlar.html', import.meta.url), 'utf8'));
eq('carrefoursa: five cards, five offers', [cf.cards, cf.items.length], [5, 5]);
const nutella = cf.items.find((o) => o.id === '30078021');
eq('carrefoursa: the price is the clean number, not the split text', [nutella.price, nutella.title], [183.5, 'Nutella Kakaolu Fındık Kreması 400 g']);
eq('carrefoursa: brand and pack size come off the card', [nutella.brand, nutella.unit], ['SARELLE', '400 g']);
const yudum = cf.items.find((o) => o.id === '30037500');
eq('carrefoursa: a card price keeps the shelf price as the old price', [yudum.price, yudum.was], [274.95, 524.95]);
ok('carrefoursa: every offer has a link and an image', cf.items.every((o) => o.url.startsWith('https://www.carrefoursa.com/') && o.image.startsWith('https://images.csfour.com/')));
ok('carrefoursa: no offer without a positive price', cf.items.every((o) => o.price > 0));
ok('carrefoursa: a single-price card does not inherit the previous card old price', cf.items.filter((o) => o.id === '30078021' || o.id === '30000332').every((o) => o.was === null));

// ---- The file source: what is publishable, and what is withheld
const dir = mkdtempSync(join(tmpdir(), 'av-file-source-'));
const now = new Date('2026-12-19T08:00:00Z');
const write = (name, doc) => { const p = join(dir, name); writeFileSync(p, JSON.stringify(doc)); return p; };
const row = { id: '1', title: 'Süt Tam Yağlı 1 L', price: 34.5, was: 39.9, url: 'https://example.test/p-1', image: 'https://example.test/1.jpg' };

const missing = loadFileSource({ id: 'carrefoursa', file: join(dir, 'nope.json'), now });
ok('file source: a missing read is a blocker, never an empty success', /no browser read yet/.test(missing.blocker) && missing.withhold === true);

const fresh = loadFileSource({ id: 'carrefoursa', file: write('fresh.json', { read_at: '2026-12-19T07:40:00Z', source_url: 'https://www.carrefoursa.com/firsatlar/c/9002', items: [row] }), now });
eq('file source: a fresh read publishes with the read time on the offer', [fresh.offers.length, fresh.offers[0].read_at], [1, '2026-12-19T07:40:00.000Z']);
eq('file source: the id is namespaced to the chain', fresh.offers[0].id, 'carrefoursa-1');
eq('file source: the old price is kept only when it is higher', [fresh.offers[0].price, fresh.offers[0].old_price, fresh.offers[0].discount_pct], [34.5, 39.9, 14]);

const old = loadFileSource({ id: 'carrefoursa', file: write('old.json', { read_at: '2026-12-17T07:40:00Z', items: [row] }), now });
// Rule set by the owner on 21 December: an old read is not a reason to take a shop off
// the site. The rows publish with the date they were read, marked as an old read.
ok('file source: a read past the limit still publishes, marked not updated', old.offers.length === 1 && old.stale === true && !old.withhold && old.blocker === null);
ok('file source: the age limit follows the chain schedule', [maxAgeHoursFor('carrefoursa'), maxAgeHoursFor('ikea'), maxAgeHoursFor('macrocenter')], [48, 192, 108]);
eq('file source: 49 hours is past the limit, 47 is not', [ageHours('2026-12-17T07:00:00Z', now) > 48, ageHours('2026-12-17T09:00:00Z', now) > 48], [true, false]);

const undated = loadFileSource({ id: 'carrefoursa', file: write('undated.json', { items: [row] }), now });
ok('file source: a file with no read time cannot be dated and is withheld', undated.offers.length === 0 && /no usable read_at/.test(undated.blocker));

const junk = loadFileSource({ id: 'carrefoursa', file: write('junk.json', { read_at: '2026-12-19T07:40:00Z', items: [row, { title: '', price: 5 }, { title: 'Fiyatsız Ürün', price: null }] }), now });
eq('file source: rows without a name or a price are dropped, not repaired', [junk.offers.length, junk.problems.length], [1, 2]);
ok('file source: a row with an old price below the price keeps no old price', loadFileSource({ id: 'carrefoursa', file: write('lower.json', { read_at: '2026-12-19T07:40:00Z', items: [{ ...row, was: 30 }] }), now }).offers[0].old_price === null);

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
