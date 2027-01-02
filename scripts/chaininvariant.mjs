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
//
// Two kinds of id are in the snapshot without being in the catalogue, and neither is drift:
//
//   carried - a row the chain stopped listing this read but that stays published until its
//   end date. mergecarry records every one of them in the chain's own state as carried_ids,
//   so the build has already said, by id, which rows it kept from the previous read. Run
//   53282963411 on 2 Jan failed on twelve of these: `mf-hakmar-2CED` and its neighbours are
//   the Market Fiyati shelf sample, and the rows that fell out of this run's sample were
//   carried, not lost.
//
//   regenerated - the same product published under a new id, found by what a shopper sees:
//   the same chain and the same title. This is publish-guard's own rule ("an id is not a
//   product"), and the invariant has to count ids the way that gate does or the two disagree
//   about the same catalogue.
//
// Only an id with no carried record and no trace of its product in the catalogue is drift.
export function chainDrift({ published = [], offers = [], cfg = {}, carried = {} } = {}) {
  const off = (id) => isChainOff(cfg, id);
  const built = countBy(published.filter((o) => !off(o.store)));
  const live = countBy(offers.filter((o) => !off(o.store)));
  const liveIds = new Set(offers.map((o) => o.id));
  const titleKey = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9\u00e7\u011f\u0131\u00f6\u015f\u00fc]+/g, ' ').trim();
  const liveTitles = new Set(offers.map((o) => o.store + '|' + titleKey(o.title)));
  const orphans = {};
  const carriedKept = {};
  for (const o of published) {
    if (off(o.store)) continue;
    if (liveIds.has(o.id)) continue;
    const carry = carried[o.store];
    if (carry && carry.has(String(o.id))) {
      (carriedKept[o.store] = carriedKept[o.store] || []).push(String(o.id));
      continue;
    }
    if (titleKey(o.title) && liveTitles.has(o.store + '|' + titleKey(o.title))) {
      (carriedKept[o.store] = carriedKept[o.store] || []).push(String(o.id));
      continue;
    }
    (orphans[o.store] = orphans[o.store] || []).push(String(o.id));
  }
  return { built, live, orphans, carried: carriedKept, drifted: Object.keys(orphans) };
}
