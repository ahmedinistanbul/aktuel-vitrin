// A language the build does not write is skipped, never a crash.
//
// The pipeline runs a pass with PAGES=none, which only prepares data. pageCatHub read
// T['none'].htmlLang and took a 66-minute run down at the build step on 27 Dec.
import { readFileSync } from 'node:fs';

let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.error('FAIL ' + m); } };
const src = readFileSync(new URL('../../build.mjs', import.meta.url), 'utf8');

ok(/function pageCatHub\(lang\) \{\n  const t = T\[lang\];\n  if \(!t\) return null;/.test(src),
  'pageCatHub returns nothing for a language it does not know');
ok(/if \(!T\[lang\]\) \{ console\.log\(`category index: skipped \$\{lang\}/.test(src),
  'and the writer skips that language with a line saying so');
// Every pass writes all nine, because the pipeline cleans dist between passes and a hub
// written only by the pass that owned its language went missing from the published dist.
ok(/for \(const lang of LANGS\) \{\n  \/\/ PAGES carries what to build/.test(src), 'the writer walks every language, not only this pass');
// The guard has to come before anything reads the language table, inside the function.
const fnAt = src.indexOf('function pageCatHub(lang) {');
const guardAt = src.indexOf('if (!t) return null;', fnAt);
const readAt = src.indexOf('${t.htmlLang}', fnAt);
ok(fnAt > 0 && guardAt > fnAt && readAt > guardAt, 'nothing reads htmlLang before the guard');

if (failures) { console.error(`cathub language: ${failures} failure(s)`); process.exit(1); }
console.log('cathub language: 4 checks passed');
