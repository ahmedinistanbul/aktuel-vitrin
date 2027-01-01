// A character no shipped font carries stops the build, and it must stop it before the
// pages are written - but not for text the build was going to clean anyway.
//
// On 2 Jan ci failed "Build one language" on bfcecbd with "2 character(s) in neither
// shipped font: U+200B, U+2264". The pipeline's own build that night had passed, because
// the strip runs at ingest and the file is written after it; ci builds from the committed
// file alone, which still carried U+200B in two Teknosa titles and U+2264 in five Vestel
// units. The gate now measures the catalogue as the build will publish it, and the build
// prints the same cleaned rows, both through scripts/ingest/printable.mjs.
import { readFileSync } from 'node:fs';
import { stripUnprintable, stripVerdict } from '../ingest/printable.mjs';

let pass = 0;
let fail = 0;
const check = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { pass++; return; }
  fail++;
  console.error(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};

const rows = [
  { id: 'teknosa-1', title: 'Dyson V15 Detect Absolute\u200b Kablosuz Süpürge', brand: '', unit: '', raw_category: 'elektronik' },
  { id: 'vestel-1', title: 'Arçelik Bulaşık Makinesi', brand: '', unit: '\u2264 45', raw_category: 'beyaz-esya' },
];
const report = stripUnprintable(rows);

check('the zero-width space leaves the title', rows[0].title.includes('\u200b'), false);
check('and the title keeps its words', rows[0].title, 'Dyson V15 Detect Absolute Kablosuz Süpürge');
check('the ≤ leaves the unit', rows[1].unit, '45');
check('two rows are reported', report.rows, 2);
check('and two characters', report.chars, 2);
check('the verdict names what it took', /stripped 2 character\(s\) from 2 row\(s\)/.test(stripVerdict(report)), true);

// A source answering in a broken encoding is not a stray glyph: past the limits the run
// has to fail rather than publish a catalogue with holes in its names.
const flood = Array.from({ length: 40 }, (_, i) => ({ title: `Ürün ${i}\u200b`, brand: '', unit: '', raw_category: 'x' }));
let threw = false;
try { stripVerdict(stripUnprintable(flood)); } catch { threw = true; }
check('a flood of unprintable characters fails the run', threw, true);

// Both readers of the catalogue clean it: the gate that measures and the build that
// prints. A gate that reads the uncleaned file fails a build that would have printed
// nothing of the kind; a build that prints uncleaned text publishes an empty box.
const gate = readFileSync(new URL('../check-font-coverage.mjs', import.meta.url), 'utf8');
const build = readFileSync(new URL('../../build.mjs', import.meta.url), 'utf8');
check('the font gate strips before it measures', /stripUnprintable\(rows\)/.test(gate), true);
check('the build strips what it prints', /stripUnprintable\(data\.offers/.test(build), true);

if (fail) { console.error(`font gate: ${fail} failed, ${pass} passed`); process.exit(1); }
console.log(`font gate: ${pass} checks passed`);
