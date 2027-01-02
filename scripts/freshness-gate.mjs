// Freshness gate: a run must not end green while it published a chain nobody read.
//
// The pipeline already knows how old a read is, and on 26 Dec it knew avon had been
// read on the 24th: the deploy line said "DEGRADED: avon" and the alert fired. What it
// did not do was fail, and the run stayed green. Worse, the freshness the pipeline
// reports is built from data/state/<chain>.json last_ok_at, which is when a read was
// MERGED - and a file-fed chain that is never re-read is still merged on every run,
// because the pipeline compares the file it has with the file it has. That is how
// Hakmar Express slept for two days while every run called its catalogue "unchanged".
//
// So this gate reads the two dates that cannot lie about each other: the file a reader
// wrote (data/<chain>.json read_at) for a file-fed chain, and the last successful read
// (data/state/<chain>.json last_ok_at) for a chain the pipeline fetches itself. A chain
// is overdue when its read is older than 1.5x its own schedule, and a chain that is
// enabled with no read at all is never read. Both fail the run.
//
// The 1.5x, not 1x: a chain read on its own publication day can be a day and a half old
// before the next one is due, and a gate that fires on the normal case is a gate people
// turn off.
//
// Run: node scripts/freshness-gate.mjs
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const HOUR = 3600000;
// A week's worth of publication days spread evenly: one day a week is 168h, every day
// is 24h. A chain with no configured days is judged weekly, the slowest cadence we
// publish, rather than being left out of the gate.
export const cadenceHours = (days) => (Array.isArray(days) && days.length ? 24 * (7 / days.length) : 24 * 7);
export const LIMIT = 1.5;

// The two dates, kept apart on purpose: `read_at` is what a reader wrote, `merged_at`
// is what the pipeline did with it. Only the first says when a price was read.
export function judge({ chains, stateOf, fileOf, now = new Date(), limit = LIMIT }) {
  const out = [];
  for (const [id, cfg] of Object.entries(chains || {})) {
    if (!cfg || typeof cfg !== 'object') continue;
    if (cfg.enabled === false) continue;
    // A chain can be overdue on purpose, with the reason written down: arcelik's CDN
    // answers 403 to most requests, so the site keeps its last complete read rather than a
    // partial one. This is not `paused` - a paused chain leaves the site - and it is not a
    // silent pass: the verdict says excused and carries the reason into the run log.
    if (cfg.freshness_excused) {
      out.push({ chain: id, excused: true, excused_reason: cfg.freshness_reason || null, verdict: 'excused', cadence_h: cadenceHours(cfg.days), read_at: null, age_h: null, limit_h: null });
      continue;
    }
    if (cfg.paused) {
      // A paused chain is off the site, so it cannot be overdue. The reason travels with
      // it: a pause with no reason reads as a fault.
      out.push({ chain: id, paused: true, paused_reason: cfg.paused_reason || null, verdict: 'paused', cadence_h: cadenceHours(cfg.days), read_at: null, age_h: null, limit_h: null });
      continue;
    }
    const st = stateOf(id) || {};
    const file = fileOf(id) || null;
    const fileRead = file && file.read_at ? file.read_at : null;
    // A file-fed chain is judged on the file's own date: that is the read. Everything
    // else is judged on the pipeline's last successful read.
    const fileFed = cfg.file_fed === true;
    // last_ok_at is when a read was MERGED, and the pipeline skips the write on a read
    // that changed nothing, so a chain whose prices are stable never moves it: on 26 Dec
    // avon was read on every run and still read as 60h stale. last_read_at is written on
    // every successful read, changed or not; last_ok_at stays as the fallback for state
    // written before that key existed.
    const stateRead = st.last_read_at || st.last_ok_at || null;
    const readAt = fileFed ? (fileRead || stateRead) : (stateRead || fileRead);
    const cadence_h = cadenceHours(cfg.days);
    const limit_h = cadence_h * limit;
    let age_h = null;
    if (readAt) {
      const t = Date.parse(readAt);
      age_h = Number.isNaN(t) ? null : (now.getTime() - t) / HOUR;
    }
    let verdict = 'ok';
    if (!readAt || age_h === null) verdict = 'never read';
    else if (age_h > limit_h) verdict = 'overdue';
    out.push({ chain: id, paused: false, file_fed: fileFed, read_at: readAt, read_source: fileFed && fileRead ? 'file' : 'state', age_h: age_h === null ? null : Math.round(age_h * 10) / 10, cadence_h, limit_h, verdict });
  }
  return out.sort((a, b) => (b.age_h === null ? 1e9 : b.age_h) - (a.age_h === null ? 1e9 : a.age_h));
}

export function fromDisk(root = '.') {
  const read = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };
  const chains = read(root + '/data/chains.json') || {};
  // A store read from its own site has state but no entry in chains.json. It is still a
  // chain whose read can go quiet, so it is added with a weekly cadence.
  let stateFiles = [];
  try { stateFiles = readdirSync(root + '/data/state').filter((f) => f.endsWith('.json')); } catch { stateFiles = []; }
  for (const f of stateFiles) {
    const id = f.replace(/\.json$/, '');
    if (!chains[id]) chains[id] = { name: id, days: [], enabled: true };
  }
  const stateOf = (id) => read(root + '/data/state/' + id + '.json') || {};
  // Hakmar is file-fed through data/market.json: the workflow step writes that file
  // before the pipeline runs, so its own generated_at is the read, and the chain has no
  // data/hakmar.json to look at. Without this it would read as never read for ever.
  const market = read(root + '/data/market.json') || {};
  const marketStores = new Set(Array.isArray(market.offers) ? market.offers.map((o) => o && o.store).filter(Boolean) : []);
  const fileOf = (id) => {
    if (existsSync(root + '/data/' + id + '.json')) return read(root + '/data/' + id + '.json');
    if (marketStores.has(id) && market.generated_at) return { read_at: market.generated_at };
    return null;
  };
  return judge({ chains, stateOf, fileOf });
}

const isMain = process.argv[1] && process.argv[1].endsWith('freshness-gate.mjs');
if (isMain) {
  // A run that published nothing has nothing to certify: the skip path deliberately does
  // no work, and failing it would teach everyone to ignore this gate. The deploy marker
  // is written by the deploy step, so its absence is the same fact the catalogue commit
  // reads to decide there is nothing to commit.
  if (process.env.GITHUB_ACTIONS && !existsSync('/tmp/deploy-last.json')) {
    console.log('freshness gate: this run made no deployment, so there is nothing to certify');
    process.exit(0);
  }
  const rows = fromDisk('.');
  const bad = rows.filter((r) => r.verdict === 'overdue' || r.verdict === 'never read');
  for (const r of rows) {
    if (r.verdict === 'paused') continue;
    const age = r.age_h === null ? 'no read' : `${r.age_h}h`;
    if (r.verdict === 'excused') {
      console.log(`  ${r.chain.padEnd(14)} ${'excused'.padEnd(10)} ${'-'.padStart(8)}  cadence ${r.cadence_h}h  ${String(r.excused_reason || '').slice(0, 160)}`);
      continue;
    }
    console.log(`  ${r.chain.padEnd(14)} ${r.verdict.padEnd(10)} ${age.padStart(8)}  cadence ${r.cadence_h}h, limit ${r.limit_h}h  ${r.read_at || ''} (${r.read_source})`);
  }
  for (const r of bad) {
    const why = r.verdict === 'never read'
      ? 'is enabled and has never been read'
      : `was last read ${r.age_h}h ago, past ${r.limit_h}h (1.5x its ${r.cadence_h}h schedule)`;
    console.log(`::error title=freshness::${r.chain} ${why}${r.read_at ? '' : ''}`);
  }
  console.log(`freshness gate: ${rows.filter((r) => r.verdict !== 'paused').length} chains, ${bad.length} failing (${bad.map((r) => r.chain).join(', ') || 'none'})`);
  process.exit(bad.length ? 1 : 0);
}
