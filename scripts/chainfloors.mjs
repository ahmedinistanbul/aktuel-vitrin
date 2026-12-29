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
// A chain can shrink for real reasons that are not a broken read, and the owner decides
// those one chain at a time: `allowed` maps a chain to the sentence that says why, and a
// chain in it passes the floor while being named in the run line. It is not a switch
// anybody can flip for the whole catalogue - there is no global form of it, and a chain
// with no sentence in the file is judged exactly as before.
export function evaluateFloors(rows, today, opts = {}) {
  const pct = opts.pct ?? FLOOR_PCT;
  // A chain whose catalogue is meant to halve - Hakmar's flyers start on different days
  // and run a week, so two ending in one week takes the catalogue from 208 to 104 - is
  // held to its own percentage rather than to 80%. This is not an exemption: the chain is
  // still judged, on the floor its own rhythm actually produces, and a read that returns
  // 60 rows against that floor still stops the run. A per-run pass in data/drop-allow.json
  // was the wrong tool: it would have waived the floor for that chain for ever, and the
  // next genuinely broken read would have walked through it.
  const pctFor = typeof opts.pctFor === 'function' ? opts.pctFor : () => pct;
  const minDays = opts.minWorkingDays ?? MIN_WORKING_DAYS;
  const allowed = opts.allowed || {};
  const floors = {};
  const fails = [];
  const allowedToday = [];
  for (const [chain, n] of Object.entries(today)) {
    const series = rows.map((r) => (r.counts || {})[chain] || 0);
    const worked = series.filter((x) => x > 0);
    floors[chain] = worked.length ? Math.min(...worked) : n;
    if (worked.length < minDays) continue;
    const floor = floors[chain];
    const own = Number(pctFor(chain));
    const chainPct = Number.isFinite(own) && own > 0 ? own : pct;
    if (n < (floor * chainPct) / 100) {
      const line = `${chain}: ${n} today, floor ${floor} over ${worked.length} working days${chainPct === pct ? '' : ` at its own ${chainPct}%`}, last ${series.length} days ${series.join(' ')}`;
      if (allowed[chain]) allowedToday.push(`${line} - allowed: ${allowed[chain]}`);
      else fails.push(line);
    }
  }
  return { floors, fails, allowedToday };
}
