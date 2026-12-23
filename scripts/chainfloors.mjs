// The per-chain floor rule, on its own so it can be tested without running a pipeline.
//
// Why it exists, measured 23 Dec 2026 over seven days of published snapshots: the old
// guard refused a publish when 2% of the whole live catalogue had no trace in the build.
// Ordinary rotation is 1.26% a day, so the line fired on healthy days - three builds
// died on it in one morning - while the day it should have fired it slept: macrocenter
// published 468 rows against its own 943 on 21 Dec, half a catalogue, and 498 of 16,000
// live was only 3%.
//
// The unit that breaks is a chain, so the unit that is checked is a chain.
//
//   floor   the lowest count that chain reached on a day it actually returned rows.
//           Not the lowest over every day: migros is read Tuesday and Friday and sok on
//           Wednesday, so a zero on any other day is the calendar, not a failure.
//   80%     a chain more than 20% below its own floor fails the run. The 50% macrocenter
//           published is the fault itself; the threshold has to sit clear of it.
//   three   a chain needs three working days before the rule applies, or every new chain
//           stops the build for its first two.

export const FLOOR_PCT = 80;
export const MIN_WORKING_DAYS = 3;

// `rows` are the days BEFORE today. Today is never part of its own floor: a chain that
// falls to half its catalogue would otherwise set the floor to that half and pass itself,
// which is the exact failure this rule exists to catch (caught by the test, 23 Dec 2026).
export function evaluateFloors(rows, today, opts = {}) {
  const pct = opts.pct ?? FLOOR_PCT;
  const minDays = opts.minWorkingDays ?? MIN_WORKING_DAYS;
  const floors = {};
  const fails = [];
  for (const [chain, n] of Object.entries(today)) {
    const series = rows.map((r) => (r.counts || {})[chain] || 0);
    const worked = series.filter((x) => x > 0);
    floors[chain] = worked.length ? Math.min(...worked) : n;
    if (worked.length < minDays) continue;
    const floor = floors[chain];
    if (n < (floor * pct) / 100) {
      fails.push(`${chain}: ${n} today, floor ${floor} over ${worked.length} working days, last ${series.length} days ${series.join(' ')}`);
    }
  }
  return { floors, fails };
}
