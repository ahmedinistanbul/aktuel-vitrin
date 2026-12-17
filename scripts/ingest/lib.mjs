// Shared plumbing for the per-chain ingest modules: validation, state, run log.
// A run is either ok (published), skipped (same catalogue as last time) or
// failed (validation or fetch problem) - silence must always mean "ran and fine".

import { readFileSync, writeFileSync, appendFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

export const PATHS = {
  offers: 'data/offers.json',
  log: 'data/ingest-log.jsonl',
  state: 'data/state',
  snapshots: 'data/snapshots',
};

export const readJson = (f, dflt = null) => {
  try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return dflt; }
};
export const writeJson = (f, v) => {
  mkdirSync(f.split('/').slice(0, -1).join('/') || '.', { recursive: true });
  writeFileSync(f, JSON.stringify(v));
};
export const stateFile = (chain) => `${PATHS.state}/${chain}.json`;
export const readState = (chain) => readJson(stateFile(chain), {});
export const writeState = (chain, v) => writeJson(stateFile(chain), v);

// One definition of "still on sale", shared by the ingest and the build, so the
// snapshot, the KV state and the built pages cannot describe different sets.
// A catalogue window that has ended is not an offer any more.
export const istToday = (d = new Date()) => new Date(d.toLocaleString('en-US', { timeZone: 'Europe/Istanbul' })).toISOString().slice(0, 10);
export const stillOnSale = (offers, today = istToday()) =>
  (offers || []).filter((o) => !(o.valid && o.valid.end && o.valid.end < today));

export const fingerprint = (offers) => {
  const parts = offers.map((o) => `${o.id}:${o.price}:${o.old_price || ''}`).sort();
  return createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 16);
};

// Every rule here exists because a broken parse must never reach the site.
// A chain's floor comes from data/chains.json; a small chain that publishes 12
// real offers is allowed a floor of 10, and the count stays in the run log.
export function minProductsFor(chainId, dflt = 20) {
  try {
    const cfg = JSON.parse(readFileSync('data/chains.json', 'utf8'))[chainId] || {};
    return Number.isFinite(cfg.min_products) ? cfg.min_products : dflt;
  } catch { return dflt; }
}

export function validate(chain, offers, prev, minProducts = 20) {
  const problems = [];
  if (!Array.isArray(offers) || !offers.length) problems.push('no products parsed');
  const ids = new Set();
  let dupes = 0;
  let badName = 0;
  let badPrice = 0;
  let badOld = 0;
  for (const o of offers || []) {
    if (!o.id || ids.has(o.id)) dupes++;
    ids.add(o.id);
    if (!o.title || !String(o.title).trim() || String(o.title).trim().length < 3) badName++;
    if (!(typeof o.price === 'number') || !isFinite(o.price) || o.price <= 0 || o.price > 100000) badPrice++;
    if (o.old_price != null && (!isFinite(o.old_price) || o.old_price < o.price)) badOld++;
  }
  if (dupes) problems.push(`${dupes} duplicate or missing ids`);
  if (badName) problems.push(`${badName} empty or too-short names`);
  if (badPrice) problems.push(`${badPrice} prices out of range`);
  if (badOld) problems.push(`${badOld} old prices below the new price`);
  if ((offers || []).length < minProducts) problems.push(`only ${(offers || []).length} products, under the ${minProducts} minimum for this chain`);
  // Compare like with like: parsed counts against parsed counts. Older state files
  // kept one count and it was the parsed number, so they still compare correctly.
  const prevParsed = prev ? (prev.parsed_count || prev.count || 0) : 0;
  if (prevParsed && offers.length < prevParsed * 0.6) {
    problems.push(`product count dropped ${Math.round((1 - offers.length / prevParsed) * 100)}% (${prevParsed} -> ${offers.length})`);
  }
  return { ok: problems.length === 0, problems };
}

export function logRun(entry) {
  mkdirSync('data', { recursive: true });
  appendFileSync(PATHS.log, JSON.stringify(entry) + '\n');
}

export function lastRuns(limit = 40) {
  if (!existsSync(PATHS.log)) return [];
  const lines = readFileSync(PATHS.log, 'utf8').trim().split('\n').filter(Boolean);
  return lines.slice(-limit).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

// A chain is due when today is one of its publication days and it has not had a
// successful run since midnight. Nothing is inferred about catalogues we cannot see.
export function isDue(chain, now = new Date()) {
  const dow = now.getDay();
  const today = now.toISOString().slice(0, 10);
  const st = readState(chain.id);
  const ranToday = st.last_ok_at && String(st.last_ok_at).slice(0, 10) === today;
  const isDay = chain.days.includes(dow);
  return { due: isDay && !ranToday, isDay, ranToday };
}
