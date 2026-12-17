// Run: node scripts/tests/parse.test.mjs
import { trPrice, parseTrDateLabel } from '../../pipeline/parse.mjs';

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

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
