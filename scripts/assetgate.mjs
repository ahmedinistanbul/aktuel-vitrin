// Every asset a page names has to be a file the deployment serves.
//
// /assets/header.js and /assets/alert-button.js both answered 404 in production while the
// files sat in functions/assets/, because `wrangler pages deploy dist` serves only dist/.
// Nothing else noticed: the build succeeded, the tag was in the markup, and the only
// symptom was a control that never ran. So this gate reads the paths the middleware
// injects, and the paths a spread of the built pages asks for, and fails the run if any of
// them is not a real file in dist.
//
// It is a module rather than a few lines inside the pipeline so it can be tested against a
// made-up tree - a gate that has never been seen to fail is a gate nobody knows works.

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { assetExists, loadBucket } from './assetexists.mjs';

const ASSET = /['"`](\/assets\/[A-Za-z0-9._/-]+\.(?:js|css|woff2|png|svg|jpg|webp))['"`]/g;
const REF = /(?:src|href)="(\/assets\/[A-Za-z0-9._/-]+\.(?:js|css|woff2|png|svg|jpg|webp))(?:\?[^"]*)?"/g;

function walkPages(dir, out) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = dir + '/' + e.name;
    if (e.isDirectory()) {
      if (e.name !== 'assets' && e.name !== 'data') walkPages(p, out);
    } else if (e.name.endsWith('.html')) out.push(p);
  }
  return out;
}

// A picture the deployment no longer holds is not a missing asset when the bucket holds it:
// since the pictures moved to R2 (functions/assets/[[path]].js answers them from the IMAGES
// binding), a page's /assets/thumbs/x.webp is served by the bucket and dist is 11,588 files
// instead of 19,204. The 1 Jan run uploaded 7,616 pictures, removed every one of them from
// dist, and then failed this gate on 843 of them - the gate was still asking dist a question
// dist is no longer the answer to.
//
// The bucket is not taken on trust: `keys` is the exact list of keys the uploader got a 200
// for in this run (data/r2-keys.txt). A page that names a picture nobody uploaded - the 558
// of the 31 Dec run - is still a broken picture and still fails.
export function assetGate({ dist = 'dist', functions = 'functions', sampleSize = 200, bucket = null } = {}) {
  const injected = new Set();
  const sources = [functions + '/_middleware.js', functions + '/_proto.js'];
  if (existsSync(functions + '/assets')) {
    for (const f of readdirSync(functions + '/assets')) if (f.endsWith('.js')) sources.push(functions + '/assets/' + f);
  }
  for (const src of sources) {
    if (!existsSync(src)) continue;
    for (const m of readFileSync(src, 'utf8').matchAll(ASSET)) injected.add(m[1]);
  }
  const pages = existsSync(dist) ? walkPages(dist, []).sort() : [];
  const step = Math.max(1, Math.floor(pages.length / sampleSize));
  const sample = pages.length <= sampleSize ? pages : pages.filter((_, i) => i % step === 0).slice(0, sampleSize);
  const refs = new Set();
  for (const p of sample) for (const m of readFileSync(p, 'utf8').matchAll(REF)) refs.add(m[1]);
  const missing = [];
  const fromBucket = [];
  const why = (p, reason) => {
    if (assetExists(p, { dist, bucket, exists: existsSync })) {
      if (!existsSync(dist + p)) fromBucket.push(p);
      return null;
    }
    return { path: p, why: reason };
  };
  for (const p of injected) { const m = why(p, 'injected by the middleware'); if (m) missing.push(m); }
  for (const p of refs) { const m = why(p, 'named by a built page'); if (m) missing.push(m); }
  return { injected: [...injected], refs: [...refs], missing, fromBucket, pagesChecked: sample.length, pagesTotal: pages.length };
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (isMain) {
  const dist = process.argv[2] || 'dist';
  const bucket = loadBucket();
  const r = assetGate({ dist, functions: 'functions', bucket });
  const fromBucket = r.fromBucket ? r.fromBucket.length : 0;
  if (r.missing.length) {
    const named = r.missing.slice(0, 6).map((m) => `${m.path} (${m.why})`).join(', ');
    console.error(`FAIL asset-gate: ${r.missing.length} asset(s) named on a page are neither in ${dist} nor in the bucket: ${named}`);
    process.exit(1);
  }
  console.log(`ok   asset-gate: ${r.injected.length} injected and ${r.refs.length} referenced asset(s) resolve, ${fromBucket} from the bucket, checked across ${r.pagesChecked} of ${r.pagesTotal} page(s)`);
}
