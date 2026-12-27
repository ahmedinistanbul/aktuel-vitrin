// Slot watch: did the day's scheduled run actually happen, and if not, why?
//
// The pipeline can only alert on a run that exists. A scheduled run that never starts, or
// that GitHub cancels at minute ten, leaves nothing behind but a missing catalogue day -
// and on 26 Dec that meant avon went unread for a third day with no signal at all until
// the freshness gate noticed a day and a half later.
//
// So this runs after each slot has had time to land and answers one question per slot:
// did a scheduled pipeline run for this slot end green? If not, it names the cause it can
// prove from the run itself and labels everything else unknown:
//   * no run was created for the slot
//   * the run failed at step X with the error the log printed
//   * the run was cancelled at step X after N minutes, and the actor is not recorded by
//     GitHub, so it stays "actor unknown"
//   * the run failed on a gate or a test, which is the data or the code talking, not the
//     schedule - counted as `kind: 'gate'` so it never inflates the reliability figure
//
// Two facts shape the timing. GitHub creates scheduled runs 40 to 52 minutes after the
// cron fires (measured over ten runs, 21-26 Dec), and a run takes 40 to 50 minutes. So a
// slot's window closes at its intended landing time plus 90 minutes, and the cron is set
// 45 minutes early to make the landing time mean something.
//
// Run: node scripts/slot-watch.mjs            (all slots that have closed, last 36h)
//      node scripts/slot-watch.mjs --dry-run  (decide and print, send nothing)
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';

const DAY = 86400000;
// The two slots the pipeline is meant to run. `cron` is what the workflow fires,
// `land` is when the run is meant to be under way, and `close` is how long after the
// landing time we stop waiting before we call it missing.
export const SLOTS = [
  { name: 'morning', cron: '03:45', land: '04:30', close_min: 90 },
  { name: 'evening', cron: '14:45', land: '15:30', close_min: 90 },
];
// A step that failed because the data or the code was wrong is not a reliability failure:
// the schedule did its job and the gate did its job. Only these count against reliability.
const GATE_STEP = /test|gate|check|verify|freshness/i;

const pad = (n) => String(n).padStart(2, '0');
const utcDay = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const atUtc = (day, hhmm) => new Date(`${day}T${hhmm}:00Z`);

// The slot windows that have closed by `now`, newest first, one per slot per day, for the
// last `days` days. A window is [cron - 15min, land + close]: the run is created somewhere
// in the lateness band after the cron, so anything created before the cron cannot be it.
export function closedWindows({ now = new Date(), days = 2, slots = SLOTS } = {}) {
  const out = [];
  for (let i = 0; i <= days; i++) {
    const day = utcDay(new Date(now.getTime() - i * DAY));
    for (const s of slots) {
      const cron = atUtc(day, s.cron);
      const open = new Date(cron.getTime() - 15 * 60000);
      const closes = new Date(atUtc(day, s.land).getTime() + s.close_min * 60000);
      if (closes <= now) out.push({ ...s, slot: s.name, day, open, closes });
    }
  }
  return out.sort((a, b) => b.closes - a.closes);
}

// One verdict per window, from the runs that were created inside it.
export function judgeWindow(win, runs) {
  const inWindow = (runs || []).filter((r) => {
    const t = new Date(r.created_at || r.createdAt || 0).getTime();
    return t >= win.open.getTime() && t <= win.closes.getTime();
  });
  const base = { slot: win.slot, day: win.day, window: { open: win.open.toISOString(), closes: win.closes.toISOString() }, runs: inWindow.length };
  if (!inWindow.length) {
    return { ...base, ok: false, kind: 'reliability', cause: 'no run was created for this slot', runs_detail: [] };
  }
  const ok = inWindow.find((r) => r.conclusion === 'success');
  if (ok) return { ...base, ok: true, kind: 'ok', cause: null, run_id: String(ok.id), runs_detail: detail(inWindow) };
  // Nothing green. Name the first cause we can prove, preferring a real failure over a
  // cancellation so the most informative run leads.
  const failed = inWindow.filter((r) => r.conclusion === 'failure');
  const cancelled = inWindow.filter((r) => r.conclusion === 'cancelled');
  const pick = failed[0] || cancelled[0] || inWindow[0];
  const step = pick.failed_step || pick.step || null;
  let kind = 'reliability';
  let cause;
  if (pick.conclusion === 'cancelled') {
    const mins = minutesBetween(pick.started_at || pick.created_at, pick.updated_at);
    cause = `cancelled${step ? ` at step "${step}"` : ''}${mins !== null ? ` after ${mins} minutes` : ''}, actor unknown`;
  } else if (pick.conclusion === 'failure' && step && GATE_STEP.test(step)) {
    kind = 'gate';
    cause = `failed at step "${step}"${pick.error ? `: ${pick.error}` : ''}`;
  } else if (pick.conclusion === 'failure') {
    cause = `failed at step "${step || 'unknown'}"${pick.error ? `: ${pick.error}` : ''}`;
  } else {
    cause = `ended "${pick.conclusion || 'unknown'}" with no cause recorded`;
  }
  return { ...base, ok: false, kind, cause, run_id: String(pick.id || ''), runs_detail: detail(inWindow) };
}

const detail = (runs) => runs.map((r) => ({
  id: String(r.id), conclusion: r.conclusion || null, created_at: r.created_at || null,
  started_at: r.started_at || null, updated_at: r.updated_at || null,
  step: r.failed_step || null, error: r.error ? String(r.error).slice(0, 200) : null,
}));

const minutesBetween = (a, b) => {
  const t1 = Date.parse(a || ''), t2 = Date.parse(b || '');
  return Number.isNaN(t1) || Number.isNaN(t2) ? null : Math.round((t2 - t1) / 60000);
};

// The sentence a reader gets. It says what is proven and marks the rest unknown.
export function alertFor(verdict) {
  const when = `${verdict.day} ${verdict.slot}`;
  if (verdict.ok) return null;
  const subject = `pipeline: the ${when} scheduled run did not finish green`;
  const lines = [
    `Slot: ${when} (window closes ${verdict.window.closes})`,
    `Cause: ${verdict.cause}`,
    `Kind: ${verdict.kind === 'gate' ? 'a gate or a test failed on the data or the code - the schedule itself ran' : 'reliability - the scheduled run did not do its job'}`,
    `Runs in the window: ${verdict.runs}`,
  ];
  for (const r of verdict.runs_detail) {
    lines.push(`  - ${r.id} ${r.conclusion}${r.step ? ` at "${r.step}"` : ''}${r.error ? `: ${r.error}` : ''}`);
  }
  lines.push('', 'What this means: the chains that slot was meant to read were not read. The freshness gate will fail the next run that publishes them, and the site keeps the last read it had, with its date on the card.');
  return { key: `slot:${verdict.day}:${verdict.slot}`, subject, text: lines.join('\n') };
}

// ---- the API side ---------------------------------------------------------------
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
const REPO = process.env.GITHUB_REPOSITORY || '';
const EXPLICIT_DRY = process.argv.includes('--dry-run');
const DRY = EXPLICIT_DRY || !process.env.RESEND_API_KEY || !process.env.ALERT_TO;
// A missing secret used to turn every alert into a dry run that exits 0: the workflow
// stayed green, the alert log said "dry", and nobody was told anything - which is the
// exact silence this file exists to break. A run that cannot send now says so and exits
// non-zero, so the step is red and GitHub's own failure mail is the backstop.
// Only when this file is the program being run: tests import these modules, and an
// import must not exit the process that imported it.
const IS_ENTRY = process.argv[1] && process.argv[1].split('/').pop() === 'slot-watch.mjs';
if (IS_ENTRY && !EXPLICIT_DRY && (!process.env.RESEND_API_KEY || !process.env.ALERT_TO)) {
  console.error('::error::no alert can be sent: RESEND_API_KEY or ALERT_TO is missing from the environment');
  process.exit(2);
}

async function api(path) {
  const res = await fetch(`https://api.github.com/repos/${REPO}${path}`, {
    headers: { authorization: `Bearer ${TOKEN}`, accept: 'application/vnd.github+json' },
  });
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  return res.json();
}

// The step a run died in, and the error it printed: GitHub keeps both, so the cause is
// read from the run rather than guessed at.
async function enrich(run) {
  const out = { ...run };
  try {
    const jobs = await api(`/actions/runs/${run.id}/jobs`);
    const steps = (jobs.jobs || []).flatMap((j) => j.steps || []);
    const bad = steps.find((s) => s.conclusion === 'failure' || s.conclusion === 'cancelled');
    if (bad) out.failed_step = bad.name;
    const job = (jobs.jobs || [])[0];
    if (job && job.started_at) out.started_at = job.started_at;
  } catch (e) { /* a cause we cannot read stays unnamed rather than invented */ }
  return out;
}

async function send(ev) {
  if (DRY) { console.log(`[dry] ${ev.subject}\n${ev.text}\n`); return { ok: true, dry: true }; }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: process.env.ALERT_FROM || 'Oferta <alerts@lekaa.app>',
      to: [process.env.ALERT_TO], subject: ev.subject, text: ev.text,
    }),
  });
  if (!res.ok) throw new Error(`resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return { ok: true };
}

const isMain = process.argv[1] && process.argv[1].endsWith('slot-watch.mjs');
if (isMain) {
  if (!TOKEN || !REPO) {
    console.log('slot-watch: no GITHUB_TOKEN or GITHUB_REPOSITORY - nothing to read, nothing to report');
    process.exit(0);
  }
  const now = new Date();
  const wins = closedWindows({ now, days: 2 });
  const runs = (await api('/actions/workflows/pipeline.yml/runs?event=schedule&per_page=30')).workflow_runs || [];
  const enriched = [];
  for (const r of runs) enriched.push(await enrich(r));
  const verdicts = wins.map((w) => judgeWindow(w, enriched));
  // The state file is what the status endpoint reads: the last verdict per slot, so
  // /api/ingest-status.json can say a slot had no green run without calling GitHub.
  const state = { updated_at: new Date().toISOString(), slots: {} };
  for (const v of verdicts.slice().reverse()) state.slots[`${v.day}:${v.slot}`] = v;
  const prev = (() => { try { return JSON.parse(readFileSync('data/slot-state.json', 'utf8')); } catch { return { slots: {} }; } })();
  const merged = { ...prev, ...state, slots: { ...(prev.slots || {}), ...state.slots } };
  // Keep the file small: two days of slots is all the status needs.
  const keep = Object.keys(merged.slots).sort().slice(-4);
  merged.slots = Object.fromEntries(keep.map((k) => [k, merged.slots[k]]));
  writeFileSync('data/slot-state.json', JSON.stringify(merged, null, 1) + '\n');

  let sent = 0;
  for (const v of verdicts.slice(0, 2)) {
    const ev = alertFor(v);
    const line = `  ${v.day} ${v.slot}: ${v.ok ? 'green' : `${v.kind} - ${v.cause}`}`;
    console.log(line);
    if (v.ok) continue;
    console.log(`::error title=slot ${v.day} ${v.slot}::${v.cause}`);
    if (!ev) continue;
    // One alert per slot, not per check: the state carries what has been sent.
    if (prev.sent && prev.sent[ev.key]) { console.log(`  already alerted for ${ev.key}`); continue; }
    try {
      await send(ev);
      sent++;
      merged.sent = { ...(merged.sent || {}), [ev.key]: new Date().toISOString() };
      try { appendFileSync('data/alert-log.jsonl', JSON.stringify({ at: new Date().toISOString(), key: ev.key, subject: ev.subject, result: DRY ? 'dry' : 'sent' }) + '\n'); } catch { /* log is best effort */ }
    } catch (e) {
      console.log(`  alert not sent: ${String((e && e.message) || e).slice(0, 200)}`);
    }
  }
  writeFileSync('data/slot-state.json', JSON.stringify(merged, null, 1) + '\n');
  console.log(`slot-watch: ${verdicts.filter((v) => !v.ok).length} slot(s) without a green run, ${sent} alert(s)`);
}
