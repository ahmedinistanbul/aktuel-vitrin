// A chain's age is the date on the prices it publishes, not the date it last ran.
//
// Measured 30 Dec: macrocenter's state said it was read on 27 December and all 943 rows it
// published were stamped 19 December. The status called it 57.6h old. A read that returns
// nothing new is not freshness, and the number has to follow the rows.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chainFreshness, publishedRowDates } from '../ingest/freshness.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const ok = (name, v) => { assert.ok(v, name); pass++; };

const days = [1, 4];
const base = {
  chains: { macrocenter: { name: 'Macrocenter', days, enabled: true } },
  stateOf: () => ({ last_read_at: '2026-12-27T21:52:28.151Z', count: 943 }),
  todayIso: '2026-12-30',
  override: new Map(),
  fileOf: () => null,
  holds: null,
};

// the real case: rows stamped 19 Dec, state says 27 Dec
{
  const out = chainFreshness({ ...base, rowsOf: () => '2026-12-19T15:51:40.435Z' })[0];
  check('the age comes from the rows', out.last_read_at, '2026-12-19T15:51:40.435Z');
  check('and the status says where it came from', out.read_source, 'rows');
  ok('and a chain with 11-day-old rows is stale', out.stale === true);
  ok('the age is the row age, not the read age', out.age_hours > 200, String(out.age_hours));
}
// a chain with no published rows falls back to the read event
{
  const out = chainFreshness({ ...base, rowsOf: () => null })[0];
  check('no rows means the state decides', out.last_read_at, '2026-12-27T21:52:28.151Z');
  check('and the source says state', out.read_source, 'state');
}
// a quiet chain that re-stamps its rows stays fresh: the change does not punish it
{
  const fresh = new Date(Date.now() - 3600 * 1000).toISOString();
  const out = chainFreshness({ ...base, rowsOf: () => fresh })[0];
  check('a chain that read and re-stamped its rows is fresh', out.stale, false);
  check('on the row stamp', out.last_read_at, fresh);
}
// a chain with no rowsOf at all behaves exactly as before
{
  const out = chainFreshness(base)[0];
  check('without rows the behaviour is unchanged', out.last_read_at, '2026-12-27T21:52:28.151Z');
}

// the newest stamp per chain, from the published catalogue
{
  const dir = mkdtempSync(join(tmpdir(), 'rowdates-'));
  mkdirSync(join(dir, 'data'));
  writeFileSync(join(dir, 'data/published.json'), JSON.stringify({ offers: [
    { store: 'a', read_at: '2026-12-19T00:00:00.000Z' },
    { store: 'a', read_at: '2026-12-27T00:00:00.000Z' },
    { store: 'b', read_at: '2026-12-01T00:00:00.000Z' },
    { store: 'c' },
    { store: 'd', read_at: 'not a date' },
  ] }));
  const m = publishedRowDates(dir);
  check('the newest row wins per chain', m.get('a'), '2026-12-27T00:00:00.000Z');
  check('a chain with one row keeps it', m.get('b'), '2026-12-01T00:00:00.000Z');
  check('a row with no stamp is not a date', m.get('c'), undefined);
  check('a row with a broken stamp is not a date', m.get('d'), undefined);
}
// a missing catalogue is not a crash
{
  const dir = mkdtempSync(join(tmpdir(), 'rowdates-empty-'));
  check('no catalogue means no dates', publishedRowDates(dir).size, 0);
}

console.log(`${pass} passed, 0 failed`);
