import assert from 'node:assert/strict';
// Run: node scripts/tests/parse.test.mjs
import { trPrice, parseTrDateLabel, decode } from '../../pipeline/parse.mjs';
import { completeness, dropCheck } from '../ingest/lib.mjs';

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else { fail++; console.log(`FAIL ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); }
};

eq('turkish thousands and decimal', trPrice('1.299,50'), 1299.5);
eq('dot decimal (the old bug)', trPrice('1299.50'), 1299.5);
eq('plain integer', trPrice('1299'), 1299);
eq('comma decimal', trPrice('89,90'), 89.9);
eq('thousands only', trPrice('12.500'), 12500);
eq('currency suffix', trPrice('149,00 TL'), 149);
eq('single decimal digit', trPrice('1299.5'), 1299.5);
eq('null', trPrice(null), null);
eq('empty', trPrice(''), null);
eq('cross-month label', parseTrDateLabel('20 Kasım-20 Aralık', '2026-12-17'), { start: '2026-11-20', end: '2026-12-20' });
eq('single day label', parseTrDateLabel('16 Aralık Çarşamba', '2026-12-17'), { start: '2026-12-16', end: '2026-12-16' });


// The completeness gate: the chain's own total is the reference, duplicate cards are
// explained rather than counted as missing, and a shortfall beyond tolerance fails.
const c1 = completeness({ chain: 'sok', advertised: 558, parsed: 557, live: 557, published: 318 });
// The source's total counts cards on its pages, so the comparison happens before dedupe.
// Measured 30 Dec on macrocenter: 465 cards of an advertised 469 is a whole read, while
// the 327 offers those cards dedupe to would fail against 469 on every run.
{
  const cards = completeness({ chain: 'macrocenter', advertised: 469, parsed: 327, live: 327, published: 943, fetched: 465 });
  assert.equal(cards.ok, true, 'a whole read passes on the cards it fetched');
  assert.equal(cards.basis, 'fetched');
  const short = completeness({ chain: 'macrocenter', advertised: 469, parsed: 200, live: 200, published: 943, fetched: 300 });
  assert.equal(short.ok, false, 'a read that fetched a third fewer cards still fails');
  assert.equal(short.got, 300);
  const noCards = completeness({ chain: 'x', advertised: 500, parsed: 300, live: 300, published: 300 });
  assert.equal(noCards.basis, 'published', 'a chain with no card count keeps the old basis');
}
eq('completeness: short of the chain total fails', { ok: c1.ok, short: c1.short }, { ok: false, short: 240 });
const c2 = completeness({ chain: 'sok', advertised: 537, parsed: 537, live: 537, published: 537 });
eq('completeness: exact match passes', { ok: c2.ok, short: c2.short }, { ok: true, short: 0 });
const c3 = completeness({ chain: 'bim', advertised: null, parsed: 314, live: 223, published: 223 });
eq('completeness: no published total is unknown, not complete', { ok: c3.ok, known: c3.known }, { ok: true, known: false });
const c4 = completeness({ chain: 'bim', advertised: 320, parsed: 314, live: 314, published: 314 });
eq('completeness: small shortfall inside tolerance passes', c4.ok, true);


// The publish guard: the exact regression that took the live site from 869 back to
// 650 must be refused, and an unchanged catalogue must pass.
const g1 = dropCheck({ bim: 223, sok: 537, bizimtoptan: 97, happy: 12 }, { bim: 223, sok: 318, bizimtoptan: 97, happy: 12 });
eq('publish guard: refuses a chain losing 219 offers', { ok: g1.ok, store: g1.drops[0] && g1.drops[0].store, lost: g1.drops[0] && g1.drops[0].lost }, { ok: false, store: 'sok', lost: 219 });
const g2 = dropCheck({ bim: 223, sok: 537 }, { bim: 223, sok: 537 });
eq('publish guard: identical counts pass', g2.ok, true);
const g3 = dropCheck({ sok: 537 }, { sok: 535 });
eq('publish guard: a two-offer wobble passes', g3.ok, true);


// Dates across a year boundary, with and without the label carrying its own years.
eq('year boundary without years', parseTrDateLabel('29 Aralık-04 Ocak', '2026-12-30'), { start: '2026-12-29', end: '2027-01-04' });
eq('year boundary with explicit years', parseTrDateLabel('28 Aralık 2026 - 03 Ocak 2027', '2026-12-29'), { start: '2026-12-28', end: '2027-01-03' });
eq('single day with explicit year', parseTrDateLabel('1 Ocak 2027', '2026-12-30'), { start: '2027-01-01', end: '2027-01-01' });

// A title with an entity in it is a title nothing downstream can match, and it
// reads as garbage on the page. One pass is not enough: "&amp;#231;" is a
// double-encoded ç, and a bare & is a brand, not a broken entity.
eq('decode numeric', decode('Havu&#231;'), 'Havuç');
eq('decode double-encoded', decode('Havu&amp;#231;'), 'Havuç');
eq('decode triple-encoded', decode('Havu&amp;amp;#231;'), 'Havuç');
eq('decode hex', decode('&#xE7;ok'), 'çok');
eq('decode several in one title', decode('S&#252;ta&#351; S&#252;t'), 'Sütaş Süt');
eq('decode named', decode('Keks &amp; Kahve'), 'Keks & Kahve');
eq('a bare ampersand is a brand', decode('Head&Shoulders Şampuan'), 'Head&Shoulders Şampuan');
eq('an unknown entity is left alone', decode('A &nosuch; B'), 'A &nosuch; B');


// The formats a Turkish catalogue emits, asserted against the shared parser rather
// than a remembered number: a private copy that drifts is how Happy Center's own
// parser read "1.299" as 129 lira and "1299.50" as 129950.
// Every format a Turkish catalogue emits, with the value it must produce.
for (const [raw, want] of [['1.299', 1299], ['1299.50', 1299.5], ['12,5', 12.5], ['1.299,5', 1299.5],
  ['49,95', 49.95], ['1.299,50', 1299.5], ['85,00', 85], ['0,99', 0.99]]) {
  eq(`trPrice ${raw}`, trPrice(raw), want);
}

// And the guard: no chain module may carry its own money parser or decoder again.
import { readFileSync as _rf, readdirSync as _rd } from 'node:fs';
for (const f of _rd('scripts/ingest/chains')) {
  if (!f.endsWith('.mjs')) continue;
  const src = _rf('scripts/ingest/chains/' + f, 'utf8');
  // A private money parser is a definition of one, whatever the chain names the
  // row it feeds. gratis and migros had each grown their own kurus-to-lira helper,
  // and that duplication is the drift this guards. A chain that reads an already
  // numeric field into a local `price` is not carrying a parser, so the variable
  // name is not the test: the definition is.
  const def = (name) => new RegExp(`(function|const|let|var)\\s+${name}\\b`).test(src);
  eq(`${f} has no private money parser`, def('lira') || def('trPrice') || def('toPrice') || def('parsePrice'), false);
  eq(`${f} has no private decoder`, def('decode'), false);
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
