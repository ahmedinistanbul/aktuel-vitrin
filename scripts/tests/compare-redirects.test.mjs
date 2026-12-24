/* The compare-redirect test.

   A compare group's address is built from brand|title|unit. Filling a missing brand
   therefore moves the URL of a product that did not move: on 23 Dec 2026 seven of the
   610 group addresses did exactly that, and the old ones answered 404 from a sitemap
   that had listed them an hour earlier. A group that loses its second chain ends the
   same way.

   The map is data, but a map that exists proves nothing: what has to work is the rule
   the build writes from it, and the rule that decides whether a pair may be written at
   all. On 24 Dec the carried map held a pair from a live page (200) to a dead one (404)
   - /compare/lay-s-lay-s-klasik-mega-boy-193-g-4mdjl/ to a slug that had stopped
   existing - and activating it would have turned a working page into a redirect to a
   dead one. So this asserts the three choices the map makes, the rule that refuses a
   pair, and the counts the build prints.

   Run: node scripts/tests/compare-redirects.test.mjs */
import { buildCompareRedirects, compareRedirectRules } from '../compare-redirects.mjs';
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';

const failures = [];
const fail = (m) => failures.push(m);

// 1. The three choices, on input where the answer is not in doubt.
{
  const prev = {
    'old-a': { ids: ['x1', 'x2'], stores: ['s1'] },
    'old-b': { ids: ['x3'], stores: ['s2'] },
    'old-c': { ids: ['x4'], stores: ['s3'] },
    'old-d': { ids: ['x5'], stores: ['gone'] },
  };
  const live = { 'new-a': ['x1', 'x9'] };
  const offers = { x1: 's1', x3: 's2', x9: 's1' };
  const { map, added, refused, seen } = buildCompareRedirects({ prev, map: {}, live, offers, stores: { s1: 1, s2: 1, s3: 1 } });
  if (map['old-a']?.to !== 'compare' || map['old-a']?.slug !== 'new-a') fail('a member still in a group must point at that group');
  if (map['old-b']?.to !== 'offer' || map['old-b']?.id !== 'x3') fail('a member still on sale must point at its offer');
  if (map['old-c']?.to !== 'store' || map['old-c']?.id !== 's3') fail('otherwise the store page must answer');
  if (map['old-d']) fail('a group with nothing left must not invent a target');
  if (added !== 3) fail(`expected 3 answers, got ${added}`);
  if (seen !== 4) fail(`expected 4 addresses seen, got ${seen}`);
  if (!refused.some((r) => r.slug === 'old-d')) fail('the group with nothing left must be reported as refused, with its reason');
}

// 2. A pair is refused when its source has come back to life, and when its target has
//    stopped resolving. This is the 24 Dec pair, in both directions.
{
  const map = {
    'lay-s-lay-s-klasik-mega-boy-193-g-4mdjl': { to: 'compare', slug: 'lays-lay-s-klasik-mega-boy-193-g-7acfd' },
    'gone-to-a-dead-page': { to: 'compare', slug: 'no-such-slug' },
    'fine': { to: 'compare', slug: 'still-here' },
  };
  const live = { 'lay-s-lay-s-klasik-mega-boy-193-g-4mdjl': ['o1'], 'still-here': ['o2'] };
  const { map: out, refused } = buildCompareRedirects({ prev: {}, map, live, offers: { o1: 's', o2: 's' }, stores: { s: 1 } });
  if (out['lay-s-lay-s-klasik-mega-boy-193-g-4mdjl']) fail('a pair whose source is a live page must not be written');
  if (out['gone-to-a-dead-page']) fail('a pair whose target does not resolve must not be written');
  if (!out.fine) fail('a pair with both ends resolving must be kept');
  const reasons = refused.map((r) => r.slug);
  if (!reasons.includes('lay-s-lay-s-klasik-mega-boy-193-g-4mdjl')) fail('the live-source refusal must be reported');
  if (!reasons.includes('gone-to-a-dead-page')) fail('the dead-target refusal must be reported');
  for (const r of refused) if (!r.why || r.why.length < 20) fail(`a refusal must carry a reason, got: ${JSON.stringify(r)}`);
}

// 3. An address that is still a page is never redirected, and no rule points at itself.
{
  const { map } = buildCompareRedirects({ prev: { live1: { ids: ['a'] } }, map: {}, live: { live1: ['a'] }, offers: { a: 's' } });
  if (map.live1) fail('a live group must not get a redirect');
  const rules = compareRedirectRules({ self: { to: 'compare', slug: 'self' } });
  if (rules.length) fail('a rule that points at itself must not be written');
}

// 4. If a map is on disk, every rule it produces must be a 301 with a target that is not
//    empty. The build writes that file; the test only reads it when it is there.
if (existsSync('data/compare-redirects.json')) {
  const seeded = JSON.parse(readFileSync('data/compare-redirects.json', 'utf8'));
  for (const r of compareRedirectRules(seeded)) {
    if (!/^\/\S+ \/\S+ 30[18]$/.test(r)) fail(`not a redirect rule: ${r}`);
    const [, to] = r.split(' ');
    if (!to || to === '/') fail(`empty target in: ${r}`);
  }
}

assert.deepEqual(failures, [], `compare redirects:\n  ${failures.join('\n  ')}`);
console.log(existsSync('data/compare-redirects.json')
  ? `compare redirects: ${Object.keys(JSON.parse(readFileSync('data/compare-redirects.json', 'utf8'))).length} address(es) answered, rules assert, refusals assert`
  : 'compare redirects: no map on disk yet, rules and refusals assert');
