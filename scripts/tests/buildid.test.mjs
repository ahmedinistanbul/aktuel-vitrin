// Which build a page came from, in a number that means one thing.
//
// On 29 Dec deploy 963684f0 changed shelves.json and data-build still read 907c5b35 in
// thirteen places: data-build is ASSET_V, a hash of code and assets used to version the
// asset URLs, and it does not move when data moves. Two agents were measuring the wrong
// build with it that night. The commit cannot be confused for anything else.
// Run: node scripts/tests/buildid.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const build = readFileSync('build.mjs', 'utf8');

check('the build knows the commit it runs from', /const BUILD_SHA = \(process\.env\.GITHUB_SHA \|\| ''\)\.trim\(\)\.slice\(0, 7\) \|\| 'local';/.test(build), true);
const tags = build.match(/<html lang="\$\{t\.htmlLang\}"[^>]*>/g) || [];
check('there are pages to check', tags.length > 0, true);
check('every built page names the commit', tags.every((t) => t.includes('data-commit="${BUILD_SHA}"')), true);
check('and none of them lost the code version', tags.every((t) => t.includes('data-build="${ASSET_V}"')), true);

console.log(`${pass} passed, 0 failed`);
