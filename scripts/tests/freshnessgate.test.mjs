// A gate nobody has seen fail is not a gate. This one has to prove both halves: that a
// chain inside its own schedule passes, and that the same chain fails the moment its
// read is older than 1.5x that schedule - including the case the pipeline's own
// freshness misses, a file-fed chain that keeps being merged while its file sits still.
// Run: node scripts/tests/freshnessgate.test.mjs
import assert from 'node:assert/strict';
import { judge, cadenceHours } from '../freshness-gate.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const now = new Date('2026-12-26T12:00:00Z');
const ago = (h) => new Date(now.getTime() - h * 3600000).toISOString();
const one = (cfg, state, file) => judge({ chains: { c: cfg }, stateOf: () => state, fileOf: () => file, now })[0];

check('a daily chain is 24h of cadence', cadenceHours([0, 1, 2, 3, 4, 5, 6]), 24);
check('a weekly chain is 168h of cadence', cadenceHours([1]), 168);
check('a chain with no days is judged weekly', cadenceHours([]), 168);

// Inside the limit: 34h on a 24h chain is 1.42x, still normal - a read on its own
// publication day is allowed to be a day and a half old before the next is due.
check('34h on a daily chain passes', one({ days: [0, 1, 2, 3, 4, 5, 6] }, { last_ok_at: ago(34) }).verdict, 'ok');
// Past it: 40h is 1.67x. Same chain, same shape, only the date moved.
check('40h on a daily chain fails', one({ days: [0, 1, 2, 3, 4, 5, 6] }, { last_ok_at: ago(40) }).verdict, 'overdue');
check('and names the limit it passed', one({ days: [0, 1, 2, 3, 4, 5, 6] }, { last_ok_at: ago(40) }).limit_h, 36);

// The failure the pipeline's own freshness cannot see: a file-fed chain whose state
// says a merge happened an hour ago while the file itself was written four days ago.
const stale = one({ days: [0, 1, 2, 3, 4, 5, 6], file_fed: true }, { last_ok_at: ago(1) }, { read_at: ago(96) });
check('a file-fed chain is judged on the file, not on the merge', stale.verdict, 'overdue');
check('and says which date it used', stale.read_source, 'file');
check('a fresh file passes even when the state is old',
  one({ days: [0, 1, 2, 3, 4, 5, 6], file_fed: true }, { last_ok_at: ago(200) }, { read_at: ago(2) }).verdict, 'ok');

// A chain the pipeline fetches itself has no file: its last successful read is the date.
check('a fetched chain uses its own last read',
  one({ days: [1] }, { last_ok_at: ago(100) }).read_source, 'state');
check('and a weekly chain read 100h ago is fine', one({ days: [1] }, { last_ok_at: ago(100) }).verdict, 'ok');

// A fetched chain whose prices never change is read on every run and merged on none:
// the pipeline skips the write when the fingerprint is the same, so last_ok_at stays at
// the last merge for ever. On 26 Dec that made avon fail this gate on every run while it
// was being read each time. last_read_at is written on the unchanged path too, and it is
// what the gate must judge.
check('a chain read today whose last merge is old passes',
  one({ days: [0, 1, 2, 3, 4, 5, 6] }, { last_ok_at: ago(60), last_read_at: ago(2) }).verdict, 'ok');
check('and it is still a state date, not a file date',
  one({ days: [0, 1, 2, 3, 4, 5, 6] }, { last_ok_at: ago(60), last_read_at: ago(2) }).read_source, 'state');
check('an old read still fails when last_read_at is the old one',
  one({ days: [0, 1, 2, 3, 4, 5, 6] }, { last_ok_at: ago(60), last_read_at: ago(60) }).verdict, 'overdue');

// No read at all is not "old": it is a different verdict, and it fails too.
check('a chain that was never read fails', one({ days: [0, 1, 2, 3, 4, 5, 6] }, {}).verdict, 'never read');
check('a disabled chain is left out', judge({ chains: { c: { days: [1], enabled: false } }, stateOf: () => ({}), fileOf: () => null, now }).length, 0);
check('a paused chain is reported but is not a failure', one({ days: [1], paused: true, paused_reason: 'wholesale flyer' }, {}).verdict, 'paused');
check('and carries its reason', one({ days: [1], paused: true, paused_reason: 'wholesale flyer' }, {}).paused_reason, 'wholesale flyer');

// A date that will not parse is a chain with no date, never an exception.
check('an unparseable read date is never read', one({ days: [1] }, { last_ok_at: 'not a date' }).verdict, 'never read');

console.log(`freshness gate: ${pass} checks passed`);
