// Read age against each chain's own cadence.
//
// The site's promise is that a price was read when the page says it was read. A
// chain whose read is older than the pipeline's own limit (1.5x its schedule) is
// stale: its prices are still shown, because a frozen site helps nobody, but they
// are marked and they are recorded as degraded.
//
// One threshold, not three. Until 29 Dec this file called a chain stale only after
// it had missed two whole publication days, while the freshness gate failed a run at
// 1.5x the schedule and the product card drew its own 48-hour bar. On that day cagri
// sat at 46 hours - two cycles late, seven failed reads - with `stale: false` in the
// public status feed, because 28 Dec to 29 Dec is a single missed day. The gate is the
// promise the pipeline makes, so the flag is computed from the gate's own limit now,
// and missed_cycles stays as the display figure it always was.
//
// The only inputs are the chain's configured days and the last successful read in
// data/state/<chain>.json. Nothing here estimates a price or invents a date.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { cadenceHours, LIMIT } from '../freshness-gate.mjs';
import { holdsByStore } from '../hold.mjs';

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

export function chainFreshness({ chains, stateOf, todayIso, override, fileOf, holds = null, rowsOf = null }) {
  const out = [];
  for (const [id, cfg] of Object.entries(chains || {})) {
    if (!cfg || cfg.enabled === false) continue;
    const days = (cfg.days || []).slice().sort((a, b) => a - b);
    // A store with a state file but no published cadence is not silently dropped: it
    // appears in the report with the date it was last read and no verdict, because a
    // missed cycle cannot be judged against a schedule nobody configured.
    if (!days.length && !cfg.cadence_unknown) continue;
    const st = stateOf(id) || {};
    // A paused chain is off the site by a decision, not by a fault, so it cannot be
    // late: on 27 Dec the alert was reporting Metro stale every day while its rows were
    // deliberately held back. The reason travels with the row, so a pause never reads as
    // a failure and a pause with no reason still shows as one.
    if (cfg.paused === true) {
      out.push({
        chain: id, days,
        last_read_at: st.last_read_at || st.last_ok_at || null,
        last_read_date: null, expected_read_date: null, missed_cycles: null,
        never_read: false, stale: false,
        paused: true, paused_reason: cfg.paused_reason || null,
        cadence_unknown: !days.length, forced: false,
        // The count is what the SITE publishes, which for a paused chain is nothing: the
        // page drops its rows. What the last read found stays on the row as
        // last_read_count, so the number is not lost. (Restored 30 Dec: 1d02c91 dropped
        // it by accident while adding the file-fed precedence, and ci went red on it.)
        count: 0, last_read_count: st.count || 0,
      });
      continue;
    }
    // last_ok_at only moves when a read is MERGED and something changed, so a chain
    // whose prices are stable (avon: 808 rows re-dated on every run) kept reading as
    // days stale. last_read_at is written on every successful read; last_ok_at stays
    // as the fallback for state written before that key existed. scripts/freshness-gate.mjs
    // already reads the pair this way.
    const forced = override && override.get(id);
    // The file a file-fed reader wrote is the read, exactly as the freshness gate reads
    // it. Judging those chains on the state file made the flag disagree with the gate:
    // on 30 Dec vestel's file was written at 04:11 and its state still said 27 Dec, so
    // the gate passed while the status page called a chain read this morning stale.
    const fileFed = cfg.file_fed === true;
    const fileRec = fileOf ? fileOf(id) : null;
    const fileRead = fileRec && fileRec.read_at ? fileRec.read_at : null;
    const stateRead = st.last_read_at || st.last_ok_at || null;
    // A held chain serves the rows of its last good read, so the date on its prices is the
    // hold's read date and not the state's merge date: reporting the state is how the
    // status feed called macrocenter "read 27 Dec" while the rows it served were from
    // 19 Dec - the avon and cagri defect with the number on the wrong event. A hold
    // outranks both files, because neither of them is the date on the prices.
    const held = holds && holds.get(id);
    const heldApplies = Boolean(held && held.verdict && held.verdict.applies);
    const heldAt = heldApplies ? (held.hold.last_ok_at || held.hold.held_at || null) : null;
    // The date on the prices, not the date on the read. Measured 30 Dec: macrocenter's
    // state said it was read on 27 Dec and every one of the 943 rows it published was
    // stamped 19 Dec, so the status called a chain with no new data since 19 Dec "57.6h
    // old". A read that returns nothing new is not freshness, and the number that matters
    // is the newest row the chain actually publishes. A quiet chain is not punished by
    // this: if the read genuinely found unchanged prices it re-stamps the rows and the
    // number follows them.
    const rowRead = rowsOf ? rowsOf(id) : null;
    const lastReadAt = heldAt || (forced === 'never' ? null : forced ? forced + 'T00:00:00.000Z' : (rowRead || (fileFed ? (fileRead || stateRead) : (stateRead || fileRead))));
    const lastReadDate = lastReadAt ? istDayOf(lastReadAt) : null;
    const expected = expectedReadDate(days, todayIso);
    const neverRead = !lastReadDate;
    const judged = days.length > 0;
    const missedCycles = !judged || neverRead ? null : cyclesBetween(days, lastReadDate, todayIso);
    // The pipeline's own limit, not a second opinion: a chain is stale exactly when the
    // freshness gate would call it overdue. cadenceHours() falls back to a weekly
    // cadence for a store with no configured days, which is how the gate judges it too.
    const limitHours = cadenceHours(days) * LIMIT;
    const ageHours = lastReadAt ? (Date.now() - new Date(lastReadAt).getTime()) / 3600000 : null;
    const stale = neverRead ? true : ageHours === null || Number.isNaN(ageHours) ? false : ageHours > limitHours;
    out.push({
      chain: id,
      days,
      last_read_at: lastReadAt,
      read_source: rowRead ? 'rows' : (fileFed && fileRead ? 'file' : (stateRead ? 'state' : (fileRead ? 'file' : null))),
      last_read_date: lastReadDate,
      expected_read_date: expected,
      missed_cycles: missedCycles,
      never_read: neverRead,
      stale,
      limit_hours: limitHours,
      age_hours: ageHours === null || Number.isNaN(ageHours) ? null : Math.round(ageHours * 10) / 10,
      cadence_unknown: !judged,
      forced: Boolean(forced),
      // The hold travels with the row: what it serves, since when, and why - and the state
      // of any hold on this chain, so a hold that has expired is visible as one.
      held: heldApplies,
      held_since: heldApplies ? (held.hold.held_at || null) : null,
      held_offers: heldApplies ? held.hold.count : null,
      held_reason: heldApplies ? (held.hold.reason || null) : null,
      hold_state: held ? held.verdict.kind : null,
      hold_limit_hours: held ? held.verdict.limit_h : null,
      count: st.count || 0,
    });
  }
  return out;
}

// The newest read stamp among the rows a chain publishes. Read once per call, not once per
// chain: data/published.json is the largest file the pipeline writes.
export function publishedRowDates(root = '.') {
  const map = new Map();
  let snap = null;
  try { snap = JSON.parse(readFileSync(root + '/data/published.json', 'utf8')); } catch { return map; }
  for (const o of (snap && Array.isArray(snap.offers) ? snap.offers : [])) {
    if (!o || !o.store || !o.read_at) continue;
    const t = Date.parse(o.read_at);
    if (Number.isNaN(t)) continue;
    const prev = map.get(o.store);
    if (prev === undefined || t > prev) map.set(o.store, t);
  }
  const iso = new Map();
  for (const [k, t] of map) iso.set(k, new Date(t).toISOString());
  return iso;
}

export function freshnessFromDisk(root = '.') {
  const read = (p, f) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return f; } };
  const chains = read(root + '/data/chains.json', {});
  // Every store that has been read gets a row. Yunus and Tarım Kredi are read from
  // their own sites and the market-price feed, so they have state but no entry in
  // chains.json - and they were missing from the status page entirely.
  let stateFiles = [];
  try { stateFiles = readdirSync(root + '/data/state').filter((f) => f.endsWith('.json')); } catch { stateFiles = []; }
  for (const f of stateFiles) {
    const id = f.replace(/\.json$/, '');
    if (chains[id]) continue;
    chains[id] = { name: id, days: [], enabled: true, cadence_unknown: true };
  }
  const stateOf = (id) => read(root + '/data/state/' + id + '.json', {});
  // Same file the gate judges a file-fed chain on, so the two cannot disagree.
  const market = read(root + '/data/market.json', {});
  const marketStores = new Set(Array.isArray(market.offers) ? market.offers.map((o) => o && o.store).filter(Boolean) : []);
  const fileOf = (id) => {
    if (existsSync(root + '/data/' + id + '.json')) return read(root + '/data/' + id + '.json', null);
    if (marketStores.has(id) && market.generated_at) return { read_at: market.generated_at };
    return null;
  };
  const todayIso = istDay();
  // The holds are read here, once, so every caller of the status feed sees the same
  // verdict the pipeline and the build used.
  let holds = null;
  try { holds = holdsByStore({ chains, dropAllow: read(root + '/data/drop-allow.json', null), root }); } catch { holds = null; }
  const rows = publishedRowDates(root);
  return chainFreshness({ chains, stateOf, todayIso, override: overrideMap(), fileOf, holds, rowsOf: (id) => rows.get(id) || null });
}
