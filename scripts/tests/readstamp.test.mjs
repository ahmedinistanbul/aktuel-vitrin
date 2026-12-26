// The two cases the owner asked to see before this ships:
//   1. a chain that was read today carries today's date, and the 48-hour marker does not
//      appear on it;
//   2. a chain whose reader has not run keeps its old date, and the marker does.
import { stampReadAt, isOlderThan } from '../ingest/readstamp.mjs';

let pass = 0;
const fail = [];
const ok = (name, cond, detail) => { if (cond) pass += 1; else fail.push(`${name}${detail ? ' - ' + detail : ''}`); };
const now = Date.parse('2026-12-26T03:00:00Z');
const H48 = 48;

// --- case 1: read today -------------------------------------------------------
const readToday = new Date(now - 3600 * 1000).toISOString();
const offers1 = [
  { id: 'avon-1', store: 'avon', price: 100 },
  { id: 'avon-2', store: 'avon', price: 50, read_at: '2026-12-24T05:27:00.000Z' },
  { id: 'rossmann-1', store: 'rossmann', price: 20 },
];
const n1 = stampReadAt(offers1, 'avon', readToday, ['avon-1', 'avon-2']);
ok('both read rows are dated with the read', n1 === 2, `changed ${n1}`);
ok('a row in the read is not stale', !isOlderThan(offers1[0].read_at, H48, now));
ok('a row that had an older date is refreshed by the read', offers1[1].read_at === readToday, offers1[1].read_at);
ok('another store is untouched', offers1[2].read_at === undefined);

// --- case 2: the reader has not run -------------------------------------------
// 50 hours before "now": past the window, which is the case the marker is for.
const oldRead = new Date(now - 50 * 3600 * 1000).toISOString();
const offers2 = [
  { id: 'hakmarexpress-1', store: 'hakmarexpress', price: 30, read_at: oldRead },
  { id: 'hakmarexpress-2', store: 'hakmarexpress', price: 40, read_at: oldRead },
];
// The pipeline passes the catalogue's own read_at, which is the file's when a file-fed
// reader has not refreshed it: the rows keep the date the prices were looked at.
const n2 = stampReadAt(offers2, 'hakmarexpress', oldRead, ['hakmarexpress-1', 'hakmarexpress-2']);
ok('an unchanged old read changes nothing', n2 === 0, `changed ${n2}`);
ok('the old date is kept', offers2.every((o) => o.read_at === oldRead));
ok('a row whose reader has not run stays stale', offers2.every((o) => isOlderThan(o.read_at, H48, now)));

// --- a row carried from a previous read is not re-dated ------------------------
const carried = { id: 'avon-9', store: 'avon', price: 10, read_at: '2026-12-20T00:00:00.000Z' };
const offers3 = [carried];
const n3 = stampReadAt(offers3, 'avon', readToday, ['avon-1']);
ok('a carried row keeps its own date', n3 === 0 && carried.read_at === '2026-12-20T00:00:00.000Z');

// --- a row with no date at all -------------------------------------------------
ok('a row with no date is stale', isOlderThan(undefined, H48, now));
ok('an unparseable date is stale', isOlderThan('not a date', H48, now));
ok('a row just inside the window is fresh', !isOlderThan(new Date(now - 47 * 3600 * 1000).toISOString(), H48, now));
// Hakmar Express on 26 Dec: its file was last read 24 Dec 04:46Z, which is 46.2 hours
// before this test's "now" - inside the window, so no marker yet. The marker arrives on
// its own two hours later, without anyone touching the row.
ok('46 hours is not stale yet', !isOlderThan('2026-12-24T04:46:51.000Z', H48, now));

if (fail.length) {
  console.error('readstamp: ' + fail.length + ' failed');
  for (const f of fail) console.error('  FAIL ' + f);
  process.exit(1);
}
console.log(`readstamp: ${pass} checks passed`);
