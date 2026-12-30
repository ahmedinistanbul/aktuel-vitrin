// The offer page's hero image is the most-seen picture on the site: 29,523 pages, one per
// offer. On 30 Dec a dead one - /offer/avon-27529/, whose product picture the chain
// delisted - rendered as a white box with the whole product title in bold inside it and a
// torn-page icon in the corner. On a phone that is the first thing above the price, and it
// reads as a page that failed rather than a product without a photo.
//
// The cards already do this properly: a picture that fails gets .broken and the neutral
// tile underneath shows. This pins the same treatment on the hero, for both ways it can
// be missing - a URL that 404s, and an offer that has no picture at all - and keeps the
// product name out of the image area, where it was appearing twice.
// Run: node scripts/tests/offertile.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const proto = readFileSync('functions/_proto.js', 'utf8');

const heroLine = proto.split('\n').find((l) => l.includes('class="offer-img'));
check('the offer page has one hero block', Boolean(heroLine), true);

// The picture that 404s: hide it and show the tile, the way a card does.
check('a hero picture that fails is marked broken', /onerror="this\.onerror=null;this\.classList\.add\('broken'\)"/.test(heroLine), true);
check('and the tile sits beside it', /<span class="offer-ph"/.test(heroLine), true);
check('the tile is hidden until it is needed',
  /\.offer-img img\.broken\s*\+\s*\.offer-ph\s*\{[^}]*display:\s*flex/.test(proto), true);
check('and the broken picture itself is not drawn',
  /\.offer-img img\.broken\s*\{[^}]*display:\s*none/.test(proto), true);

// An offer with no picture at all is a different path: there is no img to fail, so the
// block itself carries the state.
check('an offer with no picture is marked noimg', /\$\{img \? '' : ' noimg'\}/.test(heroLine), true);
check('and that also shows the tile',
  /\.offer-img\.noimg \.offer-ph\s*,[^{]*\{[^}]*display:\s*flex/.test(proto), true);

// The name belongs above the picture, not inside it.
check('the hero picture carries no alt text to render in the box', /alt="" width="600"/.test(heroLine), true);
check('the title is not in the hero alt', /alt="\$\{esc\(\(o\.brand/.test(heroLine), false);

// Every other picture the prototype draws collapses rather than showing the glyph: those
// cards already carry the title underneath.
const small = proto.split('\n').filter((l) => /width="420" height="420"|width="160" height="160"/.test(l));
check('the small cards were found', small.length >= 4, true);
check('and each one hides itself when its picture fails', small.every((l) => /onerror=/.test(l)), true);

console.log(`${pass} passed, 0 failed`);
