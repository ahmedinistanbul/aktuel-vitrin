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

export function assetGate({ dist = 'dist', functions = 'functions', sampleSize = 200 } = {}) {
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
  for (const p of injected) if (!existsSync(dist + p)) missing.push({ path: p, why: 'injected by the middleware' });
  for (const p of refs) if (!existsSync(dist + p)) missing.push({ path: p, why: 'named by a built page' });
  return { injected: [...injected], refs: [...refs], missing, pagesChecked: sample.length, pagesTotal: pages.length };
}
