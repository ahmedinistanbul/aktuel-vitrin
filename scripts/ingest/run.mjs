// The runner: one chain through fetch -> validate -> publish, or every chain that
// is due today. Idempotent by catalogue fingerprint, so a re-run of the same
// catalogue does not duplicate offers or churn a deploy.
//
//   node scripts/ingest/run.mjs --chain bim            # dry run, writes nothing live
//   node scripts/ingest/run.mjs --chain bim --publish   # writes data and deploys
//   node scripts/ingest/run.mjs --due --publish         # whatever is due today
//   node scripts/ingest/run.mjs --status                # what the last runs did
//
// Exit code 0 = ran and fine (or nothing was due). Non-zero = a run failed.


// RETIRED. The scheduled pipeline is scripts/pipeline.mjs, run by the GitHub
// workflow; this runner predates it and its log stopped being written on
// 2026-12-17. It is kept only as a reference and refuses to run unless someone
// says so on purpose.
if (process.env.RETIRED_RUNNER_OK !== '1') {
  console.error('scripts/ingest/run.mjs is retired: the pipeline is scripts/pipeline.mjs (set RETIRED_RUNNER_OK=1 to run it anyway).');
  process.exit(2);
}

import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import {
  PATHS, readJson, writeJson, stateFile, readState, writeState,
  fingerprint, validate, minProductsFor, stillOnSale, logRun, lastRuns, isDue,
} from './lib.mjs';

// Chains are discovered from the directory: adding a chain is a file drop plus a
// line in data/chains.json, never an edit to this runner.
import { readdirSync } from 'node:fs';
const CHAINS = {};
for (const file of readdirSync('scripts/ingest/chains').filter((f) => f.endsWith('.mjs'))) {
  const mod = (await import('./chains/' + file)).default;
  if (!mod || !mod.id) continue;
  const cfg = (readJson('data/chains.json', {}) || {})[mod.id] || {};
  CHAINS[mod.id] = { ...mod, days: cfg.days || mod.days || [], enabled: cfg.enabled !== false, blocker_note: cfg.blocker || null };
}

// The KV namespace id is written once, in worker/wrangler.toml, where Cloudflare
// needs it to deploy the API. Nothing in code repeats it.
const KV_NS = (readFileSync(new URL('../../worker/wrangler.toml', import.meta.url), 'utf8').match(/id\s*=\s*"([0-9a-f]{32})"/) || [])[1];
if (!KV_NS) throw new Error('KV namespace id missing from worker/wrangler.toml');


const args = process.argv.slice(2);
const flag = (n) => args.includes('--' + n);
const value = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };

if (flag('status')) {
  const runs = lastRuns(20);
  if (!runs.length) console.log('no runs recorded yet');
  for (const r of runs) {
    console.log([r.at, r.chain, r.result, `${r.parsed} parsed`, `${r.published} published`, r.catalogue_id, r.duration_ms + 'ms', (r.problems || []).join('; ')].filter(Boolean).join('  '));
  }
  process.exit(0);
}

const now = new Date();
const chainsArg = value('chain', null);
const due = flag('due');
const publish = flag('publish');
const targets = due
  ? Object.values(CHAINS).filter((c) => isDue(c, now).due)
  : [chainsArg].filter(Boolean).map((id) => {
      const c = CHAINS[id];
      if (!c) { console.error(`unknown chain: ${id}. known: ${Object.keys(CHAINS).join(', ')}`); process.exit(2); }
      return c;
    });

if (!targets.length) {
  console.log(due ? 'nothing due today' : 'nothing to do: pass --chain <id> or --due');
  process.exit(0);
}

let failures = 0;

for (const chain of targets) {
  const started = Date.now();
  const entry = {
    at: new Date().toISOString(),
    chain: chain.id,
    source: chain.source,
    result: 'failed',
    parsed: 0,
    published: 0,
    catalogue_id: null,
    problems: [],
    duration_ms: 0,
  };
  const prev = readState(chain.id);

  try {
    const cat = await chain.fetchCatalogue();
    entry.catalogue_id = cat.catalogueId;
    entry.catalogue_date = cat.catalogueDate;
    entry.parsed = cat.offers.length;
    if (cat.blocker) {
      entry.result = 'blocked';
      entry.problems = [cat.blocker];
      throw new Error('blocked: ' + cat.blocker);
    }

    // Validate everything the chain published, then keep only what is still on
    // sale: the expired rows are the reason a "published" count and the live count
    // used to disagree by 91.
    const check = validate(chain.id, cat.offers, prev, minProductsFor(chain.id));
    const live = stillOnSale(cat.offers);
    entry.parsed_live = live.length;
    if (!check.ok) {
      entry.problems = check.problems;
      entry.result = 'failed';
      console.error(`FAILED ${chain.id}: ${check.problems.join('; ')}`);
    } else {
      const fp = fingerprint(cat.offers);
      const unchanged = fp === prev.fingerprint;
      entry.fingerprint = fp;

      // Keep the catalogue we just read, whatever happens next.
      mkdirSync(PATHS.snapshots, { recursive: true });
      writeJson(`${PATHS.snapshots}/${chain.id}-${fp}.json`, {
        chain: chain.id, catalogue_id: cat.catalogueId, catalogue_date: cat.catalogueDate,
        source: chain.source, read_at: entry.at, offers: cat.offers,
      });

      if (unchanged && !flag('force')) {
        entry.result = 'skipped';
        entry.note = 'same catalogue as the last successful run';
      } else {
        // Publish: replace this chain's offers in the site data, keep every other chain.
        const data = readJson(PATHS.offers, { offers: [], sources: [] });
        const others = (data.offers || []).filter((o) => o.store !== chain.id);
        const merged = {
          ...data,
          generated_at: new Date().toISOString(),
          week_label: data.week_label,
          offers: others.concat(live),
        };
        merged.sources = (data.sources || []).filter((s) => s.store !== chain.id)
          .concat([{ store: chain.id, name: chain.name, url: chain.source, status: 'ok', offers: cat.offers.length, catalog: cat.catalogueId }]);
        entry.published = publish ? live.length : 0;
        // A dry run is not a success: it must never read as "published and fine".
        entry.result = publish ? 'ok' : 'dry-run';
        if (publish) {
          writeJson(PATHS.offers, merged);
          try {
            execFileSync('bash', ['scripts/publish.sh'], { stdio: 'inherit' });
            entry.deployed = true;
          } catch (e) {
            entry.deployed = false;
            entry.result = 'failed';
            entry.problems = ['publish step failed: ' + String(e.message || e).slice(0, 200)];
            // Put the previous data back so a broken build never sits half-applied.
            writeJson(PATHS.offers, data);
          }
        } else {
          entry.note = 'dry run, data not written';
        }
      }

      // A dry run must leave no trace of success: no fingerprint, no count, no
      // last_ok_at. Only a run that actually published can claim any of those.
      if (entry.result !== 'failed' && entry.deployed) {
        writeState(chain.id, {
          ...prev,
          fingerprint: fp,
          catalogue_id: cat.catalogueId,
          catalogue_date: cat.catalogueDate,
          last_ok_at: entry.at,
          count: live.length,
          parsed_count: cat.offers.length,
          last_result: entry.result,
        });
      }
    }
  } catch (e) {
    // A module that reports a blocker is not the same as a broken run: keep it
    // labelled 'blocked' so the panel shows "no readable source" rather than "failed".
    if (entry.result !== 'blocked') {
      entry.result = 'failed';
      entry.problems = [String((e && e.message) || e).slice(0, 300)];
    }
    console.error(`${entry.result.toUpperCase()} ${chain.id}: ${(entry.problems || [])[0] || e.message}`);
  }

  entry.duration_ms = Date.now() - started;
  logRun(entry);
  console.log(`${entry.result.toUpperCase()} ${chain.id}: parsed ${entry.parsed}, published ${entry.published}, ${entry.duration_ms}ms`);
  if (entry.result === 'failed') failures++;
}

// Push the log to the Worker so /api/ingest-status.json can show it.
try {
  const status = {
    updated_at: new Date().toISOString(),
    chains: Object.values(CHAINS).map((c) => {
      const st = readState(c.id);
      const d = isDue(c, now);
      return {
        chain: c.id, name: c.name, source: c.source, days: c.days,
        last_ok_at: st.last_ok_at || null, catalogue_id: st.catalogue_id || null,
        count: st.count || 0, due_today: d.isDay, ran_today: d.ranToday,
      };
    }),
    runs: lastRuns(40),
  };
  writeFileSync('/tmp/ingest-status.json', JSON.stringify(status));
  const token = (() => { try { return readFileSync('.cf_token', 'utf8').trim(); } catch { return ''; } })();
  execFileSync('npx', ['wrangler', 'kv', 'key', 'put', '--namespace-id', KV_NS, 'ingest:status', '--path', '/tmp/ingest-status.json', '--remote'], {
    stdio: 'pipe', env: { ...process.env, CLOUDFLARE_API_TOKEN: token },
  });
  console.log('status pushed to the Worker');
} catch (e) {
  console.error('could not push the status: ' + String((e && e.message) || e).slice(0, 160));
}

process.exit(failures ? 1 : 0);

