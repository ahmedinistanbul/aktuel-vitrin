// The one file in a deployment that is too big for Cloudflare Pages.
//
// Pages refuses a single file over 25 MiB, and it refuses it at the deploy - after the
// whole build. On 1 Jan run 53190511345 built for 45 minutes and died on one file,
// dist/data/shard-rows.json at 31.9 MiB, a file no visitor ever asks for: the shards and
// the related blocks are computed from it during the build and it was left lying in the
// tree that gets uploaded. Naming that one file and fixing it by hand would have moved the
// same hour onto the next file that grows past the line, so the rule is a gate that reads
// every file in the tree before anything is uploaded and names all of them at once.
//
// The line is 24 MiB, not 25: a file that sits exactly on a provider's limit is a file
// whose next edit breaks the deploy, and the last mebibyte of headroom is not worth
// discovering that way.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const SIZE_LIMIT = 24 * 1024 * 1024;

// Every file under root, largest first, as { path, size }. Symlinks are skipped: a link is
// not a byte in the deployment, and following one can walk out of the tree.
export function filesBySize(root, out = []) {
  let entries;
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = join(root, e.name);
    if (e.isDirectory()) { filesBySize(p, out); continue; }
    if (!e.isFile()) continue;
    let size = 0;
    try { size = statSync(p).size; } catch { continue; }
    out.push({ path: p, size });
  }
  out.sort((a, b) => b.size - a.size || (a.path < b.path ? -1 : 1));
  return out;
}

export const mib = (n) => `${(n / 1048576).toFixed(1)} MiB`;

// What the deploy step refuses on: every file over the line, not the first one found.
export function overLimit(root, limit = SIZE_LIMIT) {
  return filesBySize(root).filter((f) => f.size > limit);
}
