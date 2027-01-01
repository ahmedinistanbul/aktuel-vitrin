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

// `onSale` is the rule that decides whether an offer is still being sold today; the caller
// owns it (scripts/prune.mjs), because a chain reading a row after its end date keeps it.
export function chainDrift({ published = [], offers = [], cfg = {}, onSale = (l) => l } = {}) {
  const off = (id) => isChainOff(cfg, id);
  const built = countBy(published.filter((o) => !off(o.store)));
  const live = countBy(onSale(offers).filter((o) => !off(o.store)));
  const stores = [...new Set([...Object.keys(built), ...Object.keys(live)])];
  const drifted = stores.filter((s) => (built[s] || 0) !== (live[s] || 0));
  return { built, live, drifted };
}
