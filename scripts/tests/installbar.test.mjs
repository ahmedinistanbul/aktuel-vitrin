// When the install bar may exist, and what it may cover.
//
// Measured on 29 Dec on a 390x844 phone: the install card appeared the moment Chromium
// fired beforeinstallprompt, at y=548 over the product list, while the cookie bar took the
// bottom 140px - 25% of the first screen, on a site whose job is to show a price in it.
// The bar now waits for the cookie answer, then for interest, and sits at the bottom edge
// where it cannot cover a card.
// Run: node scripts/tests/installbar.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const src = readFileSync('site/install.js', 'utf8');

check('the cookie answer gates the bar', /document\.addEventListener\('av:consent'/.test(src), true);
check('a saved answer counts as answered', /ready = consentAnswered\(\)/.test(src), true);
check('a page with no cookie bar does not wait for one',
  /if \(!document\.getElementById\('cookiebar'\)\) return true;/.test(src), true);
check('one screen of scrolling is interest', /window\.scrollY > 600/.test(src), true);
check('twenty-two seconds is interest too', /22000/.test(src), true);
check('show() refuses until both are true',
  /if \(!phone\(\) \|\| installed\(\) \|\| dismissed\(\) \|\| webview\(\) \|\| box \|\| !ready \|\| !engaged\) return;/.test(src), true);
check('iOS arms the same gate instead of its own timer', /if \(iosSafari\(\)\) \{ pending = 'ios'; maybeShow\(\); \}/.test(src), true);
check('there is no 6-second shortcut left', /setTimeout\(function \(\) \{ show\('ios'\); \}, 6000\)/.test(src), false);
// The shape: full width at the bottom edge, no floating card over the content.
check('the bar spans the width', /\.av-install\{position:fixed;inset-inline:0;/.test(src), true);
check('and it is not a rounded floating card', /\.av-install\{[^}]*border-radius:16px/.test(src), false);
check('it sits on top of the cookie bar height', /bottom:var\(--cookiebar-h,0px\)/.test(src), true);
check('it carries an app mark so it is not mistaken for the cookie bar', /av-install-ic/.test(src), true);
// The reserve lives in the sheets, because each layout has its own: app.css pads the body
// by the cookie bar only, vitrin.css by a fixed 64px for the mobile action bar. A bar that
// publishes its height into a page that never reads it is the same failure twice over.
const app = readFileSync('site/app.css', 'utf8');
const vitrin = readFileSync('site/vitrin.css', 'utf8');
check('the legacy sheet reserves both bar heights',
  /padding-bottom: calc\(var\(--cookiebar-h, 0px\) \+ var\(--installbar-h, 0px\)\)/.test(app), true);
check('the modern sheet reserves its own padding plus both bars',
  /body\{padding-bottom:calc\(64px \+ var\(--cookiebar-h,0px\) \+ var\(--installbar-h,0px\)\)\}/.test(vitrin), true);
check('and the mobile action bar sits above them',
  /\.mbar\{[^}]*bottom:calc\(var\(--cookiebar-h,0px\) \+ var\(--installbar-h,0px\)\)/.test(vitrin), true);
check('and the floating pill moves above it',
  /html\.install-open \.rubi-fab,html\.install-open \.listbar\{bottom:calc\(var\(--cookiebar-h,0px\) \+ var\(--installbar-h,0px\) \+ 16px\)\}/.test(src), true);
check('the height is measured when it appears', /setProperty\('--installbar-h'/.test(src), true);
check('and released when it goes', /removeProperty\('--installbar-h'\)/.test(src), true);
check('dismissing is still forever', /localStorage\.setItem\(KEY, '1'\)/.test(src), true);

console.log(`${pass} passed, 0 failed`);
