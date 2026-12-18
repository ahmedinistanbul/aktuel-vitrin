// Read age against each chain's own cadence.
//
// The site's promise is that a price was read when the page says it was read. A
// chain that has missed more than one of its own publication days is stale: its
// prices are still shown, because a frozen site helps nobody, but they are marked
// and they are recorded as degraded.
//
// The only inputs are the chain's configured days and the last successful read in
// data/state/<chain>.json. Nothing here estimates a price or invents a date.
import { readFileSync } from 'node:fs';

const DAY_MS = 86400000;
export const iso = (v) => String(v || '').slice(0, 10);
// A catalogue day is a Turkish day. In UTC, everything between midnight and 03:00
// Istanbul belongs to the previous date, so an offer that expired yesterday still
// counts as live for those three hours and a read at 02:40 is filed as the day
// before. Built from formatToParts rather than a locale's own order: on a small-ICU
// Node, en-CA returns 12/18/2026, which would parse as nothing and silently make
// freshness under-report.
export const istDay = (d = new Date()) => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const get = (k) => (p.find((x) => x.type === k) || {}).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
};
// A timestamp that will not parse gives null, not an exception: one bad last_ok_at
// must degrade one row, never stop a build.
export const istDayOf = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? null : istDay(d); };
const day = (v) => new Date(iso(v) + 'T12:00:00Z');

// Scheduled days in (fromIso, toIso], counted on whole calendar days.
export function cyclesBetween(days, fromIso, toIso) {
  if (!fromIso || !toIso) return 0;
  let n = 0;
  const from = day(fromIso).getTime();
  const to = day(toIso).getTime();
  for (let t = from + DAY_MS; t <= to; t += DAY_MS) {
    const dow = new Date(t).getUTCDay();
    if (days.includes(dow)) n++;
  }
  return n;
}

// The most recent scheduled day on or before today.
export function expectedReadDate(days, todayIso) {
  const today = day(todayIso);
  for (let i = 0; i < 8; i++) {
    const d = new Date(today.getTime() - i * DAY_MS);
    if (days.includes(d.getUTCDay())) return d.toISOString().slice(0, 10);
  }
  return todayIso;
}

// STALE_AS=chain:iso[,chain:iso] lets a dry run prove the stale path without
// touching a state file. It is read by the build, the status step and the alert.
export function overrideMap(env = process.env) {
  const m = new Map();
  for (const part of String(env.STALE_AS || '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const [id, date] = part.split(':');
    // "never" is the case where a read has not run at all, which is not the same as
    // a read that ran and failed: there is no date to show and nothing to trust.
    if (id && date) m.set(id, date);
  }
  return m;
}

export function chainFreshness({ chains, stateOf, todayIso, override }) {
  const out = [];
  for (const [id, cfg] of Object.entries(chains || {})) {
    if (!cfg || cfg.enabled === false) continue;
    const days = (cfg.days || []).slice().sort((a, b) => a - b);
    if (!days.length) continue;
    const st = stateOf(id) || {};
    const forced = override && override.get(id);
    const lastReadAt = forced === 'never' ? null : forced ? forced + 'T00:00:00.000Z' : (st.last_ok_at || null);
    const lastReadDate = lastReadAt ? istDayOf(lastReadAt) : null;
    const expected = expectedReadDate(days, todayIso);
    const neverRead = !lastReadDate;
    const missedCycles = neverRead ? null : cyclesBetween(days, lastReadDate, todayIso);
    // More than one missed cycle is stale. One missed day can be a late run or a
    // chain that published nothing; two in a row is a read that did not happen.
    const stale = neverRead ? true : missedCycles >= 2;
    out.push({
      chain: id,
      days,
      last_read_at: lastReadAt,
      last_read_date: lastReadDate,
      expected_read_date: expected,
      missed_cycles: missedCycles,
      never_read: neverRead,
      stale,
      forced: Boolean(forced),
      count: st.count || 0,
    });
  }
  return out;
}

export function freshnessFromDisk(root = '.') {
  const read = (p, f) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return f; } };
  const chains = read(root + '/data/chains.json', {});
  const stateOf = (id) => read(root + '/data/state/' + id + '.json', {});
  const todayIso = istDay();
  return chainFreshness({ chains, stateOf, todayIso, override: overrideMap() });
}
