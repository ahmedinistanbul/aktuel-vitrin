#!/usr/bin/env node
// Read the pipeline's state from where it actually lives: the deployed status
// endpoint. A local data/pipeline-runs.jsonl is a snapshot of whenever this tree
// was last packed, so judging the run history from it reports the pipeline as
// stopped while it is running. Use this before saying anything about health.
const BASE = process.env.API_BASE || 'https://aktuel-vitrin-api.ahmedinistanbul.workers.dev';

async function get(path) {
  const res = await fetch(BASE + path, { headers: { 'user-agent': 'aktuel-vitrin-status/1.0' } });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

const status = await get('/api/ingest-status.json');
const offers = await get('/api/offers.json');
const byStore = {};
for (const o of offers.offers || []) byStore[o.store] = (byStore[o.store] || 0) + 1;

const runs = status.runs || [];
const newest = runs[runs.length - 1] || null;
console.log(`status updated_at: ${status.updated_at}`);
console.log(`pipeline: ${status.pipeline ? JSON.stringify({ at: status.pipeline.at, ok: status.pipeline.ok, dry: status.pipeline.dry }) : 'none'}`);
console.log(`newest run: ${newest ? `${newest.at} ${newest.result || (newest.ok ? 'ok' : 'failed')}${newest.dry ? ' (dry)' : ''}` : 'none'}`);
const failed = runs.filter((r) => (r.result || (r.ok ? 'ok' : 'failed')) === 'failed');
console.log(`runs in log: ${runs.length}, failed: ${failed.length}`);
if (failed.length) {
  const f = failed[failed.length - 1];
  console.log(`newest failure: ${f.at} ${f.chain || ''} ${(f.problems || []).join('; ').slice(0, 200)}`);
}
console.log('chains:');
for (const c of status.chains || []) {
  console.log(`  ${c.chain.padEnd(12)} count ${String(c.count || 0).padStart(4)}  last_ok ${c.last_ok_at || '—'}  due_today ${c.due_today}  ran_today ${c.ran_today}${c.paused ? '  PAUSED' : ''}`);
}
console.log(`api offers: ${(offers.offers || []).length} ${JSON.stringify(byStore)}`);
if (status.ingest_runs) console.log(`legacy ingest log entries: ${status.ingest_runs.length} (retired runner, reference only)`);
