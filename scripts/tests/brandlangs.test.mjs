// The five top-only languages (de, fr, es, fa, ur) have no built brand page: the page is
// rendered at the edge from the brand index the build writes. Until 28 Dec the visitor
// gate did not know that, so it called every /de/brand/<slug>/ link dead - and it would
// just as happily have accepted a slug that does not exist. This pins both halves: a slug
// in the index resolves, a slug outside it is still a dead link, and with no index at all
// nothing resolves.
// Run: node scripts/tests/brandlangs.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const gate = fileURLToPath(new URL('../visitorgate.mjs', import.meta.url));
let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const fixture = ({ index }) => {
  const dir = mkdtempSync(join(tmpdir(), 'vg-brand-'));
  mkdirSync(join(dir, 'dist/data/idx'), { recursive: true });
  writeFileSync(join(dir, 'dist/index.html'), [
    '<!doctype html><html lang="de"><head><title>x</title>',
    '<link rel="alternate" hreflang="de" href="/de/brand/pinar/">',
    '<link rel="alternate" hreflang="fr" href="/fr/brand/yokmarka/">',
    '</head><body>',
    '<a href="/de/brand/pinar/">P</a><a href="/de/brand/yokmarka/">Y</a>',
    '</body></html>',
  ].join(''));
  writeFileSync(join(dir, 'dist/data/offers.json'), JSON.stringify({ offers: [{ id: 'a1', store: 'bim', brand: 'Pınar', title: 'Süt', price: 10 }] }));
  if (index) {
    writeFileSync(join(dir, 'dist/data/idx/brands.json'), JSON.stringify({ pinar: 1 }));
    writeFileSync(join(dir, 'dist/data/idx/brand-at.json'), JSON.stringify({ pinar: 0 }));
    writeFileSync(join(dir, 'dist/data/idx/brandrows-0.json'), JSON.stringify([{ id: 'a1', t: 'Süt', p: 10, s: 'bim' }]));
  }
  mkdirSync(join(dir, 'data'), { recursive: true });
  writeFileSync(join(dir, 'data/chains.json'), '[]');
  return dir;
};

const run = (dir) => {
  let out = '';
  try { out = execFileSync('node', [gate, 'dist'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { out = String(e.stdout || '') + String(e.stderr || ''); }
  return out;
};

const dead = (out, p) => out.split('\n').some((l) => l.includes('dead link ' + p));

const withIndex = fixture({ index: true });
const ok = run(withIndex);
check('a brand in the index resolves in de', dead(ok, '/de/brand/pinar/'), false);
check('a brand outside the index is still a dead link', dead(ok, '/de/brand/yokmarka/'), true);
rmSync(withIndex, { recursive: true, force: true });

const noIndex = fixture({ index: false });
const bare = run(noIndex);
check('with no brand index nothing resolves', dead(bare, '/de/brand/pinar/'), true);
rmSync(noIndex, { recursive: true, force: true });

console.log(`brandlangs: ${pass} checks passed`);
