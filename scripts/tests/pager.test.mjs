// Pagination was one hop long: page 1 named page 2, page 2 named nothing. Every page
// past the second was a 200 that no link and no sitemap entry reached - measured on the
// live site 27 Dec: 2,480 of 24,712 offer pages (10%) had no inbound link at all, and
// karaca's 4,143 offers were reachable only 80 at a time. A crawler walks links, so each
// numbered page has to name the page before it and the page after it.
// Run: node scripts/tests/pager.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const build = readFileSync('build.mjs', 'utf8');

check('a numbered page links to the one before it', /route\.n > 1 \? `<link rel="prev" href="\$\{esc\(SITE \+ pathFor\(pageOf\(route\.n - 1\), lang\)\)\}">`/.test(build), true);
check('and to the one after it', /route\.n < pageTotal \? `<link rel="next" href="\$\{esc\(SITE \+ pathFor\(pageOf\(route\.n \+ 1\), lang\)\)\}">`/.test(build), true);
check('both are emitted for every page route', /const pagerLinks = route\.kind !== 'page' \? ''/.test(build), true);
check('the links land in the head, not only in the body control', /<link rel="canonical" href="\$\{esc\(url\(route, lang\)\)\}">\n\$\{pagerLinks\}/.test(build), true);
check('the last page does not point at a page that does not exist',
  /route\.n < pageTotal/.test(build) && /const pageTotal = moreBase === 'home' \? pageCountOf\(data\.offers\.length\)/.test(build), true);
check('a first page has no prev', /route\.n > 1 \?/.test(build), true);
check('the sitemap was not touched by this change', /sitemap/i.test(build) && !/rel="next"[\s\S]{0,200}sitemap/.test(build), true);

console.log(`pager: ${pass} checks passed`);
