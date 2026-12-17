// One entry point for everything operational: `npm run pipeline`.
//
//   node scripts/pipeline.mjs                 # due chains, full publish
//   node scripts/pipeline.mjs --chain hakmar  # one chain
//   node scripts/pipeline.mjs --dry           # parse and validate, publish nothing
//   node scripts/pipeline.mjs --no-deploy     # build and gate, leave the live site alone
//
// Every step is recorded. A failing step stops the run before the next one, so a
// broken parse can never reach the site, and the last good deploy stays live.

import { readFileSync, writeFileSync, existsSync, appendFileSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { PATHS, readJson, writeJson, readState, writeState, fingerprint, validate, minProductsFor, stillOnSale, lastRuns, isDue } from './ingest/lib.mjs';

const args = process.argv.slice(2);
const flag = (n) => args.includes('--' + n);
const value = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const DRY = flag('dry');
const NO_DEPLOY = flag('no-deploy');
const ONLY = value('chain', null);
const KEEP = flag('keep-dist');
const NO_BUILD = flag('no-build');

// The token comes from the environment first (Actions, any CI); the local file is
// only a convenience on a developer box, and a missing one must not kill a run
// after the site is already deployed.
const cfToken = () => {
  if (process.env.CLOUDFLARE_API_TOKEN) return process.env.CLOUDFLARE_API_TOKEN;
  try { return readFileSync('.cf_token', 'utf8').trim(); } catch { return ''; }
};

const started = Date.now();
const steps = [];
const run = { at: new Date().toISOString(), steps, ok: false };

async function step(name, fn) {
  const t0 = Date.now();
  const entry = { step: name, at: new Date().toISOString(), result: 'running' };
  steps.push(entry);
  try {
    const out = await fn();
    entry.result = 'ok';
    entry.detail = typeof out === 'string' ? out : (out && out.detail) || '';
    entry.duration_ms = Date.now() - t0;
    console.log(`ok   ${name}  ${entry.duration_ms}ms  ${entry.detail}`);
    return out;
  } catch (e) {
    entry.result = 'failed';
    entry.detail = String((e && e.message) || e).slice(0, 400);
    entry.duration_ms = Date.now() - t0;
    console.log(`FAIL ${name}  ${entry.detail}`);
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
    finish();
    process.exit(1);
  }
}

function finish() {
  run.duration_ms = Date.now() - started;
  run.finished_at = new Date().toISOString();
  appendFileSync('data/pipeline-runs.jsonl', JSON.stringify(run) + '\n');
  try {
    const log = readJson('data/pipeline-last.json', {});
    writeJson('data/pipeline-last.json', { ...run, previous_at: log.at || null });
  } catch { /* the log line above is the record that matters */ }
}

// ---------- chains ----------
const CHAINS = {};
for (const file of readdirSync('scripts/ingest/chains').filter((f) => f.endsWith('.mjs'))) {
  const mod = (await import('./ingest/chains/' + file)).default;
  if (!mod || !mod.id) continue;
  const cfg = (readJson('data/chains.json', {}) || {})[mod.id] || {};
  CHAINS[mod.id] = { ...mod, days: cfg.days || mod.days || [], enabled: cfg.enabled !== false, paused: (readJson('data/chains.json', {}) || {})[mod.id]?.paused === true };
}

// A chain is due on its publication day, and also when its last published
// catalogue is older than its cadence - a missed day is caught up, not skipped.
function dueToday(chain, now) {
  if (!chain.enabled || chain.paused) return false;
  const st = readState(chain.id);
  const today = istDate(now);
  if (st.last_ok_at && istDate(new Date(st.last_ok_at)) === today) return false;
  if (chain.days.includes(istDow(now))) return true;
  const last = st.last_ok_at ? new Date(st.last_ok_at) : null;
  const maxAgeDays = chain.days.length ? Math.ceil(7 / chain.days.length) + 1 : 7;
  return !last || (now - last) > maxAgeDays * 864e5;
}

// Day maths in the user's timezone, not the box's: a catalogue day is a Turkish
// calendar day, and UTC drifts it by three hours.
const IST = (d = new Date()) => new Date(d.toLocaleString('en-US', { timeZone: 'Europe/Istanbul' }));
const istDate = (d = new Date()) => IST(d).toISOString().slice(0, 10);
const istDow = (d = new Date()) => IST(d).getUTCDay();
const now = new Date();
const targets = ONLY ? [CHAINS[ONLY]].filter(Boolean) : Object.values(CHAINS).filter((c) => dueToday(c, now));

await step('fetch-parse-validate', async () => {
  if (!targets.length) return 'no chain due';
  const results = [];
  for (const chain of targets) {
    const prev = readState(chain.id);
    let cat = null;
    let lastErr = null;
    for (let attempt = 0; attempt < 2 && !cat; attempt++) {
      try { cat = await chain.fetchCatalogue(); } catch (e) { lastErr = e; }
    }
    if (!cat) throw new Error(`${chain.id}: ${lastErr && lastErr.message}`);
    if (cat.blocker) { results.push(`${chain.id}: blocked (${cat.blocker.slice(0, 80)})`); continue; }
    const check = validate(chain.id, cat.offers, prev, minProductsFor(chain.id));
    if (!check.ok) throw new Error(`${chain.id}: validation failed - ${check.problems.join('; ')}`);
    const live = stillOnSale(cat.offers);
    const fp = fingerprint(live);
    if (fp === prev.fingerprint && !flag('force')) { results.push(`${chain.id}: unchanged (${live.length} on sale)`); continue; }
    if (DRY) { results.push(`${chain.id}: dry parsed ${cat.offers.length}, ${live.length} on sale`); continue; }
    // publish into the site data, keeping every other chain
    const data = readJson(PATHS.offers, { offers: [], sources: [] });
    const others = (data.offers || []).filter((o) => o.store !== chain.id);
    const merged = { ...data, generated_at: new Date().toISOString(), offers: others.concat(live) };
    merged.sources = (data.sources || []).filter((s) => s.store !== chain.id)
      .concat([{ store: chain.id, name: chain.name, url: chain.source, status: 'ok', offers: cat.offers.length, catalog: cat.catalogueId }]);
    writeJson(PATHS.offers, merged);
    writeState(chain.id, { ...prev, fingerprint: fp, catalogue_id: cat.catalogueId, catalogue_date: cat.catalogueDate || null, last_ok_at: new Date().toISOString(), count: live.length, parsed_count: cat.offers.length, last_result: 'ok' });
    results.push(`${chain.id}: ${live.length} published (${cat.offers.length} parsed)`);
  }
  return results.join(' | ');
});

// ---------- build ----------
const buildStep = () => {
  const sh = (cmd, argv, opts = {}) => execFileSync(cmd, argv, { stdio: 'inherit', ...opts });
  if (!KEEP) execFileSync('bash', ['-lc', 'rm -rf dist']);
  sh('node', ['build.mjs'], { env: { ...process.env, PAGES: 'ar' } });
  sh('node', ['build.mjs'], { env: { ...process.env, PAGES: 'en', CLEAN: '0' } });
  sh('node', ['build.mjs'], { env: { ...process.env, PAGES: 'tr', CLEAN: '0' } });
  sh('node', ['build.mjs'], { env: { ...process.env, PAGES: 'none', SITEMAP: '1', CLEAN: '0' } });
  execFileSync('bash', ['-lc', 'cp site/app.css site/app.js site/lexicon.js site/sheets.js site/chat.js site/chat.css dist/assets/ && cp site/_headers dist/_headers']);
  sh('node', ['chat-build.mjs']);
  const pages = execFileSync('bash', ['-lc', 'find dist -name index.html | wc -l']).toString().trim();
  const published = readJson('data/published.json', { offers: [] });
  return { detail: `${pages} pages, ${published.offers.length} offers` };
};
if (NO_BUILD) console.log('skip build (no-build)'); else await step('backup-site-data', () => {
  if (DRY || NO_BUILD) return 'skipped';
  execFileSync('bash', ['-lc', 'cp data/offers.json data/offers.prev.json']);
  return 'previous site data kept in data/offers.prev.json';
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
    raw = execFileSync('npx', ['wrangler', 'kv', 'key', 'get', 'offers:v1', '--namespace-id', 'c44dfca8042448949bd298df5cdb2ac9', '--remote', '--text'], { env: { ...process.env, CLOUDFLARE_API_TOKEN: token }, stdio: 'pipe' }).toString();
  } catch (e) { return 'skipped: KV read failed'; }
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
  return `${filled} merged, ${have}/${(data.offers || []).length} have all three languages`;
});
await step('build', buildStep);

// ---------- seo gate ----------
if (!NO_BUILD) await step('seo-gate', () => {
  const out = execFileSync('node', ['scripts/seo-check.mjs']).toString();
  const fatal = (out.match(/(\d+) fatal/) || [])[1] || '0';
  const sitemap = (out.match(/sitemap: (\d+) URLs, (\d+) without a page/) || []);
  if (fatal !== '0') throw new Error(out.split('\n').slice(0, 6).join(' '));
  return `0 fatal, sitemap ${sitemap[1] || '?'} URLs, ${sitemap[2] || '?'} orphaned`;
});

// ---------- deploy + verify ----------
const deployStep = () => {
  if (NO_DEPLOY || DRY) return 'skipped (no-deploy)';
  const token = cfToken();
  if (!token) throw new Error('no Cloudflare token in the environment');
  const env = { ...process.env, CLOUDFLARE_API_TOKEN: token };
  const out = execFileSync('npx', ['wrangler', 'pages', 'deploy', 'dist', '--project-name', 'aktuel-vitrin', '--branch', 'main', '--commit-dirty=true'], { env }).toString();
  const id = (out.match(/https:\/\/([a-z0-9]+)\.aktuel-vitrin\.pages\.dev/) || [])[1] || 'unknown';
  const pages = execFileSync('bash', ['-lc', 'find dist -name index.html | wc -l']).toString().trim();
  writeJson('/tmp/deploy-last.json', { id, at: new Date().toISOString(), pages: Number(pages) });
  return { detail: `deploy ${id}, ${pages} pages` };
};
await step('deploy', deployStep);

const perChain = (list) => list.reduce((m, o) => ({ ...m, [o.store]: (m[o.store] || 0) + 1 }), {});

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
    if (!snap || stillOnSale(snap.offers).length !== n) continue;
    writeState(store, { ...st, count: n, parsed_count: (snap.offers || []).length });
    repaired.push(`${store} ${st.count || 0} -> ${n} of ${(snap.offers || []).length} parsed`);
  }
  return repaired.length ? 'repaired from snapshot: ' + repaired.join(', ') : 'state already agrees';
});

await step('invariant', () => {
  // The one thing everything depends on: the site data, the built pages and every
  // chain's state describe the same set of offers.
  if (DRY) return 'skipped';
  const published = readJson('data/published.json', { offers: [] }).offers;
  const built = perChain(published);
  const live = perChain(stillOnSale(readJson(PATHS.offers, { offers: [] }).offers));
  const drifted = Object.keys({ ...built, ...live }).filter((s) => (built[s] || 0) !== (live[s] || 0));
  if (drifted.length) {
    throw new Error('built pages and on-sale offers disagree: ' + drifted.map((s) => `${s} built ${built[s] || 0} vs on sale ${live[s] || 0}`).join(', '));
  }
  const mismatched = Object.entries(built).filter(([store, n]) => (readState(store).count || 0) !== n);
  if (mismatched.length) {
    throw new Error('state and published snapshot disagree: ' + mismatched.map(([store, n]) => `${store} state ${readState(store).count || 0} vs published ${n}`).join(', '));
  }
  return `${published.length} offers, ${Object.keys(built).length} chains, build and state agree`;
});
await step('push-snapshot', () => {
  if (NO_DEPLOY || DRY) return 'skipped';
  const token = cfToken();
  if (!token) throw new Error('no Cloudflare token in the environment');
  const env = { ...process.env, CLOUDFLARE_API_TOKEN: token };
  execFileSync('npx', ['wrangler', 'kv', 'key', 'put', '--namespace-id', 'c44dfca8042448949bd298df5cdb2ac9', 'offers:v1', '--path', 'data/published.json', '--remote'], { env, stdio: 'pipe' });
  execFileSync('npx', ['wrangler', 'kv', 'key', 'put', '--namespace-id', 'c44dfca8042448949bd298df5cdb2ac9', 'deploy:last', '--path', '/tmp/deploy-last.json', '--remote'], { env, stdio: 'pipe' });
  return 'snapshot and deploy record pushed';
});

await step('verify', () => {
  if (NO_DEPLOY || DRY) return 'skipped';
  const css = execFileSync('bash', ['-lc', 'curl -s "https://aktuel-vitrin.pages.dev/assets/app.css?v=$(date +%s)"']).toString();
  if (!css.includes('--brand')) throw new Error('served app.css is not the real stylesheet');
  const api = JSON.parse(execFileSync('bash', ['-lc', 'curl -s https://aktuel-vitrin-api.ahmedinistanbul.workers.dev/api/offers.json']).toString());
  const built = readJson('data/published.json', { offers: [] }).offers.length;
  if (api.offers.length !== built) throw new Error(`API ${api.offers.length} vs build ${built}`);
  const notFound = execFileSync('bash', ['-lc', 'curl -s -o /dev/null -w "%{http_code}" https://aktuel-vitrin.pages.dev/no-such-page-xyz']).toString().trim();
  if (notFound !== '404') throw new Error('unknown paths are not 404 (' + notFound + ')');
  return `css real, api ${api.offers.length} = build ${built}, 404 ok`;
});

await step('status', () => {
  const log = lastRuns(50);
  const status = {
    updated_at: new Date().toISOString(),
    pipeline: { at: run.at, ok: true, duration_ms: Date.now() - started, steps },
    chains: Object.values(CHAINS).map((c) => {
      const st = readState(c.id);
      const d = isDue(c, now);
      return { chain: c.id, name: c.name, source: c.source, days: c.days, paused: c.paused, last_ok_at: st.last_ok_at || null, catalogue_id: st.catalogue_id || null, count: st.count || 0, due_today: d.isDay, ran_today: d.ranToday };
    }),
    runs: log,
  };
  writeFileSync('/tmp/ingest-status.json', JSON.stringify(status));
  const token = cfToken();
  if (!token) return 'status not pushed: no token in the environment';
  execFileSync('npx', ['wrangler', 'kv', 'key', 'put', '--namespace-id', 'c44dfca8042448949bd298df5cdb2ac9', 'ingest:status', '--path', '/tmp/ingest-status.json', '--remote'], { env: { ...process.env, CLOUDFLARE_API_TOKEN: token }, stdio: 'pipe' });
  return 'run log and status pushed';
});

run.ok = true;
finish();
console.log(`pipeline finished in ${Math.round((Date.now() - started) / 1000)}s`);

