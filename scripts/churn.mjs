// How much of the catalogue turns over each day, and how much of that is a chain
// replacing its rows rather than a read going wrong.
//
// Written after 23 Dec 2026, when the publish guard refused two builds over "409 of
// 16082 live products (2.5%) have no trace in this build" and the 2% line turned out to
// be a number nobody had measured. This script is the measurement: it reads the
// snapshots the pipeline itself commits (data/published.json, one per run) and prints,
// per chain and per day, what left the catalogue and what shape it left in.
//
// Three shapes, because they need different answers:
//   1a  gone, and its valid.end is before the day it went - a campaign that ended
//   1b  gone, no row with that title in the new read, and the chain's count did not
//       fall - the chain replaced its rows (rotation, or ids being re-minted)
//   2   gone, no row with that title, and the chain's count fell - the only shape that
//       can be a failed or partial read
//
// Usage: node scripts/churn.mjs [--days 7] [--repo owner/name] [--cache /tmp/churn-cache]
// It needs no token: the repo is public and the API calls are a handful.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const DAYS = Number(arg('days', '7'));
const REPO = arg('repo', 'ahmedinistanbul/aktuel-vitrin');
const CACHE = arg('cache', '/tmp/churn-cache');
const PATH = 'data/published.json';

const sh = (cmd, args) => execFileSync(cmd, args, { maxBuffer: 64 * 1024 * 1024 }).toString();
const curlJson = (url) => JSON.parse(sh('curl', ['-fsSL', url]));
const curlFile = (url, dest) => { sh('curl', ['-fsSL', url, '-o', dest]); };

mkdirSync(CACHE, { recursive: true });

// One snapshot per day: the last run that committed the file that day.
const commits = [];
for (let page = 1; page <= 10; page++) {
  const batch = curlJson(`https://api.github.com/repos/${REPO}/commits?path=${PATH}&per_page=100&page=${page}`);
  if (!Array.isArray(batch) || !batch.length) break;
  commits.push(...batch.map((c) => ({ sha: c.sha, at: c.commit.author.date })));
  if (batch.length < 100) break;
}
const byDay = new Map();
for (const c of commits) {
  const day = c.at.slice(0, 10);
  const cur = byDay.get(day);
  if (!cur || c.at > cur.at) byDay.set(day, c);
}
const days = [...byDay.keys()].sort().slice(-DAYS);
if (!days.length) { console.log('no snapshots of ' + PATH + ' found'); process.exit(1); }

const titleKey = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9\u00e7\u011f\u0131\u00f6\u015f\u00fc]+/g, ' ').trim();
const load = (day) => {
  const c = byDay.get(day);
  const file = `${CACHE}/${day}.json`;
  if (!existsSync(file)) curlFile(`https://raw.githubusercontent.com/${REPO}/${c.sha}/${PATH}`, file);
  const j = JSON.parse(readFileSync(file, 'utf8'));
  return Array.isArray(j) ? j : (j.offers || []);
};

const snaps = new Map();
for (const d of days) snaps.set(d, load(d));

const chains = new Set();
for (const rows of snaps.values()) for (const o of rows) chains.add(o.store);

// Per chain: count per day, and the ids/titles it carried.
// A chain is only expected on the days it publishes: migros is read Tuesday and Friday,
// sok Wednesday, bim Sunday, Tuesday and Friday. A zero on any other day is the calendar,
// not a failure, so the floor has to come from the days the chain actually returned rows.
let cadence = {};
try {
  const status = curlJson('https://aktuel-vitrin-api.ahmedinistanbul.workers.dev/api/ingest-status.json');
  for (const f of status.freshness || []) cadence[f.chain] = f.days || [];
} catch { cadence = {}; }
const DOW = (d) => new Date(d + 'T12:00:00Z').getUTCDay();

const stats = {};
for (const chain of [...chains].sort()) {
  stats[chain] = { counts: {}, gone: {}, cls: { e1a: 0, e1b: 0, e2: 0 } };
  for (const d of days) {
    const rows = (snaps.get(d) || []).filter((o) => o.store === chain);
    stats[chain].counts[d] = rows.length;
  }
  for (let i = 1; i < days.length; i++) {
    const prev = (snaps.get(days[i - 1]) || []).filter((o) => o.store === chain);
    const now = (snaps.get(days[i]) || []).filter((o) => o.store === chain);
    // A chain that was absent from one of the two snapshots was being added or dropped,
    // not churning: ikea went 0 to 1,669 and cagri 0 to 5,476 inside this window, and
    // counting those days as "the chain shrank" made the whole measurement read 7.56%
    // when the honest number is a fraction of that.
    if (!prev.length || !now.length) { stats[chain].gone[days[i]] = 0; continue; }
    const nowIds = new Set(now.map((o) => o.id));
    const nowTitles = new Set(now.map((o) => titleKey(o.title)));
    const fell = now.length < prev.length;
    let gone = 0;
    for (const o of prev) {
      if (nowIds.has(o.id)) continue;
      gone++;
      const end = o.valid && o.valid.end ? String(o.valid.end) : '';
      if (end && end < days[i]) stats[chain].cls.e1a++;
      else if (!nowTitles.has(titleKey(o.title)) && !fell) stats[chain].cls.e1b++;
      else if (!nowTitles.has(titleKey(o.title)) && fell) stats[chain].cls.e2++;
      else stats[chain].cls.e1b++; // the title is still there under another id
    }
    stats[chain].gone[days[i]] = gone;
  }
  // Working days only: the days this chain returned rows, and the days it was due and
  // returned none.
  const cds = cadence[chain] || [];
  const worked = days.map((d) => s2count(snaps, d, chain)).filter((n) => n > 0);
  stats[chain].workedMin = worked.length ? Math.min(...worked) : 0;
  stats[chain].workedDays = worked.length;
  // Only from the chain's first appearance: a chain added on 23 Dec was not "missing"
  // on the six days before it existed, and counting those made every new chain look
  // broken.
  const firstIdx = days.findIndex((d) => s2count(snaps, d, chain) > 0);
  const since = firstIdx < 0 ? days : days.slice(firstIdx);
  stats[chain].missedDue = since.filter((d) => cds.includes(DOW(d)) && s2count(snaps, d, chain) === 0).length;
  stats[chain].dueDays = since.filter((d) => cds.includes(DOW(d))).length;
}
function s2count(snaps, d, chain) {
  return (snaps.get(d) || []).filter((o) => o.store === chain).length;
}

// The table. A chain with a steady count and a large daily turnover is the shape that
// matters most: the total looks healthy while the rows underneath it change every day.
const pad = (s, n) => String(s).padEnd(n);
const num = (n) => String(n).padStart(6);
console.log(`snapshots: ${days.join(', ')}`);
console.log(pad('chain', 14) + num('min') + num('max') + num('work') + num('live') + '  ' + pad('gone/day', 20) + pad('1a', 6) + pad('1b', 6) + pad('2', 5) + pad('share', 7) + 'missed due days');
let tot = { live: 0, e1a: 0, e1b: 0, e2: 0, gone: 0 };
for (const chain of Object.keys(stats)) {
  const s = stats[chain];
  const counts = days.map((d) => s.counts[d] || 0);
  const live = counts[counts.length - 1] || 0;
  const gonePerDay = days.slice(1).map((d) => s.gone[d] || 0);
  const goneSum = gonePerDay.reduce((a, b) => a + b, 0);
  const c = s.cls;
  tot.live += live; tot.e1a += c.e1a; tot.e1b += c.e1b; tot.e2 += c.e2; tot.gone += goneSum;
  if (!live && !goneSum) continue;
  console.log(
    pad(chain, 14) + num(Math.min(...counts)) + num(Math.max(...counts)) + num(s.workedMin || 0) + num(live) + '  ' +
    pad(gonePerDay.join(' '), 20) + pad(c.e1a, 6) + pad(c.e1b, 6) + pad(c.e2, 5) +
    (goneSum ? ((100 * c.e2) / Math.max(1, goneSum)).toFixed(1) + '%' : '-') +
    `  due ${s.missedDue}/${s.dueDays}`
  );
}
// --detail chain,chain prints every day's count and what left that day, with the valid
// window of each leaver, which is what explains a chain whose count grew while ids went.
const detail = arg('detail', '');
if (detail) {
  for (const chain of detail.split(',')) {
    console.log('');
    console.log(`== ${chain}`);
    for (let i = 0; i < days.length; i++) {
      const rows = (snaps.get(days[i]) || []).filter((o) => o.store === chain);
      const prev = i ? (snaps.get(days[i - 1]) || []).filter((o) => o.store === chain) : [];
      const nowIds = new Set(rows.map((o) => o.id));
      const left = prev.filter((o) => !nowIds.has(o.id));
      const ends = left.map((o) => (o.valid && o.valid.end) || 'none');
      const tally = {};
      for (const e of ends) tally[e] = (tally[e] || 0) + 1;
      console.log(`  ${days[i]}  rows ${String(rows.length).padStart(5)}  left ${String(left.length).padStart(4)}  valid.end ${JSON.stringify(tally)}`);
    }
  }
}
console.log('');
console.log(`totals over ${days.length} snapshots: ${tot.gone} ids left the catalogue, ` +
  `${tot.e1a} expired (valid.end passed), ${tot.e1b} replaced by their chain, ${tot.e2} untraced while the chain shrank`);
console.log(`type 2 share of the live catalogue: ${((100 * tot.e2) / Math.max(1, tot.live)).toFixed(2)}% of ${tot.live}`);
