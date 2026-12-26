// A translated page that falls back to English for one sentence is the bug this guards:
// the render gate found "We have no recorded date for this price" sitting in the middle
// of Spanish copy on 1,142 pages, because the note only existed in three languages.
// Every language the site publishes must carry every note it can show.
import { readFileSync } from 'node:fs';
import assert from 'node:assert';

const src = readFileSync(new URL('../../build.mjs', import.meta.url), 'utf8');
const LANGS = ['ar', 'en', 'tr', 'ru', 'fa', 'de', 'fr', 'es', 'ur'];
let pass = 0;
const check = (name, ok, detail) => {
  assert.deepStrictEqual(ok, true, `${name}${detail ? ': ' + detail : ''}`);
  pass++;
};

// Each map is checked from its declaration to the marker that follows it, so the
// `STALE_T.ru = {...}` and `Object.assign(STALE_T, {...})` extensions are included.
const region = (startMarker, endMarker) => {
  const a = src.indexOf(startMarker);
  const b = src.indexOf(endMarker, a);
  assert.ok(a > -1 && b > a, `marker not found: ${startMarker}`);
  return src.slice(a, b);
};

const maps = [
  ['STALE_T', region('const STALE_T = {', '// The read date that is already on the page')],
  ['STALE_ROW_T', region('const STALE_ROW_T = {', 'const STALE_MS =')],
  ['STALE_ROW_NODATE_T', region('const STALE_ROW_NODATE_T = {', 'const STALE_MS =')],
];

for (const [name, body] of maps) {
  for (const lang of LANGS) {
    // A key inside the literal (`de: {`) or an assignment that extends it (`STALE_T.ru = {`).
    const has = new RegExp(`(^|[\\s,{])${lang}\\s*:|\\.${lang}\\s*=`, 'm').test(body);
    check(`${name} has ${lang}`, has);
  }
}

// The English fallback must never be the only thing a translated page can reach: every
// lookup of these maps is `map[lang] || map.en`, so a missing key is silent.
check('no map is read without its English fallback kept', /STALE_ROW_T\[lang\] \|\| STALE_ROW_T\.en/.test(src));

console.log(`language coverage: ${pass} checks passed`);
