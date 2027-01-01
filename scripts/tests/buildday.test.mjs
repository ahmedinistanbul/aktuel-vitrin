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
import { readFileSync, rmSync, mkdirSync, cpSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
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

// The twenty offers are taken from the ones the build actually publishes, not from the top
// of the catalogue. On 1 Jan the first twenty rows of data/offers.json were kimmarket rows
// that the build drops for a different reason - a chain with no read that day - so both days
// kept the same 241 offers and the test failed on a fixture that had quietly stopped being
// about the day at all. The day rule is still the rule; the fixture now starts from rows the
// build publishes, and only their end dates are changed.
const build = (env) => {
  rmSync(join(tmp, 'dist'), { recursive: true, force: true });
  const r = spawnSync('node', ['build.mjs'], { cwd: tmp, encoding: 'utf8', env: { ...process.env, AV_NO_SHARP: '1', PAGES: 'tr', ...env } });
  const offers = (String(r.stdout || '').match(/built \d+ pages, (\d+) offers/) || [])[1];
  return { status: r.status, offers: offers === undefined ? null : Number(offers), out: String(r.stdout || ''), err: String(r.stderr || '') };
};

// The twenty offers are taken from the ones a 27 Dec build actually publishes, not from the
// top of the catalogue. On 1 Jan the first twenty rows of data/offers.json were kimmarket
// rows that a 27 Dec build drops for a different reason - a chain with no read that day - so
// both days kept the same 241 offers and the test failed on a fixture that had quietly
// stopped being about the day at all. The probe build is a 27 Dec build, so it is as quick
// as the two the test already makes.
const probe = build({ BUILD_DAY: '2026-12-27' });
if (probe.status !== 0 || !probe.offers) {
  console.error('buildday: the probe build published nothing: ' + probe.err.split('\n').slice(-2).join(' '));
  process.exit(1);
}
const publishedIds = new Set((JSON.parse(readFileSync(join(tmp, 'dist', 'data', 'offers.json'), 'utf8')).offers || []).map((o) => o.id));
const cat = JSON.parse(readFileSync(join(tmp, 'data', 'offers.json'), 'utf8'));
const all = cat.offers || cat;
const picked = all.filter((o) => publishedIds.has(o.id)).slice(0, 20);
if (picked.length < 6) {
  console.error(`buildday: only ${picked.length} published offer(s) on 27 Dec to work with, the fixture needs six`);
  process.exit(1);
}
// The rule the build follows now, in three rows:
//   a row the chain read BEFORE its end date, whose end has passed, is dropped;
//   a row the chain read AFTER its end date is kept - the date is a data error, not an
//   expiry, and dropping it would 404 an address the chain is still publishing;
//   a row that ends later is in both builds.
// The read date is set explicitly here. It has to be: a fixture that changes only valid.end
// and leaves read_at alone is a fixture where every row was read after its end, and the
// build keeps every one of them - which is correct, and which is what the 1 Jan pipeline
// failure was actually showing.
const setRow = (i, end, readAt) => { picked[i] = { ...picked[i], read_at: readAt, valid: { ...(picked[i].valid || {}), end } }; };
setRow(0, '2026-12-20', '2026-12-15T09:00:00Z'); // read before it ended, ended before both days
setRow(1, '2026-12-20', '2026-12-15T09:00:00Z');
setRow(2, '2026-12-27', '2026-12-20T09:00:00Z'); // read before it ended, ends on the first day
setRow(3, '2026-12-27', '2026-12-20T09:00:00Z');
setRow(4, '2026-12-27', '2026-12-20T09:00:00Z');
setRow(5, '2026-12-27', '2026-12-30T09:00:00Z'); // read AFTER it ended: kept by the rule
setRow(6, '2026-12-27', '2026-12-30T09:00:00Z');
for (let i = 7; i < picked.length; i++) setRow(i, '2027-01-30', '2026-12-20T09:00:00Z');
const byId = new Map(picked.map((o) => [o.id, o]));
const rewritten = all.map((o) => byId.get(o.id) || o);
writeFileSync(join(tmp, 'data', 'offers.json'), JSON.stringify(cat.offers ? { ...cat, offers: rewritten } : rewritten));

// The expectation is read from the catalogue, never written here. A test that asserts a
// difference of 3, or a count of 241, breaks the next time the data moves - and the rule it
// is supposed to protect is not a number: an offer that ends on the day a build is given is
// in that build and out of the next one, whatever the catalogue happens to hold that morning.
const d27 = build({ BUILD_DAY: '2026-12-27' });
ok(d27.status === 0, 'the 27 Dec build exits 0: ' + d27.err.split('\n').slice(-2).join(' '));
const idsOf = () => new Set((JSON.parse(readFileSync(join(tmp, 'dist', 'data', 'offers.json'), 'utf8')).offers || []).map((o) => o.id));
const day27 = idsOf();
const d28 = build({ BUILD_DAY: '2026-12-28' });
ok(d28.status === 0, 'the 28 Dec build exits 0: ' + d28.err.split('\n').slice(-2).join(' '));
const day28 = idsOf();
ok(d27.offers !== null && d28.offers !== null, 'both builds reported their offer count');

const endedBeforeBoth = picked.filter((o) => o.valid.end === '2026-12-20');
const endsOnFirst = picked.filter((o) => o.valid.end === '2026-12-27' && o.read_at < '2026-12-27');
const readAfterEnd = picked.filter((o) => o.valid.end === '2026-12-27' && o.read_at > '2026-12-27');
const endsLater = picked.filter((o) => o.valid.end > '2026-12-28');
ok(endsOnFirst.length >= 1, 'the fixture has at least one offer that ends on the first day and was read before it ended');
ok(readAfterEnd.length >= 1, 'the fixture has at least one offer that was read after it ended');

for (const o of endedBeforeBoth) {
  ok(!day27.has(o.id) && !day28.has(o.id), `${o.id} ended before both days and was read before it ended: in neither build`);
  const page = join(tmp, 'dist', 'tr', 'offer', o.id, 'index.html');
  ok(!existsSync(page), `${o.id} is dropped, so no page is written for it (a page would be a price the chain no longer publishes)`);
}
for (const o of endsOnFirst) {
  ok(day27.has(o.id), `${o.id} ends on 27 Dec and is in the 27 Dec build`);
  ok(!day28.has(o.id), `${o.id} ended on 27 Dec and is out of the 28 Dec build`);
  ok(!existsSync(join(tmp, 'dist', 'tr', 'offer', o.id, 'index.html')), `${o.id} is out of the 28 Dec build and has no page in it`);
}
for (const o of readAfterEnd) {
  ok(day27.has(o.id) && day28.has(o.id), `${o.id} was read after it ended, so it stays in both builds`);
  ok(existsSync(join(tmp, 'dist', 'tr', 'offer', o.id, 'index.html')), `${o.id} stays, and its page is written`);
}
for (const o of endsLater) ok(day27.has(o.id) && day28.has(o.id), `${o.id} ends later and is in both`);
// The count moves by exactly the offers the day took, whatever that number is.
ok(d27.offers - d28.offers === endsOnFirst.filter((o) => day27.has(o.id)).length,
  `the day decides the count: 27 Dec kept ${d27.offers}, 28 Dec kept ${d28.offers}, ${endsOnFirst.length} offer(s) ended on the 27th and were read before it`);

// A BUILD_DAY that is not a date must not silently build an empty site: it says so and
// builds today, which is what the build would have got without the variable at all.
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const bad = build({ BUILD_DAY: 'tomorrow' });
ok(bad.status === 0, 'a malformed BUILD_DAY still builds: ' + bad.err.split('\n').slice(-2).join(' '));
ok(/is not a yyyy-mm-dd date/.test(bad.err), 'a malformed BUILD_DAY is named in the log');
ok(bad.offers !== null && bad.offers > 0, `a malformed BUILD_DAY still publishes (${bad.offers} offer(s); today is ${today})`);

rmSync(tmp, { recursive: true, force: true });

if (failures) { console.error(`buildday: ${failures} failure(s)`); process.exit(1); }
console.log('buildday: every pass of a build uses the one day the pipeline gave it');
