// A Search Console property stays verified only while its tag is on the page. The
// homepage carried one literal tag for the pages.dev property and build.mjs also
// defined an unused VERIFY_META with the same token, so adding a second property
// meant editing a template by hand. This pins the contract: both property tokens
// live in VERIFY_META, the homepage interpolates it, and no template line carries a
// literal verification tag of its own.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const src = readFileSync('build.mjs', 'utf8');
let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

const tokens = [...src.matchAll(/google-site-verification" content="([^"]+)"/g)].map((m) => m[1]);
const unique = [...new Set(tokens)];
ok(unique.length === 2, `expected two verification tokens (pages.dev and oferta.com.tr), found ${unique.length}`);
ok(unique.includes('_WcVKm9TcupGXr69gLryQ_J33GqNgDW8YGEiKjmvXpo'), 'the pages.dev property token is gone');
ok(unique.includes('1vJjnjc9avp5MXFY38wNu5wX5iFYY5x4b3xLMP3tUU4'), 'the oferta.com.tr property token is missing');

const def = src.match(/const VERIFY_META = (\[[\s\S]*?\]\.join\('\\n'\));/);
ok(def, 'VERIFY_META is not the two-token list');
ok(def[1].includes('_WcVKm9TcupGXr69gLryQ_J33GqNgDW8YGEiKjmvXpo') && def[1].includes('1vJjnjc9avp5MXFY38wNu5wX5iFYY5x4b3xLMP3tUU4'), 'VERIFY_META does not hold both tokens');

const uses = src.split('${VERIFY_META}').length - 1;
ok(uses === 1, `the homepage interpolates VERIFY_META ${uses} times, expected 1`);

// Every token must sit inside VERIFY_META's own definition. A token anywhere else is
// a literal in a template, which is how the two definitions drifted apart.
const defStart = src.indexOf('const VERIFY_META');
const defEnd = src.indexOf('].join', defStart);
for (const m of src.matchAll(/content="([^"]+)"/g)) {
  const tok = m[1];
  if (!/^[A-Za-z0-9_-]{20,}$/.test(tok) || !unique.includes(tok)) continue;
  const at = m.index;
  ok(at > defStart && at < defEnd, `verification token ${tok.slice(0, 8)}… appears outside VERIFY_META at offset ${at}`);
}

console.log(`verifytag: ${n} checks passed`);
