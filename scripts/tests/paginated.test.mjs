// The paginated pages are the half of the site the build does not draw: functions/_proto.js
// renders every page after the first from the index chunks. Two things went wrong there on
// 26 Dec and both are pinned here.
import { readFileSync } from 'node:fs';
import assert from 'node:assert';
import { chunkRow } from '../../pipeline/chunkrow.mjs';

let pass = 0;
const check = (name, actual, expected = true) => {
  assert.deepStrictEqual(actual, expected, name);
  pass++;
};
const offer = (over = {}) => ({ id: 'bim-1', title: 'Süt 1 L', price: 32.5, old_price: 40, discount_pct: 19, store: 'bim', unit: '1 L', size_text: '', image: 'https://cdn.example/a.jpg', ...over });

// 1. A row with a local picture carries the file and nothing else.
const withThumb = chunkRow(offer(), 'abc-480.webp', false);
check('a row with a local picture carries it', withThumb.th, 'abc-480.webp');
check('and carries no remote URL', 'i' in withThumb, false);
check('the price fields survive', `${withThumb.p}/${withThumb.w}/${withThumb.d}`, '32.5/40/19');

// 2. A row without one carries the catalogue's own image, so page 2 shows a picture:
//    17,017 of 24,469 offers have no local copy on 26 Dec.
const noThumb = chunkRow(offer(), null, false);
check('a row without a local picture carries the catalogue image', noThumb.i, 'https://cdn.example/a.jpg');
check('and an empty thumb field', noThumb.th, '');

// 3. A chain's own placeholder is not a picture, and neither is a missing one.
check('a placeholder image is not carried', 'i' in chunkRow(offer({ image: 'https://cdn.example/yok.png' }), null, true), false);
check('a row with no image at all carries nothing', 'i' in chunkRow(offer({ image: '' }), null, false), false);

// 4. The function reads that field and falls back to the neutral tile, not to an empty box.
const proto = readFileSync(new URL('../../functions/_proto.js', import.meta.url), 'utf8');
// Four edge-rendered card lists now: the offer page's siblings, a category page, a store
// page and a brand page. Each one must be the same card, so the count is exact - a fifth
// copy that drifts shows up here.
check('the function uses the catalogue image', (proto.match(/const img = thumb \? '\/assets\/thumbs\/' \+ thumb : \(o\.i \|\| '\/assets\/ph\.svg'\);/g) || []).length, 4);
check('and every card image names the product', (proto.match(/alt="\$\{esc\(o\.t\)\}"/g) || []).length, 4);

// 5. The stylesheet styles the markup the function writes; without rules the card was
//    924px wide with a 420px picture and the titles overlapped the next row.
const css = readFileSync(new URL('../../site/vitrin.css', import.meta.url), 'utf8');
for (const sel of ['.pv-grid{', '.pv-card{', '.pv-card img{', '.pv-card b{', '.pv-price{', '.pv-store{', '.pv-pages{']) {
  check(`the stylesheet styles ${sel}`, css.includes(sel));
}
check('the grid is four columns like page 1', /\.pv-grid\{[^}]*repeat\(4,minmax\(0,1fr\)\)/.test(css));
check('and two on a phone', /@media \(max-width:760px\)\{\.pv-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/.test(css));
check('the picture box is the same height as a page-1 card', /\.pv-card img\{[^}]*height:200px/.test(css));

console.log(`paginated: ${pass} checks passed`);
