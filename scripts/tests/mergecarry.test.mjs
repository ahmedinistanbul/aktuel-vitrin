// The union merge: one missed read keeps a row, two drop it, a duplicate title loses to
// the new read, and an ended campaign is not a missed read.
import { carryPrevious, titleKey } from '../mergecarry.mjs';

let failures = 0;
const ok = (cond, msg) => { if (!cond) { failures++; console.error('FAIL ' + msg); } };
const row = (id, title, extra = {}) => ({ id, store: 'shop', title, price: 10, ...extra });

// 1. a row missing from this read stays once, flagged
{
  const live = [row('a1', 'Süt 1 L'), row('a2', 'Ekmek')];
  const previous = [row('a1', 'Süt 1 L'), row('a2', 'Ekmek'), row('a3', 'Yoğurt')];
  const r = carryPrevious({ live, previous, carriedLastCycle: [], today: '2026-12-24' });
  ok(r.offers.length === 3, 'one miss keeps the row: got ' + r.offers.length);
  ok(r.carried.length === 1 && r.carried[0].id === 'a3', 'the carried row is a3');
  ok(r.carried[0].from_previous_read === true, 'the carried row says where it came from');
  ok(r.offers.filter((o) => o.id === 'a3').length === 1, 'a carried row appears once');
}

// 2. a second consecutive miss drops it
{
  const live = [row('a1', 'Süt 1 L')];
  const previous = [row('a1', 'Süt 1 L'), row('a3', 'Yoğurt')];
  const r = carryPrevious({ live, previous, carriedLastCycle: ['a3'], today: '2026-12-24' });
  ok(r.offers.length === 1, 'a second miss drops the row: got ' + r.offers.length);
  ok(r.droppedSecond.length === 1 && r.droppedSecond[0] === 'a3', 'the drop is named');
}

// 3. same chain and title under a new id is a duplicate: the new read wins
{
  const live = [row('b9', 'Süt 1 L')];
  const previous = [row('a1', 'Süt 1 L')];
  const r = carryPrevious({ live, previous, carriedLastCycle: [], today: '2026-12-24' });
  ok(r.offers.length === 1 && r.offers[0].id === 'b9', 'the duplicate does not come back under the old id');
  ok(r.skippedDuplicate.length === 1, 'the duplicate is counted');
}

// 3b. the same title in another chain is a different product
{
  const live = [{ ...row('x1', 'Süt 1 L'), store: 'other' }];
  const previous = [row('a1', 'Süt 1 L')];
  const r = carryPrevious({ live, previous, carriedLastCycle: [], today: '2026-12-24' });
  ok(r.carried.length === 1, 'another chain\'s row is not treated as our duplicate');
}

// 4. an ended campaign is not carried; a missing valid is still valid
{
  const live = [];
  const previous = [
    row('c1', 'Kampanya', { valid: { end: '2026-12-20' } }),
    row('c2', 'Normal', { valid: null }),
    row('c3', 'Tarihsiz'),
    row('c4', 'Sürüyor', { valid: { end: '2026-12-31' } }),
  ];
  const r = carryPrevious({ live, previous, carriedLastCycle: [], today: '2026-12-24' });
  const ids = r.offers.map((o) => o.id).sort();
  ok(!ids.includes('c1'), 'an ended campaign is not carried');
  ok(ids.includes('c2'), 'valid null is still valid');
  ok(ids.includes('c3'), 'no valid at all is still valid');
  ok(ids.includes('c4'), 'a campaign still running is carried');
}

// 5. an id already in the live read is never duplicated
{
  const live = [row('a1', 'Süt 1 L')];
  const r = carryPrevious({ live, previous: [row('a1', 'Süt 1 L')], carriedLastCycle: [], today: '2026-12-24' });
  ok(r.offers.length === 1, 'a live id is not carried twice');
}

// 6. nothing previous, nothing carried
{
  const r = carryPrevious({ live: [row('a1', 'Süt')], previous: [], carriedLastCycle: [], today: '2026-12-24' });
  ok(r.offers.length === 1 && r.carried.length === 0, 'an empty previous read carries nothing');
}

// 7. the title key folds case, punctuation and Turkish letters
ok(titleKey('SÜT  1,5 L') === titleKey('süt 1 5 l'), 'the title key is stable across case and punctuation');

if (failures) { console.error(`mergecarry: ${failures} failure(s)`); process.exit(1); }
console.log('mergecarry: one miss keeps, two drop, duplicates lose to the new read');
