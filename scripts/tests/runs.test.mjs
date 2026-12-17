// The status history must tell the truth about each run, including the one that is
// running while the status is built. These are the two cases that matter: a green
// run that reads failed, and a failed run that hides which step failed.
import { runForStatus } from '../ingest/lib.mjs';

let pass = 0;
const fail = [];
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};

const steps = (...results) => results.map((r, i) => ({ step: `step${i + 1}`, result: r, detail: r === 'failed' ? 'boom' : 'fine' }));

// A run that is still in flight: every step fine, `ok` not set yet because the
// status is built before the run ends. This is the one that read "failed" on a
// green run.
check('in-flight green run reads ok', runForStatus({ at: 'x', ok: false, steps: steps('ok', 'ok', 'ok') }).result, 'ok');
check('in-flight green run has no problems', runForStatus({ at: 'x', ok: false, steps: steps('ok', 'ok') }).problems, []);

// A finished green run.
check('finished green run reads ok', runForStatus({ at: 'x', ok: true, steps: steps('ok', 'ok') }).result, 'ok');

// A run with a failed step names it.
const failed = runForStatus({ at: 'x', ok: false, steps: steps('ok', 'failed', 'ok') });
check('failed run reads failed', failed.result, 'failed');
check('failed run names the step', failed.problems, ['step2: boom']);

// A skipped step is not a failure, and a dry run says it is dry.
const dry = runForStatus({ at: 'x', dry: true, steps: steps('ok', 'skipped') });
check('dry run stays ok', dry.result, 'ok');
check('dry run is marked dry', dry.dry, true);
check('skipped step is not a problem', dry.problems, []);

// No steps at all is not a failure either: it is a run that never got going.
check('empty run does not read failed', runForStatus({ at: 'x', ok: false, steps: [] }).result, 'ok');

// A cause the log cannot finish spelling is half a record. The short line must end
// on a word with an ellipsis, and the whole text must ride along in the same entry.
const LONG = 'Cloudflare API error: Your account has reached the free usage limit for this resource, and the write was refused after three retries with backoff. The snapshot for deploy 3b3a5539 was not written, so the deploy record and the API still point at the previous snapshot while the pages are the new build.';
const longRun = runForStatus({
  at: '2026-12-17T13:03:09.925Z',
  steps: [{ step: 'push-snapshot', result: 'failed', detail: LONG.slice(0, 300), detail_full: LONG }],
  duration_ms: 1000,
});
check('short problem says it was cut', longRun.problems[0].endsWith('\u2026'), true);
check('short problem is a real prefix of the cause', LONG.startsWith(longRun.problems[0].replace(/^push-snapshot: /, '').replace(/\u2026$/, '')), true);
check('short problem is shorter than the cause', longRun.problems[0].length < LONG.length, true);
check('full cause is kept in the same entry', longRun.problems_full && longRun.problems_full[0].includes('was not written'), true);
check('full cause is the whole message', longRun.problems_full && longRun.problems_full[0].endsWith('while the pages are the new build.'), true);

if (fail.length) {
  console.error(`${pass} passed, ${fail.length} failed`);
  for (const f of fail) console.error('  ' + f);
  process.exit(1);
}
console.log(`${pass} passed, 0 failed (status history: green, failed and dry runs)`);
