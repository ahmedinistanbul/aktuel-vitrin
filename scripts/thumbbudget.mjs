// Which pictures a build is allowed to name.
//
// The thumb cache and the site publish two different sets, and the manifest is the only
// thing that knows the difference. Two rules keep it honest, and both are about a file the
// build cannot ship:
//
//   - an offer that left its chain's listing stops being published, so its picture goes;
//   - a file the manifest names but the cache does not hold cannot be copied, so naming it
//     is a card that asks for a picture the deployment does not serve. Nothing re-fetches a
//     file the budget has no room for, so the entry goes and the card keeps the chain's own
//     URL, which paints.
//
// On 1 Jan the second rule had never run: 558 pictures the 30 Dec deployment served were
// named by pages and absent from dist, and asset-gate stopped the deploy on them. A
// manifest that names a picture nobody ships names it for ever, so the pruning has to be
// here, where it can be tested against a made-up cache instead of discovered by a gate.
export const OLD_WIDTHS = /-(320|640)\.webp$/;

export function pruneManifest(man, { live, present, trustPresent = true } = {}) {
  const keep = new Set();
  let archived = 0;
  let unsent = 0;
  if (!man) return { man, keep, archived, unsent };
  for (const [id, v] of Object.entries(man)) {
    if (!v || !v.files) continue;
    for (const w of ['320', '640']) {
      if (v.files[w] && OLD_WIDTHS.test(v.files[w])) { delete v.files[w]; archived++; }
    }
    if (live && !live.has(id)) { delete man[id]; archived++; continue; }
    for (const [w, f] of Object.entries(v.files)) {
      if (trustPresent && present && !present.has(f)) { delete v.files[w]; unsent++; continue; }
      keep.add(f);
    }
  }
  return { man, keep, archived, unsent };
}
