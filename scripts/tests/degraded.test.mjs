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

if (fail.length) {
  console.log(`degraded: ${pass} passed, ${fail.length} FAILED`);
  for (const f of fail) console.log('  ' + f);
  process.exit(1);
}
console.log(`degraded: ${pass} checks passed`);
