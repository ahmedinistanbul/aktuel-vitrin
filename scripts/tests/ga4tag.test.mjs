// GA4 loads after consent, and the two files agree on what consent looks like.
//
// Installed 30 Dec 2026: property oferta.com.tr (571984672), web stream 16654646840,
// G-WESJMEWVV8. The site is Turkish and the cookie bar already asks; a tag that loads
// before the answer puts a _ga cookie on a visitor who never agreed. So the tag is gated
// on the bar's own record, and this test is what keeps the two in step: the key and the
// event name live in site/consent.js, and build.mjs reads them from there in spirit only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const build = readFileSync('build.mjs', 'utf8');
const consent = readFileSync('site/consent.js', 'utf8');

// what the banner actually uses
const key = (consent.match(/var KEY = '([^']+)'/) || [])[1];
const eventName = (consent.match(/new CustomEvent\('([^']+)'/) || [])[1];
check('the banner has a storage key', typeof key, 'string');
check('the banner fires an event', typeof eventName, 'string');

// the tag the build emits
check('the build carries the measurement id', /const GA4_ID = 'G-[A-Z0-9]{6,}'/.test(build), true);
check('the tag is not a plain script tag in the page', build.includes('<script async src="https://www.googletagmanager.com'), false);
check('the tag is created only after consent', build.includes("localStorage.getItem('" + key + "')"), true);
check('and it listens for the same event the banner fires', build.includes("addEventListener('" + eventName + "'"), true);
check('only an accept loads it', build.includes("s.v==='accept'"), true);
check('the tag asks for the id it was given', build.includes("'https://www.googletagmanager.com/gtag/js?id='+ID"), true);
check('it loads once', build.includes('if(window.__ga4)return'), true);
check('the head carries the tag', /\$\{ITEM_LIST\}\n\$\{GA4_TAG\}/.test(build), true);

// the consent the banner stores is what the tag reads: 'accept' is the banner's own word
check('the banner stores accept for a yes', /save\('accept'\)/.test(consent), true);

console.log(`${pass} passed, 0 failed`);
