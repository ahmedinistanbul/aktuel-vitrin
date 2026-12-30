// Two mobile defects found by looking at 390-wide screenshots on 30 Dec, both the same
// shape: a component that exists and works on one template and is not applied on another.
//
// 1. The store page's summary block (section.sseo: schedule, cheapest per aisle, biggest
//    drops) carried h2.h2 and ul.seolist and NO rules at all, so on a phone the headings
//    were body text running into the paragraphs and the list items ran together.
// 2. The category and listing pages are rendered by functions/_proto.js on an older
//    template whose <html> carried no data-design="v2", so vitrin.css's compact header
//    never applied: the language row rendered full width, clipped at the left edge, with
//    the hamburger on top of it and no logo. The store page, on the v2 template, was fine.
//
// Neither shows up in a DOM overflow check: document.scrollWidth was 390 on both broken
// pages, because they clip rather than scroll.
// Run: node scripts/tests/mobilechrome.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const proto = readFileSync('functions/_proto.js', 'utf8');

for (const sheet of ['site/vitrin.css', 'site/app.css']) {
  const css = readFileSync(sheet, 'utf8');
  check(`${sheet} styles the summary block`, /\.sseo\{/.test(css), true);
  check(`${sheet} gives its headings weight and air`, /\.sseo \.h2\{[^}]*font-size/.test(css), true);
  check(`${sheet} spaces the list rows`, /\.sseo \.seolist li\{[^}]*padding/.test(css), true);
}

// The category template must carry the design flag, or the header it shares with the
// store page is styled by rules that never match.
check('the category page carries the v2 design flag', /data-design="v2" data-cat="\$\{esc\(slug\)\}"/.test(proto), true);
check('and the offer page still does', /data-design="v2">/.test(proto), true);

console.log(`${pass} passed, 0 failed`);
