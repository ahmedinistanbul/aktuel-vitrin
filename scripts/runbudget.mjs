// The three time limits a run lives inside, in one place, because they only work as a
// set and the comment that used to hold them said the opposite of the truth: it claimed
// "the workflow's shell timeout is 85 minutes; the job's is 90" when there was no shell
// timeout at all and the job's was 100.
//
// What went wrong on 30 Dec, run 52617080722: the build took the run past GitHub's
// 100-minute job timeout. GitHub killed the job inside the Pipeline step, so the steps
// after it - the one that commits data/pipeline-runs.jsonl and the freshness gate - never
// ran. The run that published 29,523 offers left no line in the run log at all, and the
// site's own history had a hole where its biggest run should be. The pipeline's internal
// ceiling (85) never fired, because it only printed a warning; nothing stopped it.
//
// The limits, outermost last:
//
//   LATEST_PASS_START_MIN  a language pass may not start after this
//   STEP_TIMEOUT_MIN       GitHub kills the Pipeline step here, the job lives on
//   JOB_TIMEOUT_MIN        GitHub kills the whole job here - nothing after it runs
//
// The order matters more than the values: a step timeout below the job timeout is what
// keeps the `if: always()` steps alive, and a pass start line below the step timeout is
// what stops a pass from being cut in half.
export const JOB_TIMEOUT_MIN = 100;      // .github/workflows/pipeline.yml, jobs.pipeline
export const STEP_TIMEOUT_MIN = 94;      // .github/workflows/pipeline.yml, the Pipeline step
// The longest single language pass measured on a full catalogue: ar 739s, en 720s,
// tr 721s, ru 728s, sitemap 719s on 30 Dec. Rounded up, with room for a catalogue that
// grows before this number is looked at again.
export const PASS_BUDGET_MIN = 13;
export const LATEST_PASS_START_MIN = STEP_TIMEOUT_MIN - PASS_BUDGET_MIN;

export function passFits(elapsedMin) {
  return elapsedMin + PASS_BUDGET_MIN <= STEP_TIMEOUT_MIN;
}
