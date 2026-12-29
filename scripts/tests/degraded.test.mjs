// A chain that fails twice in a row is not having a bad day, it is not working, and the
// run has to say so. carrefoursa published nothing for a week while every run called
// itself green; farmasi sits in the store count with nothing behind it.
// Run: node scripts/tests/degraded.test.mjs
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PATHS, bumpFailure, failureCount } from '../ingest/lib.mjs';

let pass = 0;
const fail = [];
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};

const real = PATHS.state;
const dir = mkdtempSync(join(tmpdir(), 'degraded-'));
try {
  PATHS.state = dir;
  const file = join(dir, 'farmasi.json');
  writeFileSync(file, JSON.stringify({ count: 0 }));

  check('a chain with no failures is at zero', failureCount('farmasi'), 0);
  check('one failure is a bad day, not a dead chain', (bumpFailure('farmasi', 'blocked: HTTP 403'), failureCount('farmasi')), 1);

  const st = JSON.parse(readFileSync(file, 'utf8'));
  check('the failure is recorded with its reason', st.last_failure, 'blocked: HTTP 403');
  check('the failure carries a time', typeof st.last_failure_at === 'string' && st.last_failure_at.includes('T'), true);

  bumpFailure('farmasi', 'blocked: HTTP 403');
  check('two failures in a row is a dead chain', failureCount('farmasi') >= 2, true);

  // A good read writes failures: 0, exactly as the merge does.
  const good = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...good, failures: 0, last_failure: null, last_failure_at: null }));
  check('a good read clears it', failureCount('farmasi'), 0);

  // The reason is clipped: a 4,000-character HTML error page is not a log line.
  bumpFailure('farmasi', 'x'.repeat(4000));
  check('the reason is clipped', JSON.parse(readFileSync(file, 'utf8')).last_failure.length, 200);

  // Other chains are untouched.
  check('another chain is still at zero', failureCount('bim'), 0);
} finally {
  PATHS.state = real;
  rmSync(dir, { recursive: true, force: true });
}

// --- the publish floor, and the degraded shape ------------------------------
// Karaca published 30 of the 4,575 offers its page advertises, behind a PARTIAL READ
// line and a status of ok: the flag was computed and the publish went through anyway.
// A chain under 60% of its own advertised total now publishes nothing and shows as
// blocked with both numbers.
import { readFileSync as readSrc } from 'node:fs';
const pipe = readSrc(new URL('../pipeline.mjs', import.meta.url), 'utf8');
check('the floor runs before the build', pipe.indexOf("step('publish-floor'") > 0 && pipe.indexOf("step('publish-floor'") < pipe.indexOf("step('build'"), true);
check('the floor uses the chain\'s own advertised total', /const adv = Number\(st\.advertised\)/.test(pipe), true);
check('and the same 60% line the partial flag used', /count < adv \* 0\.6/.test(pipe), true);
check('a blocked chain publishes no offers', /offers: offers\.filter\(\(o\) => !dropped\.has\(o\.store\)\)/.test(pipe), true);
check('and says both numbers', /read \$\{count\} of \$\{adv\}/.test(pipe), true);

// The status record answers "was this deploy degraded" with a boolean and the chains
// named under it, not with a comma string a reader has to parse.
check('the deploy record carries the boolean', /degraded_any: stale\.length > 0/.test(pipe), true);
check('and the chains by name', /degraded_chains: stale/.test(pipe), true);
check('and the old string stays for existing readers', /degraded: stale\.join\(','\)/.test(pipe), true);
const workerSrc = readSrc(new URL('../../worker/index.js', import.meta.url), 'utf8');
check('the status endpoint exposes degraded.any', /degraded: \{\s*\n\s*any:/.test(workerSrc), true);
check('and degraded.chains', /chains: deploy \? \(Array\.isArray\(deploy\.degraded_chains\)/.test(workerSrc), true);

// The age of a read is shown in the chain's own terms: "read 98 hours ago, expected
// every 168" is judgeable, where "stale" alone is an argument. The rule itself - stale
// at the freshness gate's own limit, 1.5x the chain's schedule - lives in freshness.mjs
// and is not repeated here or in the worker.
const freshSrc = readSrc(new URL('../ingest/freshness.mjs', import.meta.url), 'utf8');
check('stale uses the gate cadence', /cadenceHours\(days\) \* LIMIT/.test(freshSrc), true);
check('and the gate limit decides it', /ageHours > limitHours/.test(freshSrc), true);
check('the status row carries the cycle length', /cycle_hours:/.test(workerSrc), true);
check('and the age in its own terms', /read \$\{Math\.round\(\(now - new Date\(c\.last_ok_at\)\) \/ 36e5\)\} hours ago, expected every/.test(workerSrc), true);

if (fail.length) {
  console.log(`degraded: ${pass} passed, ${fail.length} FAILED`);
  for (const f of fail) console.log('  ' + f);
  process.exit(1);
}
console.log(`degraded: ${pass} checks passed`);
