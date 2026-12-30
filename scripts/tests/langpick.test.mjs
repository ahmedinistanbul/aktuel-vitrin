// The language control must exist on every page, and only once.
//
// Measured 30 Dec: on /tr/category/home-living/ the nine links rendered as nine raw pills
// at 354x88 at x=-24, because the proto templates load no app.js and app.js would have
// returned at its grid early-return before reaching the switcher anyway. The fix is a file
// of its own, loaded by both kinds of page - so the tests that matter are "both kinds load
// it" and "there is no second copy to drift".
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let pass = 0;
const check = (name, ok, detail) => { assert.ok(ok, name + (detail ? ': ' + detail : '')); pass++; };
const read = (f) => readFileSync(f, 'utf8');

const pick = read('site/langpick.js');
const app = read('site/app.js');
const proto = read('functions/_proto.js');
const build = read('build.mjs');
const sw = read('site/sw.js');

check('the switcher ships as its own file', /dataset\.langpick/.test(pick) && /querySelectorAll\('a'\)/.test(pick));
check('and it is not still in app.js as well', !/dataset\.langpick/.test(app) && !/langpick/.test(app));
check('every proto template loads it', (proto.match(/\/assets\/langpick\.js\?v=/g) || []).length === 5, String((proto.match(/\/assets\/langpick\.js\?v=/g) || []).length));
check('and none of them loads the whole app script', !/\/assets\/app\.js\?v=/.test(proto));
check('the build copies it', /copyFileSync\('site\/langpick\.js', 'dist\/assets\/langpick\.js'\)/.test(build));
check('the build puts it on both template families', (build.match(/asset\('langpick\.js'\)/g) || []).length === 2);
check('it is in the asset hash, so a change busts the cache', /'site\/langpick\.js'/.test(build));
check('the offline shell carries it', /\/assets\/langpick\.js/.test(sw));

console.log(`${pass} passed, 0 failed`);
