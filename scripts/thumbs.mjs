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
import { mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

export const THUMB_WIDTHS = [320, 640];

export async function buildThumbs(items, outDir, widths = THUMB_WIDTHS) {
  const map = new Map();
  let sharp;
  try {
    sharp = (await import('sharp')).default;
  } catch {
    return map; // no image library on this machine: every card keeps its own URL
  }
  mkdirSync(outDir, { recursive: true });
  for (const { id, url } of items) {
    if (!id || !url || !/^https?:/.test(url)) continue;
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(15000),
        headers: { 'user-agent': 'AktuelVitrin/1.0 (+https://aktuel-vitrin.pages.dev)' },
      });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 200) continue; // a 1-byte placeholder is not a picture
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
      map.set(id, { hash, files });
    } catch {
      // keep the chain's URL for this one
    }
  }
  return map;
}
