// Does the site describe one set of offers, or two?
//
// The invariant compares what the last published snapshot says (the pages that are live)
// with what this build is about to publish (the catalogue it renders). A paused or disabled
// chain is not part of the site, so it is not part of the comparison - and on 1 Jan only one
// side of the comparison knew that. kimmarket was paused on 30 Dec, its 109 rows were still
// in the published snapshot, and the build had already dropped them from the catalogue: the
// gate compared 109 pages that do not exist against 0 offers and refused a deploy that was
// right. The rule is one function, applied to both sides, so the two sides cannot disagree
// about which chains are in the site.
export function isChainOff(cfg, id) {
  const c = cfg && cfg[id];
  return !!(c && (c.paused === true || c.enabled === false));
}

export function countBy(list) {
  const out = {};
  for (const o of list || []) out[o.store] = (out[o.store] || 0) + 1;
  return out;
}

// What drift means, decided by main on 2 Jan: an id the snapshot publishes that the
// catalogue does not hold at all. The comparison used to be counts with an expiry filter on
// the catalogue side only - hakmar's snapshot kept 251 rows, ten of them past their end date
// because a chain that reads a row after its end date keeps it, while the filter dropped
// those ten from the other side and the gate read "built 251 vs on sale 241" as a
// contradiction. Both sides are now the same set of ids, so a rule about expiry cannot fall
// on one side and not the other. A catalogue that grew or shrank is not drift: what the
// snapshot publishes is what the build decided to publish, and publish-guard is the gate
// that watches a catalogue losing products.
export function chainDrift({ published = [], offers = [], cfg = {} } = {}) {
  const off = (id) => isChainOff(cfg, id);
  const built = countBy(published.filter((o) => !off(o.store)));
  const live = countBy(offers.filter((o) => !off(o.store)));
  const liveIds = new Set(offers.map((o) => o.id));
  const orphans = {};
  for (const o of published) {
    if (off(o.store)) continue;
    if (!liveIds.has(o.id)) (orphans[o.store] = orphans[o.store] || []).push(String(o.id));
  }
  return { built, live, orphans, drifted: Object.keys(orphans) };
}
