// The slot watchdog has to fire on the case that has no run to alert on: a scheduled run
// that never started, one GitHub cancelled at minute ten, and one that failed. It also has
// to keep a gate failure out of the reliability count - a run that failed because the data
// was wrong is the schedule working, not failing.
// Run: node scripts/tests/slotwatch.test.mjs
import assert from 'node:assert/strict';
import { closedWindows, judgeWindow, alertFor, SLOTS } from '../slot-watch.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const now = new Date('2026-12-26T17:10:00Z');
const evening = closedWindows({ now, days: 0 }).find((w) => w.slot === 'evening');
check('the evening window of today is closed by 17:10Z', !!evening, true);
check('and it opens a quarter of an hour before the cron', evening.open.toISOString(), '2026-12-26T14:30:00.000Z');
check('and closes 90 minutes after the landing time', evening.closes.toISOString(), '2026-12-26T17:00:00.000Z');
const early = closedWindows({ now: new Date('2026-12-26T16:00:00Z'), days: 0 }).find((w) => w.slot === 'evening');
check('a window that has not closed yet is not judged', early, undefined);
check('both slots are defined', SLOTS.map((s) => s.name), ['morning', 'evening']);

const at = (iso) => ({ created_at: iso });
const run = (over) => ({ id: 1, conclusion: 'success', ...at('2026-12-26T15:15:00Z'), ...over });

// 1. No run at all for the slot: the case nothing else can see.
const none = judgeWindow(evening, []);
check('no run in the window fails the slot', none.ok, false);
check('and says so in words', none.cause, 'no run was created for this slot');
check('and counts as a reliability failure', none.kind, 'reliability');
check('and produces an alert naming the slot', alertFor(none).subject, 'pipeline: the 2026-12-26 evening scheduled run did not finish green');

// 2. A cancelled run: the actor is not recorded by GitHub, so it must not be guessed at.
const cancelled = judgeWindow(evening, [run({ conclusion: 'cancelled', failed_step: 'Pipeline', updated_at: '2026-12-26T15:27:00Z' })]);
check('a cancelled run fails the slot', cancelled.ok, false);
check('and the cause names the step, the minutes and the unknown actor',
  cancelled.cause, 'cancelled at step "Pipeline" after 12 minutes, actor unknown');
check('and no actor is invented', /actor unknown$/.test(cancelled.cause), true);

// 3. A gate or test failure is the data talking, not the schedule.
const gate = judgeWindow(evening, [run({ conclusion: 'failure', failed_step: 'No-sharp build tests' })]);
check('a test failure is labelled a gate failure', gate.kind, 'gate');
check('and is kept out of the reliability count', gate.cause.startsWith('failed at step "No-sharp build tests"'), true);

// 4. A plain failure with no gate in its name is a reliability failure, and carries the error.
const crashed = judgeWindow(evening, [run({ conclusion: 'failure', failed_step: 'Pipeline', error: 'Error: Command failed: node build.mjs' })]);
check('a pipeline crash is a reliability failure', crashed.kind, 'reliability');
check('and the alert carries the error text', crashed.cause.includes('node build.mjs'), true);

// 5. One green run in the window settles it, whatever else happened there.
const green = judgeWindow(evening, [
  run({ id: 11, conclusion: 'cancelled', failed_step: 'Pipeline' }),
  run({ id: 12, conclusion: 'success' }),
]);
check('one green run makes the slot ok', green.ok, true);
check('and it names the run that was green', green.run_id, '12');
check('and there is no alert to send', alertFor(green), null);

// 6. A run created outside the window is not this slot's run: the cron's lateness band is
// what makes the window mean something, and a run from the morning must not settle the
// evening.
const elsewhere = judgeWindow(evening, [run({ created_at: '2026-12-26T04:35:00Z', conclusion: 'success' })]);
check('a run from another slot does not settle this one', elsewhere.ok, false);
check('and it is counted as no run', elsewhere.cause, 'no run was created for this slot');

console.log(`slot watch: ${pass} checks passed`);
