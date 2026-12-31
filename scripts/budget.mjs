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

// The two lines the deployment is planned against, in one place.
//
// These lived in two places until 31 Dec: pipeline.mjs held IMAGE_CAP and wrote it into
// data/file-budget.json at the end of a run, and build.mjs read that file at the start of
// the next one - so lowering the constant changed nothing until the run after next, and a
// run that failed before its file-budget step never lowered it at all. A cap that is
// recorded after the build it governs cannot govern that build.
//
// Cloudflare Pages refuses a deploy past 20,000 files. FILE_CAP is the line the build is
// stopped at; IMAGE_CAP is what the pictures are allowed to spend of it, and the pages get
// the rest. Lowered 19,200 -> 17,400 on 30 Dec after a run wrote 19,785 files and published
// nothing, then 17,400 -> 16,000 on 31 Dec: the 19,322-file build left 278 files of
// headroom, and one brand added in four languages is four files. Pictures are the only
// block that can give way without removing an indexed URL - brands alone are 1,003 x 4 =
// 4,012 files and the five top-only languages are 405, both in the sitemap.
export const FILE_CAP = 19600;
export const IMAGE_CAP = 16000;
