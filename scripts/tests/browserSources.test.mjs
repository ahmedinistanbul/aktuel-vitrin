// The two browser-read chains and the file source behind them.
//
// The parser tests run against real markup captured from each chain's own page (see
// scripts/tests/fixtures), because a parser tested against markup I wrote myself
// proves only that I can write markup.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCarrefoursa } from '../read/parse-carrefoursa.mjs';
import { parseMetro } from '../read/parse-metro.mjs';
import { loadFileSource, ageHours } from '../ingest/fileSource.mjs';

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

// ---- Metro: two real product tiles from /Guncel-Fiyatlar (25 Sep 2026 capture)
const mt = parseMetro(readFileSync(new URL('./fixtures/metro-guncel-fiyatlar.html', import.meta.url), 'utf8'));
eq('metro: two tiles, two rows', [mt.cards, mt.items.length], [2, 2]);
eq('metro: the tile id and the shop link are kept', [mt.items[0].id, mt.items[0].url.startsWith('https://guncelfiyatlar.metro-tr.com/shop/pv/')], ['BTY-X6096730032', true]);
eq('metro: a tile with no price is counted as unpriced, not priced', [mt.unpriced, mt.items.every((o) => o.price === null)], [2, true]);
eq('metro: the pack size is the unit', mt.items[0].unit, '1 KİLOGRAM');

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
ok('file source: a read past 48h publishes nothing and says the age', old.offers.length === 0 && /past the 48h limit/.test(old.blocker) && old.withhold === true);
eq('file source: 49 hours is past the limit, 47 is not', [ageHours('2026-12-17T07:00:00Z', now) > 48, ageHours('2026-12-17T09:00:00Z', now) > 48], [true, false]);

const undated = loadFileSource({ id: 'carrefoursa', file: write('undated.json', { items: [row] }), now });
ok('file source: a file with no read time cannot be dated and is withheld', undated.offers.length === 0 && /no usable read_at/.test(undated.blocker));

const junk = loadFileSource({ id: 'carrefoursa', file: write('junk.json', { read_at: '2026-12-19T07:40:00Z', items: [row, { title: '', price: 5 }, { title: 'Fiyatsız Ürün', price: null }] }), now });
eq('file source: rows without a name or a price are dropped, not repaired', [junk.offers.length, junk.problems.length], [1, 2]);
ok('file source: a row with an old price below the price keeps no old price', loadFileSource({ id: 'carrefoursa', file: write('lower.json', { read_at: '2026-12-19T07:40:00Z', items: [{ ...row, was: 30 }] }), now }).offers[0].old_price === null);

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
