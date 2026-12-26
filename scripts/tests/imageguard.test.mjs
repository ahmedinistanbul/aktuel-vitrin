// The image-guard is a publish line, so it has to be proved in both directions: it passes a
// catalogue that is healthy, and it refuses a catalogue that lost its pictures.
//
// It failed the second half once. Its first run printed "undefined of 20222 offers have no
// picture (limit NaN, previous build undefined)" and passed, because it counted a list's
// .total: undefined became NaN and every comparison against NaN is false. A gate that cannot
// fail is not a gate, so the negative cases below are the point of this file.
import assert from 'node:assert/strict';
import { imageGuard, pictureless, PICTURELESS_FLOOR } from '../pictures.mjs';

let pass = 0;
const throws = (name, fn, re) => { assert.throws(fn, re, name); pass++; };
const says = (name, fn, re) => { assert.match(fn(), re, name); pass++; };

// A catalogue of n offers where the first `missing` carry no picture at all.
const catalogue = (n, missing) => Array.from({ length: n }, (_, i) => ({
  id: 'p' + i,
  store: 'migros',
  image: i < missing ? '' : `https://cdn.example/p${i}.jpg`,
}));

// 1. The shape of today's catalogue: 194 of 20,222 have no picture, and it publishes.
says('a healthy catalogue passes and the line names the real count',
  () => imageGuard(catalogue(20222, 194), catalogue(20222, 194)),
  /^194 of 20222 offers have no picture \(limit 400, previous build 194\)/);

// 2. The tampered catalogue: the same build with thousands of pictures gone. It must fail.
throws('a catalogue that lost thousands of pictures is refused',
  () => imageGuard(catalogue(20222, 5000), catalogue(20222, 194)),
  /5000 of 20222 offers have no picture \(limit 400, previous build had 194\); refusing to publish/);

// 3. Just over the floor is still a refusal: the line is absolute, not proportional.
throws('a jump past the floor is refused even when the previous build was clean',
  () => imageGuard(catalogue(20222, PICTURELESS_FLOOR + 1), catalogue(20222, 0)),
  /refusing to publish/);

// 4. Inside the floor, a catalogue keeps publishing.
says('a catalogue at the floor passes',
  () => imageGuard(catalogue(20222, PICTURELESS_FLOOR), catalogue(20222, 0)),
  /^400 of 20222 offers have no picture \(limit 400, previous build 0\)/);

// 5. A fresh checkout with no previous catalogue in hand does not fail every run.
says('no previous catalogue still builds',
  () => imageGuard(catalogue(1000, 194), []),
  /^194 of 1000 offers have no picture \(limit 400, previous build 0\)/);

// 6. A count that cannot be taken stops the publish instead of passing on NaN.
throws('an input that cannot be counted is refused, not passed',
  () => imageGuard({ offers: [] }, []),
  /is not iterable|not a function|undefined/);

// 7. Counted the way the visitor sees it: a chain's own placeholder and a banner shared by
//    more than eight offers both render the neutral tile, and every copy of that banner
//    counts. Three offers with their own photo do not.
const chainOwn = Array.from({ length: 4 }, (_, i) => ({ id: 'k' + i, store: 'koctas', image: 'https://cdn.example/yok.png' }));
const banner = Array.from({ length: 12 }, (_, i) => ({ id: 'b' + i, store: 'a101', image: 'https://cdn.example/kampanya.jpg' }));
const own = Array.from({ length: 3 }, (_, i) => ({ id: 's' + i, store: 'a101', image: `https://cdn.example/urun${i}.jpg` }));
const counted = pictureless([...chainOwn, ...banner, ...own]).length;
assert.equal(counted, 16, 'four placeholder rows plus all twelve rows carrying one shared banner count; the three offers with their own photo do not');
pass++;

console.log(`image guard: ${pass} checks passed, 3 of them catalogues that must be refused`);
