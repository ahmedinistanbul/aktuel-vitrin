// A compare group's address is built from its key, brand|title|unit, so anything that
// changes the key moves the URL of the same product: filling a missing brand did it to
// 7 of 610 groups on 23 Dec 2026, and every later brand fill does it again. A group that
// loses its second chain also ends, and its URL was in the sitemap.
//
// Neither should answer 404. This module turns a slug that no longer exists into the best
// address that does, in this order:
//   1. a member of the old group is still in a group  -> that group's page
//   2. a member of the old group is still on sale     -> that offer's page
//   3. otherwise                                      -> the store page of a chain that
//                                                        was in the group
// The map is kept between builds in data/compare-redirects.json, the way offer ids are
// kept in data/id-redirects.json, so a slug is answered once and stays answered - but a
// kept pair is re-checked on every build, and refused when its source has come back to
// life or its target has stopped resolving.
export const LANGS = ['ar', 'en', 'tr', 'ru'];
const LANG_PREFIX = (l) => (l === 'ar' ? '' : '/' + l);

// prev: slug -> { ids: [...], stores: [...] } from the previous build (data/compare-keys.json)
// live: current slug -> [offer ids]
// offers: id -> store, for the offers that are still published
export function buildCompareRedirects({ prev = {}, map = {}, live = {}, offers = {}, stores = {} } = {}) {
  // A pair is written only when both ends still resolve, and the rule is checked on the
  // pair that is carried as well as the pair that is made. The map used to be carried
  // forward whole: on 24 Dec it held a rule from /compare/lay-s-lay-s-klasik-mega-boy-193-g-4mdjl/
  // - a live page, answering 200 - to a slug that had stopped existing and answered 404.
  // Activating it would have turned a working page into a redirect to a dead one, which
  // is worse than the six addresses the map protects.
  const out = {};
  const refused = [];
  const resolves = (t) => !!(t && (t.to === 'compare' ? live[t.slug] : t.to === 'offer' ? offers[t.id] : t.to === 'store' ? stores[t.id] : false));
  const describe = (t) => (t && t.to ? `${t.to} ${t.slug || t.id || ''}`.trim() : 'no target');

  for (const [slug, t] of Object.entries(map)) {
    if (live[slug]) {
      refused.push({ slug, why: 'the source is a live page (200); a 301 from a working page to a dead one costs more than the rule saves' });
      continue;
    }
    if (!resolves(t)) {
      refused.push({ slug, why: `the target no longer resolves (${describe(t)})` });
      continue;
    }
    out[slug] = t;
  }

  const idToSlug = new Map();
  for (const [slug, ids] of Object.entries(live)) for (const id of ids) idToSlug.set(id, slug);
  let added = 0;
  for (const [slug, rec] of Object.entries(prev)) {
    if (live[slug]) continue;        // still a page
    if (out[slug]) continue;         // already answered on an earlier build
    const ids = Array.isArray(rec && rec.ids) ? rec.ids : [];
    let target = null;
    for (const id of ids) {
      const s2 = idToSlug.get(id);
      if (s2 && s2 !== slug) { target = { to: 'compare', slug: s2 }; break; }
    }
    if (!target) for (const id of ids) if (offers[id]) { target = { to: 'offer', id }; break; }
    if (!target) {
      const candidates = [...(Array.isArray(rec && rec.stores) ? rec.stores : []), ...ids.map((i) => offers[i])];
      const store = candidates.find((st) => st && stores[st]);
      if (store) target = { to: 'store', id: store };
    }
    if (!target) {
      refused.push({ slug, why: 'nothing left of the old group resolves: no member is in a group, on sale, or in a store that still exists' });
      continue;
    }
    if (!resolves(target)) {
      refused.push({ slug, why: `the target it found does not resolve (${describe(target)})` });
      continue;
    }
    out[slug] = target;
    added += 1;
  }
  return { map: out, added, refused, seen: Object.keys(prev).length };
}

const targetPath = (t) => (t.to === 'compare' ? (l) => `${LANG_PREFIX(l)}/compare/${t.slug}/`
  : t.to === 'offer' ? (l) => `${LANG_PREFIX(l)}/offer/${encodeURIComponent(t.id)}/`
  : (l) => `${LANG_PREFIX(l)}/store/${t.id}/`);

// One rule per language the compare pages exist in. A visitor arriving at /en/compare/…
// lands on the English page, not on Arabic.
export function compareRedirectRules(map = {}) {
  const rules = [];
  for (const [slug, t] of Object.entries(map)) {
    if (!slug || !t || !t.to) continue;
    if (t.to === 'compare' && t.slug === slug) continue;   // a rule that points at itself
    const to = targetPath(t);
    for (const l of LANGS) rules.push(`${LANG_PREFIX(l)}/compare/${slug}/ ${to(l)} 301`);
  }
  return rules;
}
