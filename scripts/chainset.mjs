// Which chains the calendar may name, and which chains cannot produce a page at all.
//
// On 27 Dec data/chains.json carried 35 chains while scripts/ingest/chains held 32
// modules: Vestel and Arçelik were registered as chains before their readers existed.
// The pipeline builds its chain list from the module files, so nothing was ever read
// for those two - but the calendar page was written from data/chains.json and linked
// /store/vestel/ and /store/arcelik/ in every language. The visitor gate then failed
// the run on 18 dead links after 43 minutes of building.
//
// Two different facts, kept apart on purpose:
//   - a chain with no reader module is a registration that cannot publish yet, and the
//     run should say so by name instead of discovering it as a dead link at the end;
//   - a chain with a reader and no offers today is normal (a chain read yesterday, a
//     chain that came back empty) and only means it must not be linked.
import { readdirSync } from 'node:fs';

// The ids of the reader modules the pipeline can actually run. build.mjs and the
// visitor gate both ask this of the same directory, so the two answers cannot drift.
export const chainModuleIds = (dir = 'scripts/ingest/chains') => {
  try {
    return readdirSync(dir).filter((f) => f.endsWith('.mjs')).map((f) => f.slice(0, -4)).sort();
  } catch (e) {
    // No directory means no readers to compare against: an empty list would report
    // every chain as module-less, so return null and let callers skip the comparison.
    return null;
  }
};

// rows:          chains that may be named in the calendar (enabled, has a module, has
//                at least one published offer).
// missingModule: entries in data/chains.json that no reader can fill yet.
// noOffers:      chains with a reader and nothing published in this build.
export function calendarRows(chains, countsByStore = {}, moduleIds = null) {
  const rows = [];
  const missingModule = [];
  const noOffers = [];
  const mods = moduleIds ? new Set(moduleIds) : null;
  for (const [id, c] of Object.entries(chains || {})) {
    if (!c || c.enabled === false) continue;
    if (mods && !mods.has(id)) { missingModule.push(id); continue; }
    if (!(c.days || []).length) continue;
    if ((countsByStore[id] || 0) > 0) rows.push(id);
    else noOffers.push(id);
  }
  return { rows, missingModule, noOffers };
}

// One sentence a run log can carry, or null when there is nothing to say.
export const missingModuleLine = (missingModule) => (missingModule.length
  ? `chains without a reader module: ${missingModule.join(', ')} - data/chains.json lists them but scripts/ingest/chains has no <id>.mjs, so nothing is read for them and no store page is built`
  : null);
