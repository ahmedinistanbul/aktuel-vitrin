// One <loc> per address.
//
// The route loop writes an offer page once per language for every offer route, and the
// offer loop then writes the same addresses again: the live sitemap on 26 Dec carried
// 298,689 entries for 197,579 addresses, every fa, de, fr, es and ur offer URL twice.
// A duplicate is not a second page; it is crawl budget spent on nothing.
//
// The blocks are copied one at a time rather than spread into one push: 197,579 arguments
// in a single call is a stack the engine will not hold, and the first version of this
// dedupe took the 26 Dec run down with "Maximum call stack size exceeded" at the sitemap
// phase, after every gate had already passed.
export function dedupeSitemapBlocks(blocks) {
  const seen = new Set();
  const out = [];
  for (const block of blocks || []) {
    const loc = (String(block).match(/<loc>([^<]+)<\/loc>/) || [])[1];
    if (!loc || seen.has(loc)) continue;
    seen.add(loc);
    out.push(block);
  }
  return out;
}
