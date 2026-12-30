// A site-only run must not roll the catalogue backwards.
//
// Measured 30 Dec 2026: site-only c4387628 built from a commit main had not yet caught up
// with, and took the live catalogue from 29,518 offers (hakmar 229) to 29,495 (hakmar 208)
// while reporting success. The decision below is what stops that, so it is tested without
// a network.
import assert from 'node:assert/strict';
import { choose, perChain } from '../sitecatalogue.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

// A catalogue is tens of thousands of rows; a fixture of 200 would trip the "is this even
// a catalogue" floor and test the wrong branch. So every fixture carries a filler base and
// the chain under test is varied inside it.
const offers = (n, store = 'hakmarexpress', base = 1200) => {
  const out = Array.from({ length: base }, (_, i) => ({ id: 'filler-' + i, store: 'bim' }));
  return out.concat(Array.from({ length: n }, (_, i) => ({ id: store + '-' + i, store })));
};
const cat = (iso, rows) => ({ generated_at: iso, offers: rows });

// the real case, 30 Dec: the site's copy is 06:44 with hakmar 208, the repo's is 05:32 with
// hakmar 229. A newer stamp with fewer rows must not win.
{
  const repo = cat('2026-12-30T05:32:47.886Z', offers(229));
  const live = cat('2026-12-30T06:44:32.708Z', offers(208));
  check('an older repo copy that is not smaller wins', choose({ repo, live }).use, 'repo');
  check('and the chain that differs is named', choose({ repo, live }).moved, ['hakmarexpress 229->208']);
}

// the rollback case: the repo is older AND smaller - take the site's catalogue
{
  const repo = cat('2026-12-30T05:32:47.886Z', offers(208));
  const live = cat('2026-12-30T06:44:32.708Z', offers(229));
  check('an older and smaller repo copy loses', choose({ repo, live }).use, 'live');
}

// a pipeline catalogue newer than the site may legitimately be smaller (offers ended)
{
  const repo = cat('2026-12-30T07:10:00.000Z', offers(200));
  const live = cat('2026-12-30T06:44:32.708Z', offers(229));
  check('a newer repo copy wins even when smaller', choose({ repo, live }).use, 'repo');
}

// same instant: the repo copy is what the pipeline just wrote
{
  const repo = cat('2026-12-30T06:44:32.708Z', offers(229));
  const live = cat('2026-12-30T06:44:32.708Z', offers(229));
  check('the same catalogue keeps the repo copy', choose({ repo, live }).use, 'repo');
}

// the live payload is not a catalogue: never adopt it
{
  const repo = cat('2026-12-30T05:00:00Z', offers(10, 'hakmarexpress', 1200));
  check('a payload with no offers is refused', choose({ repo, live: { generated_at: '2026-12-30T09:00:00Z', offers: [] } }).unreadable, true);
  check('a payload with too few offers is refused', choose({ repo, live: { generated_at: '2026-12-30T09:00:00Z', offers: Array.from({ length: 999 }, (_, i) => ({ id: 'x' + i, store: 'bim' })) } }).unreadable, true);
  check('a null live read is refused', choose({ repo, live: null }).unreadable, true);
}

// a repo with no catalogue at all takes the live one
check('an empty repo takes the live catalogue', choose({ repo: null, live: cat('2026-12-30T06:00:00Z', offers(2000)) }).use, 'live');

// per-chain counting ignores rows with no store
check('per-chain counts skip a row with no store', perChain({ offers: [{ store: 'a' }, { store: 'a' }, {}] }), { a: 2 });

console.log(`${pass} passed, 0 failed`);
