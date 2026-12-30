// A hold is a pause with an end.
//
// Written 30 Dec 2026, the morning after macrocenter served eleven-day-old prices while
// the pipeline printed "macrocenter already 943" on every run: a green line describing a
// hold, not a read, and one that went on overriding a reviewed decision to publish the
// drop that the owner had written three days earlier. These are the two ends it can come
// to, and the one case where neither applies.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readHolds, holdVerdict, holdLimitHours, holdLine, holdsByStore } from '../hold.mjs';

let pass = 0;
let fail = 0;
const eq = (name, got, want) => {
  const same = JSON.stringify(got) === JSON.stringify(want);
  if (same) pass++; else { fail++; console.log(`FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); }
};

const NOW = new Date('2026-12-30T09:00:00Z');
const DAYS = [1, 4]; // macrocenter: Monday and Thursday
const HOLD = { store: 'macrocenter', held_at: '2026-12-21T19:10:00Z', last_ok_at: '2026-12-19T15:51:40Z', count: 943, offers: [] };

// The limit is the freshness gate's own number, not a second one: a hold cannot outlive
// the promise the gate already fails a run for.
eq('the limit is the gate limit for a two-day chain', holdLimitHours(DAYS), 126);
eq('a daily chain has a shorter limit', holdLimitHours([0, 1, 2, 3, 4, 5, 6]), 36);

// 1. inside the limit, the hold still serves
{
  const v = holdVerdict({ hold: { ...HOLD, held_at: '2026-12-28T00:00:00Z' }, days: DAYS, now: NOW });
  eq('a hold inside its limit applies', v.kind, 'held');
  eq('it applies', v.applies, true);
}

// 2. past the limit it expires, and the read is published
{
  const v = holdVerdict({ hold: HOLD, days: DAYS, now: NOW });
  eq('a hold past the gate limit expires', v.kind, 'expired');
  eq('an expired hold does not apply', v.applies, false);
  eq('the age is measured from when it was taken', Math.round(v.age_h), 206);
  eq('the run line says so', holdLine({ hold: HOLD, verdict: v }), 'macrocenter: hold expired after 206h (limit 126h) - publishing the read');
}

// 3. a reviewed drop dated after the hold supersedes it, even inside the limit
//    (the real 27 Dec entry against the real 21 Dec hold)
{
  const review = { chains: { macrocenter: { reason: 'real contraction, not a broken parser', checked_at: '2026-12-27' } } };
  const v = holdVerdict({ hold: HOLD, days: DAYS, dropAllow: review, now: NOW });
  eq('a reviewed drop supersedes the hold', v.kind, 'superseded');
  eq('and it does not apply', v.applies, false);
  eq('the line names the review', holdLine({ hold: HOLD, verdict: v }), 'macrocenter: hold superseded by the reviewed drop (checked 2026-12-27) - publishing the read');
}

// 4. a review that predates the hold answers a different read: it does not supersede
{
  const review = { chains: { macrocenter: { reason: 'older decision', checked_at: '2026-12-18' } } };
  const v = holdVerdict({ hold: HOLD, days: DAYS, dropAllow: review, now: NOW });
  eq('an older review leaves the hold alone', v.kind, 'expired');
}

// 5. an entry with no sentence is not a review
{
  const review = { chains: { macrocenter: { checked_at: '2026-12-27' } } };
  const v = holdVerdict({ hold: HOLD, days: DAYS, dropAllow: review, now: NOW });
  eq('a review without a reason does not count', v.kind, 'expired');
}

// 6. reading the files: base64 of gzipped JSON, as the web editor writes it
{
  const root = mkdtempSync(join(tmpdir(), 'hold-'));
  mkdirSync(join(root, 'data', 'hold'), { recursive: true });
  const gz = (await import('node:zlib')).gzipSync(Buffer.from(JSON.stringify({ ...HOLD, reason: 'why', offers: [{ id: 'x' }] })));
  writeFileSync(join(root, 'data', 'hold', 'macrocenter.json.gz.b64'), gz.toString('base64'));
  const holds = readHolds(root);
  eq('one hold is read', holds.length, 1);
  eq('the store is named', holds[0].store, 'macrocenter');
  eq('the reason travels with it', holds[0].reason, 'why');
  const byStore = holdsByStore({ chains: { macrocenter: { days: DAYS } }, root, now: NOW });
  eq('the store map carries the verdict', byStore.get('macrocenter').verdict.kind, 'expired');
  rmSync(root, { recursive: true, force: true });
}

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
