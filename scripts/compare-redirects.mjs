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
// kept in data/id-redirects.json, so a slug is answered once and stays answered.
export const LANGS = ['ar', 'en', 'tr', 'ru'];
const LANG_PREFIX = (l) => (l === 'ar' ? '' : '/' + l);

// prev: slug -> { ids: [...], stores: [...] } from the previous build (data/compare-keys.json)
// live: current slug -> [offer ids]
// offers: id -> store, for the offers that are still published
export function buildCompareRedirects({ prev = {}, map = {}, live = {}, offers = {}, stores = {} } = {}) {
  const out = { ...map };
  const idToSlug = new Map();
  for (const [slug, ids] of Object.entries(live)) for (const id of ids) idToSlug.set(id, slug);
  let added = 0;
  for (const [slug, rec] of Object.entries(prev)) {
    if (live[slug]) continue;        // still a page
    if (out[slug]) continue;         // already answered on an earlier build
    const ids = Array.isArray(rec && rec.ids) ? rec.ids : [];
    let target = null;
    for (const id of ids) {
      const s = idToSlug.get(id);
      if (s && s !== slug) { target = { to: 'compare', slug: s }; break; }
    }
    if (!target) for (const id of ids) if (offers[id]) { target = { to: 'offer', id }; break; }
    if (!target) {
      // Only a store that still exists can answer: a rule to a store page that was
      // itself retired is a second dead end.
      const candidates = [...(Array.isArray(rec && rec.stores) ? rec.stores : []), ...ids.map((i) => offers[i])];
      const store = candidates.find((s) => s && stores[s]);
      if (store) target = { to: 'store', id: store };
    }
    if (target) { out[slug] = target; added += 1; }
  }
  return { map: out, added };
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
