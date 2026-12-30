// One missed read is not a product leaving the shop.
//
// A chain that reissues its catalogue, or a read that lands mid-rotation, drops rows
// from a single read and takes them straight back on the next one. Publishing only the
// latest read therefore removed those rows from the site for a day and, worse, made the
// publish guard count them as losses. The rule, settled 22 Dec 2026 and measured on the
// 18:43 -> 05:27 -> 06:10 reads:
//
//   - a row that was published and is missing from this read stays for ONE cycle,
//     carrying from_previous_read: true
//   - a second consecutive miss drops it: it really is gone
//   - a previous row whose chain + normalised title already appears in the new read
//     under a different id is a duplicate, not a survivor: the new read wins
//   - valid.end in the past is an ended campaign and is not carried; a missing valid,
//     or valid: null, is still valid and is never read as an expiry
//
// Measured on that pair: of 297 missing ids, 135 were duplicates, 78 first misses
// (kept), 84 second misses (dropped), catalogue 9,663 -> 9,741.
//
// One cycle of grace is a rule about events, and on 30 Dec 2026 macrocenter showed what
// that costs when the next event never comes: 761 rows first carried on 28 Dec were still
// being carried from a 19 Dec read eleven days later, because the second miss that should
// have dropped them was itself never read. A carry is now also bounded in time, by the
// same limit the freshness gate uses for that chain: a row read longer ago than that is
// not a row we missed, it is a row nobody has read.
export const titleKey = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9çğıöşü]+/g, ' ').trim();

export function carryPrevious({ live, previous, carriedLastCycle, today, maxAgeHours = null, now = new Date() }) {
  const liveIds = new Set((live || []).map((o) => o.id));
  const liveTitles = new Set((live || []).map((o) => o.store + '|' + titleKey(o.title)));
  const wasCarried = new Set(carriedLastCycle || []);
  const carried = [];
  const droppedSecond = [];
  const skippedDuplicate = [];
  const ended = [];
  const tooOld = [];
  const seen = new Set(liveIds);
  for (const row of previous || []) {
    if (!row || !row.id || seen.has(row.id)) continue;
    seen.add(row.id);
    if (liveTitles.has(row.store + '|' + titleKey(row.title))) { skippedDuplicate.push(row.id); continue; }
    if (maxAgeHours) {
      const t = row.read_at ? new Date(row.read_at).getTime() : NaN;
      // A row with no date cannot be judged, and dropping it would lose a product over a
      // missing field: it keeps the old one-cycle rule.
      if (!Number.isNaN(t) && (now.getTime() - t) / 3600000 > maxAgeHours) { tooOld.push(row.id); continue; }
    }
    if (wasCarried.has(row.id)) { droppedSecond.push(row.id); continue; }
    const end = row.valid && row.valid.end ? String(row.valid.end) : null;
    if (end && today && end < String(today)) { ended.push(row.id); continue; }
    carried.push({ ...row, from_previous_read: true });
  }
  return { offers: (live || []).concat(carried), carried, droppedSecond, skippedDuplicate, ended, tooOld };
}
