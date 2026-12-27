// A page that names a picture the deployment does not carry is a broken card, and the
// asset-gate fails the whole build for it - which is what happened at 09:35 on 27 Dec:
// the onurmarket insert read produced 9 names whose bytes never arrived (HTTP 403/404/
// timeout), the build still pointed 9 offers at them, and a 42-minute run died after the
// last gate. An offer whose local picture did not arrive shows its named tile instead.
// Run: node scripts/tests/assetname.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const build = readFileSync('build.mjs', 'utf8');

check('the build remembers which local pictures it wrote', /const LOCAL_PICS = new Set\(\)/.test(build), true);
check('every written picture is recorded', /LOCAL_PICS\.add\(`\/assets\/\$\{chain\}\/\$\{name\}\.jpg`\)/.test(build), true);
check('an offer keeps a picture name only when the file exists',
  /const lost = named\.filter\(\(o\) => !LOCAL_PICS\.has\(String\(o\.image\)\)\)/.test(build), true);
check('and the missing name is dropped, not guessed', /for \(const o of lost\) o\.image = ''/.test(build), true);
check('only the pack-written chains are reconciled, so thumbs and vatan stay',
  /\/\^\\\/assets\\\/\(metro\|hakmarexpress\|onurmarket\)\\\//.test(build), true);

console.log(`assetname: ${pass} checks passed`);
