// The gate reads the built pages, not the functions that were meant to draw them.
//
// Both checks here come from 29 Dec: the stale price bar was correct in storebar.mjs and
// absent from every store page because the call sat in the layout no store page uses, and
// a size the title already stated was printed again in the meta description. A unit test
// passed through both. These read a page the way a visitor does.
// Run: node scripts/tests/renderchecks.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanStaleBars, scanUnitDuplicates } from '../render-gate.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const dir = mkdtempSync(join(tmpdir(), 'render-checks-'));
const put = (rel, body) => {
  const p = join(dir, rel);
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, body);
};
const page = (extra = '') => `<html lang="en"><body><main><h1>T</h1>${extra}</main></body></html>`;

// ---- the price bar ------------------------------------------------------------------
const dataPath = join(dir, 'offers.json');
const chainsPath = join(dir, 'chains.json');
writeFileSync(dataPath, JSON.stringify({
  generated_at: '2026-12-29T08:43:53.812Z', // a Tuesday in Istanbul
  offers: [
    { id: 'a1', store: 'arcelik', read_at: '2026-12-28T11:51:31Z' }, // daily chain, yesterday
    { id: 'b1', store: 'bim', read_at: '2026-12-23T10:00:00Z' }, // Wed+Fri+Sun chain, not due today
  ],
}));
writeFileSync(chainsPath, JSON.stringify({
  arcelik: { days: [0, 1, 2, 3, 4, 5, 6] },
  bim: { days: [0, 3, 5] },
}));

put('store/arcelik/index.html', page());
check('a daily chain with yesterday prices and no bar is a finding',
  scanStaleBars(dir, { offersPath: dataPath, chainsPath }).findings.map((f) => [f.rule, f.path]),
  [['stalebar', 'store/arcelik/index.html']]);

put('store/arcelik/index.html', page('<p class="stalebar" role="status">x</p>'));
check('the same page with the bar is clean', scanStaleBars(dir, { offersPath: dataPath, chainsPath }).findings, []);

// A due day is not the only reason to speak: prices past the chain's own limit are late
// whatever the calendar says (30 Dec 2026, macrocenter serving 19 Dec prices on a
// Wednesday with its next read on Thursday).
put('store/bim/index.html', page());
check('prices past the chain limit and no bar is a finding even on a day it was not due',
  scanStaleBars(dir, { offersPath: dataPath, chainsPath }).findings.map((f) => [f.rule, f.path]),
  [['stalebar', 'store/bim/index.html']]);

// The other direction still has to hold: a bar on a chain whose prices are inside its
// limit on a day it was not due is a bar that should not be there.
const freshPath = join(dir, 'offers-fresh.json');
writeFileSync(freshPath, JSON.stringify({
  generated_at: '2026-12-29T08:43:53.812Z',
  offers: [{ id: 'b1', store: 'bim', read_at: '2026-12-27T10:00:00Z' }],
}));
put('store/bim/index.html', page('<p class="stalebar" role="status">x</p>'));
check('a bar on a chain inside its limit that was not due is a finding',
  scanStaleBars(dir, { offersPath: freshPath, chainsPath }).findings.map((f) => [f.rule, f.path]),
  [['stalebar', 'store/bim/index.html']]);

put('store/bim/index.html', page());
check('and a quiet chain inside its limit is clean', scanStaleBars(dir, { offersPath: freshPath, chainsPath }).findings, []);

// metro on 29 Dec: paused, page still built, prices from 22 Dec, no bar - and right to
// have none, because a chain the build leaves out is not making a read to be late for.
writeFileSync(chainsPath, JSON.stringify({
  arcelik: { days: [0, 1, 2, 3, 4, 5, 6] },
  metro: { days: [0, 1, 2, 3, 4, 5, 6], paused: true },
}));
writeFileSync(dataPath, JSON.stringify({
  generated_at: '2026-12-29T08:43:53.812Z',
  offers: [{ id: 'm1', store: 'metro', read_at: '2026-12-22T10:00:00Z' }],
}));
put('store/metro/index.html', page());
put('store/arcelik/index.html', page()); // the earlier case left a bar on this file
check('a paused chain is not asked for a bar', scanStaleBars(dir, { offersPath: dataPath, chainsPath }).findings, []);

// ---- a size printed twice -----------------------------------------------------------
writeFileSync(dataPath, JSON.stringify({
  generated_at: '2026-12-29T08:43:53.812Z',
  offers: [
    { id: 'x1', store: 'arcelik', title: 'Nivea Men Tıraş Jeli Hassas 200 ml', unit: '200 ml' },
    { id: 'x2', store: 'arcelik', title: 'Bella Maison Kavanoz Naturel (600 Ml)', unit: '600 ml' },
  ],
}));
const dupPage = (desc) => `<html lang="en"><head><meta name="description" content="${desc}"></head><body><main><h1>t</h1></main></body></html>`;
put('offer/x1/index.html', dupPage('من العناية: Nivea Men Tıraş Jeli Hassas 200 ml (200 ml) بسعر 99 ₺.'));
check('a parenthetical repeating the title size is a finding',
  scanUnitDuplicates(dir, { offersPath: dataPath }).findings.map((f) => [f.rule, f.path]),
  [['size-duplicate', 'offer/x1/index.html']]);

put('offer/x1/index.html', dupPage('من العناية: Nivea Men Tıraş Jeli Hassas 200 ml (1 adet) بسعر 99 ₺.'));
check('an unrelated parenthetical is not', scanUnitDuplicates(dir, { offersPath: dataPath }).findings, []);

put('offer/x2/index.html', dupPage('Kavanoz 600 Ml (600 Ml).'));
check('a size the retailer put in the name itself is not the page stating it',
  scanUnitDuplicates(dir, { offersPath: dataPath }).findings, []);

console.log(`${pass} passed, 0 failed`);
