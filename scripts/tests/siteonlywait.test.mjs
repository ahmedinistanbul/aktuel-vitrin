// The site-only wait, and what a wait that runs out is allowed to do.
//
// Measured on run 52462455110 (29 Dec 2026): the site-only waited 45 minutes for pipeline
// 52457810147, gave up, deployed nothing, mailed the owner a failure alert and wrote a
// failure record to main - in a run where nothing was broken. Pipeline runs measured 45 to
// 86 minutes of job time over the two days before, so a 45-minute cap fails by construction.
//
// These assertions read the workflow itself, because that is where both the cap and the
// alert decision live; a number in a comment proves nothing.
import { readFileSync } from 'node:fs';
import { WAIT_CAP_MIN, BUILD_BUDGET_MIN, MARGIN_MIN, jobTimeoutNeeds } from '../workflowbudget.mjs';

let pass = 0;
let fail = 0;
const ok = (name, cond) => { if (cond) pass++; else { fail++; console.log(`FAIL ${name}`); } };

const yml = readFileSync(new URL('../../.github/workflows/site-only.yml', import.meta.url), 'utf8');
const pipeline = readFileSync(new URL('../../.github/workflows/pipeline.yml', import.meta.url), 'utf8');

const capMin = Number((yml.match(/deadline=\$\(\( \$\(date -u \+%s\) \+ (\d+)\*60 \)\)/) || [])[1]);
const pipelineTimeout = Number((pipeline.match(/timeout-minutes: (\d+)/) || [])[1]);

// A cap shorter than a normal pipeline run fails the run it was meant to protect.
ok('site-only: the wait cap is measured in minutes and at least 90', capMin >= 90);
// And the job has to outlive the wait it allows: 95 minutes of waiting plus a 20-minute
// build did not fit in a 100-minute job, and run 52476333927 died proving it.
ok('site-only: the workflow wait cap is the budget cap', capMin === WAIT_CAP_MIN);
ok('site-only: the job timeout leaves room for the wait and the build',
  pipelineTimeout >= 0 && Number((yml.match(/timeout-minutes: (\d+)/) || [])[1]) >= jobTimeoutNeeds());
ok('site-only: the budget itself is the sum of its parts', jobTimeoutNeeds() === WAIT_CAP_MIN + BUILD_BUDGET_MIN + MARGIN_MIN);
ok('site-only: the cap leaves room inside the pipeline own job timeout', capMin < pipelineTimeout);

// Running out of wait is a no-op, not a failure.
ok('site-only: a wait that runs out reports ready=false', /ready=false/.test(yml));
ok('site-only: and does not fail the run', !/waited 45 minutes[\s\S]{0,200}exit 1/.test(yml));
ok('site-only: and a successful wait reports ready=true', /ready=true/.test(yml));
ok('site-only: the build only runs when the wait handed it a slot', /if: steps\.wait\.outputs\.ready == 'true'\n\s+env:/.test(yml));

// No alert and no red record for a wait that ran out.
ok('site-only: the alert decision knows a wait that ran out', /send: !tailAttempted && !isWait/.test(yml));
ok('site-only: a wait that ran out is recorded as skipped, not failed', /result: isWait \? 'skipped' : 'failed'/.test(yml));
ok('site-only: and its record on main says skipped (pipeline in flight)', /skipped \(pipeline in flight\)/.test(yml));
ok('site-only: a skipped run writes no release line', /if: always\(\) && steps\.wait\.outputs\.ready == 'true'/.test(yml));

// The alert still fires for real breakage: the guard must not have disabled it wholesale.
ok('site-only: the alert step still runs on a real failure', /name: Alerts\n\s+if: failure\(\) \|\| cancelled\(\)/.test(yml));

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
