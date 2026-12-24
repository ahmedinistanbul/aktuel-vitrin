// A machine without sharp must build the site exactly like one with it, minus the
// copied pictures: every card keeps the chain's own URL. The picture step returns the
// same shape either way, and no card may read a thumb record it does not have.
//
// This test pins both halves. It runs the real fallback (AV_NO_SHARP forces it, so a
// box that does have sharp still exercises the path a box without it takes), and it
// reads build.mjs for the two ways that path can break again: a call site that
// destructures something else, and a card that reads th.files without checking th.
import { readFileSync, existsSync, rmSync } from 'node:fs';
import { buildThumbs } from '../thumbs.mjs';

let failures = 0;
const ok = (cond, msg) => { if (!cond) { failures++; console.error('FAIL ' + msg); } };

process.env.AV_NO_SHARP = '1';
const out = '/tmp/nosharp-thumbs-test';
rmSync(out, { recursive: true, force: true });
const r = await buildThumbs([{ id: 'x', url: 'https://example.com/a.jpg' }], out);
ok(r && typeof r === 'object', 'buildThumbs returns an object');
ok(r.map instanceof Map, 'the fallback returns a Map under .map');
ok(r.stats && typeof r.stats === 'object', 'the fallback returns .stats');
for (const k of ['attempted', 'ok', 'failed', 'bytes', 'budgetHit']) ok(r.stats && k in r.stats, 'stats carries ' + k);
ok(r.map.size === 0, 'the fallback copies nothing');
ok(existsSync(out), 'the thumbs directory exists even without sharp');

const src = readFileSync(new URL('../../build.mjs', import.meta.url), 'utf8');
ok(/await buildThumbs\(/.test(src), 'build.mjs still calls the picture step');
ok(/\{\s*map,\s*stats\s*\}\s*=\s*await buildThumbs\(/.test(src), 'the first call destructures { map, stats }');
ok(/res\.map/.test(src) && /res\.stats/.test(src), 'the second call reads res.map and res.stats');

// `th.files` on an undefined th is the crash this file exists to prevent. A read is
// safe when the line itself checks th, or when it sits inside `if (thWide)`, which
// can only be true when th exists.
const lines = src.split('\n');
lines.forEach((line, i) => {
  if (!/th\.files/.test(line)) return;
  const guarded = /th\s*\?|th\s*&&|!th\b|\bif\s*\(\s*th\b/.test(line)
    || /if\s*\(\s*thWide\s*\)/.test(lines.slice(Math.max(0, i - 2), i).join('\n'));
  ok(guarded, 'th.files is guarded: ' + line.trim().slice(0, 90));
});

// The end-to-end half: a real build of a real (small) catalogue on a machine with no
// sharp at all. It runs in seconds because the catalogue is forty offers; what it
// proves is the thing that broke - the build reaches the last page without the image
// library, instead of dying inside the picture step.
import { mkdirSync, cpSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmp = '/tmp/nosharp-build-test';
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
for (const dir of ['scripts', 'site', 'pipeline', 'worker', 'functions']) {
  try { symlinkSync(join(root, dir), join(tmp, dir)); } catch { /* worker is optional */ }
}
cpSync(join(root, 'build.mjs'), join(tmp, 'build.mjs'));
cpSync(join(root, 'data'), join(tmp, 'data'), { recursive: true });
const cat = JSON.parse(readFileSync(join(tmp, 'data', 'offers.json'), 'utf8'));
const list = (cat.offers || cat).slice(0, 40);
writeFileSync(join(tmp, 'data', 'offers.json'), JSON.stringify(cat.offers ? { ...cat, offers: list } : list));
const run = spawnSync('node', ['build.mjs'], { cwd: tmp, encoding: 'utf8', env: { ...process.env, AV_NO_SHARP: '1' } });
ok(run.status === 0, 'a build with no sharp exits 0 (got ' + run.status + '): ' + String(run.stderr || '').split('\n').slice(-3).join(' '));
ok(/built \d+ pages/.test(run.stdout || ''), 'the no-sharp build reported its pages: ' + String(run.stdout || '').split('\n').slice(-1)[0]);
rmSync(tmp, { recursive: true, force: true });

if (failures) { console.error(`nosharp: ${failures} failure(s)`); process.exit(1); }
console.log('nosharp: the build survives a machine without sharp');
