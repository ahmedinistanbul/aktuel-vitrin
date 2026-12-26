// The filter works and its two counts lied. Measured 26 Dec in a browser on
// /store/cagri/: the "with a discount" chip left 1,803 offers ("عرض 40 من 1.803"
// under the grid) while the section header still read 5.855 and the filter sheet's
// button still read "اعرض 5855 عرضاً" - the whole catalogue, not what the filter
// had left. A visitor reads those two numbers as the answer to their filter.
//
// Two causes, both in what the build hands the client: the header count span had no
// id, so app.js's `document.getElementById('topcount')` found nothing and the number
// stayed as the server wrote it; and the client's ui payload had no `showAll`, so
// `if (apply && T.showAll)` was false and the sheet's button was never rewritten.
// These checks pin the wiring on both sides, and pin the old header markup as gone.
// Run: node scripts/tests/filtercounts.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const build = readFileSync('build.mjs', 'utf8');
const app = readFileSync('site/app.js', 'utf8');

check('the header count carries the id the client writes to',
  build.includes('<span class="shead__count num" id="topcount">'), true);
check('and the bare header count it replaced is gone',
  build.includes('<span class="shead__count num">'), false);
check('the client payload carries the show-all template',
  build.includes('loadMore: t.loadMore, showAll: t.showAll,'), true);

check('the client reads the header count by that id',
  app.includes("document.getElementById('topcount')"), true);
check('and writes the filtered total into it',
  app.includes('top.textContent = countNum(list.length)'), true);
check('the sheet button is rewritten from the filtered list, not the page total',
  app.includes("apply.textContent = T.showAll.replace('{n}', countNum(list.length))"), true);
check('the "shown of total" line is the filtered list too',
  app.includes("cnt.textContent = T.shown.replace('{n}', countNum(Math.min(state.shown, list.length))).replace('{m}', countNum(list.length))"), true);
check('and every one of them reads the same filtered list',
  app.includes('var list = filtered();'), true);

// A count that is not finite is not a count: the card's stale-price line shipped
// "NaN undefined" for the same reason - a number nobody checked before printing it.
check('the counter formatter is the one that keeps a number a number',
  app.includes('function countNum(') && /countNum\s*\(\s*list\.length\s*\)/.test(app), true);

console.log(`filter counts: ${pass} checks passed`);

// The catalogue is 1.14 MB over the wire in brotli, and the page used to fetch it four
// seconds after load whether or not anyone touched anything - so a reader who looked at
// one page and left paid for the whole file. The only triggers are a pointer down and a
// key press, which is what every route to the filter passes through first.
const app2 = readFileSync('site/app.js', 'utf8');
check('nothing fetches the catalogue on a timer', /setTimeout\(\s*warm/.test(app2), false);
check('a pointer starts it', app2.includes("document.addEventListener('pointerdown', warm, { once: true, passive: true });"), true);
check('and so does a key press', app2.includes("document.addEventListener('keydown', warm, { once: true });"), true);
check('an offer page never pulls the catalogue at all', app2.includes("if (document.body && document.body.hasAttribute('data-offer')) return;"), true);

console.log(`catalogue load: ${pass} checks passed`);
