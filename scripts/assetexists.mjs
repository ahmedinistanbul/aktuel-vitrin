// One answer to "can a visitor get this file?", for every gate that asks.
//
// The pictures left the deployment for R2 on 1 Jan: r2-images uploaded 7,616 of them, removed
// every one from dist, and dist fell from 19,204 files to 11,588 against a 19,600 stop line.
// The pages did not change - a card still asks for /assets/thumbs/x.webp - and
// functions/assets/[[path]].js answers it from the IMAGES binding.
//
// Every gate that asked dist "is this here?" then began failing on pictures that are served
// perfectly well: asset-gate on 843 of them, visitor-gate on 3,178 dead links in the next run.
// Two gates, two fixes, would have been two chances to miss the third. There is one resolver,
// and the gates ask it.
//
// The bucket is not taken on trust. data/r2-keys.txt is written by r2-images from the keys it
// got a 200 for in this run, one per line, and it is not committed: it describes the run's
// bucket, not the repository. No file, no bucket: every gate goes back to the tree alone.
import { existsSync, readFileSync } from 'node:fs';

export const KEYS_FILE = 'data/r2-keys.txt';
export const DEFAULT_PREFIX = 'oferta';

const strip = (s) => String(s || '').replace(/^\/+|\/+$/g, '');

// null when this run uploaded nothing: the callers' old behaviour, exactly.
export function loadBucket({ file = KEYS_FILE, prefix = process.env.R2_PREFIX || DEFAULT_PREFIX, read = readFileSync } = {}) {
  let text = '';
  try { text = read(file, 'utf8'); } catch { return null; }
  const keys = new Set(String(text).split('\n').map((l) => l.trim()).filter(Boolean));
  if (!keys.size) return null;
  return { keys, prefix: strip(prefix) };
}

// The key shape r2-images writes: <prefix>/assets/<name>.
export function inBucket(bucket, urlPath) {
  if (!bucket || !(bucket.keys instanceof Set)) return false;
  const p = String(urlPath || '').split('#')[0].split('?')[0];
  if (!p.startsWith('/')) return false;
  return bucket.keys.has(bucket.prefix + p);
}

// A path a page names: a file in dist, or an object in the bucket.
export function assetExists(urlPath, { dist = 'dist', bucket = null, exists = existsSync } = {}) {
  const p = String(urlPath || '').split('#')[0].split('?')[0];
  if (!p) return false;
  if (exists(dist + p)) return true;
  return inBucket(bucket, p);
}
