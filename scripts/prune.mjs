// When an ended offer's address is declared gone.
//
// An ended offer leaves the catalogue in the build where its end date passes, so it leaves
// the sitemap, the API and every listing in that same build. Its address is not declared
// gone yet. The chains renumber their catalogues weekly, so the same product usually comes
// back a week later under a new id, and data/id-redirects.json already forwards the old
// address to it. Two weeks covers one full cycle plus the time a crawler takes to come back
// to a URL it saw last week.
//
// After that the address answers 410. Measured 31 Dec: /offer/bim-74923/, which ended on
// 29 Dec, answered 301 to /store/bim/ - a soft 404, which tells a crawler the product page
// still exists somewhere. A product that ended and is not coming back is a 410, and the
// review of the archiving rule (ChatGPT, Gemini, Muse and the archiving agent, 31 Dec)
// agreed on exactly that shape: out of the sitemap first, gone later, never a 301 to a
// store page.
export const GONE_AFTER_DAYS = 14;

const DAY = 86400000;
export function daysBetween(from, to) {
  const a = Date.parse(String(from) + 'T00:00:00Z');
  const b = Date.parse(String(to) + 'T00:00:00Z');
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / DAY);
}

// Read after the day it ended: the chain is still publishing this row, so its end date is a
// data error rather than an expiry. One predicate, used both to keep the row in the catalogue
// and to refuse to declare its address gone - a row that is still being published must not be
// dropped from the catalogue and must not answer 410.
export function readAfterEnd(o) {
  const end = o && o.valid && o.valid.end ? String(o.valid.end) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) return false;
  const readAt = Date.parse(String((o && o.read_at) || ''));
  const endAt = Date.parse(end + 'T00:00:00Z');
  return Number.isFinite(readAt) && Number.isFinite(endAt) && readAt > endAt + DAY;
}

// Ended for good: the date has passed and the chain has not read the row since.
export function endedForGood(o, today) {
  const end = o && o.valid && o.valid.end ? String(o.valid.end) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) return false;
  if (readAfterEnd(o)) return false;
  return end < today;
}

// Every offer in `list` that is gone: its end date is more than the grace period before
// `today`, AND the chain has not read it since that end date.
//
// The second half is not decoration. Measured 31 Dec: 105 rows carried end 2026-12-29 and
// had been read again on 30 Dec - the chain's own catalogue still lists them, so the date
// is a data error, not an expiry. A rule that killed them would delete live products, and no
// date on its own can tell an ended product from a mistyped one. A row read after its end
// date is still being published; a row that ended and was never read again is over.
//
// An offer with no end date never expires: the chains that publish a standing range
// (marketfiyati rows) have none, and a missing date is not an expiry.
export function goneOffers(list, today, graceDays = GONE_AFTER_DAYS) {
  const out = {};
  for (const o of list || []) {
    const end = o && o.valid && o.valid.end ? String(o.valid.end) : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) continue;
    const days = daysBetween(end, today);
    if (days === null || days <= graceDays) continue;
    if (readAfterEnd(o)) continue;
    out[o.id] = end;
  }
  return out;
}

// The addresses that died in the last week: still advertised in the sitemap, as a <loc> with
// the day they ended and nothing else, so a crawler comes back and sees the 410 for itself
// instead of discovering the address died from somewhere else. One week is the longest a
// sitemap can ask for a visit without becoming a list of dead URLs.
export const ADVERTISE_GONE_DAYS = 7;

export function recentlyGone(list, today, graceDays = GONE_AFTER_DAYS, advertiseDays = ADVERTISE_GONE_DAYS) {
  const out = [];
  const gone = goneOffers(list, today, graceDays);
  for (const o of list || []) {
    const end = gone[o.id];
    if (!end) continue;
    const days = daysBetween(end, today);
    if (days !== null && days <= graceDays + advertiseDays) out.push({ id: o.id, end });
  }
  return out.sort((a, b) => String(a.id).localeCompare(String(b.id)));
}

// The map to publish: what the build found now, merged with what is already on disk, with
// anything older than a year dropped. An address gone for a year is not worth carrying in a
// file the edge reads on every miss.
export function mergeGone(existing, found, today, keepDays = 365) {
  const out = { ...(existing && typeof existing === 'object' ? existing : {}) };
  for (const [id, end] of Object.entries(found || {})) if (!out[id]) out[id] = end;
  for (const [id, end] of Object.entries(out)) {
    const days = daysBetween(String(end), today);
    if (days === null || days > keepDays) delete out[id];
  }
  return out;
}
