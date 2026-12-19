// Which time a store page prints as "last price check".
//
// Two kinds of chain feed the site. A chain read inside the pipeline is read when
// its catalogue publishes, and its time is the read recorded in data/state/<chain>
// (surfaced as freshness[].last_read_at). A file-fed chain (A101, CarrefourSA and
// the rest of the browser reads) is not read by the pipeline at all: its rows carry
// the moment each price was actually looked at, in offer.read_at, and that is the
// only honest time for that chain.
//
// The offer's own read_at wins, because it is the time the prices themselves were
// read. Falling back to the pipeline's freshness record first made CarrefourSA's
// page say 07:35 - the build time - for prices read at 06:46, which claims the data
// is fresher than it is. Then the chain's recorded read, then the build time.
export function lastReadAt({ store, offers = [], fresh = [], generatedAt = null }) {
  let best = null;
  for (const o of offers) {
    if (!o || o.store !== store || !o.read_at) continue;
    const t = new Date(o.read_at).getTime();
    if (!Number.isNaN(t) && (best === null || t > best)) best = t;
  }
  if (best !== null) return new Date(best).toISOString();
  const f = fresh.find((x) => x && x.chain === store);
  if (f && f.last_read_at) return f.last_read_at;
  return generatedAt;
}
