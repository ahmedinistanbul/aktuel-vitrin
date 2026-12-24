/* The compare-redirect test.

   A compare group's address is built from brand|title|unit. Filling a missing brand
   therefore moves the URL of a product that did not move: on 23 Dec 2026 seven of the
   610 group addresses did exactly that, and the old ones answered 404 from a sitemap
   that had listed them an hour earlier. A group that loses its second chain ends the
   same way.

   The map is data, but a map that exists proves nothing: what has to work is the rule
   the build writes from it. So this asserts the rule for a known old address, and the
   three choices the map makes - the new group, the surviving offer, the store - on
   synthetic input where the answer is not in doubt.

   Run: node scripts/tests/compare-redirects.test.mjs */
import { buildCompareRedirects, compareRedirectRules } from '../compare-redirects.mjs';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const failures = [];
const fail = (m) => failures.push(m);

// 1. A known address from the 23 Dec run: the brand map filled "Lay's", the key changed,
//    and the page moved. The old URL has to answer with the new one, in every language
//    the compare pages exist in.
{
  const seeded = JSON.parse(readFileSync('data/compare-redirects.json', 'utf8'));
  const OLD = 'lay-s-lay-s-klasik-mega-boy-193-g-4mdjl';
  const NEW = 'lays-lay-s-klasik-mega-boy-193-g-7acfd';
  if (!seeded[OLD]) fail(`${OLD} is not in data/compare-redirects.json`);
  const rules = compareRedirectRules(seeded);
  for (const prefix of ['', '/en', '/tr', '/ru']) {
    const want = `${prefix}/compare/${OLD}/ ${prefix}/compare/${NEW}/ 301`;
    if (!rules.includes(want)) fail(`missing rule: ${want}`);
  }
}

// 2. The three choices, on input where the answer is not in doubt.
{
  const prev = {
    'old-a': { ids: ['x1', 'x2'], stores: ['s1'] },
    'old-b': { ids: ['x3'], stores: ['s2'] },
    'old-c': { ids: ['x4'], stores: ['s3'] },
    'old-d': { ids: ['x5'], stores: ['gone'] },
  };
  const live = { 'new-a': ['x1', 'x9'] };
  const offers = { x1: 's1', x3: 's2', x9: 's1' };
  const { map, added } = buildCompareRedirects({ prev, map: {}, live, offers, stores: { s1: 1, s2: 1, s3: 1 } });
  if (map['old-a']?.to !== 'compare' || map['old-a']?.slug !== 'new-a') fail('a member still in a group must point at that group');
  if (map['old-b']?.to !== 'offer' || map['old-b']?.id !== 'x3') fail('a member still on sale must point at its offer');
  if (map['old-c']?.to !== 'store' || map['old-c']?.id !== 's3') fail('otherwise the store page must answer');
  if (map['old-d']) fail('a group with nothing left must not invent a target');
  if (added !== 3) fail(`expected 3 answers, got ${added}`);
}

// 3. An address that is still a page is never redirected, and no rule points at itself.
{
  const { map } = buildCompareRedirects({ prev: { live1: { ids: ['a'] } }, map: {}, live: { live1: ['a'] }, offers: { a: 's' } });
  if (map.live1) fail('a live group must not get a redirect');
  const rules = compareRedirectRules({ self: { to: 'compare', slug: 'self' } });
  if (rules.length) fail('a rule that points at itself must not be written');
}

// 4. Every rule the build writes is a 301 with a target that is not empty.
{
  const seeded = JSON.parse(readFileSync('data/compare-redirects.json', 'utf8'));
  for (const r of compareRedirectRules(seeded)) {
    if (!/^\/\S+ \/\S+ 30[18]$/.test(r)) fail(`not a redirect rule: ${r}`);
    const [, to] = r.split(' ');
    if (!to || to === '/') fail(`empty target in: ${r}`);
  }
}

assert.deepEqual(failures, [], `compare redirects:\n  ${failures.join('\n  ')}`);
console.log(`compare redirects: ${Object.keys(JSON.parse(readFileSync('data/compare-redirects.json', 'utf8'))).length} address(es) answered, rules assert`);
