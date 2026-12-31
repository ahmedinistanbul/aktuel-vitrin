// One build, one day.
//
// The site is built in five passes - five separate `node build.mjs` processes - and each
// one used to ask the clock for itself. site-only run 99 started at 23:49 Istanbul on
// 27 Dec: the ar and en passes decided the 27th was today and kept the 34 offers that
// ended that day, the tr, ru and sitemap passes decided it was the 28th and dropped them,
// and the visitor gate failed the build on 56 dead links from the brand pages the early
// passes wrote to the offer pages the late passes never wrote. The gate was right; the
// build was two builds.
//
// This pins the fix: the day comes from BUILD_DAY when the pipeline sets it, the same day
// for every pass, and a malformed value falls back to today instead of building nothing.
import { readFileSync, rmSync, mkdirSync, cpSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

let failures = 0;
const ok = (cond, msg) => { if (!cond) { failures++; console.error('FAIL ' + msg); } };

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmp = '/tmp/buildday-test';
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
for (const dir of ['scripts', 'site', 'pipeline', 'worker', 'functions']) {
  try { symlinkSync(join(root, dir), join(tmp, dir)); } catch { /* worker is optional */ }
}
cpSync(join(root, 'build.mjs'), join(tmp, 'build.mjs'));
cpSync(join(root, 'data'), join(tmp, 'data'), { recursive: true });
// A hold is real-world state, not the rule this test measures. It replaces a chain's rows
// with the ones it has already published - whatever day the build is given - so copying the
// five holds that were taken on 31 Dec into this fixture made both days keep the same 4,534
// offers and the difference the test exists to see became zero. The day rule is measured on
// the catalogue alone; what a hold does to a day is a different question, asked by
// scripts/tests/hold.test.mjs.
rmSync(join(tmp, 'data', 'hold'), { recursive: true, force: true });

// Twenty offers, and only their end dates matter: five of them end before the two days
// this test builds, so each day must drop a different number.
const cat = JSON.parse(readFileSync(join(tmp, 'data', 'offers.json'), 'utf8'));
const list = (cat.offers || cat).slice(0, 20);
const setEnd = (i, end) => { list[i] = { ...list[i], valid: { ...(list[i].valid || {}), end } }; };
setEnd(0, '2026-12-20');
setEnd(1, '2026-12-20');
setEnd(2, '2026-12-27');
setEnd(3, '2026-12-27');
setEnd(4, '2026-12-27');
for (let i = 5; i < list.length; i++) setEnd(i, '2027-01-30');
writeFileSync(join(tmp, 'data', 'offers.json'), JSON.stringify(cat.offers ? { ...cat, offers: list } : list));

const build = (env) => {
  rmSync(join(tmp, 'dist'), { recursive: true, force: true });
  const r = spawnSync('node', ['build.mjs'], { cwd: tmp, encoding: 'utf8', env: { ...process.env, AV_NO_SHARP: '1', PAGES: 'tr', ...env } });
  const offers = (String(r.stdout || '').match(/built \d+ pages, (\d+) offers/) || [])[1];
  return { status: r.status, offers: offers === undefined ? null : Number(offers), out: String(r.stdout || ''), err: String(r.stderr || '') };
};

// 27 Dec: the two offers that ended on the 20th are gone, the three ending that day stay.
const d27 = build({ BUILD_DAY: '2026-12-27' });
ok(d27.status === 0, 'the 27 Dec build exits 0: ' + d27.err.split('\n').slice(-2).join(' '));
// 28 Dec: those three have ended too, so the same build one day later carries three fewer.
const d28 = build({ BUILD_DAY: '2026-12-28' });
ok(d28.status === 0, 'the 28 Dec build exits 0: ' + d28.err.split('\n').slice(-2).join(' '));
ok(d27.offers !== null && d28.offers !== null, 'both builds reported their offer count');
ok(d27.offers - d28.offers === 3, `the day a build is given decides which offers it drops: 27 Dec kept ${d27.offers}, 28 Dec kept ${d28.offers}`);

// A BUILD_DAY that is not a date must not silently build an empty site: it says so and
// builds today, which is what the build would have got without the variable at all.
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const bad = build({ BUILD_DAY: 'tomorrow' });
ok(bad.status === 0, 'a malformed BUILD_DAY still builds: ' + bad.err.split('\n').slice(-2).join(' '));
ok(/is not a yyyy-mm-dd date/.test(bad.err), 'a malformed BUILD_DAY is named in the log');
// Between 28 Dec and the day the test's own offers end, today drops the same three.
if (today >= '2026-12-28' && today <= '2027-01-30') {
  ok(bad.offers === d28.offers, `a malformed BUILD_DAY falls back to today (${today}): ${bad.offers} vs ${d28.offers}`);
}

rmSync(tmp, { recursive: true, force: true });

if (failures) { console.error(`buildday: ${failures} failure(s)`); process.exit(1); }
console.log('buildday: every pass of a build uses the one day the pipeline gave it');
