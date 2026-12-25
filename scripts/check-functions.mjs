// The Pages Functions bundle carries functions/ and nothing else.
//
// wrangler compiles the functions from the directory it deploys, so a relative import
// that reaches outside functions/ resolves on a developer's disk and fails at deploy
// time: "Could not resolve ../site/cardprice.js" (run 51694885388, 25 Dec 2026). A test
// in Node cannot see that, because in Node the path exists. This check runs the same
// shape as the deploy: resolve every relative import against a tree that holds only
// functions/, and fail on anything that escapes it.
//
// Run: node scripts/check-functions.mjs   (also a CI step and part of the pre-push list)
import { readdirSync, statSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';

const ROOT = 'functions';
const files = [];
const walk = (dir) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (/\.(m?js)$/.test(f)) files.push(p);
  }
};
if (!existsSync(ROOT)) { console.log('check-functions: no functions/ directory'); process.exit(0); }
walk(ROOT);

const problems = [];
for (const file of files) {
  const src = readFileSync(file, 'utf8');
  const specs = [
    ...[...src.matchAll(/^\s*import\s+[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1]),
    ...[...src.matchAll(/^\s*export\s+[^'"]*from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]),
    ...[...src.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]),
  ];
  for (const spec of specs) {
    if (!spec.startsWith('.')) continue;
    const base = resolve(dirname(file), spec);
    const hit = [base, base + '.js', base + '.mjs', join(base, 'index.js')].find((p) => existsSync(p));
    if (!hit) { problems.push(`${file}: cannot resolve "${spec}"`); continue; }
    const rel = hit.slice(process.cwd().length + 1);
    if (!rel.startsWith(ROOT + '/')) problems.push(`${file}: "${spec}" escapes the bundle (${rel})`);
  }
}
if (problems.length) {
  console.log(`check-functions: ${problems.length} problem(s) - the deploy would fail:`);
  for (const p of problems) console.log('  ' + p);
  process.exit(1);
}
console.log(`check-functions: ${files.length} function file(s), every relative import resolves inside functions/`);
