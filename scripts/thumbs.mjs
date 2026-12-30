/* Small pictures for the cards above the fold.

   The cards used to show whatever the chain's own CDN served: the LCP image on the
   home page was a 135 KB JPEG on a third-party host, and on a throttled phone that
   one file was most of an 8.8 s LCP. These are our own copies, resized and encoded
   as WebP at two widths, served from the site's own origin under a content hash.

   Two widths only, and deliberately generic: 320 for a phone in a two-column grid,
   640 for a desktop card at any layout the next design chooses. Nothing here knows
   about a card's size, so a redesign does not invalidate the files.

   A picture that cannot be downloaded, or a machine without sharp, is not an error:
   that card keeps the chain's own URL and the page is built exactly as before. */
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

export const THUMB_WIDTHS = [320, 640];

export async function buildThumbs(items, outDir, widths = THUMB_WIDTHS, opts = {}) {
  const { concurrency = 6, timeoutMs = 5000, budgetMs = 15 * 60 * 1000 } = opts;
  const map = new Map();
  const stats = { attempted: 0, ok: 0, failed: 0, bytes: 0, budgetHit: false, failures: [], byStore: {}, dead: [] };
  // A 404 is not a failure to retry: the picture is gone from the chain's own server, on
  // every URL form (measured 30 Dec on 119 avon URLs). It is kept apart from the failures
  // so the build can remember it and stop asking - and so the card takes the neutral tile
  // instead of hotlinking a URL that will never load. A 403 is never recorded here: those
  // are the CDNs that refuse this host and render fine in a browser (see pictures.mjs).
  const deadNote = (url) => { if (url && !stats.dead.includes(url)) stats.dead.push(url); };
  // Per chain, because the totals cannot answer the question the step exists to answer:
  // "which chains did we fail to store a picture for?" On 30 Dec the step reported
  // "tried 308, ok 0, failed 5" while ~4,341 pictures had failed to store across the run,
  // and nothing named a chain - the failures list is bounded to 40 entries so a chain
  // that fails wholesale cannot fill the log. The bound is right for the log lines and
  // wrong for the count, so the count lives here, one bucket per chain.
  const chainOf = (id) => String(id || '').split('-')[0] || 'unknown';
  const bucket = (id) => {
    const c = chainOf(id);
    if (!stats.byStore[c]) stats.byStore[c] = { tried: 0, ok: 0, failed: 0, cached: 0, local: 0, noPicture: 0, bytes: 0 };
    return stats.byStore[c];
  };
  // A count is not a diagnosis: "9 failed (HTTP 200 x3, HTTP 403 x3, HTTP 404 x3)" named
  // none of the nine, so the three that answered 200 could not be looked at without
  // rebuilding the site. Every failure keeps its offer id, its URL and its reason, up to
  // a bound so a chain that fails wholesale cannot fill the log.
  const note = (id, url, why) => { if (stats.failures.length < 40) stats.failures.push({ id, url, why }); };
  const startedAt = Date.now();
  // The directory exists either way. A build without sharp used to return before it
  // was made, so the caller's file count read a directory that was never created and
  // the picture budget was computed from nothing.
  mkdirSync(outDir, { recursive: true });
  // What a previous build already made, by offer id. The download is the expensive
  // part of this step, not the resize: without this, every build fetched all 1,334
  // pictures again - and every language pass fetched them again, five times a run.
  // A file that is on disk is a file we do not fetch.
  const manifestPath = `${outDir}/manifest.json`;
  let prev = {};
  try { prev = JSON.parse(readFileSync(manifestPath, 'utf8')) || {}; } catch { prev = {}; }
  let sharp;
  // AV_NO_SHARP forces the fallback on a machine that does have sharp, so the test
  // can prove the path a CI box without the image library would take.
  if (!process.env.AV_NO_SHARP) {
    try {
      sharp = (await import('sharp')).default;
    } catch {
      sharp = null;
    }
  }
  if (!sharp) {
    // No image library on this machine: every card keeps its own URL. The shape of
    // the answer stays the same, because the caller destructures it.
    return { map, stats };
  }
  // Six at a time, five seconds each, and a hard budget for the whole step: a chain
  // that refuses every request must cost minutes, never the job's timeout.
  let next = 0;
  const one = async ({ id, url }) => {
    stats.attempted++;
    const chain = bucket(id);
    chain.tried++;
    // A picture that is already ours, or an offer that has none, is not a failure. The
    // caller hands this step whatever the card would draw, and a card that already
    // points at a local thumb passes a path, not a URL. Counting those as failures is
    // what made a run report "475 failed" while the site was showing 462 of them.
    if (!id || !url) { stats.noPicture = (stats.noPicture || 0) + 1; chain.noPicture++; return; }
    if (!/^https?:/.test(url)) { stats.local = (stats.local || 0) + 1; chain.local++; return; }
    const had = prev[id];
    if (had && had.files && widths.every((w) => had.files[w] && existsSync(`${outDir}/${had.files[w]}`))) {
      map.set(id, had);
      stats.cached = (stats.cached || 0) + 1; chain.cached++;
      return;
    }
    try {
      // Watsons and Vatan answer 403 to a plain fetch and 200 to a browser asking for
      // an image from their own page, so the request looks like that one.
      const origin = new URL(url).origin;
      // One retry, a second apart, and then the picture is skipped. A CDN that answers 403
      // to one thumbnail answered 403 to the next twenty on 26 Dec, and the run that kept
      // asking spent its whole hour on them: a picture is never worth a build.
      const grab = () => fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          'accept-language': 'tr-TR,tr;q=0.9,en;q=0.8',
          referer: origin + '/',
        },
      });
      let res = await grab();
      if (!res.ok) {
        await new Promise((r) => setTimeout(r, 1000));
        res = await grab();
      }
      if (!res.ok) {
        stats.failed++; chain.failed++; stats.codes = stats.codes || {}; stats.codes[res.status] = (stats.codes[res.status] || 0) + 1;
        if (res.status === 404) deadNote(url);
        note(id, url, `HTTP ${res.status}`);
        return;
      }
      stats.codes = stats.codes || {}; stats.codes[res.status] = (stats.codes[res.status] || 0) + 1;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 200) { stats.failed++; chain.failed++; note(id, url, `tiny ${buf.length}B ${res.headers.get('content-type') || 'no type'}`); return; } // a 1-byte placeholder is not a picture
      const hash = createHash('sha1').update(buf).digest('hex').slice(0, 12);
      const files = {};
      for (const w of widths) {
        const name = `thumb-${hash}-${w}.webp`;
        const path = `${outDir}/${name}`;
        if (!existsSync(path)) {
          await sharp(buf).resize({ width: w, withoutEnlargement: true }).webp({ quality: 72 }).toFile(path);
        }
        files[w] = name;
      }
      map.set(id, { hash, files, bytes: buf.length });
      stats.ok++; chain.ok++; chain.bytes += buf.length;
      stats.bytes += buf.length;
    } catch (e) {
      // keep the chain's URL for this one. The reason is kept too: a run that reported
      // "475 failed (HTTP 403 x4)" said nothing about the other 464, and a fetch that
      // never got an HTTP answer is a different fault from one the server refused.
      stats.failed++; chain.failed++;
      const why = `${(e && e.name) || 'Error'}:${(e && e.cause && (e.cause.code || e.cause.message)) || (e && e.message) || 'no detail'}`;
      stats.reasons = stats.reasons || {};
      stats.reasons[why] = (stats.reasons[why] || 0) + 1;
      note(id, url, why);
    }
  };
  const lane = async () => {
    for (;;) {
      if (Date.now() - startedAt > budgetMs) { stats.budgetHit = true; return; }
      const idx = next++;
      if (idx >= items.length) return;
      await one(items[idx]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, lane));
  // The manifest is the cache's index: it records which file belongs to which offer,
  // so the next build (and the next language pass) can skip the fetch entirely.
  try {
    const out = {};
    for (const [id, v] of map) out[id] = v;
    for (const [id, v] of Object.entries(prev)) if (!out[id]) out[id] = v;
    writeFileSync(manifestPath, JSON.stringify(out));
  } catch { /* a cache that cannot be written costs time, never correctness */ }
  return { map, stats };
}
