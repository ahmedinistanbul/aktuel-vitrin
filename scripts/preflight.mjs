// Every gate, on a build you made here, before anyone spends a dispatch.
//
// The last five dispatches each met a different gate: dist-gate on a 29,406-URL sitemap,
// asset-gate on 558 pictures, r2-images on a request that threw, asset-gate again on 843
// pictures the bucket now serves, visitor-gate on 3,178 of the same. Each one was a real
// defect and each cost a 90-minute run to discover, because the only place the gates ran
// was inside the workflow.
//
// This runs the same gates the run runs, in the same order, on a local build: no Cloudflare
// token, no bucket, no deploy, no network beyond what the build itself fetches.
//
//   node scripts/preflight.mjs            # build one language, then gate it
//   node scripts/preflight.mjs --no-build # gate the dist/ that is already here
//   node scripts/preflight.mjs --keep     # leave the pictures in dist afterwards
//
// The picture step is simulated, not skipped: every picture the build wrote is listed in
// data/r2-keys.txt exactly as r2-images would list it, and then removed from dist exactly as
// --delete-after removes it. That is the state the run's gates meet, and the state a gate
// that only knows about dist fails on.
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { distGate } from './distgate.mjs';
import { assetGate } from './assetgate.mjs';
import { SIZE_LIMIT, filesBySize, mib } from './sizegate.mjs';
import { loadBucket, KEYS_FILE } from './assetexists.mjs';
import { copyStaticAssets } from './staticassets.mjs';

const args = process.argv.slice(2);
const BUILD = !args.includes('--no-build');
const KEEP = args.includes('--keep');
const DIST = 'dist';
const ROOT = join(DIST, 'assets');
const PICTURE_DIRS = ['thumbs', 'vatan', 'kim', 'hakmarexpress', 'onurmarket', 'metro'];
const isPicture = (f) => /\.(webp|jpe?g|png|avif)$/i.test(f);

const lines = [];
const REPORT = 'preflight-report.txt';
const say = (ok, name, detail) => {
  const line = `${ok ? 'ok  ' : 'FAIL'} ${name}: ${detail}`;
  console.log(line);
  lines.push(line);
  // Also on disk: the workflow's summary step reads the gates this run actually ran, rather
  // than running them a second time on a tree the first run already changed.
  try { writeFileSync(REPORT, lines.join('\n') + '\n'); } catch { /* a report that cannot be written is not a failed gate */ }
};

if (BUILD) {
  console.log('preflight: building one language (PAGES=ar node build.mjs)');
  const r = spawnSync('node', ['build.mjs'], { stdio: 'inherit', env: { ...process.env, PAGES: 'ar' } });
  if (r.status !== 0) { say(false, 'build', `build.mjs exited ${r.status}`); report(); }
  say(true, 'build', 'one language built');
}

// The files the build does not write, copied by the same function the pipeline calls: a
// pre-flight that skips this step reports /assets/sheets.js as a dead link the run never has.
const staticCopied = copyStaticAssets(DIST);
say(true, 'static-assets', `${staticCopied.copied} file(s) copied into ${DIST}/assets${staticCopied.why ? ` (${staticCopied.why})` : ''}`);

// The picture step, simulated: the keys the bucket would hold, then the tree without them.
const pictures = [];
for (const d of PICTURE_DIRS) {
  const dir = join(ROOT, d);
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isFile() && isPicture(f)) pictures.push(p);
  }
}
if (!pictures.length) {
  say(true, 'pictures', 'none in dist: the picture step has nothing to move, and the gates see the tree as it is');
} else {
  const prefix = String(process.env.R2_PREFIX || 'oferta').replace(/^\/+|\/+$/g, '');
  const keys = pictures.map((p) => `${prefix}/assets/${relative(ROOT, p).split('\\').join('/')}`);
  writeFileSync(KEYS_FILE, keys.join('\n') + '\n');
  if (!KEEP) for (const p of pictures) { try { rmSync(p); } catch { /* one file */ } }
  say(true, 'pictures', `${pictures.length} picture(s) listed in ${KEYS_FILE} as uploaded${KEEP ? ' and left in dist (--keep)' : ' and removed from dist, as --delete-after does'}`);
}

const bucket = loadBucket();

const gate = (name, fn) => {
  try { say(true, name, fn()); } catch (e) { say(false, name, String((e && e.message) || e)); }
};

// The deploy's size gate, here: Cloudflare Pages refuses a file over 25 MiB and it refuses
// it at the deploy, so the run that discovers it has already built for an hour - which is
// how run 53190511345 died on a 31.9 MiB build intermediate. Run against the tree the
// deploy would upload (after the picture step), the same line the pipeline applies.
gate('size-gate', () => {
  const files = filesBySize(DIST);
  if (!files.length) throw new Error(`no files in ${DIST} to measure`);
  const over = files.filter((f) => f.size > SIZE_LIMIT);
  if (over.length) {
    throw new Error(`${over.length} file(s) over the ${SIZE_LIMIT / 1048576} MiB line Cloudflare Pages refuses at 25: ${over.map((f) => `${f.path} = ${mib(f.size)}`).join(', ')}. A file no visitor asks for does not belong in ${DIST}; one they do is served compressed.`);
  }
  return `${files.length} file(s), largest ${mib(files[0].size)} ${files[0].path}, line ${SIZE_LIMIT / 1048576} MiB`;
});

gate('dist-gate', () => distGate({ dist: DIST }));
gate('asset-gate', () => {
  const r = assetGate({ dist: DIST, functions: 'functions', bucket });
  if (r.missing.length) {
    const named = r.missing.slice(0, 6).map((m) => `${m.path} (${m.why})`).join(', ');
    throw new Error(`${r.missing.length} asset(s) named on a page are neither in ${DIST} nor in the bucket: ${named}`);
  }
  return `${r.injected.length} injected and ${r.refs.length} referenced asset(s) resolve, ${r.fromBucket.length} from the bucket, ${r.pagesChecked} of ${r.pagesTotal} page(s)`;
});

const runGate = (name, argv) => {
  const r = spawnSync('node', argv, { encoding: 'utf8' });
  const out = String(r.stdout || '') + String(r.stderr || '');
  const last = out.trim().split('\n').filter((l) => /^(ok |FAIL|render gate|visitor gate)/.test(l)).pop() || 'no output';
  say(r.status === 0, name, last.replace(/^(ok|FAIL)\s+\w[\w-]*:\s*/, ''));
  if (r.status !== 0) for (const l of out.trim().split('\n').slice(-12)) console.log('       ' + l);
};
if (existsSync(join(DIST, 'index.html'))) {
  runGate('render-gate', ['scripts/render-gate.mjs', DIST]);
  runGate('visitor-gate', ['scripts/visitorgate.mjs', DIST]);
} else {
  say(false, 'render-gate', `no ${DIST}/index.html to gate`);
}

function report() {
  const failed = lines.filter((l) => l.startsWith('FAIL'));
  console.log(`\npreflight: ${lines.length - failed.length} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
}
report();
