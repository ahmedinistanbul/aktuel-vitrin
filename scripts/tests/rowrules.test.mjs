// The row rules are shared by the parser and the build, so they get their own test:
// a swap fixed in one place and not the other is exactly the drift this module
// exists to prevent.
import { fixBrandUnit } from '../ingest/rowrules.mjs';

let pass = 0;
let fail = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else { fail++; console.log(`FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); }
};

// BİM's sandwich row came through with the two fields swapped.
let o = fixBrandUnit({ brand: '130 g', unit: 'Tommis' });
check('swap keeps both values', [o.brand, o.unit], ['Tommis', '130 g']);

// A size in the brand slot with no unit at all moves across.
o = fixBrandUnit({ brand: '150 g', unit: '' });
check('size moves to the unit', [o.brand, o.unit], ['', '150 g']);

// A real brand is left alone.
o = fixBrandUnit({ brand: 'Sütaş', unit: '1 kg' });
check('real brand untouched', [o.brand, o.unit], ['Sütaş', '1 kg']);

// A brand that merely contains a number is not a size.
o = fixBrandUnit({ brand: '7UP', unit: '330 ml' });
check('7UP is a brand', [o.brand, o.unit], ['7UP', '330 ml']);

// No brand, nothing to do.
o = fixBrandUnit({ brand: '', unit: '500 g' });
check('no brand', [o.brand, o.unit], ['', '500 g']);

console.log(`${pass} passed, ${fail} failed (row rules)`);
process.exit(fail ? 1 : 0);
