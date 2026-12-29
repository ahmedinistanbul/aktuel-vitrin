// Every test the two gates run, in one command, generated from the workflow files.
//
// Why this exists: on 29 Dec the 07:35 pipeline died at step 40 on a test I had never
// run. I was running the 25 tests I knew about from memory, and the pipeline runs 39 -
// offeralts was in neither list of mine, and it still asserted the pre-Turkish x-default.
// The site went a day without a deploy for a one-line assertion nobody had updated.
//
// So the list is not written by hand anywhere any more: this script reads the workflows
// and runs exactly what they run. If a gate gains a test, this picks it up the same day;
// if this file and the workflows ever disagree, the workflows win.
//
// A pre-push hook runs it: scripts/hooks/pre-push, enabled once per clone with
//   git config core.hooksPath scripts/hooks
// A rule that depends on remembering it is not a rule.
//
//   node scripts/tests/run-pipeline-tests.mjs          # everything both gates run
//   node scripts/tests/run-pipeline-tests.mjs pipeline # only what the pipeline runs
//   node scripts/tests/run-pipeline-tests.mjs ci       # only what ci runs
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const GATES = {
  pipeline: '.github/workflows/pipeline.yml',
  ci: '.github/workflows/ci.yml',
};
const only = process.argv[2];
if (only && !GATES[only]) {
  console.error(`unknown gate "${only}" - use one of: ${Object.keys(GATES).join(', ')}`);
  process.exit(2);
}

// The order a gate runs its tests in, deduped within that gate.
const testsOf = (file) => {
  const yml = readFileSync(file, 'utf8');
  const seen = new Set();
  const out = [];
  for (const m of yml.matchAll(/node\s+(scripts\/tests\/[A-Za-z0-9._-]+\.test\.mjs)/g)) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push(m[1]);
  }
  return out;
};

const gates = only ? [only] : Object.keys(GATES);
const plan = [];
const seen = new Set();
for (const g of gates) {
  for (const t of testsOf(GATES[g])) {
    if (seen.has(t)) continue;
    seen.add(t);
    plan.push({ test: t, gates: [] });
  }
}
// Record which gates cover each test, so a failure says whether it blocks a deploy.
for (const p of plan) p.gates = gates.filter((g) => testsOf(GATES[g]).includes(p.test));

const missing = plan.filter((p) => !existsSync(p.test));
if (missing.length) {
  console.error(`the workflows name tests that do not exist:\n  ${missing.map((m) => m.test).join('\n  ')}`);
  process.exit(2);
}

// ci.yml installs postcss for the stylesheet test and nothing else installs it; a box
// without it fails css.test.mjs with ERR_MODULE_NOT_FOUND, which reads like a broken
// stylesheet. Say what to run instead of letting it look like a real failure.
const hasPostcss = spawnSync(process.execPath, ['-e', "require('postcss')"], { encoding: 'utf8' }).status === 0;
if (!hasPostcss) {
  console.log('postcss is not installed: css.test.mjs will fail. Run, once per box:');
  console.log('  npm install --prefix .css-deps postcss@^8.5.35 --no-audit --no-fund && mkdir -p node_modules && cp -r .css-deps/node_modules/. node_modules/\n');
}

console.log(`${plan.length} test(s) from ${gates.join(' + ')}\n`);
const failed = [];
for (const p of plan) {
  const r = spawnSync(process.execPath, [p.test], { encoding: 'utf8', timeout: 180000 });
  if (r.status === 0) {
    console.log(`PASS ${p.test.replace('scripts/tests/', '')}`);
  } else {
    failed.push(p);
    console.log(`FAIL ${p.test.replace('scripts/tests/', '')}  [${p.gates.join(',')}]`);
    const tail = `${r.stdout || ''}${r.stderr || ''}`.trim().split('\n').slice(-6);
    for (const l of tail) console.log(`     ${l}`);
  }
}
console.log(`\n${plan.length - failed.length}/${plan.length} passed`);
if (failed.length) {
  console.log(`failing: ${failed.map((f) => f.test.replace('scripts/tests/', '')).join(', ')}`);
  process.exit(1);
}
