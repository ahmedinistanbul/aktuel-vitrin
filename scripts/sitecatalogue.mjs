// A site-only build reads the catalogue the SITE is serving, not the copy in the repo.
//
// Measured 30 Dec 2026: site-only c4387628 built from 553e620 while main lagged the
// pipeline's own catalogue commit, and rolled the live catalogue back from 29,518 offers
// (hakmar 229) to 29,495 (hakmar 208). The 23 rows were not the damage. The pattern was:
// any site-only run that fires while main lags the pipeline silently reverts a store's
// data, and the run is green while it does it.
//
// A code change does not need new prices, but it must not need OLD ones either. So the
// build takes whichever catalogue is newer - the repo copy or the one the API is serving -
// and says which it took. If neither can be read the run stops: a site-only build that
// refuses is better than one that quietly publishes yesterday's catalogue over today's.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

export const LIVE = 'https://aktuel-vitrin-api.ahmedinistanbul.workers.dev/api/offers.json';

const rows = (d) => (d && Array.isArray(d.offers) ? d.offers.length : 0);
const at = (d) => Date.parse((d && d.generated_at) || '') || 0;
export const perChain = (d) => (d && Array.isArray(d.offers) ? d.offers.reduce((m, o) => { if (o && o.store) m[o.store] = (m[o.store] || 0) + 1; return m; }, {}) : {});

// Which catalogue the build should use, and why. Pure, so it can be tested without a
// network: the decision is the part that must be right, the fetch is plumbing.
//
// generated_at alone is not a comparator, and today proves it: a site-only build stamps a
// fresh generated_at while carrying FEWER rows than the pipeline's copy (measured 30 Dec:
// site 06:44 with hakmar 208, repo 05:32 with hakmar 229). So the test is both, in this
// order - a repo copy that is not older wins outright (a deliberate newer pipeline
// catalogue may legitimately be smaller); an older repo copy wins only if it is not
// smaller; an older AND smaller repo copy is the rollback case and the site's copy is used.
export function choose({ repo, live }) {
  if (!live || !Array.isArray(live.offers) || live.offers.length < 1000) {
    return { use: 'repo', why: 'the live catalogue could not be read as a catalogue', unreadable: true };
  }
  if (!repo || !Array.isArray(repo.offers) || !repo.offers.length) return { use: 'live', why: 'the repo holds no catalogue' };
  const lt = at(live); const rt = at(repo);
  const a = perChain(repo); const b = perChain(live);
  const moved = Object.keys({ ...a, ...b }).filter((k) => (b[k] || 0) !== (a[k] || 0))
    .map((k) => `${k} ${a[k] || 0}->${b[k] || 0}`);
  if (rt >= lt) {
    return { use: 'repo', why: `the repo catalogue is not older (${repo.generated_at} vs live ${live.generated_at}): ${rows(repo)} offers vs ${rows(live)} live`, moved };
  }
  if (rows(repo) >= rows(live)) {
    return { use: 'repo', why: `the repo catalogue is older but not smaller (${rows(repo)} offers vs ${rows(live)} live, ${repo.generated_at} vs ${live.generated_at})`, moved };
  }
  return { use: 'live', why: `the repo catalogue is older AND smaller (${rows(repo)} offers vs ${rows(live)} live, ${repo.generated_at} vs ${live.generated_at}) - taking the site's`, moved };
}

async function get(url, tries = 3) {
  for (let i = 1; i <= tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'cache-control': 'no-cache' } });
      if (r.ok) return await r.json();
      console.error(`live catalogue: HTTP ${r.status} (attempt ${i}/${tries})`);
    } catch (e) { console.error(`live catalogue: ${String(e && e.message || e).slice(0, 160)} (attempt ${i}/${tries})`); }
    await new Promise((r) => setTimeout(r, 1500 * i));
  }
  return null;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const offersPath = process.argv[2] || 'data/offers.json';
  // Compare like with like: the API serves the PUBLISHED catalogue (deduped, valid only),
  // and data/published.json is the same object. Comparing it against the raw data/offers.json
  // would leave a ~115-row slack in which a real rollback could hide (measured 30 Dec:
  // offers.json 29,633 raw vs published 29,518).
  const cmpPath = existsSync('data/published.json') ? 'data/published.json' : offersPath;
  const read = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
  const repo = read(cmpPath);
  const live = await get(process.env.LIVE_CATALOGUE_URL || LIVE);
  if (!live) {
    console.error('::error::the site is serving a catalogue this run cannot read - refusing to build from the repo copy, which may be older than what is live');
    process.exit(1);
  }
  const v = choose({ repo, live });
  if (v.unreadable) {
    console.error(`::error::${v.why} - refusing to build from a copy that may be older than what the site is serving`);
    process.exit(1);
  }
  if (v.moved && v.moved.length) console.log(`catalogue: chains that differ - ${v.moved.slice(0, 8).join(', ')}${v.moved.length > 8 ? ` (+${v.moved.length - 8} more)` : ''}`);
  console.log(`catalogue: ${v.use} - ${v.why} (compared ${cmpPath})`);
  if (v.use === 'live') {
    // The live payload carries the fields the build reads (offers, counts, sources,
    // generated_at), so it is written as the build's input rather than merged.
    writeFileSync(offersPath, JSON.stringify(live));
    if (cmpPath !== offersPath) writeFileSync(cmpPath, JSON.stringify(live));
    console.log(`catalogue: wrote ${rows(live)} offers from the live site into ${offersPath}`);
  }
  console.log(`catalogue: building ${v.use === 'live' ? rows(live) : rows(repo)} offers`);
}
