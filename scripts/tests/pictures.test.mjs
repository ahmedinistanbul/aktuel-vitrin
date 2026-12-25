// A read can bring pictures the last one did not carry, at the same ids and the same
// prices. The price fingerprint calls that "unchanged", and the pictures never reach the
// site: Koctas sat on the neutral tile for 48 offers for a week that way, with 47 real
// product photos in the file we had already read.
//
// The rule is a gain, not a difference. A picture that moves to another address is not a
// change worth a republish, and a chain that loses pictures (a broken read) must not
// republish on its own: only more pictures than the site shows earns the write.
import assert from 'node:assert/strict';
import { picturesGained } from '../ingest/lib.mjs';

let pass = 0;
const check = (name, got, want) => {
  assert.deepEqual(got, want, name);
  pass++;
};

const row = (id, image) => ({ id, price: 10, image });

check('a read with pictures where the site has none republishes',
  picturesGained([row('a', 'u1'), row('b', 'u2')], [row('a', ''), row('b', '')]), true);

check('the same pictures as the site is unchanged',
  picturesGained([row('a', 'u1'), row('b', 'u2')], [row('a', 'u1'), row('b', 'u2')]), false);

check('one more picture than the site republishes',
  picturesGained([row('a', 'u1'), row('b', 'u2')], [row('a', 'u1'), row('b', '')]), true);

check('a picture that moved to another address is not a change',
  picturesGained([row('a', 'u1-new')], [row('a', 'u1')]), false);

check('a read that lost pictures does not republish',
  picturesGained([row('a', '')], [row('a', 'u1'), row('b', 'u2')]), false);

check('a chain with no pictures at all is unchanged',
  picturesGained([row('a', ''), row('b', '')], [row('a', ''), row('b', '')]), false);

check('an empty read gains nothing',
  picturesGained([], [row('a', 'u1')]), false);

check('a missing row list gains nothing',
  picturesGained(undefined, undefined), false);

console.log(`pictures: ${pass} checks passed`);
