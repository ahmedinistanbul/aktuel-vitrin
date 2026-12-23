/* The stylesheet structure test.

   Until now nothing in this repo read a stylesheet. `node --check` reads JavaScript,
   tokens.test.mjs compares variable names and values, and no other test opens a .css
   file, so a sheet the browser half-discards passed every check. That is not
   hypothetical: the card-badges patch put a comment and two rules after the first line
   of `.badge-off{`, inside its declaration block. The braces still balanced, so a brace
   count saw nothing; the browser dropped `.badge-drop` and `.badge-drop b` where they
   sat, and the weekly-fall badge rendered unstyled in the card instead of opposite the
   discount badge.

   Counting cannot catch that, and neither can a parse expected to throw: postcss is
   tolerant and returns a tree in which `.badge-off` owns two nested rules. The shape of
   the tree is what disagrees, so this asserts the shape:

     1. every rule opens at block level — a rule's children are declarations and
        comments, never another rule;
     2. the sheets it reads are the ones the build ships, so a new sheet is added here
        on purpose rather than checked by accident.

   A block is not a declaration: @media, @supports, @layer and @keyframes all contain
   rules, and walkRules reaches those rules and checks them the same way. CSS nesting
   (`&:hover{}` inside a rule) is not used in these sheets; if it ever is, this test is
   where that decision gets recorded.

   Run: node scripts/tests/css.test.mjs */
import postcss from 'postcss';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const SHEETS = ['site/vitrin.css', 'site/app.css', 'site/chat.css'];

const failures = [];
let rules = 0;

for (const file of SHEETS) {
  const root = postcss.parse(readFileSync(file, 'utf8'), { from: file });
  root.walkRules((rule) => {
    rules++;
    for (const child of rule.nodes ?? []) {
      if (child.type === 'decl' || child.type === 'comment') continue;
      failures.push(`${file}: "${child.selector ?? child.name ?? child.type}" opens inside "${rule.selector}" (line ${child.source?.start?.line})`);
    }
  });
}

assert.deepEqual(failures, [], `stylesheets:\n  ${failures.join('\n  ')}`);
console.log(`css: ${SHEETS.length} stylesheets, ${rules} rules, every rule opens at block level`);
