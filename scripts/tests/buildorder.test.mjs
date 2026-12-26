// The two ways the build broke on 26 Dec, pinned.
//
// 1. A const declared after the page loop but read by the footer the loop renders is a
//    temporal dead zone, not a value: CI died at build.mjs:5001 and every deploy after
//    that ordering landed was impossible. OPS_LINE must be declared before the loop.
// 2. A `;` at the end of the alternates line turns the x-default line under it into a
//    unary plus expression, so it evaluates and assigns nothing, and 889 sitemap entries
//    shipped with no x-default while the source looked right.
import { readFileSync } from 'node:fs';

let failures = 0;
const ok = (cond, msg) => { if (!cond) { failures++; console.error('FAIL ' + msg); } };

const src = readFileSync(new URL('../../build.mjs', import.meta.url), 'utf8');

const loopAt = src.indexOf("phase('pictures');");
const opsAt = src.indexOf('const OPS_LINE = {');
ok(loopAt > 0, 'the page phase is still marked');
ok(opsAt > 0 && opsAt < loopAt, 'OPS_LINE is declared before the page loop');

ok(!/\.join\('\\n'\);\n\s*\+ `\\n    <xhtml:link rel="alternate" hreflang="x-default"/
  .test(src), 'no semicolon ends the alternates line before the x-default continuation');
ok(/\.join\('\\n'\)\n\s*\+ `\\n    <xhtml:link rel="alternate" hreflang="x-default"/
  .test(src), 'the sitemap alternates line continues onto x-default');

ok(/for \(const l of TOP_ONLY\)/.test(src), 'the five top-only languages are listed');
ok(/const catUrl = \(l, slug\)/.test(src), 'category URLs are built for them');
ok(src.includes("if (route.kind === 'search' || route.kind === 'compare' || route.kind === 'page') continue;"),
  'search, compare and paginated pages stay out of the sitemap');
ok(!/if \(route\.kind === 'offer' \|\|/.test(src), 'no offer route is filtered out');

if (failures) { console.error(`build order: ${failures} failure(s)`); process.exit(1); }
console.log('build order: 8 checks passed');
