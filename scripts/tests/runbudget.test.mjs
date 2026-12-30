// The three time limits only work as a set, and nothing checked that the numbers in the
// module are the numbers in the workflow. Run 52617080722 was killed at GitHub's
// 100-minute job timeout inside the Pipeline step: the steps after it never ran, so the
// run that published the catalogue left no line in data/pipeline-runs.jsonl.
// Run: node scripts/tests/runbudget.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JOB_TIMEOUT_MIN, STEP_TIMEOUT_MIN, PASS_BUDGET_MIN, LATEST_PASS_START_MIN, passFits } from '../runbudget.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const wf = readFileSync('.github/workflows/pipeline.yml', 'utf8');
const src = readFileSync('scripts/pipeline.mjs', 'utf8');

// The workflow is the truth about what GitHub will kill; the module has to agree with it.
const jobBlock = wf.slice(0, wf.indexOf('steps:'));
check('the job timeout in the workflow is the module\'s', new RegExp(`timeout-minutes:\\s*${JOB_TIMEOUT_MIN}\\b`).test(jobBlock), true);
const stepAt = wf.indexOf('      - name: Pipeline');
const stepBlock = wf.slice(stepAt, wf.indexOf('- name:', stepAt + 20));
check('the Pipeline step has its own timeout', /timeout-minutes:\s*\d+/.test(stepBlock), true);
check('and it is the module\'s', new RegExp(`timeout-minutes:\\s*${STEP_TIMEOUT_MIN}\\b`).test(stepBlock), true);

// A pass may not start unless it can finish, and the step must die before the job does,
// so the `if: always()` steps that follow it still get to run.
check('a pass fits inside the step', passFits(LATEST_PASS_START_MIN), true);
check('and does not fit a minute later', passFits(LATEST_PASS_START_MIN + 1), false);
check('the step dies before the job', STEP_TIMEOUT_MIN < JOB_TIMEOUT_MIN, true);
check('the pass start line leaves room for the tail', LATEST_PASS_START_MIN + PASS_BUDGET_MIN <= STEP_TIMEOUT_MIN, true);

// The guard is the build's, and the old hard-coded ceiling is gone.
check('the build asks before starting a pass', /passFits\(elapsedMin\)/.test(src), true);
check('no ceiling is hard-coded in the pipeline', /CEILING_MIN/.test(src), false);

// A killed run still records itself: the SIGTERM handler writes the run line, because the
// step that used to do it is the one that never ran.
check('the SIGTERM handler appends the run line', /run\.killed = sig/.test(src), true);
check('and writes the last-run record', /writeLastRun\(\);/.test(src.slice(src.indexOf('run.killed = sig'), src.indexOf('run.killed = sig') + 900)), true);

// The run log has to answer "was that long?" in the log itself, not in the jobs API:
// on 30 Dec it took four API calls to say whether a 70-minute build was normal.
const pipeline = readFileSync(new URL('../pipeline.mjs', import.meta.url), 'utf8');
check('every step prints its duration in minutes or seconds', pipeline.includes('${fmtDur(entry.duration_ms)}'), true);
check('a failed step prints its duration too', /FAIL \$\{name\}\s+\$\{fmtDur/.test(pipeline), true);
check('the run ends with elapsed against the job limit and the headroom', pipeline.includes('of the ${JOB_TIMEOUT_MIN}min job limit') && pipeline.includes('min headroom'), true);
check('the slowest steps are named in the same log', pipeline.includes('slowest steps: '), true);

console.log(`${pass} passed, 0 failed`);
