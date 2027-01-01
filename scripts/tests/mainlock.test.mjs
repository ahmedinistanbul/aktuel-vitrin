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
check('and the rule it is compared by is scripts/buildguard.sh',
  yml.includes('bash scripts/buildguard.sh "$HEAD_SHA" "$WANT" "$MAIN_SHA"'), true);

// The decision itself is proved in scripts/tests/buildguard.test.mjs, in a real git
// repository, because ancestry is a question only git can answer: the synthetic SHAs this
// file used to compare were never ancestors of anything, so they could not tell a run that
// was ahead of its pin from one that was on a branch that was never main.
//
// What this file owns is the pin: a scheduled run decides what to build from the commit it
// resolved (BUILD_SHA), not from a main it fetches again a second later.
console.log(`main lock: ${pass} checks passed`);
