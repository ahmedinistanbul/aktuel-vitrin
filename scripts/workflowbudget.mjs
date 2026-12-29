// How long a job that waits for another run must be allowed to live.
//
// Twice now the numbers were set by hand in two places and disagreed with each other:
// on 29 Dec the site-only waited 45 minutes for a pipeline that takes 45 to 86 (so it
// failed by construction), and when that cap was raised to 95 the job's own 100-minute
// timeout killed it three minutes into the build it had waited all that time to start.
// A number that has to be bigger than another number belongs in one place, with the
// relationship written down, and a test that reads the workflow and checks it.
//
// The workflow cannot import this file, so the test is what keeps the two honest:
// scripts/tests/siteonlywait.test.mjs parses .github/workflows/site-only.yml and fails if
// the job timeout is smaller than what this budget asks for.
export const WAIT_CAP_MIN = 95;      // how long a site-only may wait for an in-flight pipeline
// Measured, not guessed: the site-only's own build step took 66m10s on run 52388608813
// (28 Dec 21:24:32 to 22:30:42) and 42m56s on 52375738377. It runs the same five-pass
// build as the pipeline, so a 20-minute budget for it was the same mistake as the wait
// caps: a number that looked plausible and killed a working run.
export const BUILD_BUDGET_MIN = 70;
export const MARGIN_MIN = 30;        // room for a slow runner and a big catalogue

export const jobTimeoutNeeds = () => WAIT_CAP_MIN + BUILD_BUDGET_MIN + MARGIN_MIN;
