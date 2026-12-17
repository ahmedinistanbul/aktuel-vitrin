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

export const fingerprint = (offers) => {
  const parts = offers.map((o) => `${o.id}:${o.price}:${o.old_price || ''}`).sort();
  return createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 16);
};

// Every rule here exists because a broken parse must never reach the site.
export function validate(chain, offers, prev) {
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
  if ((offers || []).length < 20) problems.push(`only ${(offers || []).length} products, under the 20 minimum`);
  const prevCount = prev && prev.count ? prev.count : 0;
  if (prevCount && offers.length < prevCount * 0.6) {
    problems.push(`product count dropped ${Math.round((1 - offers.length / prevCount) * 100)}% (${prevCount} -> ${offers.length})`);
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
