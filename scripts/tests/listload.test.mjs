// When the shopping list's catalogue is fetched, and what the list says while it arrives.
//
// Measured on 29 Dec 2026: every page fetched /data/page.json at idle - 1.57 MB compressed,
// 9.39 MB raw - for a list bar most visitors never open, on a search page whose own results
// needed 124 KB of index. The owner's rule: the payload loads on the first thing that shows
// the visitor wants the list, never on a page that is just being read; and a list whose
// prices have not arrived must never look empty or show a total it cannot back.
import { readFileSync } from 'node:fs';

let pass = 0;
let fail = 0;
const ok = (name, cond) => { if (cond) pass++; else { fail++; console.log(`FAIL ${name}`); } };

const src = readFileSync(new URL('../../site/list.js', import.meta.url), 'utf8');

ok('no idle prefetch of the catalogue', !/requestIdleCallback/.test(src) && !/whenIdle\s*\(/.test(src));
ok('the catalogue is fetched through one function', /function loadCatalogue\(\)/.test(src));
ok('a prefetch entry point exists', /function prefetchForList\(\)/.test(src));
ok('the first add to the list starts the fetch', /avList\.add\(add\.getAttribute\('data-add'\)\);\s*\n\s*prefetchForList\(\);/.test(src));
ok('the list page starts the fetch on arrival', /onListPage\) prefetchForList\(\);/.test(src));

// Three states, and the page has to tell them apart: loading is not empty, and a failed
// load over a list that has items is neither empty nor a total.
ok('the load has explicit states', /catState = 'loading'/.test(src) && /catState = 'ready'/.test(src) && /catState = 'failed'/.test(src));
ok('a list still loading says so instead of empty', /catState !== 'ready' && catState !== 'failed'/.test(src));
ok('a failed load over a non-empty list says so instead of empty', /catState === 'failed' && read\(\)\.length/.test(src));

// Nine languages, because the list bar is on every page of every language.
const LANGS = ['ar', 'en', 'tr', 'ru', 'de', 'fr', 'es', 'fa', 'ur'];
for (const lang of LANGS) {
  ok(`${lang}: has a loading line`, new RegExp(`\\n    ${lang}: \\{ unavailable: "[^"]+", loading: '[^']+'`).test(src));
}

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
