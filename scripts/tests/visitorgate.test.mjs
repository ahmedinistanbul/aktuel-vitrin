// The visitor gate's numbers check reads build.mjs for a count a person typed into a
// template ("9.124 offers"). On 27 Dec it failed a whole run on a comment that quoted
// the defect it had fixed, and the site published nothing because of a sentence no
// visitor can see. This pins both halves: the template is still caught, the comment is
// not.
// Run: node scripts/tests/visitorgate.test.mjs
import assert from 'node:assert/strict';
import { numberHits } from '../visitorgate.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const typed = [
  "const a = `9.124 offers today`;",
  'const b = "1.200 indirimli ürün";',
  "const c = '4.585 dead links';",
].join('\n');
check('a count typed into a template is a hit', numberHits(typed).length, 3);

const commented = [
  '// "1.200 indirimli ürün" was wrong on a chain whose rows carry a card price',
  'const ok = `n products`;',
  '/* 4.585 links were dead on 25 Dec */',
].join('\n');
check('the same words in a comment are not a hit', numberHits(commented).length, 0);

const interpolated = 'const d = `${n} indirimli ürün, ${n2} tanesi`;';
check('an interpolated count is not a hit', numberHits(interpolated).length, 0);

const logged = 'console.log("20,000 files");';
check('a build log quoting a platform limit is not a hit', numberHits(logged).length, 0);

const mixed = ['// 1.200 offers in a comment', 'const e = `1.200 offers`;'].join('\n');
check('a comment does not hide the template under it', numberHits(mixed).length, 1);

// The gate asks one resolver, and that resolver knows about the bucket. Without this, the
// next run with the pictures in R2 fails on 3,178 dead links that are not dead.
import { readFileSync } from 'node:fs';
const src = readFileSync('scripts/visitorgate.mjs', 'utf8');
check('the link check asks the shared resolver', /assetExists\('\/' \+ rel, \{ dist, bucket \}\)/.test(src), true);
check('so does the language and sitemap check', /if \(assetExists\('\/' \+ rel, \{ dist, bucket \}\)\) return true;/.test(src), true);
check('and the bucket is loaded once, from the keys file', /^const bucket = loadBucket\(\);$/m.test(src), true);

// Every reader of the built catalogue goes through offerfile, so a build that had to write
// dist/data/offers.json.gz is still gated. Five of them read it directly and the 1 Jan
// pre-flight died with "no output" because the file it wanted was not there.
const readers = src.match(/readFileSync\(join\(dist, 'data\/offers\.json'\), 'utf8'\)/g) || [];
check('no reader assumes a plain dist/data/offers.json', readers.length, 0);
check('the catalogue is read through one module', (src.match(/readOffersIn\(dist\)/g) || []).length >= 5, true);

console.log(`visitorgate: ${pass} checks passed`);
