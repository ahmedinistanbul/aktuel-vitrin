// The rule that replaced the 2% line, tested on the shapes that made it necessary.
import assert from 'node:assert';
import { evaluateFloors } from '../chainfloors.mjs';

const days = (counts) => counts.map((c, i) => ({ day: `2026-12-${String(17 + i).padStart(2, '0')}`, counts: c }));

// The day macrocenter published half its catalogue: 468 against its own 943.
{
  const before = days([{ macrocenter: 943 }, { macrocenter: 943 }, { macrocenter: 943 }]);
  const { fails } = evaluateFloors(before, { macrocenter: 468 });
  assert.equal(fails.length, 1, 'the half-catalogue day must fail');
  assert.match(fails[0], /macrocenter: 468 today, floor 943/, 'the floor is the working-day minimum and the line names the chain');
  const full = evaluateFloors(before, { macrocenter: 943 });
  assert.equal(full.fails.length, 0, 'a full catalogue against its own floor passes');
}

// The trade-off the rule accepts: macrocenter had only two working days behind it on
// 21 Dec 2026 (it was added on the 19th), so the three-day rule would not have judged it
// that day. Recorded here so nobody discovers it later and calls it a bug.
{
  const before = days([{ macrocenter: 0 }, { macrocenter: 943 }, { macrocenter: 943 }]);
  const { fails } = evaluateFloors(before, { macrocenter: 468 });
  assert.equal(fails.length, 0, 'a chain with two working days is not judged yet');
}

// A chain that swaps its whole weekly catalogue: bim runs 308 to 124 on the same day.
{
  const before = days([{ bim: 124 }, { bim: 308 }, { bim: 124 }, { bim: 308 }]);
  const { fails } = evaluateFloors(before, { bim: 124 });
  assert.equal(fails.length, 0, 'a weekly turnover is not a failure');
}

// Şok's week, 537 to 552, well inside its own floor.
{
  const before = days([{ sok: 537 }, { sok: 552 }, { sok: 537 }]);
  const { fails } = evaluateFloors(before, { sok: 552 });
  assert.equal(fails.length, 0);
}

// A read that returns a fraction stops the run, and the line says which chain, what it
// returned, its floor, and the days behind it.
{
  const before = days([{ migros: 2285 }, { migros: 0 }, { migros: 2285 }, { migros: 2285 }]);
  const { fails } = evaluateFloors(before, { migros: 900 });
  assert.equal(fails.length, 1);
  assert.match(fails[0], /migros: 900 today, floor 2285 over 3 working days, last 4 days 2285 0 2285 2285/);
}

// A chain that was not read today at all is not judged here: chain-floors compares what
// the build carries, and a chain missing from the build entirely is a different failure.
{
  const before = days([{ sok: 537 }, { sok: 552 }, { sok: 537 }]);
  const { fails } = evaluateFloors(before, { other: 10 });
  assert.equal(fails.length, 0);
}

console.log('chainfloors: 6 cases pass');

// The owner's one-chain exception, 27 Dec 2026: macrocenter's read really did shrink, and
// the 549 publish instead of the run holding the 19 Dec copy. The exception is per chain
// and needs a sentence; it cannot cover the catalogue.
{
  const before = days([{ macrocenter: 943, bim: 300 }, { macrocenter: 943, bim: 300 }, { macrocenter: 943, bim: 300 }]);
  const bare = evaluateFloors(before, { macrocenter: 549, bim: 300 });
  assert.equal(bare.fails.length, 1, 'without the exception the drop still fails the run');

  const allowed = evaluateFloors(before, { macrocenter: 549, bim: 300 }, { allowed: { macrocenter: 'real contraction (checked 2026-12-27)' } });
  assert.equal(allowed.fails.length, 0, 'the named chain publishes');
  assert.equal(allowed.allowedToday.length, 1, 'and is named once in the run line');
  assert.match(allowed.allowedToday[0], /macrocenter: 549 today, floor 943/, 'with its numbers');
  assert.match(allowed.allowedToday[0], /allowed: real contraction/, 'and its reason');

  const otherBroke = evaluateFloors(before, { macrocenter: 549, bim: 10 }, { allowed: { macrocenter: 'real contraction (checked 2026-12-27)' } });
  assert.equal(otherBroke.fails.length, 1, 'another chain falling is still a failure');
  assert.match(otherBroke.fails[0], /^bim: 10 today/, 'and the failing chain is the one named');

  // An entry with no reason or no date is not an exception: the sentence is the point.
  const noReason = evaluateFloors(before, { macrocenter: 549, bim: 300 }, { allowed: { macrocenter: '' } });
  assert.equal(noReason.fails.length, 1, 'an exception without a reason does not apply');
}
