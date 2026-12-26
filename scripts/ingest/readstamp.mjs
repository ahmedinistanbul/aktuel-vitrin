// When a price was last seen.
//
// read_at used to mean "the first time we published this row", and two chains showed
// what that costs. Avon is read from its search API on every run, but its rows were
// published before the field existed and an unchanged fingerprint never republishes
// them, so 808 rows carried no date at all: no read date on the card, and the 48-hour
// marker could never fire on them. Hakmar Express is published from a file a separate
// reader writes; the pipeline kept calling that file "unchanged" while the reader had
// not run for two days, and the rows kept the date of the last real read.
//
// The definition is now the one a visitor needs: read_at is the last time we read this
// chain's catalogue and saw this price.
//   - a row in the read we just made carries the time of that read;
//   - a row carried over from an earlier read (it was not in this one) keeps its own
//     date, so a chain that stops publishing a product does not get a fresh date for it;
//   - a chain whose catalogue file is old keeps the file's date, because that is when
//     the prices were actually looked at - the marker then means "we could not re-read
//     this chain since then", which is the warning worth showing.
// Nothing here invents a date: the time comes from the read (the file's own read_at when
// it has one, otherwise the moment this run read the chain).
export function stampReadAt(offers, store, readAt, liveIds) {
  const at = readAt ? new Date(readAt).toISOString() : null;
  if (!at || Number.isNaN(new Date(at).getTime())) return 0;
  const ids = liveIds instanceof Set ? liveIds : new Set(liveIds || []);
  let changed = 0;
  for (const o of offers || []) {
    if (!o || o.store !== store || !ids.has(o.id)) continue;
    if (o.read_at === at) continue;
    o.read_at = at;
    changed += 1;
  }
  return changed;
}

// The same question for one row, used by the tests and by anything that needs the age
// of a price without rebuilding the rule.
export const isOlderThan = (readAt, hours, now = Date.now()) => {
  const t = Date.parse(String(readAt || ''));
  if (Number.isNaN(t)) return true; // no date is not a fresh date
  return now - t > hours * 3600 * 1000;
};
