// The catalogue the build wrote, however it had to be written.
//
// On 1 Jan the deployment was refused by Cloudflare Pages: "Pages only supports files up to
// 25 MiB" and dist/data/offers.json was 27.1 MiB. Nothing on the site fetches that file - the
// worker answers /api/offers.json and /data/offers.json from KV, and the pages read shards -
// so the file exists for the gates that check the build against the data it was built from.
// It is written gzipped, which is a quarter of the size and still the same catalogue, and the
// gates read it through this module instead of assuming a plain .json is there.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';

export const OFFERS_GZ = 'data/offers.json.gz';
export const OFFERS_JSON = 'data/offers.json';

// The path of whichever form exists, plain first: an older tree still has the plain file.
export function offersPathIn(dist = 'dist') {
  if (existsSync(`${dist}/${OFFERS_JSON}`)) return `${dist}/${OFFERS_JSON}`;
  if (existsSync(`${dist}/${OFFERS_GZ}`)) return `${dist}/${OFFERS_GZ}`;
  return null;
}

export function readOffersIn(dist = 'dist') {
  const p = offersPathIn(dist);
  if (!p) return null;
  const buf = readFileSync(p);
  const text = p.endsWith('.gz') ? gunzipSync(buf).toString('utf8') : buf.toString('utf8');
  return JSON.parse(text);
}

export function writeOffersIn(dist, data) {
  const body = JSON.stringify(data);
  // A plain file under the cap is what everything else expects; over it, gzip. Pages refuses
  // a single file over 25 MiB, and the cap here is 24 so a build that grows a little does not
  // turn into a failed deploy at the last step of a ninety-minute run.
  if (Buffer.byteLength(body) <= 24 * 1024 * 1024) {
    writeFileSync(`${dist}/${OFFERS_JSON}`, body);
    return { path: `${dist}/${OFFERS_JSON}`, bytes: Buffer.byteLength(body), gz: false };
  }
  const packed = gzipSync(Buffer.from(body), { level: 9 });
  writeFileSync(`${dist}/${OFFERS_GZ}`, packed);
  return { path: `${dist}/${OFFERS_GZ}`, bytes: packed.length, gz: true };
}
