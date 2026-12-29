// A pass may write only its own directory. dist/<lang>/ is private to a pass; these five
// files are not, and the five language passes are meant to run at the same time one day.
// The pipeline already marks the first pass with CLEAN (pass('ar') then CLEAN:'0' for en,
// tr, ru and the sitemap), so that is what decides who writes them - one writer per run,
// and a single-pass build, which is always clean, still writes them all.
// Run: node scripts/tests/sharedwrites.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const src = readFileSync('build.mjs', 'utf8');

check('the owning pass is the one that cleans dist', /const OWNS_SHARED = CLEAN;/.test(src), true);

const shared = [
  'data/dedupe-last.json',
  'data/published.json',
  'data/compare-redirects.json',
  'data/compare-keys.json',
  'data/picture-report.json',
];
for (const f of shared) {
  const line = src.split('\n').find((l) => l.includes(`writeFileSync('${f}'`));
  check(`${f} is written only by the owning pass`, line ? /if \(OWNS_SHARED\)/.test(line) : false, true);
}

// The decision has to exist before the first file that depends on it, or the write runs
// against a const in its temporal dead zone and the pass dies.
const decl = src.indexOf('const OWNS_SHARED = CLEAN;');
const firstWrite = Math.min(...shared.map((f) => src.indexOf(`writeFileSync('${f}'`)));
check('and the decision is made before the first write that uses it', decl > 0 && decl < firstWrite, true);

// dist/<lang>/ must not be gated: that is the pass's own work.
check('the pages are not gated on it', /if \(OWNS_SHARED\).*dist\//.test(src), false);

console.log(`${pass} passed, 0 failed`);
