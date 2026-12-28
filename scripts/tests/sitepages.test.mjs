// The pages that explain the site - about, contact, how prices are collected - have to
// exist in every language the site publishes, and the build has to write, route and link
// them. A page that exists in one language and 404s in another is the failure the language
// gate guards everywhere else on the site.
// Run: node scripts/tests/sitepages.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const LANGS = ['ar', 'en', 'tr', 'ru', 'fa', 'de', 'fr', 'es', 'ur'];
const man = JSON.parse(readFileSync('data/site-pages.json', 'utf8'));
let pass = 0;
const check = (name, ok, detail) => {
  assert.deepStrictEqual(ok, true, `${name}${detail ? ': ' + detail : ''}`);
  pass++;
};

const pages = man.pages || [];
check('the manifest carries the three pages', pages.map((p) => p.slug).join(',') === 'about,contact,method', pages.map((p) => p.slug).join(','));

for (const p of pages) {
  for (const l of LANGS) {
    check(`${p.slug}: a title in ${l}`, !!(p.title && p.title[l]));
    check(`${p.slug}: a description in ${l} long enough for the SEO gate`, ((p.description || {})[l] || '').length >= 50);
    const secs = (p.sections_by_lang || {})[l] || [];
    check(`${p.slug}: body text in ${l}`, secs.length >= 4 && secs.some((s) => (s.body || []).length > 0));
    check(`${p.slug}: a nav label in ${l}`, !!(p.nav && p.nav[l]));
  }
  // The operator and the address are the facts a reader came for: a page about the site
  // that does not name who runs it is the page AdSense review calls thin.
  check(`${p.slug}: names the operator`, JSON.stringify(p.sections_by_lang.en || []).includes('M919 Group'));
}

const src = readFileSync('build.mjs', 'utf8');
check('the build reads the manifest', src.includes("readFileSync('data/site-pages.json'"));
check('the build writes a page per language', src.includes('writeFileSync(target, pageLegal(lang, sp));'));
check('the routes reach the sitemap', src.includes("for (const sp of INFO_PAGES) routes.push({ kind: 'legal', slug: sp.slug });"));
check('every footer links them', src.includes('${INFO_PAGES.map((sp) =>'));

console.log(`site pages: ${pass} checks passed`);
