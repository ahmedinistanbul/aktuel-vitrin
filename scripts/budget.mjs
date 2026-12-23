// What the pages alone cost today, from the last build's own record.
//
// data/file-budget.json holds the file total and the picture count of the last complete
// build; the pages are everything else. The offer count moves between builds - one new
// chain added 5,050 documents on 2026-12-22 - so the old total is not today's base. The
// recorded non-page files are kept and today's page count is added instead. Using the
// old total under-counted the base by 5,050 files, which let the picture guard hand out
// room the deployment did not have and turned a deploy into a failed run at the wall.
export function plannedBaseFiles(budget, todayPages) {
  const total = Number(budget && budget.total);
  if (!Number.isFinite(total) || total <= 0) return 0;
  const pics = Number(budget && budget.pictures) || 0;
  const thenPages = Number(budget && budget.pages);
  const pages = Number(todayPages) || 0;
  const base = Math.max(0, total - pics);
  if (!Number.isFinite(thenPages) || thenPages <= 0) return base;
  return Math.max(0, base - thenPages) + pages;
}
