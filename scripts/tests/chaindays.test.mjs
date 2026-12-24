// data/chains.json is the only source of cadence.
//
// Two tables existed: the chain module's own `days` and data/chains.json's `days`. They
// disagreed for six chains - migros was Wednesday in the module and Mon+Thu in the file,
// gratis the same, ikea every day in the module and Wednesday in the file - so the due
// check read one table and the freshness report read the other, and each was right about
// a different site.
//
// This enumerates every module in scripts/ingest/chains, so a new chain cannot be added
// with its own table and go unnoticed. Run: node scripts/tests/chaindays.test.mjs
import { readdirSync, readFileSync } from 'node:fs';

const cfg = JSON.parse(readFileSync('data/chains.json', 'utf8'));
const dir = new URL('../ingest/chains/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort();
const failures = [];
const fail = (m) => failures.push(m);
let checked = 0;

for (const f of files) {
  const mod = (await import(new URL(f, dir).href)).default;
  if (!mod || !mod.id) { fail(`${f} exports no chain`); continue; }
  const c = cfg[mod.id];
  if (!c) { fail(`${mod.id} has no entry in data/chains.json`); continue; }
  if (!Array.isArray(c.days) || !c.days.length) { fail(`${mod.id} has no days in data/chains.json`); continue; }
  if (JSON.stringify(mod.days) !== JSON.stringify(c.days)) {
    fail(`${mod.id} declares [${mod.days}] while data/chains.json says [${c.days}]`);
    continue;
  }
  checked += 1;
}

// A chain in the file with no module is a chain the pipeline cannot read at all: it would
// sit in the schedule and never be fetched. Say so rather than let the report imply it ran.
const ids = new Set();
for (const f of files) {
  const mod = (await import(new URL(f, dir).href)).default;
  if (mod && mod.id) ids.add(mod.id);
}
for (const id of Object.keys(cfg)) {
  if (cfg[id] && cfg[id].enabled !== false && !ids.has(id)) fail(`${id} is in data/chains.json but has no module in scripts/ingest/chains`);
}

if (failures.length) {
  console.error('chain days:\n  ' + failures.join('\n  '));
  process.exit(1);
}
console.log(`chain days: ${checked} module(s) read their cadence from data/chains.json, and nothing else declares one`);
