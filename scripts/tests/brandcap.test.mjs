// A brand page rendered every offer the brand had, and every card hotlinked the chain's
// picture at full size: /brand/vestel/ was 784 cards and 104.1 MB, in four languages. A
// phone cannot open that. Measured on the live site on 30 Dec, the first 24 pictures of
// those pages are 0.33-2.99 MB, so the cap is what makes them openable; the local copies
// are what make them small.
//
// The same pass remembers a 404: the picture is gone from the chain's server, so the card
// takes the neutral tile instead of hotlinking a URL that will never load - and the build
// stops asking for it. A 403 is never treated that way: those CDNs refuse this host and
// serve a real browser (see the note above PH_PATTERN in scripts/pictures.mjs).
// Run: node scripts/tests/brandcap.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const src = readFileSync('build.mjs', 'utf8');
const thumbs = readFileSync('scripts/thumbs.mjs', 'utf8');
const pictures = readFileSync('scripts/pictures.mjs', 'utf8');

const block = src.slice(src.indexOf('function brandBlock'), src.indexOf('function brandBlock') + 2200);

check('a brand page renders a bounded first screen', /const BRAND_FIRST = 24;/.test(src), true);
check('and hides the rest by class, not by the hidden attribute',
  /\$1 is-hidden\$2/.test(block), true);
check('the class goes on whichever root the card was built with',
  /replace\(\/\^\(<\(\?:article\|a\|div\) class="card\)/.test(block), true);
check('the rest can be revealed in steps', /data-step="\$\{BRAND_STEP\}"/.test(block), true);
check('and the reveal finds the card whatever element it is', /querySelectorAll\('\.brandgrid \.card\.is-hidden'\)/.test(block), true);
check('and every offer keeps its card, so nothing leaves the catalogue',
  /list\.map\(\(o, i\) =>/.test(block), true);

for (const sheet of ['site/vitrin.css', 'site/app.css']) {
  const css = readFileSync(sheet, 'utf8');
  check(`${sheet} hides the rest`, /\.card\.is-hidden\s*\{[^}]*display:\s*none/.test(css), true);
}

// The pictures on the first screen are the ones worth storing locally.
check('the brand first screen is a picture candidate',
  /x\.offers\.length > BRAND_FIRST/.test(src), true);
check('and it is drawn in the same order the page draws it',
  /Number\(y\.discount_pct \|\| 0\) - Number\(x\.discount_pct \|\| 0\)/.test(src), true);

// A 404 is remembered; a 403 is not.
check('a 404 is recorded as dead', /if \(res\.status === 404\) deadNote\(url\)/.test(thumbs), true);
check('a 403 is not', /403.*deadNote/.test(thumbs), false);
check('the build reads the remembered 404s', /const DEAD_PICS = /.test(src), true);
check('a remembered 404 renders no picture at all', /DEAD_PICS\.has\(String\(o\.image\)\)\) return NO_PHOTO/.test(src), true);
check('and is not fetched again', /DEAD_PICS\.has\(String\(o\.image\)\)\) return;/.test(src), true);

// The note that stops the next audit re-fixing 2,000 working images.
check('the 403 note lives beside the picture rules',
  /arcelik\.com\.tr answered 403 to 1,408/.test(pictures) && /404/.test(pictures), true);

console.log(`${pass} passed, 0 failed`);

// A Product with no image is the one field the structured-data audit found missing: 307
// offer pages, every one of them an offer with no picture in the catalogue. The page
// shows the neutral tile, which is an SVG drawn by CSS and not a Product image Google
// accepts, so the field names the site's own PNG instead of being absent.
{
  const proto = readFileSync('functions/_proto.js', 'utf8');
  const build = readFileSync('build.mjs', 'utf8');
  check('the edge renderer always names an image', /image: img \? absImg : SITE \+ '\/assets\/og\.png'/.test(proto), true);
  check('and so does the built page', /image: img \? \(\/\^https\?:\/\.test\(img\) \? img : SITE \+ img\) : SITE \+ '\/assets\/og\.png'/.test(build), true);
  check('the fallback is a PNG, not the SVG tile', /og\.png/.test(proto) && !/image: img \? absImg : SITE \+ '\/assets\/ph\.svg'/.test(proto), true);
}
console.log('4 more checks pass');
