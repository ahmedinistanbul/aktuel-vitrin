#!/usr/bin/env node
// Pipeline alerts: one email per event, sent by the pipeline itself.
//
//   node scripts/alert.mjs            after a pipeline run (reads its own results)
//   node scripts/alert.mjs --watch    at 09:05 Istanbul, for a catalogue day with no run
//   node scripts/alert.mjs --dry-run  decide and print, send nothing
//
// Rules:
//   - the trigger is the run's own recorded result, never a flag the panel reads
//   - one email per event, not a digest
//   - a send that fails is written to data/alert-log.jsonl and the run carries on;
//     an alert must never be the reason a publish fails
//   - no address, no numbers and no "healthy" claim that the data does not support

import { readFileSync, appendFileSync, writeFileSync } from 'node:fs';
// The KV read and write below shell out to wrangler. execFileSync was used in both and never
// imported: the read threw, was caught, and returned null, so every run fell back to the
// state file in its own checkout; the write threw too and logged 'alert state not written to
// KV: execFileSync is not defined'. Alert state has therefore never reached KV, and a run
// standing on an older commit re-sent conditions another run had already reported.
import { execFileSync } from 'node:child_process';

const flag = (f) => process.argv.includes(f);
const WATCH = flag('--watch');
const EXPLICIT_DRY = process.argv.includes('--dry-run');
const DRY = EXPLICIT_DRY || !process.env.RESEND_API_KEY || !process.env.ALERT_TO;
// A missing secret used to turn every alert into a dry run that exits 0: the workflow
// stayed green, the alert log said "dry", and nobody was told anything - which is the
// exact silence this file exists to break. A run that cannot send now says so and exits
// non-zero, so the step is red and GitHub's own failure mail is the backstop.
// Only when this file is the program being run: tests import these modules, and an
// import must not exit the process that imported it.
const IS_ENTRY = process.argv[1] && process.argv[1].split('/').pop() === 'alert.mjs';
if (IS_ENTRY && !EXPLICIT_DRY && (!process.env.RESEND_API_KEY || !process.env.ALERT_TO)) {
  console.error('::error::no alert can be sent: RESEND_API_KEY or ALERT_TO is missing from the environment');
  process.exit(2);
}

const TO = process.env.ALERT_TO;   // set by the workflow from the ALERT_TO secret
const FROM = process.env.ALERT_FROM || 'Oferta <alerts@lekaa.app>';
const RUN_URL = process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
  ? `${process.env.GITHUB_SERVER_URL || 'https://github.com'}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
  : '';

const read = (p, fallback) => {
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return fallback; }
};
// A Date whose UTC fields are the Istanbul wall clock, so .toISOString().slice(0, 10) is
// the Istanbul day on any machine. The old version re-parsed a localised string in the
// box's own timezone: right on a UTC runner, a day out on a box set to +03, which is why
// scripts/tests/alertrunning passed locally and failed in CI for the last three hours of
// every Istanbul day. Read the parts, never re-parse a string.
const IST_PARTS = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const ist = (d) => {
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return new Date(NaN);
  const p = IST_PARTS.formatToParts(x);
  const g = (k) => Number((p.find((q) => q.type === k) || {}).value);
  return new Date(Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')));
};
const istDate = (d = new Date()) => ist(d).toISOString().slice(0, 10);
const istDow = (d = new Date()) => ist(d).getUTCDay();
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const counts = (offers) => {
  const m = {};
  for (const o of offers || []) m[o.store] = (m[o.store] || 0) + 1;
  return m;
};
const NAMES = { bim: 'BİM', sok: 'Şok', bizimtoptan: 'Bizim Toptan', happy: 'Happy Center', hakmar: 'Hakmar', mopas: 'Mopaş' };
const name = (id) => NAMES[id] || id;
const money = (n) => String(n);

function eventsFromRun() {
  const out = [];
  const last = read('data/pipeline-last.json', null);
  const before = counts(read('data/offers.prev.json', { offers: [] }).offers);
  const published = counts(read('data/published.json', { offers: [] }).offers);
  const steps = (last && last.steps) || [];
  const failedIdx = steps.findIndex((s) => s.result === 'failed');
  const deployIdx = steps.findIndex((s) => s.step === 'deploy');
  // Before the deploy step the live site is untouched, so what a visitor sees is
  // the previous catalogue; after it, the new one is what is serving.
  const reachedDeploy = failedIdx < 0 || (deployIdx >= 0 && deployIdx < failedIdx);
  const after = reachedDeploy ? published : before;

  // 1) the run failed: name the step and its reason, and say what is live now.
  if (last && last.ok === false) {
    const failed = (last.steps || []).filter((s) => s.result === 'failed');
    const chains = Object.keys(after).length ? Object.keys(after) : Object.keys(before);
    const state = chains
      .map((c) => `${name(c)} ${before[c] || 0} -> ${after[c] || 0}`)
      .join(', ');
    // One alert per run, not one per failed step: a run that fails three gates is one
    // event with three facts, and three emails about it is how an inbox learns to ignore
    // the alert. The first failed step names the subject; the rest travel in the body.
    for (const f of failed.slice(0, 1)) {
      const chain = Object.keys(NAMES).find((id) => String(f.detail || '').toLowerCase().includes(id));
      const runId = last && last.run_id ? String(last.run_id) : '';
      const alsoFailed = failed.slice(1).map((x) => x.step).filter(Boolean);
      const attempt = last && last.run_attempt ? String(last.run_attempt) : '';
      out.push({
        key: 'fail:' + (runId || 'local') + ':' + f.step,
        // The subject names the run: a phone notification that says only "run failed at
        // pipeline" makes the reader open GitHub to find out which run, and the failing
        // step it names is the one the workflow could see.
        subject: `Oferta: ${runId ? 'run ' + runId + (attempt ? ' attempt ' + attempt : '') + ' ' : ''}failed at ${f.step}${chain ? ' (' + name(chain) + ')' : ''}`,
        run_id: runId,
        run_attempt: attempt,
        step: f.step,
        reason: String(f.detail || 'no detail recorded').slice(0, 300),
        text: [
          `${chain ? name(chain) + ' failed' : 'The run failed'} at the ${f.step} step${runId ? ' (run ' + runId + (attempt ? ', attempt ' + attempt : '') + ')' : ''}.`,
          `Reason: ${String(f.detail || 'no detail recorded').slice(0, 300)}`,
          reachedDeploy
            ? `Offers live now: ${state || 'no catalogue data'}.`
            : `Live site untouched: ${state || 'no catalogue data'} (previous catalogue still serving).`,
          `Run: ${RUN_URL || 'local run, no link'}`,
        ].join('\n'),
      });
    }
  }

  // 2) a chain published far fewer offers than last time. The gate can pass a
  //    smaller catalogue, so this is the only thing that catches a silent shrink.
  //    Skipped when the run failed: the failure email already carries the numbers.
  if (last && last.ok === false) return out;
  const CHAINS = read('data/chains.json', {});
  for (const id of Object.keys(before)) {
    const was = before[id] || 0;
    const now = after[id] || 0;
    if (was < 20) continue;
    // A chain that is paused or disabled in chains.json is meant to be off sale, so
    // its offers leaving the catalogue is the expected consequence of that decision,
    // not a data fault. On 24 Dec this emailed "koctas dropped 100% (48 -> 0)" when
    // the 48 rows left because we paused the chain: the alarm disagreeing with the
    // decision. A drop is news only while the chain is meant to be live. Skipping the
    // event also clears its key from the state file, so a real drop after the chain
    // comes back is not suppressed by the key this one left behind.
    const cfg = CHAINS[id];
    if (cfg && (cfg.enabled !== true || cfg.paused === true)) continue;
    if (now >= was * 0.6) continue;
    const pct = Math.round(((was - now) / was) * 100);
    out.push({
      key: 'drop:' + id,
      subject: `Oferta: ${name(id)} dropped ${pct}% (${was} -> ${now})`,
      text: [
        `${name(id)} published ${money(now)} offers, down from ${money(was)} (-${pct}%).`,
        'It passed validation and is live now.',
        `Run: ${RUN_URL || 'local run, no link'}`,
      ].join('\n'),
    });
  }
  return out;
}

// A chain whose prices are older than its own cadence. This is the one failure a
// visitor cannot see: the page still shows a date, and the date is still true.
function eventsFromStale() {
  const out = [];
  const fresh = read('data/published.json', {}).freshness || [];
  for (const f of fresh) {
    if (!f || !f.stale) continue;
    const last = f.last_read_date
      ? `${ist(f.last_read_date + 'T12:00:00Z').toISOString().slice(0, 10)} (${f.missed_cycles} missed ${f.missed_cycles === 1 ? 'cycle' : 'cycles'})`
      : 'never read';
    out.push({
      key: 'stale:' + f.chain + ':' + (f.last_read_date || 'never'),
      subject: `Oferta: ${name(f.chain)} prices are stale (${last})`,
      text: [
        `${name(f.chain)} has not been read on its own publication days: ${last}.`,
        `It publishes on ${(f.days || []).map((d) => DAY[d]).join(', ')}; the last expected read was ${f.expected_read_date}.`,
        `Offers still live for it: ${money(f.count || 0)}. The site is marked degraded and the store page says the read is late.`,
        `Run: ${RUN_URL || 'local run, no link'}`,
      ].join('\n'),
    });
  }
  return out;
}

// A run that is still working is not a day with no run. On 27 Dec the watchdog was one
// dry run away from mailing five chains whose pipeline run was 53 minutes in: "no
// successful run today" was true and meant nothing. So the watchdog asks the runs API
// first and waits while a run is going. A run still going after 90 minutes is a stuck
// run: that is its own email, once per run, and never a failure claim.
const RUNNING_AFTER_MIN = 90;
export function runState(runs, nowMs = Date.now()) {
  const list = Array.isArray(runs) ? runs : [];
  const running = list.filter((r) => r && (r.status === 'in_progress' || r.status === 'queued'));
  const stuck = running
    .map((r) => ({ id: r.id, minutes: Math.round((nowMs - new Date(r.created_at).getTime()) / 60000) }))
    .filter((r) => Number.isFinite(r.minutes) && r.minutes >= RUNNING_AFTER_MIN);
  // "Today" is the day of the clock this call was given, not the box's own clock: the
  // two were the same in production and different in a test that pins NOW to a fixture
  // day, so scripts/tests/alertrunning passed on a +03 machine and failed on the UTC
  // runner for the last three hours of every Istanbul day. A function that takes a clock
  // must not read another one.
  const today = istDate(new Date(nowMs));
  const lastOkToday = list.some((r) => r && r.conclusion === 'success' && istDate(new Date(r.created_at)) === today);
  return { running, stuck, lastOkToday };
}

async function pipelineRuns() {
  const repo = process.env.GITHUB_REPOSITORY;
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (!repo || !token) return { known: false, runs: [] };
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/pipeline.yml/runs?per_page=20`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
    });
    if (!res.ok) {
      console.error(`runs api ${res.status}: the watchdog cannot tell a running pipeline from a missing one`);
      return { known: false, runs: [] };
    }
    const j = await res.json();
    return { known: true, runs: j.workflow_runs || [] };
  } catch (e) {
    console.error(`runs api failed (${(e && e.message) || e}): the watchdog cannot tell a running pipeline from a missing one`);
    return { known: false, runs: [] };
  }
}

async function eventsFromWatch() {
  const out = [];
  const chains = read('data/chains.json', {});
  const today = istDate();
  const dow = istDow();
  // Ask the runs API before looking at any chain. If a run is in flight, the day is not
  // missing a run: it is having one. Nothing is said about a chain while it works.
  const api = await pipelineRuns();
  if (api.known) {
    const st = runState(api.runs);
    if (st.running.length) {
      console.log(`pipeline running: ${st.running.map((r) => `${r.id} since ${r.created_at}`).join(', ')} - no chain is reported missing while a run is in flight`);
      for (const r of st.stuck) {
        out.push({
          key: 'stuck:' + r.id,
          subject: `Oferta: the pipeline run has been going ${r.minutes} minutes`,
          text: [
            `Run ${r.id} has been running for ${r.minutes} minutes (the usual run is 43-45).`,
            'This is not a failure: nothing has been reported as failed, and the run may still finish.',
            'The watchdog stays quiet about chains while a run is in flight, so if this one hangs the day can still pass without a second email.',
            `Run: ${RUN_URL || 'scheduled watch, no link'}`,
          ].join('\n'),
        });
      }
      // The chain loop below prints the paused list at its end; with no loop it would
      // never print, so a paused chain is still named once here.
      const quiet = Object.entries(chains).filter(([, c]) => c && (c.enabled === false || c.paused === true));
      if (quiet.length) {
        console.log('PAUSED (not alerted):');
        for (const [id, c] of quiet) console.log(`  ${id} - ${c.paused_reason || c.blocker || 'no reason recorded'}`);
      }
      return out;
    }
  }
  // A paused chain is not a missing run: it is a chain we took off the site on
  // purpose, with the reason written next to it. Alerting on it every morning
  // chases a ghost, and saying nothing hides a decision. So it is skipped here and
  // listed once, with its reason, in the run log.
  const paused = [];
  for (const [id, cfg] of Object.entries(chains)) {
    if (cfg.enabled === false || cfg.paused === true) {
      paused.push(`${id} - ${cfg.paused_reason || cfg.blocker || 'no reason recorded'}`);
      continue;
    }
    const days = cfg.days || [];
    if (!days.includes(dow)) continue;
    const st = read(`data/state/${id}.json`, {});
    const okToday = st.last_ok_at && istDate(new Date(st.last_ok_at)) === today;
    if (okToday) continue;
    // A chain whose own file was read after its last merge is not a chain with no read:
    // the reader ran and the pipeline has not picked the file up yet. Those are two
    // different facts and only one of them is alarming, so they get different subjects.
    const readAtMs = (() => {
      try { const d = JSON.parse(readFileSync(`data/${id}.json`, 'utf8')); return d && d.read_at ? new Date(d.read_at).getTime() : null; } catch { return null; }
    })();
    const mergeAtMs = st.last_ok_at ? new Date(st.last_ok_at).getTime() : null;
    const readWaiting = readAtMs && (!mergeAtMs || readAtMs > mergeAtMs);
    // Why a chain missed its day matters as much as the fact. A file-fed chain is
    // read by a reader outside the pipeline: if that reader never ran, the run log
    // says "unchanged" and the day passes silently. The age of the chain's own file
    // is the fact that tells the two apart, so it travels in the alert.
    const fileRead = (() => {
      try {
        const d = JSON.parse(readFileSync(`data/${id}.json`, 'utf8'));
        return d && d.read_at ? d.read_at : null;
      } catch { return null; }
    })();
    const fileAgeH = fileRead ? (Date.now() - new Date(fileRead).getTime()) / 3600000 : null;
    out.push({
      key: (readWaiting ? 'late:' : 'missing:') + id + ':' + today,
      subject: readWaiting
        ? `Oferta: ${name(id)} read at ${String(new Date(readAtMs).toISOString()).slice(11, 16)} UTC, not ingested`
        : `Oferta: ${name(id)} has no successful run today`,
      text: [
        readWaiting
          ? `${name(id)} publishes on ${DAY[dow]}. Its own catalogue file was read at ${String(new Date(readAtMs).toISOString()).slice(0, 16).replace('T', ' ')} UTC, after its last merge, so the read is waiting to be ingested - this is not a missing read (checked ${new Date().toISOString().slice(11, 16)} UTC).`
          : `${name(id)} publishes on ${DAY[dow]} and has no successful run yet today (checked ${new Date().toISOString().slice(11, 16)} UTC).`,
        st.last_ok_at
          ? `Last good run: ${ist(st.last_ok_at).toISOString().slice(0, 16).replace('T', ' ')} Istanbul, ${st.count || 0} offers.`
          : 'It has never had a successful run.',
        readWaiting
          ? `That read is newer than the last merge (${mergeAtMs ? String(new Date(mergeAtMs).toISOString()).slice(0, 16).replace('T', ' ') : 'never merged'}), so the ingest owes it: the next run that reads this chain publishes it.`
          : fileRead
            ? `Its own catalogue file was last read ${Number.isFinite(fileAgeH) ? Math.round(fileAgeH) + ' hours ago' : 'at an unreadable time'} (${String(fileRead).slice(0, 16).replace('T', ' ')} UTC)${cfg.file_fed ? ': the reader that writes it did not run, the pipeline only publishes what it finds' : ''}.`
            : 'It keeps no catalogue file: the pipeline reads this chain itself.',
        `Run: ${RUN_URL || 'scheduled watch, no link'}`,
      ].join('\n'),
    });
  }
  if (paused.length) {
    console.log('PAUSED (not alerted):');
    for (const line of paused) console.log('  ' + line);
  }
  return out;
}

async function send(ev) {
  if (DRY) {
    console.log(`[dry] ${ev.subject}\n${ev.text}\n`);
    return { ok: true, dry: true };
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [TO], subject: ev.subject, text: ev.text }),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`resend ${res.status}: ${body.slice(0, 200)}`);
  return { ok: true };
}

const allEvents = (WATCH ? await eventsFromWatch() : [...eventsFromRun(), ...eventsFromStale()]).slice(0, 5);
// A standing condition is sent once, when it becomes true, and not again while it stays
// true. data/alert-state.json holds the keys that were true at the last check; a key that
// is still there is a condition already reported, and a key that has gone is a condition
// that cleared, which re-arms it for the next time it happens. Without this, "metro prices
// are stale" arrived five times in two hours on 24 Dec and taught the reader to ignore the
// alert that matters.
// One file per mode. The pipeline and the daily watch answer different questions - "did this
// run fail, is this price stale" against "did a chain that publishes today run at all" - and
// they share key prefixes: the watch raises late:/missing:, the pipeline raises fail:/stale:.
// With one file, each check wrote its own keys over the other's, so every run re-armed the
// other mode's standing conditions and sent them again: 27 duplicate emails to the user on
// 1 Jan, nine keys three times each, while the site was down. A mode that owns its file
// clears only what it can see.
const STATE = WATCH ? 'data/alert-state-watch.json' : 'data/alert-state.json';
// The state lives in KV as well as in the file, and KV is read first.
// A file in the checkout is only as current as the commit the run checked out: on 2 Jan a
// run whose guard refused the build (HEAD was not on main) still ran this step, read the
// state from its older checkout, and sent stale:migros, stale:gratis, stale:vatan and
// stale:mopas a second time an hour after the first. A condition that has already been
// reported must be recognised by every run, whatever commit it is standing on.
const STATE_KEY = WATCH ? 'alert:state:watch' : 'alert:state';
const kvState = () => {
  const ns = process.env.KV_NAMESPACE_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!ns || !token) return null;
  try {
    const out = execFileSync('npx', ['wrangler', 'kv', 'key', 'get', STATE_KEY, '--namespace-id', ns, '--remote', '--text'], { env: { ...process.env, CLOUDFLARE_API_TOKEN: token }, stdio: 'pipe', maxBuffer: 8 * 1024 * 1024 }).toString().trim();
    return out ? JSON.parse(out) : null;
  } catch { return null; }
};
const fileState = () => { try { return JSON.parse(readFileSync(STATE, 'utf8')) || {}; } catch { return {}; } };
const kvPrev = kvState();
const prevState = kvPrev || fileState();
if (kvPrev) console.log(`alert state: ${Object.keys(kvPrev).length} key(s) from KV`);
const standing = allEvents.filter((ev) => prevState[ev.key]);
const events = allEvents.filter((ev) => !prevState[ev.key]);
const nextState = {};
for (const ev of allEvents) nextState[ev.key] = prevState[ev.key] || { since: new Date().toISOString() };
const log = (entry) => {
  try { appendFileSync('data/alert-log.jsonl', JSON.stringify(entry) + '\n'); } catch { /* nothing to do */ }
};

let sent = 0;
for (const ev of events) {
  try {
    await send(ev);
    sent++;
    log({ at: new Date().toISOString(), key: ev.key, subject: ev.subject, to: TO, result: DRY ? 'dry' : 'sent',
      ...(ev.run_id ? { run_id: ev.run_id, run_attempt: ev.run_attempt } : {}),
      ...(ev.step ? { step: ev.step } : {}),
      ...(ev.reason ? { reason: String(ev.reason).slice(0, 300) } : {}) });
  } catch (e) {
    // An alert that cannot be sent is recorded and dropped: it must never stop
    // the pipeline, and the next run raises it again if it is still true.
    console.error(`alert not sent (${ev.key}): ${(e && e.message) || e}`);
    log({ at: new Date().toISOString(), key: ev.key, subject: ev.subject, to: TO, result: 'failed', error: String((e && e.message) || e).slice(0, 300),
      ...(ev.run_id ? { run_id: ev.run_id, run_attempt: ev.run_attempt } : {}),
      ...(ev.step ? { step: ev.step } : {}),
      ...(ev.reason ? { reason: String(ev.reason).slice(0, 300) } : {}) });
  }
}
if (!DRY) {
  const body = JSON.stringify(nextState);
  try { writeFileSync(STATE, body); } catch { /* a state file that cannot be written must not stop an alert */ }
  // The file is for the next local run; KV is what every run in CI reads.
  const ns = process.env.KV_NAMESPACE_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (ns && token) {
    try {
      writeFileSync('/tmp/alert-state.json', body);
      execFileSync('npx', ['wrangler', 'kv', 'key', 'put', '--namespace-id', ns, STATE_KEY, '--path', '/tmp/alert-state.json', '--remote'], { env: { ...process.env, CLOUDFLARE_API_TOKEN: token }, stdio: 'pipe', maxBuffer: 8 * 1024 * 1024 });
    } catch (e) { console.error(`alert state not written to KV: ${(e && e.message) || e}`); }
  }
}
console.log(`alerts: ${allEvents.length} condition(s) true, ${standing.length} already reported, ${events.length} new, ${sent} sent${DRY ? ' (dry run, state not written)' : ''}`);
for (const ev of standing) console.log(`  standing, not re-sent: ${ev.key}`);

