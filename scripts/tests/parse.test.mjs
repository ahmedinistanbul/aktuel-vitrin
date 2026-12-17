// Run: node scripts/tests/parse.test.mjs
import { trPrice, parseTrDateLabel } from '../../pipeline/parse.mjs';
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

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
