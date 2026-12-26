// A scheduled run must build current main, and it must not refuse to build the main it
// just resolved because main moved a second later.
//
// On 26 Dec the day's scheduled run opened on 86e83a8 at 05:09:32Z, reset to main at
// 05:09:33Z, and then the guard below fetched main again at 05:09:41Z, found a newer
// commit, and refused the whole cycle. Nothing was read that day: the only reads were
// single-chain dispatches from late-ingest, which never include avon - so avon's last
// read stayed 24 Dec and the site served its prices for a third day. The same guard
// killed the 24 Dec evening run (51623258061).
//
// The guard's job is to refuse a commit that was never main. For a scheduled run that is
// the commit it resolved, pinned in BUILD_SHA; a dispatched run names its ref on purpose
// and keeps the strict comparison against a fresh main.
// Run: node scripts/tests/mainlock.test.mjs
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const yml = readFileSync('.github/workflows/pipeline.yml', 'utf8');

check('the scheduled step pins the commit it resolved',
  yml.includes('echo "BUILD_SHA=$AFTER" >> "$GITHUB_ENV"'), true);
check('the guard reads the pin, and falls back to main when there is none',
  yml.includes('WANT="${BUILD_SHA:-$MAIN_SHA}"'), true);
check('and compares against that, not against a freshly fetched main',
  yml.includes('if [ "$HEAD_SHA" != "$WANT" ]; then'), true);

// The decision itself, run as the shell it is. The pin is what makes a scheduled run
// survive main moving; without it the same inputs fail, which is the behaviour that cost
// a day of reads.
const decide = (env) => {
  const script = 'WANT="${BUILD_SHA:-$MAIN_SHA}"; [ "$HEAD_SHA" = "$WANT" ]';
  try {
    execFileSync('bash', ['-c', script], { env: { PATH: process.env.PATH, ...env }, stdio: 'pipe' });
    return 0;
  } catch (e) { return e.status; }
};

check('a scheduled run whose main moved after the reset still builds',
  decide({ BUILD_SHA: 'aaa', HEAD_SHA: 'aaa', MAIN_SHA: 'bbb' }), 0);
check('a dispatched run on a commit that is not main is still refused',
  decide({ HEAD_SHA: 'aaa', MAIN_SHA: 'bbb' }), 1);
check('a dispatched run on main builds',
  decide({ HEAD_SHA: 'aaa', MAIN_SHA: 'aaa' }), 0);
check('a scheduled run whose worktree is not the commit it pinned is refused',
  decide({ BUILD_SHA: 'aaa', HEAD_SHA: 'ccc', MAIN_SHA: 'aaa' }), 1);

console.log(`main lock: ${pass} checks passed`);
