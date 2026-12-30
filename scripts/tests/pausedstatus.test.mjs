// A paused chain publishes nothing, so the status surface must not tell a reader it
// carries stock. On 30 Dec /api/ingest-status.json said "metro 10 offers" while the page
// served 0, and a reader raised an alarm about a chain behaving exactly as decided.
// Run: node scripts/tests/pausedstatus.test.mjs
import assert from 'node:assert/strict';
import { chainFreshness } from '../ingest/freshness.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const out = chainFreshness({
  chains: { metro: { name: 'Metro', days: [0, 1, 2, 3, 4, 5, 6], paused: true, paused_reason: 'wholesale basket only' } },
  stateOf: () => ({ count: 10, last_ok_at: '2026-12-22T07:47:06Z' }),
  todayIso: '2026-12-30',
})[0];

check('a paused chain reports no published offers', out.count, 0);
check('and keeps what the last read found', out.last_read_count, 10);
check('and says it is paused', out.paused, true);
check('with the reason', out.paused_reason, 'wholesale basket only');
check('and is never called stale', out.stale, false);

console.log(`${pass} passed, 0 failed`);
