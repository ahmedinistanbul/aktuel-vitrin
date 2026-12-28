// A read that lands while a site-only build is in flight must wait, not fail - and the
// wait must be impossible to mistake for an ingest.
//
// On 28 Dec the vatan firsat capture was pushed while site-only #108 was mid-build. The
// guard refused the dispatch, correctly, and the run went red - which reads as "the read
// is broken" when the read was fine and only the moment was wrong. So the wait is green.
// But a green run that hides a skipped batch is worse than a red one: nobody would learn
// that the batch never went out. Hence this test: the guard exits 0, sets wait=1, writes a
// warning annotation and a run summary that say plainly that no pipeline was dispatched,
// and the dispatch step is gated on that output so a green guard cannot dispatch anyway.
// Run: node scripts/tests/lateguard.test.mjs
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, chmodSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const yml = readFileSync('.github/workflows/late-ingest.yml', 'utf8');
const lines = yml.split('\n');

// Pull the guard's real shell out of the workflow, so the test runs the shipped script.
const start = lines.findIndex((l) => l.trim() === '- name: Wait while a site-only build is in flight');
assert.ok(start > 0, 'the guard step is still in late-ingest.yml');
let end = start + 1;
while (end < lines.length && !/^      - /.test(lines[end])) end++;
const stepLines = lines.slice(start, end);
const runAt = stepLines.findIndex((l) => /^\s+run: \|$/.test(l));
assert.ok(runAt > 0, 'the guard step still has a run block');
const indent = stepLines[runAt].indexOf('run:') + 2;
// The block ends where the indentation drops back to the step level: the comment that
// introduces the next step sits at six spaces, and taking it as shell is how the first
// version of this test ran a half-comment and exited 127.
const body = [];
for (const l of stepLines.slice(runAt + 1)) {
  if (l.trim() !== '' && l.search(/\S/) < indent) break;
  body.push(l.trim() === '' ? '' : l.slice(indent));
}
const script = body.join('\n');

check('the guard step no longer fails the run', /exit 1/.test(script), false);
check('the guard still detects a site-only build in flight',
  script.includes('workflows/site-only.yml/runs'), true);
check('the guard names the skip in an annotation',
  /echo "::warning::[^"]*NOT INGESTED/.test(script), true);
check('the guard writes a run summary',
  script.includes('GITHUB_STEP_SUMMARY'), true);
check('the summary says no pipeline was dispatched',
  script.includes('**No pipeline was dispatched.**'), true);
check('the guard records the wait so the dispatch step can see it',
  script.includes('echo "wait=1" >> "$GITHUB_OUTPUT"'), true);

// The dispatch must not run behind a green guard: a green guard that still dispatched
// would be the exact collision the guard exists to prevent.
const dispatchAt = lines.findIndex((l) => l.trim() === '- name: Dispatch the pipeline once for every chain that owes a read');
assert.ok(dispatchAt > 0, 'the dispatch step is still in late-ingest.yml');
let dispatchIf = '';
for (let i = dispatchAt; i < dispatchAt + 4; i++) if (/^\s+if: /.test(lines[i])) { dispatchIf = lines[i]; break; }
check('the dispatch step is gated on the guard', dispatchIf.includes('steps.siteonly.outputs.wait != \'1\''), true);

// Run the shipped script against a stubbed API, both ways.
const runGuard = (busy) => {
  const dir = mkdtempSync(join(tmpdir(), 'lateguard-'));
  const bin = join(dir, 'bin'); mkdirSync(bin);
  writeFileSync(join(bin, 'curl'), busy
    ? '#!/bin/sh\necho \'{"workflow_runs":[{"status":"in_progress"}]}\'\n'
    : '#!/bin/sh\necho \'{"workflow_runs":[{"status":"completed"}]}\'\n');
  chmodSync(join(bin, 'curl'), 0o755);
  const out = join(dir, 'out'); const summary = join(dir, 'summary'); const chains = join(dir, 'chains.txt');
  writeFileSync(out, ''); writeFileSync(summary, '');
  writeFileSync(chains, 'vatan\n');
  const scriptPath = join(dir, 'guard.sh');
  writeFileSync(scriptPath, script.replace('/tmp/chains.txt', chains));
  let status = 0;
  try {
    execFileSync('bash', [scriptPath], {
      env: { PATH: `${bin}:${process.env.PATH}`, GITHUB_TOKEN: 'x', GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: summary, GITHUB_REPOSITORY: 'o/r' },
      stdio: 'pipe',
    });
  } catch (e) { status = e.status; }
  return { status, out: readFileSync(out, 'utf8'), summary: readFileSync(summary, 'utf8') };
};

const busy = runGuard(true);
check('a site-only build in flight leaves the run green', busy.status, 0);
check('and records the wait', busy.out.trim(), 'wait=1');
check('and the summary names the chain left owed', busy.summary.includes('vatan'), true);
check('and the summary says nothing was dispatched', busy.summary.includes('**No pipeline was dispatched.**'), true);

const idle = runGuard(false);
check('no site-only build: green, no wait recorded', [idle.status, idle.out.trim(), idle.summary], [0, '', '']);

console.log(`late guard: ${pass} checks passed`);
