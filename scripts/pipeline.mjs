// One entry point for everything operational: `npm run pipeline`.
//
//   node scripts/pipeline.mjs                 # due chains, full publish
//   node scripts/pipeline.mjs --chain hakmar  # one chain
//   node scripts/pipeline.mjs --dry           # parse and validate, publish nothing
//   node scripts/pipeline.mjs --no-deploy     # build and gate, leave the live site alone
//
// Every step is recorded. A failing step stops the run before the next one, so a
// broken parse can never reach the site, and the last good deploy stays live.

import { JOB_TIMEOUT_MIN, STEP_TIMEOUT_MIN, PASS_BUDGET_MIN, LATEST_PASS_START_MIN, passFits } from './runbudget.mjs';
import { readFileSync, writeFileSync, existsSync, appendFileSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { evaluateFloors } from './chainfloors.mjs';
import { FILE_CAP, IMAGE_CAP } from './budget.mjs';
import { imageGuard } from './pictures.mjs';
import { changedUrls, submitWithRetry, INDEXNOW_KEY } from './indexnow.mjs';
import { assetGate } from './assetgate.mjs';
import { distGate } from './distgate.mjs';
import { SIZE_LIMIT, filesBySize, overLimit, mib } from './sizegate.mjs';
import { copyStaticAssets } from './staticassets.mjs';
import { chainDrift, isChainOff } from './chaininvariant.mjs';
import { gunzipSync } from 'node:zlib';
import { normalizeCategory, CATEGORIES } from '../pipeline/taxonomy.mjs';

const CAT_SLUGS = new Set(CATEGORIES.map((c) => c.slug));

// The served offers API is ~4.5 MB of JSON and execFileSync's default maxBuffer is
// 1 MB. Reading it here threw ENOBUFS and turned a good deploy red: run 83 deployed
// 9810 pages, then failed in verify with "spawnSync bash ENOBUFS" before it could
// check anything. Anything that reads a built or served artifact gets room for the
// whole thing. Declared here, at the top, because the seo-gate step uses it before
// the deploy section runs.
const BIG = { maxBuffer: 64 * 1024 * 1024 };
import { createHash } from 'node:crypto';
import { PATHS, readJson, writeJson, readState, writeState, fingerprint, picturesGained, validate, minProductsFor, stillOnSale, lastRuns, runForStatus, isDue, readerDue, readerDueFrom, readerHash, bumpFailure, failureCount, completeness, dropCheck } from './ingest/lib.mjs';
import { freshnessFromDisk } from './ingest/freshness.mjs';
import { dedupeOffers } from './ingest/dedupe.mjs';
import { cleanTitle } from './ingest/titles.mjs';
import { stampReadAt } from './ingest/readstamp.mjs';
import { carryPrevious } from './mergecarry.mjs';
import { maxAgeHoursFor } from './ingest/fileSource.mjs';
import { holdsByStore, holdLine } from './hold.mjs';
import { readSize, sizeText, unitPrice, brandFromTitle } from './ingest/packsize.mjs';
import { enrichOffers } from './ingest/enrich.mjs';
import { stripUnprintable, stripVerdict } from './ingest/printable.mjs';
import { parseSize, echoesTitle } from '../pipeline/size.mjs';

// The KV namespace id is not in the repo: it arrives as KV_NAMESPACE_ID from the
// workflow secret, so a public tree carries no account identifier.
const KV_NS = process.env.KV_NAMESPACE_ID;
if (!KV_NS) throw new Error('KV_NAMESPACE_ID is not set');


const args = process.argv.slice(2);
const flag = (n) => args.includes('--' + n);
const value = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
// GitHub Actions is the single publisher. A box run may fetch, parse, build and
// verify, but it must not deploy or push a snapshot unless someone asks for it
// explicitly - two publishers overwriting each other is how the site went
// backwards once already.
const CAN_PUBLISH = flag('deploy') || process.env.GITHUB_ACTIONS === 'true' || process.env.AV_DEPLOY === '1';
const DRY = flag('dry');
const NO_DEPLOY = flag('no-deploy');
const ONLY = value('chain', null);
const KEEP = flag('keep-dist');
const NO_BUILD = flag('no-build');
// A self-test hook: --fail-at=<step> makes that step fail on purpose, after doing its
// work, so the workflow can be proved to stop before the deploy instead of publishing
// from a red run. It exists because it happened: run #141 deployed the new build and
// then failed its post-deploy sitemap check, so a red run was live.
const FAIL_AT = value('fail-at', null);

// The token comes from the environment first (Actions, any CI); the local file is
// only a convenience on a developer box, and a missing one must not kill a run
// after the site is already deployed.
const cfToken = () => {
  if (process.env.CLOUDFLARE_API_TOKEN) return process.env.CLOUDFLARE_API_TOKEN;
  try { return readFileSync('.cf_token', 'utf8').trim(); } catch { return ''; }
};

const started = Date.now();
const steps = [];

// ---- phase timers ----------------------------------------------------------
// The job is killed at its own timeout and a killed run prints nothing more, so the
// log has to say which phase it was in and how long each phase took. Run #181 was
// killed at 60 minutes on 23 Dec 2026 inside the Pipeline step and the log ended
// mid-step with no line saying where it had got to or what had grown.
// A phase closes when a step belonging to the next phase starts, so the last phase
// that printed is the one before the kill: the missing one is the one that ate the
// clock.
const PHASE_OF_STEP = {
  'fetch-parse-validate': 'crawl',
  'build': 'build', 'backup-site-data': 'build', 'file-budget': 'build',
  'seo-gate': 'build', 'completeness-gate': 'build', 'publish-guard': 'build',
  'image-guard': 'build', 'image-check': 'build', 'dist-gate': 'build', 'asset-gate': 'build', 'weekly-snapshot': 'build',
  'daily-snapshot': 'build', 'reconcile-state': 'build', 'invariant': 'build',
  'deploy': 'deploy', 'push-catalogue': 'deploy', 'push-index': 'deploy',
};
const phaseOf = (name) => PHASE_OF_STEP[name] || 'ingest';
const phaseTotals = { crawl: 0, ingest: 0, build: 0, deploy: 0 };
let openPhase = null;
let openPhaseAt = 0;
function closePhase() {
  if (!openPhase) return;
  phaseTotals[openPhase] += Date.now() - openPhaseAt;
  const s2 = Math.round(phaseTotals[openPhase] / 1000);
  console.log(`phase ${openPhase}  ${s2}s`);
  openPhase = null;
}
function enterPhase(name) {
  if (openPhase === name) return;
  closePhase();
  openPhase = name;
  openPhaseAt = Date.now();
}
// A step's duration in the unit a person reads it in. "3996000ms" is a number; "66.6min"
// is the answer to "was that long?", and on 30 Dec the only way to say whether a 70-minute
// build was normal was to query the jobs API for four other runs.
const fmtDur = (ms) => (ms >= 60000 ? `${(ms / 60000).toFixed(1)}min` : `${Math.round(ms / 1000)}s`);
const phaseSummary = () => {
  const parts = Object.entries(phaseTotals).filter(([, ms]) => ms > 0).map(([k, ms]) => `${k} ${Math.round(ms / 1000)}s`);
  const open = openPhase ? `, ${openPhase} ${Math.round((Date.now() - openPhaseAt) / 1000)}s so far` : '';
  return parts.join(', ') + open;
};
// A heartbeat every five minutes: the last line in a killed run's log then names the
// phase and how long it had been there. Unref'd, so it never keeps the process alive.
const HEARTBEAT_MS = 300000;
const heartbeat = setInterval(() => {
  const totalMin = Math.round((Date.now() - started) / 60000);
  console.log(`still running ${totalMin}min: ${phaseSummary()}`);
  // The warning is not the ceiling. It says how close the run is to the step timeout
  // so the log names it before anything is killed; the hard stop is in the build,
  // where a pass that cannot finish must not start.
  if (totalMin >= LATEST_PASS_START_MIN - 5) {
    console.log(`::warning::${totalMin} minutes in, the step timeout is ${STEP_TIMEOUT_MIN} and a pass needs ${PASS_BUDGET_MIN}: ${phaseSummary()}`);
  }
}, HEARTBEAT_MS);
if (heartbeat.unref) heartbeat.unref();
// GitHub sends SIGTERM to the step's process when the step's own timeout fires, so the
// run can say what it was doing and exit non-zero instead of vanishing - and, since
// the steps after this one are `if: always()`, the run log still gets committed.
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    closePhase();
    console.log(`::error::killed at the run ceiling (${sig}) after ${Math.round((Date.now() - started) / 60000)} minutes; phases: ${phaseSummary()}`);
    console.log(`ceiling: ${phaseSummary()}`);
    // A killed run is still a run, and the log is where the next person looks for it.
    // Run 52617080722 was killed at the job timeout and left no line in
    // data/pipeline-runs.jsonl at all: the workflow commits that file after the Pipeline
    // step, and the job died before it got there. Writing the record here means the run
    // that ran out of time is the one you can still measure afterwards.
    try {
      run.killed = sig;
      run.phases = { ...phaseTotals };
      run.duration_ms = Date.now() - started;
      run.finished_at = new Date().toISOString();
      appendFileSync('data/pipeline-runs.jsonl', JSON.stringify({ ...run, dry: DRY }) + '\n');
      writeLastRun();
    } catch { /* the exit below is what matters */ }
    try { process.exit(1); } catch { /* nothing left to do */ }
  });
}
// The run's tail runs once, from either the success path or a failed step. It is
// declared here, with the run state, because a failure can happen before the tail
// code at the bottom of this file is reached and a `let` down there would still be
// in its temporal dead zone when the failure path calls it.
let tailRan = false;
const run = { at: new Date().toISOString(), run_id: process.env.GITHUB_RUN_ID || '', run_attempt: process.env.GITHUB_RUN_ATTEMPT || '', steps, ok: false, dry: DRY };

// Cut on a word boundary, never mid-word, and say that it was cut.
function clip(text, max) {
  const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const head = s.slice(0, max);
  const cut = head.lastIndexOf(' ');
  return (cut > max * 0.6 ? head.slice(0, cut) : head).replace(/[\s,;:.\-]+$/, '') + '\u2026';
}

async function step(name, fn, opts = {}) {
  enterPhase(phaseOf(name));
  const t0 = Date.now();
  const entry = { step: name, at: new Date().toISOString(), result: 'running', dry: DRY };
  steps.push(entry);
  try {
    const out = await fn();
    entry.result = 'ok';
    entry.detail = typeof out === 'string' ? out : (out && out.detail) || '';
    entry.duration_ms = Date.now() - t0;
    console.log(`ok   ${name}  ${fmtDur(entry.duration_ms)}  ${entry.detail}`);
    if (FAIL_AT && FAIL_AT === name) throw new Error(`deliberate failure at ${name} (--fail-at): the deploy-gate self-test`);
    return out;
  } catch (e) {
    entry.result = 'failed';
    // A cause cut mid-word is half a record: "reached the free usage limit for thi"
    // tells nobody which limit. The short field is what a person scans in the log and
    // the table, cut on a word boundary with an ellipsis; the full text rides in the
    // same JSONL line as detail_full, so it is stored once, addressable by the run's
    // own timestamp and step, and costs no extra KV write.
    const full = String((e && e.stack) || (e && e.message) || e);
    entry.detail = clip(full, 300);
    if (full.length > entry.detail.length) entry.detail_full = clip(full, 4000);
    entry.duration_ms = Date.now() - t0;
    console.log(`FAIL ${name}  ${fmtDur(entry.duration_ms)}  ${entry.detail}`);
    run.ok = false;
    // A failure after the site data was rewritten must leave the previous data in
    // place, with no manual step: the live deploy is untouched, and the next run
    // must not build from data that never shipped.
    try {
      if (existsSync('data/offers.prev.json') && !DRY) {
        execFileSync('bash', ['-lc', 'cp data/offers.prev.json data/offers.json']);
        entry.rolled_back = true;
      }
    } catch { /* the log line records the failure either way */ }
    // The state comes back with the data, and only while nothing has been deployed: a run
    // that dies before its deploy published nothing, so a state that says it merged is a
    // claim about rows that never reached the catalogue.
    if (!deployed && STATE_BEFORE) {
      try {
        execFileSync('bash', ['-lc', `rm -rf data/state && cp -a ${STATE_BEFORE} data/state`]);
        entry.state_rolled_back = true;
      } catch { /* the log line records the failure either way */ }
    }
    // A failed step still ends with a status push and an alert. This used to push
    // the status here and exit on the spot, so a red run never reached the alert
    // step: the run history filled with failures and the inbox stayed empty. A
    // tail step that fails must not re-enter the tail, hence opts.tail.
    if (opts.tail) return;
    await runTail();
    process.exit(1);
  }
}

// alert.mjs decides what to send by reading data/pipeline-last.json, so this run's
// own record has to be on disk before the alert runs, not after it.
function writeLastRun() {
  try {
    const log = readJson('data/pipeline-last.json', {});
    if (!DRY) writeJson('data/pipeline-last.json', { ...run, previous_at: log.at || null });
  } catch { /* the JSONL line below is the record that matters */ }
}

function finish() {
  closePhase();
  console.log(`phases: ${phaseSummary()}`);
  run.phases = { ...phaseTotals };
  run.duration_ms = Date.now() - started;
  run.finished_at = new Date().toISOString();
  // A dry run is logged as a dry run: the history must never read as a publish.
  appendFileSync('data/pipeline-runs.jsonl', JSON.stringify({ ...run, dry: DRY }) + '\n');
  if (DRY) console.log('DRY RUN - nothing published, nothing deployed');
  writeLastRun();
}

// ---------- chains ----------
const CHAINS = {};
for (const file of readdirSync('scripts/ingest/chains').filter((f) => f.endsWith('.mjs'))) {
  const mod = (await import('./ingest/chains/' + file)).default;
  if (!mod || !mod.id) continue;
  const cfg = (readJson('data/chains.json', {}) || {})[mod.id] || {};
  // data/chains.json is the only source of cadence. While a module could also carry its
  // own days, the two disagreed - migros was Wednesday in the module and Mon+Thu in the
  // file - and the due check read one while the freshness report read the other. A
  // module that still declares days is a second table, so the run stops instead of
  // quietly preferring one of them.
  if (Array.isArray(mod.days) && Array.isArray(cfg.days) && JSON.stringify(mod.days) !== JSON.stringify(cfg.days)) {
    throw new Error(`${mod.id}: the chain module declares days [${mod.days}] and data/chains.json says [${cfg.days}]. data/chains.json is the only source of cadence: change it there, and let the module read it.`);
  }
  CHAINS[mod.id] = { ...mod, days: cfg.days || mod.days || [], enabled: cfg.enabled !== false, paused: (readJson('data/chains.json', {}) || {})[mod.id]?.paused === true };
}

// The time a chain's own data file says it was read. Only the file-fed chains
// carry one; a chain we fetch live has no read marker and always runs when due.
function chainReadAt(chain) {
  const raw = readJson(`data/${chain.id}.json`, null);
  const at = raw && raw.read_at ? new Date(raw.read_at) : null;
  return at && !Number.isNaN(at.getTime()) ? at : null;
}

// The catalogue id the published site data says it was built from. The fetch step writes
// it into data/offers.json's own sources line at the same moment it merges the rows, so
// state and catalogue agreeing is what "this read reached the site" actually means.
// On 25 Dec they stopped agreeing: the 15:40 run merged Onur's 15:15 read (28 struck
// prices the previous read did not have), then failed at the visitor gate, and the
// workflow committed the run log - which carries data/state - while deliberately not
// committing the catalogue. Every run after that read the state's "merged at 15:40Z" as
// done work and skipped the chain, so the site kept serving the 22 Dec read and the 28
// struck prices were never published.
let publishedSources = null;
function publishedCatalogue(chain) {
  if (!publishedSources) publishedSources = readJson(PATHS.offers, { offers: [], sources: [] }).sources || [];
  const src = publishedSources.find((s) => s && s.store === chain.id);
  return src && src.catalog != null ? String(src.catalog) : null;
}

// A chain whose state records a read the catalogue does not carry still owes that
// publish, whatever the calendar says. This is the one condition that cannot be read
// off the chain's own state, because the state is the thing that is wrong.
function owesPublish(chain) {
  const st = readState(chain.id);
  const merged = st && st.catalogue_id != null ? String(st.catalogue_id) : null;
  return merged !== publishedCatalogue(chain);
}

// A chain is due on its publication day, and also when its last published
// catalogue is older than its cadence - a missed day is caught up, not skipped.
//
// "Already published today" is measured against the last merge, and a read that
// arrived after that merge is work still owed. Vatan's file is written at 04:43
// while its last merge was 00:09 the same Istanbul day; the old rule read that as
// "done today" and threw the new read away until tomorrow, which is exactly how
// 117 rows sat unpublished while the site showed 110.
function dueToday(chain, now) {
  if (!chain.enabled || chain.paused) return false;
  // A module that changed since the last merge owes a read, whatever the calendar says.
  if (readerDue(chain.id).due) return true;
  // So does a read that was merged into a catalogue that never shipped (see owesPublish):
  // "already merged today" is only true when the site is actually serving that merge.
  if (owesPublish(chain)) return true;
  const st = readState(chain.id);
  const today = istDate(now);
  const mergedAt = st.last_ok_at ? new Date(st.last_ok_at) : null;
  const readAt = chainReadAt(chain);
  if (readAt && mergedAt && readAt > mergedAt) return true;
  if (mergedAt && istDate(mergedAt) === today) return false;
  if (chain.days.includes(istDow(now))) return true;
  const last = mergedAt;
  const maxAgeDays = chain.days.length ? Math.ceil(7 / chain.days.length) + 1 : 7;
  if (!last || (now - last) > maxAgeDays * 864e5) return true;
  // A chain that is within a day of the freshness gate's limit is read today rather than on
  // its next scheduled day. On 2 Jan mopas and tarimkredi sat at 129.4h against a 126h gate
  // with their next scheduled read two days away: the gate was right, the calendar was the
  // thing that could not answer it, and the run went red for two chains it could have read.
  // The limit is the gate's own (cadence x 1.5), so this cannot disagree with it.
  const cadence = chain.days.length ? 24 * (7 / chain.days.length) : 24 * 7;
  const limitH = cadence * 1.5;
  const ageH = last ? (now - last) / 3600000 : Infinity;
  return ageH > limitH - 24;
}

// Day maths in the user's timezone, not the box's: a catalogue day is a Turkish
// calendar day, and UTC drifts it by three hours.
// Read the date in Istanbul directly instead of shifting a Date object: the old
// `new Date(d.toLocaleString(...))` re-parsed a local-looking string in the box's
// own timezone, so the answer depended on where the job ran.
const IST_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' });
const istDate = (d = new Date()) => IST_DAY.format(d);
// The same day as a Date whose UTC fields are the Istanbul wall clock, for the steps that
// slice .toISOString() to get a day or an ISO week. Re-parsing a localised string gave a
// day that depended on the box's own timezone: right on a UTC runner, a day out on +03.
const IST_PARTS = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const istNow = (d = new Date()) => {
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return new Date(NaN);
  const p = IST_PARTS.formatToParts(x);
  const g = (k) => Number((p.find((q) => q.type === k) || {}).value);
  return new Date(Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')));
};
const istDow = (d = new Date()) => new Date(`${IST_DAY.format(d)}T12:00:00Z`).getUTCDay();
// The build's day, decided once. build.mjs runs as five separate processes and each one
// used to ask the clock itself, so a build that crossed Istanbul midnight published a
// site whose pages disagreed about which offers had expired - site-only run 99 failed its
// visitor gate on 56 dead links that way. Every pass gets the same day from here.
const BUILD_DAY = istDate();
const now = new Date();
// A chain that reads a local file costs nothing to read: the file changes when the
// browser reader writes it, and waiting for the chain's own publication day is how
// IKEA's 144 rows sat unused while the site served nothing from that shop at all. The
// schedule governs the browser read, not the publish, so a file-fed chain is always a
// target and the unchanged-fingerprint check keeps the run cheap.
const dueNow = Object.values(CHAINS).map((c) => ({ chain: c, due: dueToday(c, now) || c.file_fed === true }));
const targets = ONLY ? [CHAINS[ONLY]].filter(Boolean) : dueNow.filter((x) => x.due).map((x) => x.chain);
// A chain that is not due says why, every run, in the run log. Silence used to
// mean "nothing to do", which is how a whole day of skipped vatan reads went
// unnoticed.
const skippedWhy = () => dueNow.filter((x) => !x.due).map(({ chain }) => {
  if (!chain.enabled || chain.paused) return `${chain.id}: off`;
  const st = readState(chain.id);
  const mergedAt = st.last_ok_at ? new Date(st.last_ok_at) : null;
  const readAt = chainReadAt(chain);
  if (mergedAt && istDate(mergedAt) === istDate(now)) {
    return `${chain.id}: skipped, already merged today at ${new Date(mergedAt).toISOString().slice(11, 16)}Z, no newer read`;
  }
  return `${chain.id}: skipped, not on today's schedule (${(chain.days || []).join(',')})`;
}).join(' | ');

const failures = [];

// The chain state is part of what a run publishes, so it is part of what a failed run has
// to put back. Taken here, before the first write of the run: the failure path restores
// this directory with the data, and the next run then sees the read as still owed instead
// of as done work whose rows never shipped (25 Dec, Onur). /tmp, so the copy is never
// something the workflow's `git add -A data` can commit.
const STATE_BEFORE = (() => {
  if (DRY) return null;
  try {
    execFileSync('bash', ['-lc', 'rm -rf /tmp/av-state-before-run && cp -a data/state /tmp/av-state-before-run']);
    return '/tmp/av-state-before-run';
  } catch { return null; }
})();
// Set by the deploy step: after a deployment the site really does carry this run's
// catalogue, so the state that describes it is the truth and must not be rolled back.
let deployed = false;

await step('fetch-parse-validate', async () => {
  // SITE_ONLY builds the site from the catalogue already in the repo: a code change
  // does not need the shops read again, and waiting for a scrape before every deploy
  // is what made a one-line fix cost 40 minutes.
  // SITE_ONLY builds the site from the catalogue already in the repo. It must be the
  // repo file and not the API's snapshot: /api/offers.json carries no picture urls, so
  // pulling it as the input emptied every product image on the site (9,358 of 9,451
  // offers served the placeholder).
  if (process.env.SITE_ONLY) return 'skipped: site-only run builds from the repo catalogue';
  if (!targets.length) return `no chain due || ${skippedWhy()}`;
  const results = [];
  for (const chain of targets) {
    const prev = readState(chain.id);
    // A chain that already merged today and is read again says why here: without the
    // line a second read of the same chain reads like a schedule bug in the run log.
    if (readerDueFrom(prev.reader, readerHash(chain.id))) results.push(`${chain.id}: reader changed since the last merge - re-reading`);
    let cat = null;
    let lastErr = null;
    for (let attempt = 0; attempt < 2 && !cat; attempt++) {
      try { cat = await chain.fetchCatalogue(); } catch (e) { lastErr = e; }
    }
    // One chain's bad day must not stop the others from publishing: record it and
    // carry on, and let the run end as failed with the reason named.
    if (!cat) { bumpFailure(chain.id, (lastErr && lastErr.message) || 'no catalogue'); failures.push(`${chain.id}: ${(lastErr && lastErr.message) || 'no catalogue'}`); results.push(`${chain.id}: FAILED - ${(lastErr && lastErr.message) || 'no catalogue'}`); continue; }
    if (cat.blocker) {
      bumpFailure(chain.id, `blocked: ${cat.blocker}`);
      results.push(`${chain.id}: blocked (${cat.blocker.slice(0, 120)})`);
      // A file-fed source whose browser read is too old, or missing, publishes
      // nothing: its offers leave the site instead of sitting there as prices
      // nobody has looked at for two days. Only a chain that says so with
      // withhold:true does this, so a live chain's bad day still keeps the last
      // good catalogue up, which is the rule everywhere else.
      // A chain is never taken off the site by a bad read. The offers already published
      // stay, carrying the date they were read, and the store page marks them not
      // updated: a shop that vanishes costs the visitor more than a price with a date
      // beside it. Only an explicit stop decision removes a chain (owner, 21 Dec).
      if (cat.withhold && !DRY) {
        const data = readJson(PATHS.offers, { offers: [], sources: [] });
        const kept = (data.offers || []).filter((o) => o.store === chain.id);
        if (kept.length) results.push(`${chain.id}: kept the ${kept.length} offers already published, marked not updated`);
        else results.push(`${chain.id}: no offers to keep - the site has none for this chain`);
      }
      continue;
    }
    // A chain that publishes its own total is judged against that total, not against
    // yesterday's count: Macrocenter's discounted list runs 943 one week and 683 the
    // next, and the old count made a real catalogue look like a broken read.
    const check = validate(chain.id, cat.offers, prev, minProductsFor(chain.id), { advertised: cat.advertised || null, wholeWalk: cat.wholeWalk || null });
    // A chain that failed its own completeness check has already said why. Keep that
    // sentence instead of the generic "no products parsed" it would otherwise log.
    if (cat.error) check.problems = check.problems.map((p) => (p === 'no products parsed' ? cat.error : p));
    if (!check.ok) { bumpFailure(chain.id, `validation: ${check.problems.join('; ')}`); failures.push(`${chain.id}: validation failed - ${check.problems.join('; ')}`); results.push(`${chain.id}: FAILED validation - ${check.problems.join('; ')}`); continue; }
    // The run's own day, not the clock: this pipeline is long enough that a run starting
    // at 23:09 reaches the invariant after midnight, and asking the clock again there made
    // the check fail itself - bim built 231 rows with its catalogue still valid, then
    // recomputed 126 against the next day and called it a disagreement (29 Dec).
    const live = stillOnSale(cat.offers, BUILD_DAY);
    // A re-read that mints a new id for a row we already published breaks a link a
    // visitor already has and makes the publish guard count a loss that never happened:
    // kimmarket (109) and koctas (48) changed every id on 21 December with the same rows.
    // Before a new id is used the row is matched to the one it already carried - the
    // chain's own product code where we have one, otherwise the normalised name and size.
    // Measured on that day's data: 153 of the 157 regenerated ids matched a published row.
    const prevPublished = (readJson(PATHS.offers, { offers: [] }).offers || []).filter((o) => o.store === chain.id);
    const stableIds = keepIds(live, prevPublished);
    if (stableIds.length) {
      const map = readJson('data/id-redirects.json', {});
      for (const [from, to] of stableIds) map[from] = to;
      writeJson('data/id-redirects.json', map);
      results.push(`${chain.id}: kept ${stableIds.length} ids from the previous read instead of minting new ones`);
    }
    const advertised = cat.advertised || prev.advertised || null;
    const duplicateLinks = cat.duplicates != null ? cat.duplicates : (prev.duplicate_links || 0);
    const cards = cat.cards != null ? cat.cards : (prev.cards || null);
    const fp = fingerprint(live);
    // Same rows at the same prices is not always the same catalogue: a read can bring
    // pictures the last one did not carry (Koctas, 24 Dec: 47 photos at unchanged ids and
    // prices). The picture count is what the price fingerprint cannot see.
    const gainedPictures = picturesGained(live, prevPublished);
    if (gainedPictures) results.push(`${chain.id}: the read carries ${live.filter((o) => o.image).length} pictures, ${prevPublished.filter((o) => o.image).length} published - republishing so the pictures reach the site`);
    // A fingerprint equal to the state's proves only that this is the same read the state
    // remembers. It cannot prove those rows are on the site, and when state and catalogue
    // disagree (see owesPublish) "unchanged" is the one answer that must not be given.
    const owed = owesPublish(chain);
    if (owed) results.push(`${chain.id}: the catalogue carries ${publishedCatalogue(chain) || 'nothing from this chain'}, the last merge recorded ${prev.catalogue_id || 'no catalogue'} - publishing the read that never landed`);
    if (fp === prev.fingerprint && !gainedPictures && !owed && !flag('force')) {
      // Same catalogue, but we may have learned the chain's total or its card count
      // since the last publish. Keep both, so the completeness gate can compare
      // them - a chain with no published total is proven by cards, not by a number.
      // The read happened, so the reader it ran under is current even when the rows came
      // back the same. Without this a chain re-read after a parser fix stays due on every
      // run and never settles, which is the whole failure this key exists to stop.
      // The same catalogue is still a read: the prices were looked at again, so every row
      // this read returned carries that time. A file-fed chain whose reader has not run
      // brings its own older read_at with it, and then the rows keep it - which is what
      // makes the 48-hour marker mean "we could not re-read this chain".
      if (!DRY) {
        const dataU = readJson(PATHS.offers, { offers: [], sources: [] });
        const changedU = stampReadAt(dataU.offers || [], chain.id, cat.read_at || new Date().toISOString(), live.map((o) => o.id));
        if (changedU) {
          writeJson(PATHS.offers, dataU);
          publishedSources = null;
          results.push(`${chain.id}: ${changedU} row(s) dated with the time of this read`);
        }
      }
      // A read that changes nothing is still a read, and the freshness gate has to be
      // able to see it. last_ok_at dates the catalogue and only moves when a read is
      // merged, so a chain whose prices come back the same never moves it: on 26 Dec
      // avon was read on every run and still read as 60h stale, because its last merge
      // was on the 24th. last_read_at is the read itself, written on this path too.
      // blocked is cleared here for the same reason: a read that succeeded ends whatever
      // blocked the chain, and a stale reason string outlives the condition.
      const readAt = cat.read_at || new Date().toISOString();
      writeState(chain.id, { ...prev, failures: 0, last_failure_at: null, last_failure: null, last_read_at: readAt, blocked: null, reader: readerHash(chain.id), advertised: advertised || prev.advertised || null, duplicate_links: duplicateLinks, cards });
      results.push(`${chain.id}: unchanged (${live.length} on sale)${advertised ? `, advertised ${advertised}` : ''}`);
      continue;
    }
    if (DRY) { results.push(`${chain.id}: dry parsed ${cat.offers.length}, ${live.length} on sale`); continue; }
    // publish into the site data, keeping every other chain
    const data = readJson(PATHS.offers, { offers: [], sources: [] });
    const others = (data.offers || []).filter((o) => o.store !== chain.id);
    // A row that was published and is missing from this read is not a product that left
    // the shop: it stays for one cycle and is dropped on the second consecutive miss. The
    // rules and their measurement live in mergecarry.mjs.
    const todayISO = BUILD_DAY;
    // Every row this read returned is dated with the time of the read, before it is
    // merged: a row that arrived without a date (Avon's search API never set one) stops
    // being undated the next time its chain is read.
    const readAtISO = cat.read_at ? new Date(cat.read_at).toISOString() : new Date().toISOString();
    const stamped = stampReadAt(live, chain.id, readAtISO, live.map((o) => o.id));
    if (stamped) results.push(`${chain.id}: ${stamped} row(s) dated ${readAtISO.slice(0, 16).replace('T', ' ')}`);
    const carry = carryPrevious({ live, previous: prevPublished, carriedLastCycle: prev.carried_ids || [], today: todayISO, maxAgeHours: maxAgeHoursFor(chain.id) });
    const mergedOffers = others.concat(carry.offers);
    // The counts are derived, so they are recomputed here rather than carried over
    // from whatever the file said last time: 571 total beside 869 offers is a lie a
    // reader has no way to check.
    const counts = { total: mergedOffers.length };
    for (const o of mergedOffers) counts[o.store] = (counts[o.store] || 0) + 1;
    const merged = { ...data, generated_at: new Date().toISOString(), offers: mergedOffers, counts };
    merged.sources = (data.sources || []).filter((s) => s.store !== chain.id)
      .concat([{ store: chain.id, name: chain.name, url: chain.source, status: 'ok', offers: mergedOffers.filter((o) => o.store === chain.id).length, catalog: cat.catalogueId, read_stats: cat.stats || null, partial: cat.partial === true }]);
    writeJson(PATHS.offers, merged);
    // The published sources just changed under the cache: a later chain in this run must
    // read the file again rather than the copy taken before this merge.
    publishedSources = null;
    // A file-fed chain serving an old read is not a chain we read today: its state keeps
    // the date the rows were actually read, so the status page and the store page say
    // "not updated" instead of resetting the clock on a catalogue nobody re-read.
    const staleRead = (() => {
      if (!cat.read_at) return null;
      const ageH = (Date.now() - new Date(cat.read_at).getTime()) / 3600000;
      return Number.isFinite(ageH) && ageH > maxAgeHoursFor(chain.id) ? new Date(cat.read_at).toISOString() : null;
    })();
    writeState(chain.id, { ...prev, failures: 0, last_failure_at: null, last_failure: null, fingerprint: fp, reader: readerHash(chain.id), catalogue_id: cat.catalogueId, catalogue_date: cat.catalogueDate || null, last_ok_at: staleRead || new Date().toISOString(), last_read_at: cat.read_at || new Date().toISOString(), blocked: null, count: live.length, parsed_count: cat.offers.length, expired_count: cat.offers.length - live.length, advertised: advertised, duplicate_links: duplicateLinks, cards: cards, carried_ids: carry.carried.map((o) => o.id), dropped_ids: [...carry.droppedSecond, ...carry.tooOld, ...carry.ended, ...carry.skippedDuplicate].map(String), last_result: staleRead ? 'stale' : 'ok' });
    const carryLine = (carry.carried.length ? `, ${carry.carried.length} kept from the previous read` : '')
      + (carry.droppedSecond.length ? `, ${carry.droppedSecond.length} dropped after a second miss` : '')
      + (carry.skippedDuplicate.length ? `, ${carry.skippedDuplicate.length} duplicates in the new read` : '')
      + (carry.tooOld && carry.tooOld.length ? `, ${carry.tooOld.length} dropped - read older than the ${maxAgeHoursFor(chain.id)}h limit` : '');
    results.push(`${chain.id}: ${live.length} published (${cat.offers.length} parsed)${carryLine}${staleRead ? `, not updated - last read ${staleRead.slice(0, 10)}` : ''}`);
  }
  const skipped = skippedWhy();
  // A chain that has failed twice in a row is named as degraded in the run's own line,
  // not left for someone to notice in a list of skips.
  const dead = targets.filter((c) => failureCount(c.id) >= 2).map((c) => `${c.id} x${failureCount(c.id)}`);
  return results.join(' | ') + (skipped ? `  ||  ${skipped}` : '') + (failures.length ? `  ||  ${failures.length} chain(s) failed` : '') + (dead.length ? `  ||  DEGRADED: ${dead.join(', ')}` : '');
});

// ---------- build ----------
const buildStep = () => {
  // A dry run writes nothing: no dist, no data/published.json. Parsing and
  // validating is the whole job of --dry.
  if (DRY) return 'skipped (dry run)';
  const sh = (cmd, argv, opts = {}) => execFileSync(cmd, argv, { stdio: 'inherit', ...opts });
  // A build that fails used to record only "Command failed: node build.mjs": the
  // child's own last lines went to the step log and never into the record, so runs #179
  // and #180 on 22 Dec 2026 were two build failures with no reason attached. The build
  // pass keeps its output in memory, prints it in one go (so the step log still shows
  // it) and, on a non-zero exit, carries the last lines into the failure detail.
  const pass = (lang, extra = {}) => {
    const r = spawnSync('node', ['build.mjs'], {
      env: { ...process.env, PAGES: lang, BUILD_DAY, ...extra },
      stdio: ['inherit', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    });
    const out = `${r.stdout || ''}${r.stderr || ''}`;
    if (out) process.stdout.write(out);
    if (r.status !== 0) {
      const tail = out.split('\n').map((l) => l.trim()).filter(Boolean).slice(-6).join(' | ').slice(-700);
      throw new Error(`build.mjs (PAGES=${lang}) exited ${r.status}${tail ? ': ' + tail : ''}`);
    }
    return out;
  };
  // Every language the build knows about gets its own pass. Russian was added to
  // LANGS in build.mjs and not here, so a deploy would have published a site whose
  // Russian pages were never written: the sitemap and the language switch pointed at
  // URLs that did not exist. Each pass is timed so a slow one can be named.
  const fullBuild = () => {
    const t0 = Date.now();
    const times = [];
    // A pass is the longest single step in the run, so it is the one thing that must not
    // start without room to finish: a pass cut in half by the step timeout writes a
    // partial language tree and the deploy that follows publishes it. The run stops
    // itself instead, says which passes ran and which did not, and leaves the previous
    // deploy live.
    // A pass that cannot finish must not take the run with it. Until 31 Dec it threw, and
    // the catch below rebuilt from a clean dist - so a run that was short of time spent its
    // last minutes building the same four passes again and published nothing, three times in
    // one day. A skipped pass is recorded in the run line instead, the passes that did run
    // are deployed, and the run says which language tree it left out.
    //
    // The sitemap pass is not skippable: it writes dist/sitemap.xml and the parts that every
    // page's crawl path rests on, so a language pass only starts when there is room for it
    // AND for the sitemap after it.
    const skipped = [];
    const timed = (name, fn, { reserve = 0 } = {}) => {
      // A language pass reserves room for the sitemap pass that must follow it.
      const elapsedMin = (Date.now() - started) / 60000 + PASS_BUDGET_MIN * reserve;
      if (!passFits(elapsedMin)) {
        skipped.push(name);
        console.log(`pass skipped: ${name} - ${Math.round(elapsedMin)} minutes in, a pass needs ${PASS_BUDGET_MIN} and the step timeout is ${STEP_TIMEOUT_MIN}`);
        return;
      }
      const s = Date.now(); fn(); times.push(name + ' ' + Math.round((Date.now() - s) / 1000) + 's');
    };
    // Arabic first, then Turkish: the two trees the site is read in. A run that runs out of
    // time has then already written the pages most visitors land on.
    timed('ar', () => pass('ar'), { reserve: 1 });
    timed('tr', () => pass('tr', { CLEAN: '0' }), { reserve: 1 });
    timed('en', () => pass('en', { CLEAN: '0' }), { reserve: 1 });
    timed('ru', () => pass('ru', { CLEAN: '0' }), { reserve: 1 });
    timed('sitemap', () => pass('none', { SITEMAP: '1', CLEAN: '0' }));
    if (!times.length) throw new Error(`no pass had room to run: ${Math.round((Date.now() - started) / 60000)} minutes in, the step timeout is ${STEP_TIMEOUT_MIN}`);
    if (skipped.length) console.log(`passes skipped for time: ${skipped.join(', ')} - the deploy carries the passes that ran`);
    const line = 'build passes: ' + times.join(', ') + ' | total ' + Math.round((Date.now() - t0) / 1000) + 's';
    console.log(line);
    return line;
  };
  // The pictures are the slowest thing in a build and they do not change between
  // runs: keep them outside dist, restore them before the build, and write them back
  // after it, so a fresh checkout does not download 1,334 images to produce the same
  // files it had an hour ago. THUMB_CACHE is filled by actions/cache in the workflow.
  const THUMB_CACHE = process.env.THUMB_CACHE || '.cache/thumbs';
  if (!KEEP) {
    execFileSync('bash', ['-lc', `mkdir -p ${THUMB_CACHE} && if [ -d dist/assets/thumbs ]; then cp -a dist/assets/thumbs/. ${THUMB_CACHE}/ 2>/dev/null || true; fi`]);
    execFileSync('bash', ['-lc', 'rm -rf dist']);
    execFileSync('bash', ['-lc', `mkdir -p dist/assets/thumbs && cp -a ${THUMB_CACHE}/. dist/assets/thumbs/ 2>/dev/null || true`]);
  }
  let passesLine = '';
  try {
    passesLine = fullBuild() || '';
  } catch (e) {
    // A build that dies once (a filesystem race while dist is being cleared, a
    // killed child) must not end the run: clear the directory and build again,
    // and only then let the failure stand.
    execFileSync('bash', ['-lc', 'rm -rf dist']);
    console.log('build failed once, rebuilding from a clean dist:', String((e && e.message) || e).slice(0, 200));
    fullBuild();
  }
  execFileSync('bash', ['-lc', `mkdir -p ${THUMB_CACHE} && cp -a dist/assets/thumbs/. ${THUMB_CACHE}/ 2>/dev/null || true`]);
  // The static files and the headers, from the one place that knows which they are: the
  // pre-flight runs the same function, so a file this step copies cannot be a dead link there.
  copyStaticAssets('dist');
  sh('node', ['chat-build.mjs']);
  const pages = execFileSync('bash', ['-lc', 'find dist -name index.html | wc -l']).toString().trim();
  const published = readJson('data/published.json', { offers: [] });
  // A duplicate removed is a change to what visitors see, so the run record says how
  // many and where - a number that only lives in the build's own stdout is a number
  // nobody reads again.
  const dd = readJson('data/dedupe-last.json', null);
  const ddLine = dd && dd.removed
    ? `, ${dd.removed} duplicate row(s) removed (${Object.entries(dd.by_store || {}).sort((a, b) => b[1] - a[1]).map(([st, n]) => `${st} ${n}`).join(', ')})`
    : '';
  // The per-pass times ride in the run record: a 45-minute build is a fact about one
  // step, and the next person to ask "which pass" should not need the job log.
  return { detail: `${pages} pages, ${published.offers.length} offers${ddLine}${passesLine ? ' | ' + passesLine : ''}` };
};
if (NO_BUILD) console.log('skip build (no-build)'); else await step('backup-site-data', () => {
  if (DRY || NO_BUILD) return 'skipped';
  execFileSync('bash', ['-lc', 'cp data/offers.json data/offers.prev.json']);
  return 'previous site data kept in data/offers.prev.json';
});

await step('cf-token-check', () => {
  // The pipeline reads and writes KV with the Cloudflare token, and a token that
  // cannot reach KV fails four different steps later in confusing ways. One read,
  // before anything is built, so a bad token is named at the top of the run.
  if (DRY || NO_BUILD) return 'skipped';
  const token = cfToken();
  if (!token) return 'skipped: no token in the environment';
  try {
    const out = execFileSync('npx', ['wrangler', 'kv', 'key', 'get', 'heartbeat', '--namespace-id', KV_NS, '--remote', '--text'], { env: { ...process.env, CLOUDFLARE_API_TOKEN: token }, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 }).toString();
    return 'token can read KV (' + out.trim().slice(0, 40) + ')';
  } catch (e) {
    const msg = String((e && (e.stderr ? e.stderr.toString() : e.message)) || e).replace(/\s+/g, ' ').slice(0, 400);
    throw new Error('the Cloudflare token cannot read KV: ' + msg);
  }
});

// A chain below its floor is held, not fatal.
//
// Measured 1 Jan 2027: the site had served 30 Dec prices for 46 hours because one chain
// (then two) came back thin, and chain-floors failed the whole run each time. A chain we
// could not read is a chain whose store page should say so - the hold that already exists
// for gurmar, carrefoursa, ikea, kimmarket and macrocenter - and the other thirty chains
// have no business waiting for it.
//
// What has not changed: the floor is still 80% of the chain's own working-day floor, and it
// is still a failure when more than half the chains are under it. A run where most chains
// are thin is not one thin chain, it is a broken run, and publishing it would be worse than
// stopping.
//
// This step runs BEFORE the build, because a hold has to be in place before the pages are
// drawn: apply-holds (the next step) is what puts the previous rows back in the catalogue.
await step('chain-floors', () => {
  const merged = readJson('data/offers.json', { offers: [] }).offers || [];
  const today = merged.reduce((m, o) => { m[o.store] = (m[o.store] || 0) + 1; return m; }, {});
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
  const hist = readJson('data/chain-floors.json', { rows: [] });
  const prevRows = (hist.rows || []).filter((r) => r.day !== day);
  const allowFile = readJson('data/drop-allow.json', {});
  const allowed = Object.fromEntries(Object.entries(allowFile.chains || {})
    .filter(([, v]) => v && v.reason && v.checked_at)
    .map(([k, v]) => [k, `${v.reason} (checked ${v.checked_at})`]));
  const chainsCfg = readJson('data/chains.json', {});
  const pctFor = (chain) => Number((chainsCfg[chain] || {}).floor_pct);
  const { floors, fails, allowedToday } = evaluateFloors(prevRows, today, { allowed, pctFor });
  const keep = [...prevRows, { day, counts: today }].slice(-7);
  writeJson('data/chain-floors.json', { at: new Date().toISOString(), floor_pct: 80, rows: keep, floors });
  const allowedLine = allowedToday.length ? ` | allowed to drop: ${allowedToday.join(' | ')}` : '';
  if (!fails.length) return `floors written for ${Object.keys(floors).length} chains, judged against ${prevRows.length} previous days${allowedLine}`;

  // More than half the chains under their floor is a broken run, not a thin chain.
  const judged = Object.keys(today).length;
  if (fails.length * 2 > judged) {
    throw new Error(`chain floors: ${fails.length} of ${judged} chains are below 80% of their own floor - that is a broken run, not a thin chain: ${fails.join(' | ')}`);
  }

  // The hold: the rows this chain published last time, in the format data/hold already uses,
  // so apply-holds (the next step) puts them back and every gate sees them.
  const prevOffers = readJson('data/offers.prev.json', { offers: [] }).offers || [];
  const held = [];
  for (const fail of fails) {
    const store = String(fail).split(':')[0].trim();
    const rows = prevOffers.filter((o) => o.store === store);
    if (!rows.length) { held.push(`${store} (no previous rows to hold - it will publish what it has)`); continue; }
    const lastOk = rows.reduce((best, o) => {
      const t = Date.parse(o.read_at || '');
      return Number.isFinite(t) && (!best || t > Date.parse(best)) ? (o.read_at || best) : best;
    }, null);
    const hold = {
      store,
      reason: `1 Jan 2027: the read came back below 80% of this chain's own working-day floor (${fail}), so the rows it has already published stay on the site, marked not updated, and the rest of the catalogue publishes. Written by the pipeline, not by hand.`,
      held_at: new Date().toISOString(),
      last_ok_at: lastOk || new Date().toISOString(),
      offers: rows,
    };
    writeJson(`data/hold/${store}.json`, hold);
    held.push(`${store} (${rows.length} rows held)`);
  }
  return `below floor: ${fails.join(' | ')} | held: ${held.join(', ')}${allowedLine}`;
});

await step('apply-holds', () => {
  // A held chain keeps the rows of its last good read in the site data, not only in the
  // pages the build draws. Without this the build published 943 macrocenter rows while
  // the gates compared against the 468 the latest read produced, and the invariant
  // refused the deploy: "built pages and on-sale offers disagree". One place decides
  // what a held chain serves, and every gate reads that place.
  //
  // A hold is a pause with an end, and the end is decided in one place (scripts/hold.mjs):
  // until 30 Dec this step re-imposed the 21 Dec macrocenter hold on every run and printed
  // "macrocenter already 943" - a green line describing a hold, not a read, for eleven
  // days, and it went on overriding a reviewed decision to publish that the owner had
  // already written on 27 Dec.
  if (DRY) return 'skipped';
  const holds = holdsByStore({ chains: readJson('data/chains.json', {}), dropAllow: readJson('data/drop-allow.json', {}), root: '.' });
  if (!holds.size) return 'no holds';
  const data = readJson(PATHS.offers, { offers: [], sources: [] });
  const done = [];
  let touched = false;
  for (const entry of holds.values()) {
    const { hold, verdict } = entry;
    if (!verdict.applies) { done.push(holdLine(entry)); continue; }
    const kept = hold.offers.map((o) => ({ ...o, store: hold.store, read_at: o.read_at || hold.last_ok_at, stale: true }));
    const had = (data.offers || []).filter((o) => o.store === hold.store).length;
    if (had !== kept.length) { data.offers = (data.offers || []).filter((o) => o.store !== hold.store).concat(kept); touched = true; }
    done.push(holdLine(entry) + (had === kept.length ? ', unchanged' : `, ${had} -> ${kept.length} rows`));
  }
  if (touched) {
    const counts = { total: data.offers.length };
    for (const o of data.offers) counts[o.store] = (counts[o.store] || 0) + 1;
    writeJson(PATHS.offers, { ...data, counts });
  }
  return done.join(', ');
});

await step('strip-unprintable', () => {
  // A character no shipped font carries is a box on the page, and the build's font gate
  // refuses to write a page that holds one. Cleaning it here keeps one source's stray
  // glyph from stopping a whole run, and the limit below keeps a source that answers in
  // a broken encoding from being published quietly.
  const data = readJson(PATHS.offers, { offers: [] });
  const before = (data.offers || []).length;
  const report = stripUnprintable(data.offers || []);
  if ((data.offers || []).length !== before) throw new Error('strip-unprintable changed the offer count: ' + before + ' -> ' + (data.offers || []).length);
  const verdict = stripVerdict(report);
  if (report.rows) writeJson(PATHS.offers, data);
  return verdict;
});

await step('enrich-fields', () => {
  // Size, unit price and brand in one pass over the merged catalogue, so a chain added
  // this week gets the same treatment without anyone editing today's data by hand.
  // Fill only: a value the chain stated is kept, and a size keeps the shape
  // {grams, litres, pieces} that build.mjs and pipeline/match.mjs read. The offer count
  // is the guard - this step must never lose a row, so a changed count fails the run
  // instead of publishing less.
  const data = readJson(PATHS.offers, { offers: [] });
  const brands = readJson('data/brands.json', { brands: [] }).brands || [];
  const before = (data.offers || []).length;
  enrichOffers(data.offers || [], { reviewedBrands: brands });
  const after = (data.offers || []).length;
  if (after !== before) throw new Error('enrich changed the offer count: ' + before + ' -> ' + after);
  writeJson(PATHS.offers, data);
  const s = (data.offers && data.offers.enrichStats) || {};
  return (s.sized || 0) + ' unit, ' + (s.priced || 0) + ' unit price, ' + (s.branded || 0) + ' brand filled, ' + before + ' offers in, ' + after + ' out';
});

await step('normalize-categories', () => {
  // The API snapshot and the pages must agree, and the snapshot is written from
  // data/offers.json, so the same normaliser runs here and the file is rewritten.
  // A raw aisle value with no page is a 404 the visitor finds, not a data quirk.
  const data = readJson(PATHS.offers, { offers: [] });
  const before = {};
  let changed = 0;
  for (const o of data.offers || []) {
    before[o.category] = (before[o.category] || 0) + 1;
    const c = normalizeCategory(o.category, o.title, o.store);
    if (c !== o.category) { o.raw_category = o.category; o.category = c; changed++; }
  }
  if (changed) writeJson(PATHS.offers, data);
  const after = {};
  for (const o of data.offers || []) after[o.category] = (after[o.category] || 0) + 1;
  const rawLeft = Object.keys(after).filter((k) => !CAT_SLUGS.has(k)).length;
  return changed + ' offers refiled, ' + rawLeft + ' unknown category values left, other ' + (after.other || 0) + ' (' + (((after.other || 0) / (data.offers || []).length) * 100).toFixed(1) + '%)';
});

await step('merge-descriptions', () => {
  // The product descriptions are written into KV by the Worker's own backfill (the
  // only place with a model binding), so a deploy that pushed the site data back
  // over KV used to wipe every line the backfill had added. Pull them in first.
  if (DRY || NO_BUILD) return 'skipped';
  const token = cfToken();
  if (!token) return 'skipped: no token';
  let raw = '';
  try {
    raw = execFileSync('npx', ['wrangler', 'kv', 'key', 'get', 'offers:v1', '--namespace-id', KV_NS, '--remote', '--text'], { env: { ...process.env, CLOUDFLARE_API_TOKEN: token }, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 }).toString();
  } catch (e) {
    // A step that fails silently is worse than one that fails loudly: this used to
    // say "KV read failed" and nothing else, so a run that could not reach KV at all
    // looked like a run with nothing to merge. The real message goes to the log and
    // to a GitHub warning annotation, and the run carries on: descriptions are a
    // nice-to-have and a missing merge must not stop the site from publishing.
    const msg = String((e && (e.stderr ? e.stderr.toString() : e.message)) || e).replace(/\s+/g, ' ').slice(0, 300);
    console.log('::warning title=merge-descriptions::KV read failed: ' + msg);
    return 'SKIPPED (kv read failed): ' + msg;
  }
  let snap = null;
  try { snap = JSON.parse(raw); } catch { return 'skipped: KV value is not json'; }
  const byId = new Map((snap.offers || []).map((o) => [o.id, o.desc]));
  const data = readJson(PATHS.offers, { offers: [] });
  const full = (o) => o.desc && o.desc.ar && o.desc.en && o.desc.tr;
  let filled = 0;
  for (const o of data.offers || []) {
    if (full(o)) continue;
    const d = byId.get(o.id);
    if (d && d.ar && d.en && d.tr) { o.desc = d; filled++; }
  }
  if (filled) writeJson(PATHS.offers, data);
  const have = (data.offers || []).filter(full).length;

  // The Worker's backfill writes append-only deltas now (one key per round, never a
  // read-modify-write: two rounds running at once used to lose lines). This step is
  // the only writer of the aggregate the API reads, so it folds the deltas in here
  // and deletes each one only after the aggregate write went through.
  const ns = KV_NS;
  const kenv = { ...process.env, CLOUDFLARE_API_TOKEN: token };
  let names = [];
  try {
    const out = execFileSync('npx', ['wrangler', 'kv', 'key', 'list', '--namespace-id', ns, '--remote', '--prefix', 'descdelta:v1:'], { env: kenv, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 }).toString();
    const start = out.indexOf('[');
    names = start >= 0 ? JSON.parse(out.slice(start)).map((k) => (typeof k === 'string' ? k : k.name)).filter(Boolean) : [];
  } catch { names = []; }
  const fromDeltas = {};
  for (const name of names.slice(0, 400)) {
    try {
      const raw = execFileSync('npx', ['wrangler', 'kv', 'key', 'get', name, '--namespace-id', ns, '--remote', '--text'], { env: kenv, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 }).toString();
      Object.assign(fromDeltas, JSON.parse(raw));
    } catch { /* one unreadable delta must not stop the merge */ }
  }
  let agg = {};
  try {
    agg = JSON.parse(execFileSync('npx', ['wrangler', 'kv', 'key', 'get', 'descriptions:v1', '--namespace-id', ns, '--remote', '--text'], { env: kenv, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 }).toString()) || {};
  } catch { agg = {}; }
  Object.assign(agg, fromDeltas);
  const live = new Set((data.offers || []).map((o) => o.id));
  for (const id of Object.keys(agg)) if (!live.has(id)) delete agg[id];
  let deltaFilled = 0;
  for (const o of data.offers || []) {
    if (full(o)) continue;
    const d = agg[o.id];
    if (d && d.ar && d.en && d.tr) { o.desc = d; deltaFilled++; }
  }
  if (deltaFilled) writeJson(PATHS.offers, data);
  if (Object.keys(fromDeltas).length) {
    writeFileSync('/tmp/descriptions.json', JSON.stringify(agg));
    try {
      execFileSync('npx', ['wrangler', 'kv', 'key', 'put', 'descriptions:v1', '--namespace-id', ns, '--path', '/tmp/descriptions.json', '--remote'], { env: kenv, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 });
    } catch (e) {
      return `${filled} merged from snapshot, ${deltaFilled} from deltas; aggregate write failed, deltas kept`;
    }
    if (names.length) {
      writeFileSync('/tmp/descdelta-keys.json', JSON.stringify(names));
      try { execFileSync('npx', ['wrangler', 'kv', 'bulk', 'delete', '--namespace-id', ns, '--remote', '/tmp/descdelta-keys.json'], { env: kenv, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 }); } catch { /* they expire in 14 days regardless */ }
    }
  }
  return `${filled} merged from snapshot, ${deltaFilled} from ${names.length} deltas, ${Object.keys(agg).length} descriptions held`;
});
// One product under two product codes is one card, not two. The rule and its guards
// live in scripts/ingest/dedupe.mjs; it is applied to the merged catalogue here, so
// data/offers.json, the built pages, data/published.json and the KV snapshot all
// describe the same set. The invariant checks exactly that: a dedupe applied only
// inside the build left offers.json one row per store ahead of the pages, and turned
// the 20 Dec 13:53 run red with "ikea built 47 vs on sale 48". (This step was lost
// from main once already by a push that did not start from the current file; it is
// back, and the live catalogue is the deduped one.)
// A chain's own list punctuation and HTML entities are cleaned off every name here, once
// per run, before anything reads the catalogue: data/offers.json, the built pages and the
// health report then agree on one name per product. The rule lives in
// scripts/ingest/titles.mjs; a name the source cut short is left as it is and reported.
await step('titles', () => {
  if (DRY) return 'skipped (dry run)';
  const data = readJson(PATHS.offers, { offers: [], sources: [] });
  let changed = 0;
  for (const o of data.offers || []) {
    const t = cleanTitle(o.title);
    if (t !== o.title) { o.title = t; changed++; }
    if (o.brand) { const b = cleanTitle(o.brand); if (b !== o.brand) o.brand = b; }
  }
  if (!changed) return 'no malformed names';
  writeJson(PATHS.offers, data);
  return `${changed} name(s) cleaned`;
});
await step('dedupe', () => {
  if (DRY) return 'skipped (dry run)';
  const data = readJson(PATHS.offers, { offers: [], sources: [] });
  const res = dedupeOffers(data.offers || []);
  if (!res.removed.length) return 'no duplicate rows';
  const counts = { total: res.offers.length };
  for (const o of res.offers) counts[o.store] = (counts[o.store] || 0) + 1;
  const sources = (data.sources || []).map((s) => ({ ...s, offers: counts[s.store] || 0 }));
  writeJson(PATHS.offers, { ...data, offers: res.offers, counts, sources });
  const record = { at: new Date().toISOString(), removed: res.removed.length, by_store: res.byStore, rows: res.removed };
  writeJson('data/dedupe-last.json', record);
  appendFileSync('data/dedupe-log.jsonl', JSON.stringify(record) + '\n');
  const perStore = Object.entries(res.byStore).sort((a, b) => b[1] - a[1]).map(([st, n]) => `${st} ${n}`).join(', ');
  return `${res.removed.length} duplicate row(s) removed (${perStore})`;
});

// The unit a card needs for a price per kilo or per litre is missing on nearly half the
// catalogue: the chain publishes the size in the title and leaves its own unit field
// empty. The size is parsed from the title, never guessed - exactly one size token, and
// it has to be a weight or a volume, so "6+2 Li" (a pack count) and a title carrying two
// sizes both stay empty rather than put a wrong number on the card.
const SIZE_TOKEN = /(\d+(?:[.,]\d+)?)\s*(kg|gr|g|lt|l|ml|cl)(?![a-zçğıöşü0-9])/gi;
const unitText = (r) => {
  if (!r) return null;
  if (r.grams) return r.grams >= 1000 && r.grams % 100 === 0 ? `${r.grams / 1000} kg` : `${Math.round(r.grams)} g`;
  if (r.litres) return r.litres < 1 ? `${Math.round(r.litres * 1000)} ml` : `${r.litres} l`;
  return null;
};
// Size, unit price and brand, read out of the catalogue title itself, for every offer
// on every run. The old step filled a unit only when the title held exactly one size
// token; this one reads size and unit price from the same rule for the whole catalogue,
// so next week's catalogues get the same treatment without anyone touching them. A size
// that is not in the title stays missing: nothing here invents one.
await step('packsize', () => {
  if (DRY) return 'skipped (dry run)';
  const data = readJson(PATHS.offers, { offers: [], sources: [] });
  const offers = data.offers || [];
  const vocab = new Set();
  for (const o of offers) {
    const b = String(o.brand || '').trim().toLowerCase();
    if (b) vocab.add(b);
  }
  let sized = 0, priced = 0, branded = 0, filledUnit = 0, hiddenPerPiece = 0;
  for (const o of offers) {
    const size = readSize(o.title, o.unit);
    if (size) {
      o.size = { qty: size.qty, unit: size.unit, base: size.base };
      // The words the card prints under the product. enrich-fields sets this, and this
      // block then rebuilt `size` in the pipeline's own shape and never wrote the text,
      // so every row reached data/offers.json with size_text empty: measured 23 Dec, 0
      // of 17,792 rows carried it while the live catalogue had it on 12,154. Same rule
      // as enrich.mjs - the size in the title wins, then the chain's own unit, then a
      // bare "kg"/"lt" which the chains use for goods sold by weight.
      const fromTitle = readSize(o.title, '');
      const bare = String(o.unit || '').trim().toLowerCase();
      const bareSize = !fromTitle && /^(kg|kilo)$/.test(bare) ? '1 kg' : !fromTitle && /^(lt|l|litre)$/.test(bare) ? '1 L' : '';
      // Same rule as scripts/ingest/enrich.mjs: the unit field is a fallback only when
      // it states a real size, never when it echoes a title token ("5 g" on a 5G phone).
      const unitSize = parseSize('', o.unit);
      const unitIsEcho = echoesTitle(unitSize && unitSize.grams, o.title);
      o.size_text = fromTitle ? sizeText(fromTitle) : (bareSize || (unitIsEcho ? '' : o.unit || ''));
      sized++;
      if (!String(o.unit || '').trim() && size.text) { o.unit = size.text; o.unit_from = 'title'; filledUnit++; }
    }
    if (!o.unit_price) {
      const up = unitPrice(o.price, size);
      if (up) { o.unit_price = up; priced++; }
    }
    // A pack of N pieces cannot cost less than one piece, so a per-piece figure above the
    // pack price is arithmetic that cannot be true - 47 Çağrı rows on 26 Dec, every one of
    // them a feed that labels a per-litre price "Adet". The number is not shown rather
    // than shown wrong. Only per-piece: a 100 g or 100 ml figure is larger than a small
    // pack by definition (2,182 rows at 100g, 1,302 at 100ml, all correct).
    if (o.unit_price && o.unit_price.unit === 'adet' && Number(o.unit_price.value) > Number(o.price)) {
      delete o.unit_price;
      hiddenPerPiece += 1;
    }
    if (!String(o.brand || '').trim()) {
      const b = brandFromTitle(o.title, vocab);
      if (b) { o.brand = b; o.brand_from = 'title'; branded++; }
    }
  }
  writeJson(PATHS.offers, data);
  return `${sized} offers carry a size, ${priced} gained a unit price, ${filledUnit} units and ${branded} brands read from the title`
    + (hiddenPerPiece ? `, ${hiddenPerPiece} per-piece figure(s) hidden because they were larger than the pack price` : '');
});

// A chain that publishes a fraction of its own catalogue is not publishing its
// catalogue, and a label saying so is not a gate. Karaca shipped 30 of the 4,575 offers
// its page advertises (0.7%) behind a PARTIAL READ line and a status of ok: the gate
// computed the flag and let the publish through, which is the same hole carrefoursa
// found with a bigger number. So the floor is enforced here, before the build, because
// after it the pages are already made.
//
// The line is 60% of what the chain itself advertises, the number the partial flag has
// always used. A chain under it publishes nothing and shows as blocked with both numbers;
// a chain with no advertised total is left alone, because "unknown" is not "short".
await step('publish-floor', () => {
  const data = readJson(PATHS.offers, { offers: [], sources: [] });
  const offers = Array.isArray(data.offers) ? data.offers : [];
  const sources = Array.isArray(data.sources) ? data.sources : [];
  const counts = new Map();
  for (const o of offers) counts.set(o.store, (counts.get(o.store) || 0) + 1);
  const dropped = new Map();
  for (const [store, count] of counts) {
    // The advertised total is the chain's own counter, kept in its state by the reader.
    const st = readState(store) || {};
    const adv = Number(st.advertised);
    if (!Number.isFinite(adv) || adv <= 0) continue;
    if (count < adv * 0.6) dropped.set(store, { count, adv });
  }
  if (!dropped.size) return 'every chain publishes at least 60% of what it advertises';
  const held = [];
  for (const [store, { count, adv }] of dropped) {
    const why = `read ${count} of ${adv} the chain advertises (${Math.round((count / adv) * 100)}%) - under the 60% floor, so it publishes nothing`;
    held.push(`${store}: ${why}`);
    const src = sources.find((x) => x.store === store);
    if (src) { src.status = 'blocked'; src.blocker = why; src.offers = 0; }
    const st = readState(store) || {};
    writeState(store, { ...st, blocked: why });
  }
  writeJson(PATHS.offers, { ...data, offers: offers.filter((o) => !dropped.has(o.store)), sources });
  return 'blocked: ' + held.join(' | ');
});

await step('build', buildStep);

// Pictures leave the deployment for R2 - but only when the binding is known to be live.
// The addresses do not change: a page still asks for /assets/thumbs/<file>.webp and
// functions/assets/[[path]].js answers it from the IMAGES binding. R2_IMAGES is the switch
// and it is off until a deploy has proved /assets/ is answered from the bucket: with the
// switch on and the binding missing, every picture on the site answers 404.
await step('r2-images', () => {
  if (NO_BUILD || DRY) return 'skipped';
  // Two steps, never one. R2_UPLOAD_ONLY copies the pictures to the bucket and leaves every
  // one of them in dist: the upload is proved, and a site whose binding turns out to be
  // missing is still a site whose pictures are where its pages look for them. Only
  // R2_IMAGES - set after /assets/<picture> has answered 200 from the bucket - takes them
  // out of the deployment.
  const uploadOnly = String(process.env.R2_UPLOAD_ONLY || '') === '1';
  const takeOut = String(process.env.R2_IMAGES || '') === '1';
  if (!uploadOnly && !takeOut) return 'skipped (R2_IMAGES and R2_UPLOAD_ONLY are both unset: the pictures stay in the deployment)';
  if (!process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY) return 'skipped (no R2 credentials in this run: the pictures stay in the deployment)';
  const argv = ['scripts/r2-images.mjs', '--bucket', process.env.R2_BUCKET || 'oferta-images'];
  // Before the deployment is allowed to rely on the bucket, the bucket is asked directly:
  // write a probe, read it back, delete it. HTTP cannot answer this question - before the
  // deploy the function is not live - so the credentials are the only thing that can.
  if (takeOut) {
    let check = '';
    try { check = execFileSync('node', [...argv, '--check'], { encoding: 'utf8' }).trim(); }
    catch (e) { check = String((e && e.stdout) || (e && e.message) || e).trim(); }
    console.log(check);
    if (!/bucket=\S+ put\/head\/delete ok/.test(check)) {
      return 'the bucket could not be proved (see r2-check above): the pictures stay in the deployment and the run will stop at the file gate';
    }
  }
  if (takeOut) argv.push('--delete-after');
  // The child's output reaches the log only when it exits 0, so a run that died mid-upload
  // said nothing at all: 17.6 minutes of 7,623 uploads on 1 Jan, and the only line was
  // "Command failed". Print what it managed to say before it threw, then throw.
  let out = '';
  try {
    out = execFileSync('node', argv, { encoding: 'utf8' });
  } catch (e) {
    const said = [String((e && e.stdout) || ''), String((e && e.stderr) || '')].join('\n').trim();
    for (const line of said.split('\n').filter((l) => l.trim()).slice(-25)) console.log(line);
    throw e;
  }
  for (const line of String(out).trim().split('\n')) if (line.trim()) console.log(line);
  const done = String(out).split('\n').filter((l) => l.startsWith('r2-images:')).pop() || 'uploaded';
  return done.replace(/^r2-images:\s*/, '');
});

// Nothing reaches a visitor with a broken string in it. Two did on 26 Dec and a reader on
// a phone found both before we did: a commit message written inside the page template and
// rendered as copy under the search box, and "آخر قراءة للسعر في NaN undefined" on every
// card. No test, no build step and no gate saw either. This reads the whole built output,
// every page and every language, and fails the run before the deploy.
await step('render-gate', () => {
  if (NO_BUILD) return 'skipped: no build';
  const r = spawnSync('node', ['scripts/render-gate.mjs', 'dist'], { encoding: 'utf8' });
  const out = String(r.stdout || '') + String(r.stderr || '');
  const lines = out.trim().split('\n').filter((l) => l.startsWith('::error') || l.startsWith('render gate:'));
  for (const l of lines.slice(0, 20)) console.log(l);
  if (r.status !== 0) {
    throw new Error(`render gate failed: ${lines.length ? lines.slice(0, 20).join(' | ') : 'no output'}`);
  }
  return lines[lines.length - 1] || 'ok';
});

// Cloudflare Pages refuses a deploy past 20,000 files, and a build that crosses the line
// is discovered only at the deploy, after half an hour of work. FILE_CAP and IMAGE_CAP
// live in scripts/budget.mjs, one number each, and build.mjs plans the pictures against
// the same constant - they used to be recorded here after a build and read back by the
// next one, so a lowered cap never reached the build it was lowered for. This step still
// counts what the build actually wrote and stops the run over the line.
await step('file-budget', () => {
  if (NO_BUILD || DRY) return 'skipped';
  const n = Number(execFileSync('bash', ['-lc', 'find dist -type f | wc -l']).toString().trim());
  if (!Number.isFinite(n) || n <= 0) throw new Error('could not count the built files');
  const pics = Number(execFileSync('bash', ['-lc', 'find dist/assets/thumbs dist/assets/vatan -type f 2>/dev/null | wc -l']).toString().trim()) || 0;
  // `pages` is the offer documents this build wrote. The next build needs it to tell the
  // files the pages cost from the files that never move: an offer count that grows must
  // not be read as room for more pictures.
  // Every page document the build wrote, not only the offer documents: the offers are
  // rendered by a function now, so this counted 0 and the picture planner stopped seeing
  // page growth at all - a build that added a page per slug planned its pictures as if the
  // pages were free, and only the post-build stop line would have caught it.
  const pages = Number(execFileSync('bash', ['-lc', "find dist -name index.html | wc -l"]).toString().trim()) || 0;
  // The split, before any decision about what to cut. On 31 Dec the run said "20226 files,
  // over the 19600 stop line" and nothing about which directory had grown: the pages, the
  // pictures and the data index were one number, and the next hour went on guessing which
  // of them to look at. Printed every run, whether the build fits or not.
  const split = (() => {
    try {
      return execFileSync('bash', ['-lc', "cd dist && find . -type f | sed 's|^\\./||' | awk -F/ 'NF==1{print \"(root)\"} NF>1{print \$1\"/\"\$2}' | sort | uniq -c | sort -rn | head -14"]).toString().trim();
    } catch (e) { return 'the file split could not be counted: ' + String((e && e.message) || e).slice(0, 120); }
  })();
  console.log('file split:\n' + split);
  writeJson('data/file-budget.json', { total: n, pictures: pics, pages, image_cap: IMAGE_CAP, file_cap: FILE_CAP, at: new Date().toISOString() });
  if (n > FILE_CAP) {
    throw new Error('the build wrote ' + n + ' files, over the ' + FILE_CAP + ' stop line (Cloudflare Pages refuses at 20,000). Nothing was published: cut pages or languages before the next run.');
  }
  return n + ' files (' + pics + ' pictures, image cap ' + IMAGE_CAP + ', stop line ' + FILE_CAP + ')';
});

// ---------- seo gate ----------
// One compact record per ISO week, written before anything is deployed. Nothing
// reconstructs a week that was not stored, so this runs on every real run.
const isoWeek = (d) => {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const n = Math.ceil(((t - y0) / 86400000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(n).padStart(2, '0')}`;
};

await step('weekly-snapshot', () => {
  if (DRY || NO_BUILD) return 'skipped';
  const pub = readJson('data/published.json', { offers: [] });
  if (!pub.offers || !pub.offers.length) return 'skipped: nothing published';
  const now = istNow();
  const week = isoWeek(now);
  const day = now.toISOString().slice(0, 10);
  const file = `data/history/${week}.json`;
  const prev = readJson(file, null);
  // A row keeps enough of the product to rebuild the week later: a week whose
  // prices survive but whose titles do not is not an archive. Older files hold
  // compact [id, store, price, day] tuples and are read as they are.
  const keyOf = (r) => (Array.isArray(r) ? r[0] : r.id);
  const priceOf = (r) => (Array.isArray(r) ? r[2] : r.price);
  const map = new Map(((prev && prev.rows) || []).map((r) => [keyOf(r), r]));
  let added = 0;
  for (const o of pub.offers) {
    const row = {
      id: o.id, store: o.store, price: Math.round(o.price * 100) / 100, day,
      title: o.title, unit: o.unit || '', old_price: o.old_price ?? null,
      discount_pct: o.discount_pct ?? null, image: o.image || '',
      category: o.category || '', valid: o.valid || null,
    };
    const had = map.get(o.id);
    if (!had) { map.set(o.id, row); added++; } else if (row.price < priceOf(had)) map.set(o.id, row);
  }
  writeJson(file, {
    week, day, updated_at: now.toISOString(),
    count: map.size, added_today: added,
    rows: [...map.values()].sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0)),
  });
  return `${week}: ${map.size} products stored (+${added} new today)`;
});

// One row per chain per day. The weekly snapshot answers "what did this product cost
// last week"; a shopper asking "did it drop" wants yesterday. Written after every
// publish, dated by the day the chain was read, and kept for three weeks: enough for
// a price badge to mean something, short enough that the repository does not grow
// without a limit. A file is rewritten for the same day, never appended, so a run
// that repeats cannot double-count.
const HISTORY_KEEP_DAYS = 21;
await step('daily-snapshot', () => {
  if (DRY) return 'skipped';
  const pub = readJson('data/published.json', { offers: [] });
  if (!pub.offers || !pub.offers.length) return 'skipped: nothing published';
  const now = istNow();
  const day = now.toISOString().slice(0, 10);
  const by = new Map();
  for (const o of pub.offers) {
    if (!o.store || !o.id || !(Number(o.price) > 0)) continue;
    if (!by.has(o.store)) by.set(o.store, []);
    by.get(o.store).push({ id: o.id, title: o.title || '', unit: o.unit || '', price: Math.round(Number(o.price) * 100) / 100 });
  }
  let written = 0;
  for (const [store, rows] of by) {
    writeJson(`data/history/${store}-${day}.json`, { store, day, count: rows.length, rows });
    written += rows.length;
  }
  // Retention: a daily file is named <store>-<YYYY-MM-DD>.json, so the date in the
  // name is what expires. The weekly files and anything else in the folder stay.
  const cutoff = new Date(now.getTime() - HISTORY_KEEP_DAYS * 86400000).toISOString().slice(0, 10);
  let pruned = 0;
  for (const f of readdirSync('data/history')) {
    const m = f.match(/^[a-z0-9]+-(\d{4}-\d{2}-\d{2})\.json$/);
    if (!m || m[1] >= cutoff) continue;
    try { unlinkSync('data/history/' + f); pruned++; } catch { /* another run's file */ }
  }
  return `${by.size} chains, ${written} rows for ${day}${pruned ? `, pruned ${pruned} old files` : ''}`;
});

// A dry run builds nothing, so there is no dist to check: running the gate there
// could only fail, and a dry mode that fails every time is not a dry mode.
if (!NO_BUILD && !DRY) await step('seo-gate', () => {
  const out = execFileSync('node', ['scripts/seo-check.mjs'], BIG).toString();
  const fatal = (out.match(/(\d+) fatal/) || [])[1] || '0';
  const sitemap = (out.match(/sitemap: (\d+) URLs, (\d+) without a page/) || []);
  // How many pages a crawler can actually walk to, measured from the links the pages
  // carry. A page nothing links to is still in the sitemap, and this is the number
  // that says whether that is 10 pages or 10,000.
  const walk = (out.match(/links: (\d+) pages, (\d+) reachable from the home page, (\d+) never linked/) || []);
  if (fatal !== '0') throw new Error(out.split('\n').slice(0, 6).join(' '));
  return `0 fatal, sitemap ${sitemap[1] || '?'} URLs, ${sitemap[2] || '?'} without a page, links ${walk[3] || '?'} never linked of ${walk[1] || '?'} pages`;
});

// ---------- deploy + verify ----------
// What an unknown path gets is decided in two places. In the repository, by the
// top-level dist/404.html: Pages serves it for any path it cannot match, and its
// absence is what turns on the single-page-app fallback, where every missing path -
// /sitemap.xml included - answers 200 with the home page HTML. Search Console
// refused the sitemap as unfetchable for sixteen hours that way, because it was
// handed the home page's canonical at an XML URL. The second place is the Pages
// project, which can also be set to the SPA fallback explicitly; that leaves no
// trace in any diff here, so it is read before every deploy and the run stops rather
// than publishing on top of a fallback that can swallow an asset.
const NOT_FOUND_MODE = '404-page';
async function pagesProject(token) {
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  let account = process.env.CLOUDFLARE_ACCOUNT_ID || '';
  if (!account) {
    const res = await fetch('https://api.cloudflare.com/client/v4/accounts', { headers });
    const body = await res.json().catch(() => ({}));
    account = ((body.result || [])[0] || {}).id || '';
    if (!res.ok || !account) throw new Error('cannot list the Cloudflare accounts: ' + clip(JSON.stringify(body.errors || body), 160));
  }
  const base = `https://api.cloudflare.com/client/v4/accounts/${account}/pages/projects/aktuel-vitrin`;
  const res = await fetch(base, { headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('cannot read the Pages project: ' + clip(JSON.stringify(body.errors || body), 160));
  return { base, headers, project: body.result || {} };
}
async function checkNotFoundMode(token) {
  const { project } = await pagesProject(token);
  const mode = (((project.deployment_configs || {}).production) || {}).not_found_handling;
  if (mode === 'single-page-application') {
    throw new Error('the Pages project is set to the single-page-application fallback: every missing path, /sitemap.xml included, would answer 200 with the home page (set not_found_handling back to ' + NOT_FOUND_MODE + ' in the Pages project settings)');
  }
  // An unset project setting is not a fault, and it is not something this repository can
  // set: measured 26 Dec, the Pages API answered success to not_found_handling 404-page
  // and to none, and stored neither, while the site itself answered 404 for an unknown
  // path, 404 for a missing .xml and 200 XML for /sitemap.xml. The top-level dist/404.html
  // is what decides it, and the deploy's own probes below are what proves it. The note
  // says that instead of calling the deploy degraded for a setting nobody can change.
  return mode
    ? `not_found_handling ${mode}`
    : 'unknown paths answer 404 from dist/404.html (project fallback setting not set, and the API will not store it; the probes after deploy enforce it)';
}

// The sitemap is a sitemapindex: sitemap.xml names child files and the URLs live in
// them. A count taken on the index alone reads 3 and calls a healthy sitemap broken,
// which is exactly how run #141 went red after it had already deployed.
const sitemapLocs = (body) => (body.match(/<loc>/g) || []).length;
const sitemapChildren = (body) => [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());

const deployStep = async () => {
  if (NO_DEPLOY || DRY) return 'skipped (no-deploy)';
  if (!CAN_PUBLISH) return 'skipped (not the publisher: run with --deploy to publish)';
  const token = cfToken();
  if (!token) throw new Error('no Cloudflare token in the environment');
  const env = { ...process.env, CLOUDFLARE_API_TOKEN: token };
  // A read that fails (an API hiccup, a token without Pages:Read) is not a reason to
  // stop a deploy: the live probes in the verify step below are the hard gate.
  let modeNote = 'fallback mode unchecked';
  try {
    modeNote = await checkNotFoundMode(token);
  } catch (e) {
    // Only a project actually set to the SPA fallback stops the deploy; a read that
    // failed for any other reason is reported and the live probes below judge it.
    if (/single-page-application/.test(String(e && e.message))) throw e;
    modeNote = 'fallback mode unchecked: ' + clip(String((e && e.message) || e), 120);
  }
  const out = execFileSync('npx', ['wrangler', 'pages', 'deploy', 'dist', '--project-name', 'aktuel-vitrin', '--branch', 'main', '--commit-dirty=true'], { env }).toString();
  const id = (out.match(/https:\/\/([a-z0-9]+)\.aktuel-vitrin\.pages\.dev/) || [])[1] || 'unknown';
  const pages = execFileSync('bash', ['-lc', 'find dist -name index.html | wc -l']).toString().trim();
  // The record has to be able to say what shipped and whether it was degraded: a
  // record that cannot say "degraded" is the silence we just closed. This is the
  // file push-snapshot puts in KV as deploy:last, so it is the record the status
  // endpoint and the admin page read.
  const snap = readJson('data/published.json', { offers: [], freshness: [] });
  const fresh = snap.freshness || [];
  // A paused chain is a decision we made, not a fault: metro sits paused on purpose and
  // its last read is old by definition, so counting it here would put our own decision in
  // a list of degradations and teach us to ignore the list. Same distinction the watchdog
  // needed on 24 Dec.
  const chainsCfg = readJson('data/chains.json', {}) || {};
  const isOff = (id) => !!(chainsCfg[id] && (chainsCfg[id].paused === true || chainsCfg[id].enabled === false));
  const stale = fresh.filter((f) => f.stale && !isOff(f.chain)).map((f) => f.chain);
  // One shape for "was this deploy degraded": a boolean at the top, the chains named
  // under it. The old comma string stays where it was, so a reader written against it
  // keeps working while the status page moves to the object.
  const staleReads = fresh
    .filter((f) => f.stale && !isOff(f.chain))
    .map((f) => ({ chain: f.chain, read_at: f.read_at || f.last_ok_at || null, hours: f.stale_hours || null }));
  // The render-time unit-price guard counts what it suppressed; the record carries the
  // number so a suppressed row is visible in /api/ingest-status.json instead of vanishing.
  const unitGuard = readJson('dist/data/unit-guard.json', {}) || {};
  writeJson('/tmp/deploy-last.json', {
    // A count and a threshold, named as such: `unit_absurd: 1000` was read as a thousand
    // rows on 30 Dec when 1000 is the multiplier.
    unit_suppressed_rows: Number(unitGuard.unit_suppressed_rows) || 0,
    // What this record is, said in the record: the deploy that just went live, the commit
    // it ships and the catalogue it carries. On 2 Jan /api/ingest-status.json described a
    // deploy from 30 Dec while the site served 1d7152c, because run 53253823592 deployed
    // and then died before this file reached KV: a reader had no way to tell a stale
    // record from a live one. `commit` is the field that answers which deploy is live -
    // the page's own data-commit is the same value.
    commit: String(process.env.GITHUB_SHA || '').trim().slice(0, 7) || 'local',
    generated: snap.generated_at || null,
    unit_absurd_threshold: Number(unitGuard.unit_absurd_threshold) || 0,
    unit_suppressed_by_rule: unitGuard.unit_suppressed_by_rule || null,
    id,
    at: new Date().toISOString(),
    pages: Number(pages),
    offers: (snap.offers || []).length,
    degraded: stale.join(','),
    degraded_any: stale.length > 0,
    degraded_chains: stale,
    stale_reads: staleReads,
    freshness: fresh,
  });
  deployed = true;
  // The mode note is not a chain: a comma after the DEGRADED list read as if the fallback
  // setting were one more degraded chain. A semicolon keeps the two claims apart.
  return { detail: `deploy ${id}, ${pages} pages, ${(snap.offers || []).length} offers${stale.length ? ', DEGRADED: ' + stale.join(',') : ''}; ${modeNote}` };
};
const perChain = (list) => list.reduce((m, o) => ({ ...m, [o.store]: (m[o.store] || 0) + 1 }), {});

await step('completeness-gate', () => {
  // Never publish a partial catalogue silently: compare what we published per chain
  // against the total the chain itself advertises.
  if (DRY) return 'skipped';
  const published = perChain(readJson('data/published.json', { offers: [] }).offers);
  const lines = [];
  const bad = [];
  const sources = readJson('data/chains.json', {});
  for (const [store, n] of Object.entries(published)) {
    const st = readState(store);
    const mode = (sources[store] && sources[store].total_source) || 'none';
    if (mode === 'page-payload') {
      // The chain's total counts the same product twice when it lists it on two
      // pages, so compare against advertised minus the duplicate links we saw.
      const expected = st.advertised ? st.advertised - (st.duplicate_links || 0) : null;
      const c = completeness({ chain: store, advertised: expected, parsed: st.parsed_count, live: st.count, published: n, fetched: st.cards ? Math.max(0, st.cards - (st.duplicate_links || 0)) : null });
      lines.push(`${store} ${c.known ? `${c.got}/${c.expected} ${c.basis || 'published'} total` : 'total unknown'}`);
      if (!c.ok) bad.push(`${store}: ${c.reason}`);
    } else if (mode === 'rendered-cards') {
      // No published total: the proof is that every card the chain rendered became
      // a product. Cards rendered but not parsed is a parser drop, not a nuance.
      if (!st.cards) { lines.push(`${store} no card count recorded yet`); continue; }
      const rendered = st.cards - (st.duplicate_links || 0);
      const missing = rendered - st.parsed_count;
      const limit = Math.max(3, Math.round(rendered * 0.02));
      lines.push(`${store} ${st.parsed_count}/${rendered} cards`);
      if (missing > limit) bad.push(`${store}: ${missing} of ${rendered} rendered cards did not become products (parsed ${st.parsed_count})`);
    } else {
      lines.push(`${store} total unknown`);
    }
  }
  // A chain that publishes a fraction of its own catalogue is not publishing its
  // catalogue. Sixty per cent is the line: below it the store page says the read is
  // partial instead of presenting 25 of Karaca's 4,184 discounted products as the
  // whole selection (measured 22 Dec 2026: karaca published 25 against its own
  // "(4.184 ürün)" counter, and the gate had nothing to compare because the chain
  // declared no total_source).
  const partial = [];
  try {
    for (const [store, n] of Object.entries(published)) {
      const st = readState(store);
      const adv = st && Number(st.advertised);
      if (!Number.isFinite(adv) || adv <= 0) continue;
      if (n < adv * 0.6) {
        partial.push(`${store} ${n} of ${adv} (${Math.round((n / adv) * 100)}%)`);
        writeState(store, { ...st, partial_read: true });
      } else if (st.partial_read) writeState(store, { ...st, partial_read: false });
    }
  } catch (e) { lines.push('partial-read check failed: ' + String(e && e.message || e).slice(0, 80)); }
  if (partial.length) lines.push('PARTIAL READ: ' + partial.join(', '));
  if (bad.length) throw new Error('catalogue incomplete - ' + bad.join('; '));
  return lines.join(' | ');
});
await step('publish-guard', () => {
  // Never deploy a catalogue that is materially smaller than what is already live
  // unless that is deliberate (--allow-drop).
  if (DRY || NO_DEPLOY || !CAN_PUBLISH) return 'skipped';
  const built = perChain(readJson('data/published.json', { offers: [] }).offers);
  let live = null;
  try {
    live = JSON.parse(execFileSync('bash', ['-lc', 'curl -s --max-time 15 https://aktuel-vitrin-api.ahmedinistanbul.workers.dev/api/offers.json'], BIG).toString());
  } catch (e) { live = null; }
  if (!live || !Array.isArray(live.offers) || !live.offers.length) return 'skipped: live counts unavailable';
  // Compare against what is live AND still on sale today. An offer whose campaign
  // ended overnight is not a scraper failure, and counting it as live made the guard
  // refuse a catalogue that was right: a chain with a short campaign (Tarim Kredi's
  // 19-20 December pages) would drop ~20% by expiry alone and turn every run red.
  // The numbers below are after that filter, and the count left out is named.
  // The published snapshot the API serves does not carry an end date, so an expiry
  // filter on it cannot tell a campaign that ended from a scrape that failed: it
  // counted every live offer as still on sale and read a correct catalogue as a
  // collapse. What the guard is for is a product disappearing from the read, so it
  // now compares ids: a live id that this build does not have at all. Expired offers
  // keep their id in the read until the next catalogue replaces them, so expiry no
  // longer looks like a failure, and a chain that returned nothing still does.
  const builtList = readJson('data/published.json', { offers: [] }).offers;
  const builtIds = new Set(builtList.map((o) => o.id));
  const liveIds = new Set(live.offers.map((o) => o.id));
  // An id is not a product. A chain that reissues its product codes, or a parser that
  // learns the real code, keeps the same product on the site under a new id; counting
  // those as losses made a101's 152 corrected ids look like a catalogue collapse. So a
  // live id that is absent from this build is looked up by what a shopper sees: the same
  // chain and the same title. Found with the same price, the id was regenerated; found
  // at a new price, the offer is still there and its price moved. Neither is a loss.
  // Only an id with no trace of the product anywhere in the build counts, and the limit
  // on those is two percent of the live catalogue.
  const titleKey = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9çğıöşü]+/g, ' ').trim();
  const builtByTitle = new Map();
  for (const o of builtList) {
    const k = o.store + '|' + titleKey(o.title);
    if (!builtByTitle.has(k)) builtByTitle.set(k, o);
  }
  const goneOffers = live.offers.filter((o) => !builtIds.has(o.id));
  let regenerated = 0; let repriced = 0;
  const noTrace = [];
  for (const o of goneOffers) {
    const hit = builtByTitle.get(o.store + '|' + titleKey(o.title));
    if (!hit) noTrace.push(o);
    else if (Number(hit.price) === Number(o.price)) regenerated += 1;
    else repriced += 1;
  }
  // A guard that stops a publish must not stop it for something we chose ourselves.
  // Rows from a chain we disabled, paused or retired are the consequence of a decision,
  // not an unexpected loss, so they do not count against the limit. Only untraced rows
  // from chains we still run do, and both numbers are printed side by side.
  const offChains = new Set();
  try {
    const cfg = readJson('data/chains.json', {}) || {};
    for (const [id, c] of Object.entries(cfg)) if (c && (c.paused === true || c.enabled === false)) offChains.add(id);
  } catch (e) { /* a missing chain list leaves every chain counted */ }
  try { for (const id of Object.keys(readJson('data/retired-chains.json', {}) || {})) offChains.add(id); } catch (e) { /* none retired */ }
  // An offer whose campaign ended is expected to leave: the chain reissued its catalogue
  // and the row is no longer on sale. Its own record says so - a valid.end in the past -
  // and counting it as a loss stopped a correct publish twice (tarimkredi, 61 rows that
  // ended on 21 December while the other 329 rows of the same read were published). So an
  // id this run's read still holds, with an end date before today, is expired and does not
  // count. An id with no end date, or one still running, counts exactly as it did.
  const todayISO = BUILD_DAY;
  const readById = new Map();
  try {
    const cat = readJson(PATHS.offers, { offers: [] });
    for (const o of (cat.offers || [])) readById.set(o.id, o);
  } catch (e) { /* a missing catalogue leaves every row counted */ }
  const expiredNoTrace = [];
  const keptNoTrace = [];
  for (const o of noTrace) {
    const row = readById.get(o.id);
    if (row && row.valid && row.valid.end && String(row.valid.end) < todayISO) expiredNoTrace.push(o);
    else keptNoTrace.push(o);
  }
  const untracedActive = keptNoTrace.filter((o) => !offChains.has(o.store));
const untracedOff = keptNoTrace.filter((o) => offChains.has(o.store));
  const gone = goneOffers.length;
  const pct = liveIds.size ? untracedActive.length / liveIds.size : 0;
  const goneByChain = perChain(untracedActive);
  // A chain does not have to reach the limit to be worth saying out loud: half a percent of
  // the live catalogue from one chain is a chain that lost a visible slice of its own read,
  // and naming it in the run line is what makes that visible before it becomes a stopped
  // publish. The full split is kept per run so the evening report can show a trend.
  const bigChains = Object.entries(goneByChain).filter(([, n]) => liveIds.size && n / liveIds.size >= 0.005);
  const bigLine = bigChains.length
    ? ` | UNTRACED OVER 0.5% OF LIVE: ${bigChains.map(([k, n]) => `${k} ${n} (${((n / liveIds.size) * 100).toFixed(2)}%)`).join(', ')}`
    : '';
  try {
    appendFileSync('data/untraced.jsonl', JSON.stringify({ at: new Date().toISOString(), live: liveIds.size, untraced_active: untracedActive.length, untraced_paused: untracedOff.length, carried: builtList.filter((o) => o.from_previous_read === true).length, by_chain: goneByChain }) + '\n');
  } catch (e) { /* the history is a convenience, never a reason to fail a publish */ }
  const liveCounts = perChain(live.offers);
  const carriedCount = builtList.filter((o) => o.from_previous_read === true).length;
  const line = Object.keys({ ...liveCounts, ...built }).map((s2) => `${s2} ${liveCounts[s2] || 0}->${built[s2] || 0}`).join(' | ')
+ ` (${gone} of ${liveIds.size} live ids absent from this build: ${regenerated} same product under a new id, ${repriced} same title at a new price, ${expiredNoTrace.length} expired before today, ${untracedActive.length} untraced from active chains, ${untracedOff.length} dropped from paused chains, ${carriedCount} carried from the previous read, ${(pct * 100).toFixed(1)}%`;
  const worst = Object.entries(goneByChain).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v} (${((v / liveIds.size) * 100).toFixed(2)}%)`).join(', ');
  // Two percent of live ids with no trace is the line between a catalogue moving on and
  // a chain that broke. Regenerated and repriced ids are reported on their own line and
  // do not count: they are the same products, not losses. Neither do rows from a chain
  // we turned off ourselves.
  // The 2% line no longer refuses anything. Measured on 23 Dec 2026: 1.26% a day leaves
  // the catalogue as ordinary rotation, so the line fired on healthy days, and the one
  // day it should have fired - macrocenter publishing half its catalogue - it slept
  // through, because 498 of 16,000 live is only 3% and the rest of the catalogue covered
  // for it. The refusal now lives in chain-floors, one chain at a time. What is left here
  // is the warning: which ids went, in what shape, and from which chain.
  const over = pct > 0.02 ? ` WARNING: ${(pct * 100).toFixed(1)}% of live ids untraced, over the old 2% line` : '';
  return line + (untracedActive.length ? `; by chain: ${worst}) WARNING: published with ${untracedActive.length} live ids untraced` : ')') + bigLine + over + (flag('allow-drop') ? ' (drop allowed by --allow-drop)' : '');
});
await step('image-guard', () => {
  // The rule and its history live in scripts/pictures.mjs, where the build reads the same
  // picture test. A catalogue that lost its pictures is not a smaller catalogue, it is a
  // broken site, so nothing publishes past this line.
  const now = readJson('data/published.json', { offers: [] }).offers;
  const prev = readJson('data/offers.prev.json', { offers: [] }).offers;
  return imageGuard(now, prev);
});

// A picture that answers 4xx is a broken card, and no gate sees it: image-guard counts
// the offers with no picture, not the ones whose chain CDN refuses the file. Sampled the
// same way every run (120 offers spread across the catalogue) and named here. Never a
// failure: a chain's CDN having a bad day is not a reason to stop publishing.
await step('image-check', async () => {
  if (NO_DEPLOY || DRY) return 'skipped';
  const { execFileSync } = await import('node:child_process');
  try {
    return execFileSync(process.execPath, ['scripts/imagecheck.mjs', '--sample', '120'], { encoding: 'utf8' })
      .trim().split('\n').filter((l) => /^images:/.test(l)).join(' | ');
  } catch (e) {
    return `the sample could not run: ${String(e.message || e).slice(0, 120)}`;
  }
});

// The catalogue the API and the chat read is written BEFORE the pages go out. The
// other order - deploy, then push - left a failure in between with new pages live
// and KV still serving the old snapshot, and nothing said so. If this write fails,
// nothing has been deployed yet, which is the right way round to fail.
//
// When the catalogue is byte-for-byte what KV already holds, nothing is written:
// a run with no new read must not spend a build and three writes republishing
// bytes that are already live.
let CATALOGUE_UNCHANGED = false;
await step('dist-gate', () => {
  if (NO_DEPLOY || DRY) return 'skipped';
  return distGate({ dist: 'dist' });
});

// A tag the middleware injects is a promise that the URL it names is a real file. Two of
// them were not: /assets/header.js and /assets/alert-button.js answered 404 in production
// while the files sat in functions/assets/, because `wrangler pages deploy dist` serves only
// dist/. No other gate could see it - the build was green, the tag was in the markup, and
// the only symptom was a control that never ran and buttons with no handler. A page that
// names an asset the deployment does not serve is a broken page, so it fails here.
await step('asset-gate', () => {
  if (NO_DEPLOY || DRY) return 'skipped';
  // The pictures left dist for the bucket earlier in this run, so the gate asks the bucket
  // as well as the tree: data/r2-keys.txt is the list of keys this run's upload got a 200
  // for. Without that file (no upload this run) the gate is exactly what it was.
  let bucket = null;
  if (existsSync('data/r2-keys.txt')) {
    const keys = new Set(readFileSync('data/r2-keys.txt', 'utf8').split('\n').map((l) => l.trim()).filter(Boolean));
    bucket = { keys, prefix: String(process.env.R2_PREFIX || 'oferta').replace(/^\/+|\/+$/g, '') };
    if (keys.size) console.log(`asset-gate: ${keys.size} key(s) in the bucket from this run's upload`);
  }
  const r = assetGate({ dist: 'dist', functions: 'functions', bucket });
  if (r.missing.length) {
    const named = r.missing.slice(0, 6).map((m) => `${m.path} (${m.why})`).join(', ');
    throw new Error(`${r.missing.length} asset(s) named on a page are neither in dist nor in the bucket: ${named}${r.missing.length > 6 ? `, and ${r.missing.length - 6} more` : ''}`);
  }
  const inBucket = r.fromBucket && r.fromBucket.length ? `, ${r.fromBucket.length} answered from the bucket` : '';
  return `${r.injected.length} injected and ${r.refs.length} referenced asset(s) resolve in dist${inBucket}, checked across ${r.pagesChecked} of ${r.pagesTotal} built page(s)`;
});

// The five classes a person found by hand on 25 Dec, checked against the built output the
// way a visitor meets it: a link that resolves (the locale switcher and the hreflang
// alternates included), a language a page offers that is really translated, a count the
// code computed rather than a person typing it, a basket sentence that carries its own
// numbers, a product filed under the category its name belongs to. scripts/visitorgate.mjs
// owns the rules and exits non-zero on any of them; this step refuses to deploy on that,
// and prints what it caught so the run log carries the evidence rather than a bare exit.
await step('visitor-gate', () => {
  if (!existsSync('dist/data/offers.json') && !existsSync('dist/data/offers.json.gz')) return 'skipped (no dist to check)';
  const r = spawnSync('node', ['scripts/visitorgate.mjs', 'dist'], { encoding: 'utf8', ...BIG });
  const lines = String(r.stdout || '').trim().split('\n').filter((l) => /^(FAIL|ok |visitor gate)/.test(l));
  if (r.status !== 0) {
    // The gate prints the offending paths under each FAIL, indented, and this filter used
    // to drop every one of them: run #241 failed on "16 distinct path(s) resolve to
    // nothing" and the log named none of the sixteen, so the failure could not be acted
    // on without rebuilding the whole site locally. Keep the indented lines, bounded.
    // Every indented line, not the first forty: the gate prints one line per dead path and
    // forty was still a clip (27 Dec: 49 dead paths, the log named ten of them).
    const examples = String(r.stdout || '').split('\n').filter((l) => /^\s{4,}\S/.test(l));
    // Printed, not only thrown: the step wrapper truncates the error message, so run #245
    // failed on 16 dead paths and the log still named none of them. Stdout survives.
    console.log(`visitor gate: ${examples.length} example line(s)`);
    for (const ex of examples) console.log('  ' + ex.trim());
    throw new Error(`visitor gate failed:\n${lines.join('\n')}\n${String(r.stderr || '').slice(0, 600)}`);
  }
  return lines.join(' | ');
});

await step('reconcile-state', () => {
  // A state file is a cache of the snapshot it came from, so a stale one can be
  // rebuilt from that snapshot - but only when the snapshot itself proves the
  // published count is right. Anything else is left for the invariant to fail on.
  if (DRY) return 'skipped';
  const built = perChain(readJson('data/published.json', { offers: [] }).offers);
  const repaired = [];
  for (const [store, n] of Object.entries(built)) {
    const st = readState(store);
    if ((st.count || 0) === n) continue;
    const snap = st.fingerprint ? readJson(`${PATHS.snapshots}/${store}-${st.fingerprint}.json`, null) : null;
    if (snap && stillOnSale(snap.offers, BUILD_DAY).length === n) {
      writeState(store, { ...st, count: n, parsed_count: (snap.offers || []).length });
      repaired.push(`${store} ${st.count || 0} -> ${n} of ${(snap.offers || []).length} parsed`);
      continue;
    }
    // The published snapshot can prove a state that holds MORE than the site serves: that
    // is a stale cache. It cannot prove one that holds LESS - a fresh read that dropped
    // rows, or a real gap - and raising the counter to match an older snapshot is how a
    // drop gets hidden. On 2 Jan this step raised hakmar's 241 to the snapshot's 251 and
    // the invariant then failed on the number it had just written.
    if ((st.count || 0) < n) {
      repaired.push(`${store} ${st.count || 0} left alone, below the snapshot's ${n} (a read that dropped rows is not a stale cache)`);
      continue;
    }
    writeState(store, { ...st, count: n, reconciled_from: 'published.json' });
    repaired.push(`${store} ${st.count || 0} -> ${n} from published snapshot`);
  }
  return repaired.length ? 'repaired from snapshot: ' + repaired.join(', ') : 'state already agrees';
});

await step('invariant', () => {
  // The one thing everything depends on: the site data, the built pages and every
  // chain's state describe the same set of offers.
  if (DRY) return 'skipped';
  // A paused or disabled chain is not part of the site, so it is not part of this
  // comparison either. The build drops its rows from what it publishes (so "built" is 0
  // for it) while the catalogue still holds them until the next full run; comparing the
  // two counted a decision as a contradiction and turned run #94 red on 24 Dec with
  // "koctas built 0 vs on sale 48, metro built 0 vs on sale 10".
  const chainsCfg = readJson('data/chains.json', {}) || {};
  const isOff = (id) => isChainOff(chainsCfg, id);
  const published = readJson('data/published.json', { offers: [] }).offers;
  // Both sides of the comparison leave a paused chain out. The left side did not, and on
  // 1 Jan that was the whole failure: kimmarket was paused on 30 Dec and its 109 rows were
  // still in the published snapshot, while the build had already dropped them from the
  // catalogue it renders - so the gate compared 109 pages that do not exist against 0
  // offers and refused a deploy that was correct. The comment above has said "a paused or
  // disabled chain is not part of this comparison" since 24 Dec; now the code does.
  // Same accounting as publish-guard: ids, not counts. The counts differed by an expiry
  // filter applied to the catalogue side alone - hakmar's snapshot kept 251 rows, ten of
  // them past their end date because a chain that reads a row after its end date keeps it,
  // and the filter dropped those ten from the other side: "built 251 vs on sale 241" read as
  // a contradiction when both sides described the same catalogue.
  const { built, orphans, drifted, carried: carriedKept, dropped: droppedKept, rebuilt, held: heldKept } = chainDrift({
    published,
    offers: readJson(PATHS.offers, { offers: [] }).offers,
    cfg: chainsCfg,
    // The rows each chain says it kept from its previous read, by id. A carried row is
    // published without being in this read, and the build recorded exactly which ones.
    carried: Object.fromEntries(Object.keys(chainsCfg).map((id) => [id, new Set((readState(id).carried_ids || []).map(String))])),
    // And the rows it removed on purpose: a second consecutive miss, a read past the
    // chain's age limit, an ended campaign, or a duplicate of a row this read carries
    // under a new id. Without this the gate called hakmar's twelve dropped mf rows drift.
    dropped: Object.fromEntries(Object.keys(chainsCfg).map((id) => [id, new Set((readState(id).dropped_ids || []).map(String))])),
    // A chain under an active hold publishes its last good read, so its rows are meant to
    // disagree with this read until the hold ends.
    held: new Set([...holdsByStore({ chains: chainsCfg, dropAllow: readJson('data/drop-allow.json', {}), root: '.' }).values()]
      .filter((e) => e.verdict && e.verdict.applies)
      .map((e) => String(e.hold.store))),
  });
  const carriedNote = (Object.keys(carriedKept).length || Object.keys(droppedKept).length || Object.keys(rebuilt).length || Object.keys(heldKept).length)
    ? ' (' + Object.entries(carriedKept).map(([s, ids]) => `${s} ${ids.length} carried`)
      .concat(Object.entries(droppedKept).map(([s, ids]) => `${s} ${ids.length} dropped`))
      .concat(Object.entries(rebuilt).map(([s, ids]) => `${s} ${ids.length} rebuilt from the shelf file`))
      .concat(Object.entries(heldKept).map(([s, ids]) => `${s} ${ids.length} under a hold`)).join(', ') + ')'
    : '';
  if (drifted.length) {
    throw new Error('the snapshot publishes ids the catalogue does not hold: ' + drifted.map((s) => `${s} ${orphans[s].length} of ${built[s] || 0} (${orphans[s].slice(0, 3).join(', ')})`).join(', ') + carriedNote);
  }
  const mismatched = Object.entries(built).filter(([store, n]) => !isOff(store) && (readState(store).count || 0) !== n);
  if (mismatched.length) {
    throw new Error('state and published snapshot disagree: ' + mismatched.map(([store, n]) => `${store} state ${readState(store).count || 0} vs published ${n}`).join(', '));
  }
  return `${published.length} offers, ${Object.keys(built).length} chains, build and state agree${carriedNote}`;
});
// Cloudflare Pages refuses a single file over 25 MiB, and it refuses it at the deploy,
// after the whole build: on 1 Jan run 53190511345 built for 45 minutes and died on
// dist/data/shard-rows.json at 31.9 MiB - a build intermediate no visitor asks for. The
// file count had already passed, because a count is not a size. This reads every byte
// that would be uploaded and names every file over the line at once, so a run never goes
// red twice for two files it could have seen together; it prints the largest files on
// every run, so the headroom is visible before a build grows into it.
await step('size-gate', () => {
  if (NO_DEPLOY || DRY) return 'skipped';
  if (!existsSync('dist')) return 'skipped (no dist)';
  const files = filesBySize('dist');
  if (!files.length) return 'skipped (dist is empty)';
  console.log('largest files in dist:\n' + files.slice(0, 6).map((f) => `  ${mib(f.size)} ${f.path}`).join('\n'));
  const over = files.filter((f) => f.size > SIZE_LIMIT);
  if (over.length) {
    throw new Error(`${over.length} file(s) would be refused by Cloudflare Pages (25 MiB a file, line here ${SIZE_LIMIT / 1048576} MiB): ${over.map((f) => `${f.path} = ${mib(f.size)}`).join(', ')}. Nothing was deployed. A file no visitor asks for does not belong in dist; one they do is served compressed.`);
  }
  return `${files.length} files, largest ${mib(files[0].size)} ${files[0].path}, line ${SIZE_LIMIT / 1048576} MiB`;
});

// The deploy is the last thing that can fail the site, so it is the last thing that
// runs before the checks that only describe it. Every assertion that can be made
// against the build (state, invariant, sitemap, robots, css) has already passed.
await step('deploy', deployStep);

// The KV writes come after the deploy, on the parent's rule: all the checks, then the
// deploy, then KV, then the live verify. A KV failure after a good deploy still turns
// the run red, and that is the honest record - the site is up, the API is behind, and
// the run says so instead of hiding it behind a green tick.
await step('push-catalogue', () => {
  if (NO_DEPLOY || DRY) return 'skipped';
  if (!CAN_PUBLISH) return 'skipped (not the publisher)';
  const token = cfToken();
  if (!token) throw new Error('no Cloudflare token in the environment');
  const env = { ...process.env, CLOUDFLARE_API_TOKEN: token };
  const ns = KV_NS;
  const published = readJson('data/published.json', { offers: [] });
  let live = null;
  try {
    const raw = execFileSync('npx', ['wrangler', 'kv', 'key', 'get', 'offers:v1', '--namespace-id', ns, '--remote', '--text'], { env, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 }).toString();
    live = JSON.parse(raw);
  } catch { live = null; }
  // Compare what KV actually holds, not the date it was generated: a build that adds
  // a brand, a unit or a corrected field to the same catalogue leaves generated_at and
  // the offer count alone, and the old check skipped the write, so the pages carried
  // the change and the API did not. A hash of the offers sees any change at all.
  // The catalogue that goes to KV is the published snapshot without the two description
  // fields. KV refuses a value over 25 MiB - "Value size 27255723 bytes exceeds maximum
  // allowed size of 25MiB", after 28,402,406 was refused with "27MiB" named in the same
  // message (run 53204335375, 1 Jan) - and the snapshot crossed it the day descriptions
  // arrived. Neither field is lost to a reader:
  //   desc     the worker puts it back at read time from descriptions:v1 (worker/index.js:
  //            "for (const o of snap.offers) { const d = descs[o.id]; if (d) o.desc = d; }")
  //   descgen  the text the build writes for an offer page, read by scripts/offerdesc.mjs
  //            and by nothing that serves the API
  // The hash that decides "unchanged" is taken over the same projection, or a live copy
  // without them would look different on every run and be rewritten every run.
  const forKv = kvCatalogue(published);
  const contentHash = (obj) => createHash('sha1').update(JSON.stringify((obj && obj.offers) || [])).digest('hex');
  const same = Boolean(live && Array.isArray(live.offers)
    && live.offers.length === forKv.offers.length
    && contentHash(live) === contentHash(forKv));
  if (same) {
    CATALOGUE_UNCHANGED = true;
    return `catalogue unchanged (${published.generated_at}, ${(published.offers || []).length} offers): no write`;
  }
  // The size is checked here, not discovered as a 413: KV's limit is the one thing that can
  // refuse this write and leave a deployed site whose API still serves the old catalogue -
  // which is what happened, and the run said "A request to the Cloudflare API…" and stopped.
  const kvBody = JSON.stringify(forKv);
  const KV_MAX = 25 * 1024 * 1024;
  if (Buffer.byteLength(kvBody) > KV_MAX) {
    const big = Object.entries(forKv.offers.reduce((m, o) => { for (const [k, v] of Object.entries(o)) m[k] = (m[k] || 0) + JSON.stringify(v).length; return m; }, {}))
      .sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `${k} ${(n / 1048576).toFixed(1)} MiB`).join(', ');
    throw new Error(`the catalogue is ${(Buffer.byteLength(kvBody) / 1048576).toFixed(1)} MiB and KV refuses a value over 25 MiB: the API would keep serving the previous catalogue while the site published this one. Largest fields: ${big}. A field the API does not serve does not belong in this copy.`);
  }
  writeFileSync('/tmp/kv-offers.json', kvBody);
  execFileSync('npx', ['wrangler', 'kv', 'key', 'put', '--namespace-id', ns, 'offers:v1', '--path', '/tmp/kv-offers.json', '--remote'], { env, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 });
  return `catalogue pushed (${published.generated_at}, ${(published.offers || []).length} offers)`;
});

// The chat's token index is built once, here, from the same array that was just
// written to offers:v1 - and keyed by the count the WORKER will compute, which is
// the deduped count, not the raw one (862 rows collapse to 847 by the worker's own
// rule). A key packed under the raw count never matches, and then the first question
// after every publish pays for a full rebuild, which is the CPU limit we are trying
// to stay under. packedIndex, dedupe and indexKey are the worker's own functions, so
// the pipeline cannot drift from what the worker looks up.
await step('push-index', async () => {
  if (NO_DEPLOY || DRY) return 'skipped';
  if (!CAN_PUBLISH) return 'skipped (not the publisher)';
  // Even when the catalogue is unchanged the pointer and the meta are rewritten: an
  // index written by hand (index-only) can be older than the pages, and a missing
  // pointer is what sends the chat back to parsing the whole catalogue.
  const token = cfToken();
  if (!token) throw new Error('no Cloudflare token in the environment');
  const env = { ...process.env, CLOUDFLARE_API_TOKEN: token };
  const ns = KV_NS;
  // The array that was actually published: data/published.json, the same file
  // push-catalogue just wrote to offers:v1. It is NOT data/offers.json - that is the
  // build input, and the publish drops what the guards reject and what is paused, so
  // packing the input left the chat holding 18,508 rows while the site served 18,325.
  // Measured 24 Dec 2026: 187 rows of drift, koctas 48, metro 10, bim 129 - the chat
  // could answer with offers, and whole paused chains, that the site does not show.
  const published = readJson('data/published.json', null);
  if (!published || !Array.isArray(published.offers)) {
    throw new Error('push-index: data/published.json is missing or has no offers array - refusing to pack an index the site does not serve');
  }
  globalThis.self = globalThis;   // the worker modules register themselves on `self`
  const { dedupe, packedIndex, indexKey } = await import('../worker/assistant.js');
  const offers = dedupe(published.offers || []);
  if (!offers.length) throw new Error('push-index: the published catalogue is empty - refusing to write an empty chat index');
  const key = indexKey(published.generated_at, offers.length);
  writeJson('/tmp/chat-index.json', packedIndex(offers));
  execFileSync('npx', ['wrangler', 'kv', 'key', 'put', '--namespace-id', ns, key, '--path', '/tmp/chat-index.json', '--remote'], { env, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 });
  // The worker has to find the index without loading the catalogue first, which is
  // what the key itself used to require. A pointer key is a few bytes and is read
  // before everything else; chat:meta:v1 answers /api/meta.json without a catalogue.
  const pointer = '/tmp/chat-pointer.txt';
  writeFileSync(pointer, key);
  execFileSync('npx', ['wrangler', 'kv', 'key', 'put', '--namespace-id', ns, 'chat:idx:current', '--path', pointer, '--remote'], { env, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 });
  // A pointer that did not land leaves the chat on the previous pack while the run
  // still reports success - which is how a 187-row drift stayed invisible. Read it
  // back, and fail the publish rather than finish green on yesterday's pack.
  const back = execFileSync('npx', ['wrangler', 'kv', 'key', 'get', 'chat:idx:current', '--namespace-id', ns, '--remote', '--text'], { env, stdio: 'pipe', maxBuffer: 4 * 1024 * 1024 }).toString().trim();
  if (back !== key) throw new Error(`push-index: chat:idx:current reads "${back}" after writing "${key}" - the chat would keep answering from the previous pack`);
  const meta = readJson('dist/data/meta.json', null);
  if (meta) {
    writeJson('/tmp/chat-meta.json', { generated_at: meta.generated_at, offers: meta.offers, stores: meta.stores, categories: meta.categories });
    execFileSync('npx', ['wrangler', 'kv', 'key', 'put', '--namespace-id', ns, 'chat:meta:v1', '--path', '/tmp/chat-meta.json', '--remote'], { env, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 });
    // The site's own count and the array the chat answers from must be the same
    // number. They were not on 24 Dec, and nothing in the log said so.
    if (Number(meta.offers) !== Number(published.offers.length)) {
      console.log(`::warning title=chat-index::the site publishes ${meta.offers} offers but the chat index was packed from ${published.offers.length} rows`);
    }
  }
  // The chat must not derive its own shelves: the build writes them, and the worker reads a
  // KV key instead of fetching pages.dev on every cold isolate. Guarded, because the file
  // only exists once the build step has run - a run without it skips the put and says so
  // rather than failing.
  if (existsSync('dist/data/shelves.json')) {
    const full = readJson('dist/data/shelves.json', null);
    const groups = (full && full.groups) || [];
    if (!groups.length) {
      console.log('::warning title=chat-shelves::dist/data/shelves.json carries no groups; nothing written');
    } else {
      // One key cannot hold this: the shelf file is 1,549 KB against KV's 1 MB value, and
      // the skipped write was a warning the run went green on twice. The keys that match a
      // question are 93 KB together and stay in one index; the ids are packed into buckets
      // under the 750 KB ceiling, and a bucket is read only when its shelf is the one the
      // question landed on.
      const CAP = 750 * 1024;
      const buckets = [];
      const indexGroups = [];
      for (let i = 0; i < groups.length; i++) {
        const g = groups[i];
        const ids = Array.isArray(g.ids) ? g.ids : [];
        const bytes = JSON.stringify(ids).length + 8;
        let cur = buckets[buckets.length - 1];
        if (!cur || cur.bytes + bytes > CAP) { cur = { bytes: 0, ids: {} }; buckets.push(cur); }
        cur.ids[String(i)] = ids;
        cur.bytes += bytes;
        indexGroups.push({ keys: g.keys || [], tr: g.tr || [], cats: g.cats || [], n: ids.length, b: `shelves:v2:${buckets.length}`, i });
      }
      const index = {
        v: 2,
        built: full.built || new Date().toISOString(),
        rule: full.rule || '',
        buckets: buckets.map((b, k) => ({ key: `shelves:v2:${k + 1}`, bytes: b.bytes, groups: Object.keys(b.ids).length })),
        groups: indexGroups,
      };
      const put = (key, path) => execFileSync('npx', ['wrangler', 'kv', 'key', 'put', '--namespace-id', ns, key, '--path', path, '--remote'], { env, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 });
      const readBack = (key) => execFileSync('npx', ['wrangler', 'kv', 'key', 'get', '--namespace-id', ns, key, '--remote', '--text'], { env, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 }).toString();
      const written = [];
      const writeOne = (key, path) => {
        const bytes = statSync(path).size;
        if (bytes > 1024 * 1024) {
          console.log(`::warning title=chat-shelves::${key} is ${Math.round(bytes / 1024)} KB, past the 1 MB single-key size; not written`);
          return false;
        }
        put(key, path);
        // Read it back. A green run whose write was skipped is how the shelf went missing
        // twice tonight, so the log says what the namespace actually holds, in bytes.
        const got = readBack(key);
        const gotBytes = Buffer.byteLength(got);
        if (!gotBytes || Math.abs(gotBytes - bytes) > 2) {
          console.log(`::warning title=chat-shelves::${key} read back ${gotBytes} bytes against ${bytes} written; the shelf is not what was sent`);
          return false;
        }
        written.push(`${key} ${Math.round(gotBytes / 1024)} KB`);
        return true;
      };
      writeJson('/tmp/chat-shelves-index.json', index);
      writeOne('shelves:v2:index', '/tmp/chat-shelves-index.json');
      buckets.forEach((b, k) => {
        const path = `/tmp/chat-shelves-${k + 1}.json`;
        writeJson(path, { v: 2, ids: b.ids });
        writeOne(`shelves:v2:${k + 1}`, path);
      });
      console.log(`shelves: ${indexGroups.length} groups in ${buckets.length} bucket(s); written and read back: ${written.join(', ')}`);
    }
  } else {
    console.log('shelves: dist/data/shelves.json not written by this build, shelves left as they were');
  }
  return `chat index ${key} packed from ${offers.length} offers (published array ${published.offers.length} rows, pointer verified, site meta ${meta ? meta.offers : 'missing'})`;
});

// Everything that can be judged from the built output is judged HERE, before the
// deploy. A check that runs after the deploy cannot protect the site: the deploy has
// already happened, and the red run publishes exactly like a green one.


// A KV write fails transiently - a 429 or a 5xx from the API, a wrangler hiccup - and a
// bare execFileSync turns that into a red run after a good deploy. Measured in the run
// log: nine KV failures, two of them on this step (274 on 27 Dec, and 17 Dec) and seven
// on status. The write is the same bytes to the same key every time, so a retry costs
// nothing and keeps the record the run exists to leave behind.
// A function declaration, not a const arrow. The failure path can reach pushStatus
// before the module has evaluated this line - the 18:03Z run on 28 Dec died with
// "Cannot access 'kvPut' before initialization at pushStatus", so the run that most
// needed to record why it failed recorded a second error instead. The same trap is
// described below for rowKeyOf, and this is the same fix.
// The catalogue as it goes to KV: without the two description fields, because Cloudflare
// refuses a value over 25 MiB ("Value size 27255723 bytes exceeds maximum allowed size of
// 25MiB", run 53204335375) and neither field is lost to a reader - the worker re-attaches
// desc from descriptions:v1 when it reads the snapshot, and descgen is the build's text for
// an offer page (scripts/offerdesc.mjs). Both copies of the catalogue in KV - offers:v1 and
// the versioned snapshot:<deploy> - are written from this one function, so they cannot
// disagree about what a reader sees.
function kvCatalogue(published) {
  return { ...published, offers: ((published && published.offers) || []).map(({ desc, descgen, ...rest }) => rest) };
}

function kvPut(key, path, env, attempts = 3) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      execFileSync('npx', ['wrangler', 'kv', 'key', 'put', '--namespace-id', KV_NS, key, '--path', path, '--remote'], { env, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 });
      return i;
    } catch (e) {
      lastErr = e;
      if (i < attempts) execFileSync('sleep', [String(i * 5)]);
    }
  }
  throw lastErr;
}

await step('push-snapshot', () => {
  if (NO_DEPLOY || DRY) return 'skipped';
  if (!CAN_PUBLISH) return 'skipped (not the publisher)';
  // offers:v1 was written before the deploy; this step only versions the snapshot
  // against the deploy id, which does not exist until the deploy has happened. When
  // the catalogue did not change there is nothing new to version - but deploy:last still
  // has to be written, because it is the record /api/ingest-status.json answers from and
  // an unchanged catalogue is still a new deploy. Returning early here on 2 Jan left the
  // status endpoint reporting a deploy from 30 Dec after a site that had shipped twice.
  const VERSION = !CATALOGUE_UNCHANGED;
  const token = cfToken();
  if (!token) throw new Error('no Cloudflare token in the environment');
  const env = { ...process.env, CLOUDFLARE_API_TOKEN: token };
  // A versioned copy of every snapshot we publish, so a bad catalogue can be put
  // back: offers:v1 alone is overwritten and there is nothing to return to.
  const deployId = VERSION ? (readJson('/tmp/deploy-last.json', {}) || {}).id : null;
  if (deployId) {
    // The same bytes offers:v1 carries: the raw data/published.json is 27.1 MiB and KV
    // refuses it, which is how run 53253823592 deployed the site and then failed here -
    // and, because this line threw before deploy:last was written, left /api/ingest-status
    // reporting the previous deploy.
    const snapPath = '/tmp/kv-snapshot.json';
    writeFileSync(snapPath, JSON.stringify(kvCatalogue(readJson('data/published.json', { offers: [] }))));
    kvPut('snapshot:' + deployId, snapPath, env);
  }
  kvPut('deploy:last', '/tmp/deploy-last.json', env);
  return 'deploy record pushed' + (deployId ? ` (versioned as snapshot:${deployId})` : ' (catalogue unchanged: no versioned snapshot)');
});

await step('verify', async () => {
  if (NO_DEPLOY || DRY) return 'skipped';
  const css = execFileSync('bash', ['-lc', 'curl -s "https://oferta.com.tr/assets/app.css?v=$(date +%s)"']).toString();
  if (!css.includes('--brand')) throw new Error('served app.css is not the real stylesheet');
  // KV is eventually consistent: the snapshot push allows up to 90 seconds, and this
  // check used to read it once. One slow propagation turned a good deploy into a red
  // run, so it waits for the same window before it calls a disagreement.
  const published = readJson('data/published.json', { offers: [] }).offers;
  const built = published.length;
  // The deploy is checked against the build that made it, not against the API. The API
  // serves whatever snapshot was published last, so comparing the two turned a correct
  // site-only deploy red on every run and hid the one thing worth checking: whether the
  // pages that just went out carry the pictures the build had.
  // The edge keeps handing back the previous deployment's copy of a file for a few
  // seconds after an upload finishes, and this read used to happen once, immediately,
  // with no cache-buster. On 23 Dec 2026 that failed run #182 on a correct deploy: the
  // file it read belonged to deployment 1613fe2d (17,598 rows, 215 without a picture)
  // while the run's own deployment aa854423 served 17,597 rows and 107, which is exactly
  // what the build had counted. Every earlier run passed because the count happened not
  // to move between two deployments, so a stale read gave the right answer by accident.
  // A verdict that depends on which copy the edge hands back is a race, not a check: wait
  // for the deployment the way the build-stamp check below waits, then judge it.
  const builtNoImage = published.filter((o) => !o.image).length;
  let servedNoImage = -1;
  for (let i = 0; i < 12; i++) {
    if (i) await new Promise((r) => setTimeout(r, 5000));
    const served = JSON.parse(execFileSync('bash', ['-lc', `curl -s "https://oferta.com.tr/data/offers.json?cb=${Date.now()}"`], BIG).toString()).offers || [];
    servedNoImage = served.filter((o) => !o.image).length;
    if (servedNoImage <= builtNoImage + 5) break;
  }
  if (servedNoImage > builtNoImage + 5) throw new Error(`the deploy serves ${servedNoImage} offers without a picture but the build made ${builtNoImage}`);
  const notFound = execFileSync('bash', ['-lc', 'curl -s -o /dev/null -w "%{http_code}" https://oferta.com.tr/no-such-page-xyz']).toString().trim();
  if (notFound !== '404') throw new Error('unknown paths are not 404 (' + notFound + ')');
  // The sitemap is the only route Google has to 2,900 pages, and it was refused as
  // unfetchable when an XML URL answered with the app shell instead. Two things have
  // to hold after every deploy: the real assets answer as themselves, and a path that
  // does not exist answers 404 rather than a page with a 200.
  const probe = async (path) => {
    const res = await fetch('https://oferta.com.tr' + path, { cache: 'no-store', headers: { 'cache-control': 'no-cache' } });
    return { status: res.status, type: res.headers.get('content-type') || '', body: await res.text() };
  };
  // A green run has to mean the build that just finished is the build readers get. On
  // 22 December a run reported success while the live page still carried the previous
  // stamp, and the only way to notice was to open the page in a browser. Two facts are
  // checked here, both from the live site: the build stamp in the page's <html>, and the
  // search index, which is a file the search page cannot work without.
  // Two stamps, because one is not enough: data-build is a hash of the asset files, so
  // two builds that changed nothing share it; data-offers-src carries the per-build
  // page stamp, which moves on every build. The pair says "this exact build is live".
  const builtHome = readFileSync('dist/index.html', 'utf8');
  const builtStamp = (builtHome.match(/data-build="([0-9a-f]{8})"/) || [])[1];
  const builtPage = (builtHome.match(/data-offers-src="[^"]*[?&]v=([0-9a-f]{8})"/) || [])[1];
  if (!builtStamp || !builtPage) throw new Error('the built home page carries no build stamps');
  let liveStamp = '', livePage = '';
  for (let i = 0; i < 12 && (liveStamp !== builtStamp || livePage !== builtPage); i++) {
    if (i) await new Promise((r) => setTimeout(r, 5000));
    const home = await probe('/?build-check=' + Date.now());
    liveStamp = (home.body.match(/data-build="([0-9a-f]{8})"/) || [])[1] || '';
    livePage = (home.body.match(/data-offers-src="[^"]*[?&]v=([0-9a-f]{8})"/) || [])[1] || '';
  }
  if (liveStamp !== builtStamp || livePage !== builtPage) {
    throw new Error(`the live page is not this build: live data-build ${liveStamp || '(none)'} / page ${livePage || '(none)'}, built ${builtStamp} / ${builtPage}`);
  }
  // The API is what the site's own search box and filter chips read, and on 26 Dec it
  // answered 23,659 offers while the site published 24,469: 810 offers were on the site
  // and invisible to search and to every filter. A catalogue that disagrees with itself
  // is a shopper who cannot find what we publish, so the run fails when the two counts
  // differ. KV is eventually consistent, so it waits the same window as the checks above.
  const API_URL = 'https://aktuel-vitrin-api.ahmedinistanbul.workers.dev';
  let apiTotal = -1;
  for (let i = 0; i < 12; i++) {
    if (i) await new Promise((r) => setTimeout(r, 5000));
    try {
      const r = await fetch(API_URL + '/api/offers.json?cb=' + Date.now(), { cache: 'no-store', headers: { 'cache-control': 'no-cache' } });
      const j = await r.json();
      apiTotal = Array.isArray(j.offers) ? j.offers.length : -1;
      if (apiTotal === built) break;
    } catch (e) { apiTotal = -1; }
  }
  if (apiTotal !== built) throw new Error(`the API serves ${apiTotal} offers but the site publishes ${built}: the search and the filters would miss ${built - apiTotal} of them`);
  const idx = await probe('/data/idx/w-s.json?build-check=' + Date.now());
  if (idx.status !== 200) throw new Error(`the search index answered ${idx.status}`);
  let idxOk = false;
  try {
    const j = JSON.parse(idx.body);
    idxOk = Array.isArray(j) ? j.length > 0 : (j && typeof j === 'object' && Object.keys(j).length > 0);
  } catch (e) { idxOk = false; }
  if (!idxOk) throw new Error('the search index did not come back as non-empty JSON');
  const sm = await probe('/sitemap.xml');
  if (sm.status !== 200) throw new Error(`/sitemap.xml answered ${sm.status}`);
  if (!/xml/i.test(sm.type)) throw new Error(`/sitemap.xml answered as ${sm.type}`);
  if (!/^(<\?xml|<urlset)/.test(sm.body.trim())) throw new Error('/sitemap.xml is not XML: the fallback page was served at its URL');
  let smUrls = 0;
  let smChildren = 0;
  if (/<sitemapindex/.test(sm.body)) {
    const locs = sitemapChildren(sm.body);
    smChildren = locs.length;
    for (const loc of locs) {
      const r = await probe(new URL(loc).pathname);
      if (r.status !== 200) throw new Error(`sitemap child ${loc} answered ${r.status}`);
      if (!/<urlset/.test(r.body)) throw new Error(`sitemap child ${loc} is not a <urlset>`);
      smUrls += sitemapLocs(r.body);
    }
  } else {
    smUrls = sitemapLocs(sm.body);
  }
  if (smUrls < 100) throw new Error(`/sitemap.xml holds ${smUrls} URLs`);
  // The IndexNow key file is how a search engine proves this site controls the host it
  // submits for. A missing or mis-typed key file is a silent refusal, so it is checked
  // here with the rest of what a crawler reads.
  const keyProbe = await probe('/' + INDEXNOW_KEY + '.txt');
  if (keyProbe.status !== 200 || keyProbe.body.trim() !== INDEXNOW_KEY) throw new Error(`/${INDEXNOW_KEY}.txt answered ${keyProbe.status} with "${keyProbe.body.slice(0, 40)}"`);
  if (!/text\/plain/.test(keyProbe.type)) throw new Error(`/${INDEXNOW_KEY}.txt is served as ${keyProbe.type}, not text/plain`);
  const rb = await probe('/robots.txt');
  const rbSitemap = /^Sitemap:/m.test(rb.body);
  if (rb.status !== 200 || !rbSitemap) throw new Error(`/robots.txt answered ${rb.status} and ${rbSitemap ? 'names' : 'does not name'} a sitemap`);
  const stamp = Date.now();
  for (const path of [`/no-such-asset-${stamp}.xml`, `/no-such-asset-${stamp}.txt`]) {
    const r = await probe(path);
    if (r.status !== 404) throw new Error(`${path} answered ${r.status} ${r.type}, not 404: the fallback is being served at asset URLs (not_found_handling has to be ${NOT_FOUND_MODE})`);
  }
  // The picture binding, asked of the deployment itself before any run relies on it. Pages
  // serves a static file before it runs a Function, so a picture that is still in dist says
  // nothing about the bucket; /assets/__binding asks the bucket and answers what it found.
  let pics = 'pictures served from the deployment';
  if (String(process.env.R2_IMAGES || '') === '1') {
    const b = await probe('/assets/__binding?cb=' + Date.now());
    const body = String(b.body || '');
    if (b.status !== 200 || !/^binding=ok/m.test(body)) {
      throw new Error(`R2_IMAGES is 1 but the deployment cannot answer from the bucket (${b.status}: ${body.split('\n').slice(0, 2).join(' ')}) - the pictures would 404 for every visitor`);
    }
    pics = 'pictures served from R2 (' + body.split('\n').filter(Boolean).join(', ') + ')';
    // The binding answering for a key is not the same as a picture a browser asks for: Pages
    // serves a static file before it runs a Function, so the only proof is a URL the build
    // itself names, asked with a cache-busting query so the edge cannot answer from a copy it
    // kept from an earlier deploy. This is the check that would have caught run 53204335375:
    // the probe answered binding=ok while every picture URL 404'd, because the function
    // expected /assets/ inside the path it is already mounted on.
    const pic = (builtHome.match(/\/assets\/[A-Za-z0-9._/-]+\.(?:webp|jpe?g|png)/) || [])[0];
    if (!pic) throw new Error('R2_IMAGES is 1 but the built home page names no picture to ask for');
    const picRes = await fetch('https://oferta.com.tr' + pic + '?r2-check=' + Date.now(), { cache: 'no-store', headers: { 'cache-control': 'no-cache' } });
    const picSrc = picRes.headers.get('x-img-source') || '';
    if (picRes.status !== 200 || picSrc !== 'r2') {
      throw new Error(`${pic} answered ${picRes.status}${picSrc ? ` from ${picSrc}` : ' with no x-img-source'}: the pictures left the deployment and the bucket is not answering for them, so every visitor without a cached copy sees a broken image`);
    }
    pics += `, ${pic} answered 200 from r2`;;
  }
  return `css real, deploy serves build ${built}, 404 ok, sitemap ${smUrls} URLs as XML${smChildren ? ` (${smChildren} child files)` : ''}, missing .xml/.txt 404, indexnow key served, ${pics}`;
});

// IndexNow tells Bing, Yandex, Seznam and Naver which URLs changed, with no account and no
// Webmaster Tools: the site proves control with a key file at its root. Measured in Search
// Console on 26 Dec 2026, Google had indexed the home page and crawled none of the offer or
// store pages, while Bing - which takes IndexNow - sent 15 visits to Google's 3.
//
// It runs after the deploy, so it only ever announces URLs that are live, and it sends the
// pages that changed in this run, never the whole catalogue: a submission that repeats
// seventy thousand unchanged URLs teaches the engine to ignore the ones that did change.
// A refusal from the endpoint is reported in the line, not thrown: a search engine's bad
// minute must not fail a publish.
await step('indexnow', async () => {
  if (NO_DEPLOY || DRY) return 'skipped';
  const now = readJson('data/offers.json', { offers: [] }).offers;
  const prev = readJson('data/offers.prev.json', { offers: [] }).offers;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
  const { urls, total, capped } = changedUrls({ now, prev, today });
  if (!urls.length) return 'nothing changed since the previous catalogue';
  let res;
  try {
    res = await submitWithRetry(urls);
  } catch (e) {
    return `${urls.length} of ${total} changed URL(s) could not be sent (${e.message}); the deploy stands`;
  }
  // What was sent, what came back, and what the endpoint said when it said no: on 26 Dec
  // the line carried "status 403" and nothing else, so the reason had to be guessed at.
  const how = res.batches
    ? `${res.sent} of ${total} accepted in ${res.batches} batch(es) of ${res.batchSize}, statuses ${res.batchStatuses.join(',')}`
    : `${res.sent} of ${total} changed URL(s) sent, status ${res.status}${res.retried ? ' (after one retry a minute later)' : ''}`;
  const why = res.ok ? '' : `; refused: ${String(res.answer || 'no answer').slice(0, 200)}; first URL ${(res.sample || [])[0] || 'none'}; the deploy stands`;
  return `${how}${capped ? ', capped at the protocol limit' : ''}${why}`;
});

// The status push is a function, not just a step: a run that fails after it has
// deployed must still leave a status that says so, instead of leaving the
// previous run looking current.
async function pushStatus() {
  if (DRY) return 'skipped (dry run)';
  if (!CAN_PUBLISH) return 'skipped (not the publisher: no status push)';
  // The pipeline's own runs, shaped for the admin table, plus the retired runner's
  // chain log kept for reference. Before this the table read the retired log and
  // showed its last entry from 00:28 as the newest thing that ever happened.
  // This run's own entry goes in before the file is read, because finish() appends
  // it only after every step has run: a status that can never describe the run that
  // produced it is one run behind for ever.
  const inFlight = runForStatus({ ...run, duration_ms: Date.now() - started });
  // The list is written newest-first because that is how every reader reads it: the
  // admin table takes runs[0] as the newest, and on 24 Dec it showed 19 December as
  // the newest run while this write was current. lastRuns() returns the run log in
  // append order, oldest first, so it is reversed here - once, in the writer, rather
  // than teaching each reader a different order.
  const log = [inFlight, ...lastRuns(49).map(runForStatus).reverse()];
  // No `pipeline` block: it was written here on every run and served by nothing -
  // /api/ingest-status.json builds its own shape from chains, freshness and runs -
  // and its ok flag was computed with steps.every(ok) while the status step itself
  // was still running, so a green run would have been recorded as not ok. The run
  // this belongs to is already in `runs` below, with its steps, and that is what the
  // admin table reads.
  const status = {
    updated_at: new Date().toISOString(),
    // The live deploy, in its own block and under its own name. Everything else in this
    // file is a snapshot of what the readers and the build measured; this is the one part
    // that describes the site a visitor is on. Written from the deploy record the deploy
    // step made in this run, so it cannot describe an older deploy than the one it
    // shipped, and a run that dies before pushing it leaves the previous one standing
    // rather than replacing it with a guess.
    live: (() => {
      const d = readJson('/tmp/deploy-last.json', null);
      if (!d) return null;
      return { deploy: d.id || null, commit: d.commit || null, pages: d.pages ?? null, offers: d.offers ?? null, generated: d.generated || null, at: d.at || null };
    })(),
    chains: Object.values(CHAINS).map((c) => {
      const st = readState(c.id);
      const d = isDue(c, now);
      // The reason travels with the flag: a pause with no reason reads as a fault. Metro's
      // is dated and specific.
      return { chain: c.id, name: c.name, source: c.source, days: c.days, paused: c.paused, paused_reason: c.paused_reason || null, last_ok_at: st.last_ok_at || null, catalogue_id: st.catalogue_id || null, count: st.count || 0, due_today: d.isDay, ran_today: d.ranToday, reader: st.reader || null, reader_changed: d.readerChanged === true, failures: st.failures || 0, last_failure: st.last_failure || null, last_failure_at: st.last_failure_at || null };
    }),
    runs: log,
  };
  // Read age per chain against its own cadence: the status carries it so the
  // endpoint can name an overdue chain instead of only a same-day miss.
  status.freshness = freshnessFromDisk('.');
  status.overdue = status.freshness.filter((f) => f.stale || f.never_read || (f.missed_cycles || 0) >= 1).map((f) => f.chain);
  status.stale = status.freshness.filter((f) => f.stale).map((f) => f.chain);
  // A dead chain is a degradation of the same kind as a stale one, and the page has to be
  // able to say which: a chain that has failed twice in a row is not a chain that is
  // working, whatever the run's conclusion says.
  status.dead_chains = Object.values(CHAINS).filter((c) => failureCount(c.id) >= 2).map((c) => ({ chain: c.id, failures: failureCount(c.id), last_failure: readState(c.id).last_failure || null, last_failure_at: readState(c.id).last_failure_at || null }));
  // The slot watchdog's verdict travels with the status: a scheduled slot that ended
  // without a green run is a degradation of the same kind as a stale chain - the reads it
  // was meant to make did not happen - and the panel should say so without anyone opening
  // GitHub. Written by scripts/slot-watch.mjs, committed by its own workflow.
  try {
    const slotState = readJson('data/slot-state.json', null);
    if (slotState && slotState.slots && Object.keys(slotState.slots).length) status.slots = slotState.slots;
  } catch (e) { /* no slot verdict yet: the gate and the alerts still stand */ }
  const badSlots = Object.values(status.slots || {}).filter((v) => v && v.ok === false);
  status.degraded = status.stale.length > 0 || status.dead_chains.length > 0 || badSlots.length > 0;
  // Reverts done from the admin page write offers:v1 outside this pipeline, so the
  // history has to show them: read them back and carry them in the status.
  try {
    const rl = execFileSync('npx', ['wrangler', 'kv', 'key', 'get', 'revert:log', '--namespace-id', KV_NS, '--remote', '--text'], { env: { ...process.env, CLOUDFLARE_API_TOKEN: cfToken() }, stdio: 'pipe' }).toString();
    const reverts = JSON.parse(rl || '[]');
    if (Array.isArray(reverts) && reverts.length) status.reverts = reverts.slice(-20);
  } catch (e) { /* no revert log yet */ }
  writeFileSync('/tmp/ingest-status.json', JSON.stringify(status));
  const token = cfToken();
  if (!token) return 'status not pushed: no token in the environment';
  kvPut('ingest:status', '/tmp/ingest-status.json', { ...process.env, CLOUDFLARE_API_TOKEN: token });
  return 'run log and status pushed';
}

// The last thing a run does, green or red: push the status, then alert, then write
// the record. The alert is in the finally because the status push is the step most
// likely to fail (a KV quota, an expired token), and a red run whose own alert never
// ran is a run nobody hears about. There is exactly one alert call site: alert.mjs
// has no cross-run dedupe, so a second one would send the same failure twice.

// The id a row keeps. A chain that renumbers its catalogue must not renumber ours.
// Declarations, not const arrows: keepIds is called from the run body above these lines,
// and a const arrow is in its temporal dead zone until the module reaches it - the first
// pipeline run after this landed died with "Cannot access 'rowKeyOf' before initialization".
function idKey(v) { return String(v == null ? '' : v).normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
function rowKeyOf(o) { return `${idKey(o.code || o.product_code || '')}|${idKey(o.title)}|${idKey(o.unit)}`; }
function keepIds(rows, prevRows) {
  if (!rows.length || !prevRows.length) return [];
  const byId = new Set(prevRows.map((o) => o.id));
  const byKey = new Map();
  for (const o of prevRows) {
    const k = rowKeyOf(o);
    if (k !== '||' && !byKey.has(k)) byKey.set(k, o.id);
  }
  const used = new Set();
  const renamed = [];
  for (const o of rows) {
    if (byId.has(o.id)) { used.add(o.id); continue; }
    const old = byKey.get(rowKeyOf(o));
    if (!old || used.has(old)) continue;
    used.add(old);
    renamed.push([o.id, old]);
    o.id = old;
  }
  return renamed;
}
async function runTail() {
  if (tailRan) return;
  tailRan = true;
  run.ok = !steps.some((s) => s.result === 'failed');
  try {
    await step('status', pushStatus, { tail: true });
  } finally {
    run.duration_ms = Date.now() - started;
    writeLastRun();
    // The alert path covers a failed run, a chain that dropped, and a chain whose
    // prices are older than its own cadence. A send that fails is logged and dropped
    // by alert.mjs itself; an alert must never be the reason a publish fails. A dry
    // run asks for a dry alert, so a "publish nothing" run cannot email either.
    // The chat's own log and the admin's action log live in KV only, and a review of
    // the chat cannot ask for a password to read them. Printing the last lines here
    // puts them in the run log, which anyone with the repository can read.
    await step('kv-logs', () => {
      if (NO_DEPLOY || DRY) return 'skipped';
      const token = cfToken();
      if (!token) return 'skipped (no token)';
      const env = { ...process.env, CLOUDFLARE_API_TOKEN: token };
      const out = [];
      for (const k of ['rubi:log', 'admin:actions']) {
        try {
          const raw = execFileSync('npx', ['wrangler', 'kv', 'key', 'get', k, '--namespace-id', KV_NS, '--remote', '--text'], { env, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 }).toString();
          const parsed = JSON.parse(raw);
          const rows = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.rows) ? parsed.rows : []);
          const last = rows.slice(-200);
          console.log('--- ' + k + ' (' + rows.length + ' rows, last ' + last.length + ')');
          for (const r of last) console.log(JSON.stringify(r));
          out.push(k + ':' + rows.length);
        } catch (e) {
          console.log('--- ' + k + ' unreadable: ' + String((e && e.message) || e).slice(0, 120));
          out.push(k + ':unreadable');
        }
      }
      return out.join(' ');
    });

    await step('alert', () => {
      // spawnSync, not execFileSync: alert.mjs reports a send that failed on stderr
      // and still exits 0, so a discarded stderr is a failure with no cause. The
      // detail carries the summary line and whatever the send path said, which is
      // the difference between "0 sent" and "0 sent because resend answered 401".
      const r = spawnSync('node', ['scripts/alert.mjs'].concat(DRY ? ['--dry-run'] : []), { encoding: 'utf8' });
      const lines = String(r.stdout || '').trim().split('\n').filter(Boolean);
      const summary = lines.pop() || (r.status === 0 ? 'no alert needed' : `alert step exited ${r.status}`);
      const err = String(r.stderr || '').trim();
      return clip(summary, 160) + (err ? ' | ' + clip(err, 240) : '');
    }, { tail: true });
    // The workflow commits the run log but not data/alert-log.jsonl, so the reason a
    // send failed has to ride in the record that is committed: this run's own alert
    // log lines go into the run.
    try {
      const mine = readFileSync('data/alert-log.jsonl', 'utf8').trim().split('\n').filter(Boolean).slice(-5)
        .map((l) => { try { return JSON.parse(l); } catch { return null; } })
        .filter((e) => e && e.at && new Date(e.at) >= new Date(run.at));
      if (mine.length) run.alert_log = mine;
    } catch { /* no alert log yet */ }
    finish();
  }
}

await runTail();
// The tail catches its own failures so that the alert always runs, which means a run
// can reach this line with a failed status or alert step. A green Actions run whose
// steps failed is worse than no signal at all: the exit code comes from the run.
// Where the run ended against the limit that actually kills it. The step timeout (94) is
// not the ceiling that matters: the job is 100, and a run killed by the job leaves nothing
// after it - no committed run log, no freshness gate. The slowest steps ride on the same
// line so a run that grew has a name and a number in its own log.
const elapsedMin = (Date.now() - started) / 60000;
const slowest = steps.filter((s2) => s2.duration_ms).sort((a, b) => b.duration_ms - a.duration_ms).slice(0, 5)
  .map((s2) => `${s2.step} ${fmtDur(s2.duration_ms)}`).join(', ');
console.log(`pipeline finished in ${Math.round((Date.now() - started) / 1000)}s${run.ok ? '' : ' with failures'} - ${elapsedMin.toFixed(1)} of the ${JOB_TIMEOUT_MIN}min job limit, ${(JOB_TIMEOUT_MIN - elapsedMin).toFixed(1)}min headroom`);
console.log(`slowest steps: ${slowest || 'none'}`);
process.exit(run.ok ? 0 : 1);




