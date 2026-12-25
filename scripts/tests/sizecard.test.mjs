// The size line under a product card. A card that reads "1 Adet" under a 300 g sausage is
// a wrong line, and it was on 1,923 cards measured 25 Dec: the pipeline parses the size
// from the title into size_text, the server-rendered cards draw it, but the grid the
// client redraws on a filter or a sort had only the store's unit field, so the parsed
// size never reached it. These checks pin both halves of that: the payload carries the
// size where it differs from the unit, and the card draws it.
// Run: node scripts/tests/sizecard.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const build = readFileSync('build.mjs', 'utf8');
check('the page payload carries the parsed size',
  /out\.size_text = sizeText;/.test(build), true);
check('and only where it differs from the unit field',
  /if \(sizeText && sizeText !== String\(o\.unit \|\| ''\)\.trim\(\)\) out\.size_text = sizeText;/.test(build), true);
check('the size is read from the offer, trimmed',
  /const sizeText = String\(o\.size_text \|\| ''\)\.trim\(\);/.test(build), true);

const app = readFileSync('site/app.js', 'utf8');
check('the client card draws the parsed size first and the unit second',
  /esc\(o\.size_text \|\| o\.unit\)/.test(app), true);
check('a card with neither still draws an empty line, not a broken one',
  /\(\(o\.size_text \|\| o\.unit\) \?/.test(app), true);

// What the change is worth, from the catalogue the build reads: rows where the parsed
// size says something the unit does not. Reported, not asserted to a number.
const offers = JSON.parse(readFileSync('data/offers.json', 'utf8')).offers;
const differs = offers.filter((o) => String(o.size_text || '').trim() && String(o.size_text).trim() !== String(o.unit || '').trim()).length;
console.log(`sizecard: ${differs} of ${offers.length} offers carry a size the unit field does not`);

console.log(`sizecard: ${pass} checks passed`);
