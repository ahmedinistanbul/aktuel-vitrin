// The watchdog must tell three states apart: a day with no run, a run that is working,
// and a run that has been working too long. On 27 Dec it could not, and was one dry run
// away from mailing five chains whose run was 53 minutes in.
// Run: node scripts/tests/alertrunning.test.mjs
import assert from 'node:assert';
import { runState } from '../alert.mjs';

let pass = 0;
const check = (name, actual, expected = true) => { assert.deepStrictEqual(actual, expected, name); pass++; };
const NOW = new Date('2026-12-27T09:25:00+03:00').getTime();
const run = (over) => ({ id: 1, status: 'completed', conclusion: 'success', created_at: '2026-12-27T03:00:00Z', ...over });

// 1. A run in flight is not a missing run, however long the day has been going.
const working = runState([run({ id: 11, status: 'in_progress', conclusion: null, created_at: '2026-12-27T05:33:00Z' })], NOW);
check('a working run is seen as running', working.running.length, 1);
check('and it is not called stuck before 90 minutes', working.stuck.length, 0);

// 2. The same run after 90 minutes is stuck, and stuck is its own email.
const late = runState([run({ id: 11, status: 'in_progress', conclusion: null, created_at: '2026-12-27T04:00:00Z' })], NOW);
check('90 minutes in, the run is stuck', late.stuck.length, 1);
check('the stuck report carries the run id', late.stuck[0].id, 11);
check('and its own minutes', late.stuck[0].minutes >= 90, true);
check('a stuck run is still a running run', late.running.length, 1);

// 3. Nothing in flight and a success today: nothing to say.
const done = runState([run({})], NOW);
check('a finished success is not running', done.running.length, 0);
check('and counts as a success today', done.lastOkToday, true);

// 3b. The day comes from the clock the function was given. Two days on, that same
// success is not today's, and the box's own date must not decide it: this check failed
// on the UTC runner for the last three hours of every Istanbul day.
const later = runState([run({})], new Date('2026-12-29T09:25:00+03:00').getTime());
check('a success two days ago is not a success today', later.lastOkToday, false);

// 4. Nothing in flight and no success today: the day really has no run.
const none = runState([run({ conclusion: 'failure' })], NOW);
check('a failed run is not running', none.running.length, 0);
check('and is not a success today', none.lastOkToday, false);

// 5. Queued counts as in flight: the run exists and has not started.
const queued = runState([run({ status: 'queued', conclusion: null, created_at: '2026-12-27T06:20:00Z' })], NOW);
check('a queued run is in flight', queued.running.length, 1);

// 6. Garbage from the API is not a running run.
check('no runs is no run', runState([], NOW).running.length, 0);
check('a null list is no run', runState(null, NOW).running.length, 0);

console.log(`alertrunning: ${pass} checks passed`);
