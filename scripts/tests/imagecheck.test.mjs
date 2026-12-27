// A picture that answers 4xx is a broken card and no gate saw it: image-guard counts the
// offers with no picture, not the ones whose chain CDN refuses the file. Measured on a
// 120-offer sample 27 Dec: 4 broken (3.3%). The run now samples and names them, and the
// card falls back to its named tile.
// Run: node scripts/tests/imagecheck.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const app = readFileSync('site/app.js', 'utf8');
const build = readFileSync('build.mjs', 'utf8');
const pipe = readFileSync('scripts/pipeline.mjs', 'utf8');

check('the client-rendered card draws the named tile', /'<span class="thumb-ph">/.test(app), true);
check('and hides the image that failed, once', /onerror="this\.onerror=null;this\.classList\.add\(&quot;broken&quot;\)"/.test(app), true);
check('the server-rendered card does the same', /onerror="this\.onerror=null;this\.classList\.add\('broken'\)"/.test(build), true);
check('the sample runs in the build phase, where the catalogue exists', /'image-check': 'build'/.test(pipe), true);
check('and never fails the run', /await step\('image-check'[\s\S]{0,600}catch \(e\)/.test(pipe), true);

console.log(`imagecheck: ${pass} checks passed`);
