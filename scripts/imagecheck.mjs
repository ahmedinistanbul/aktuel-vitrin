// Pictures that answer 4xx. image-guard counts the offers with no picture at all, which
// is a different question: an offer whose chain CDN now refuses the file looks fine in
// the data and broken on the page. Measured on a 120-offer sample on 27 Dec: 4 broken
// (watsons x2 403, vatan x1 403, avon x1 404). This samples the catalogue the same way
// on every run, names what answers 4xx, and never fails the run: a chain's CDN having a
// bad day is not a reason to stop publishing.
//
//   node scripts/imagecheck.mjs [--sample 120] [--file data/offers.json]
import { readFileSync } from 'node:fs';

const arg = (name, dflt) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
};
const SAMPLE = Number(arg('sample', '120'));
const FILE = arg('file', 'data/offers.json');
const TIMEOUT = Number(arg('timeout', '8000'));
const CONC = Number(arg('concurrency', '8'));

const offers = JSON.parse(readFileSync(FILE, 'utf8')).offers || [];
const withPic = offers.filter((o) => o.image && /^https?:/i.test(String(o.image)));
if (!withPic.length) { console.log('images: no offer carries a remote picture, nothing to check'); process.exit(0); }
// A spread, not the first N: the first offers of the catalogue are one chain's, and the
// point of the sample is to hear about every chain.
const step = Math.max(1, Math.floor(withPic.length / SAMPLE));
const picked = [];
for (let i = 0; i < withPic.length && picked.length < SAMPLE; i += step) picked.push(withPic[i]);

async function probe(o) {
  const url = String(o.image);
  for (const method of ['HEAD', 'GET']) {
    try {
      const res = await fetch(url, {
        method,
        redirect: 'follow',
        headers: method === 'GET' ? { Range: 'bytes=0-0', 'User-Agent': 'AktuelVitrinBot/1.0 (image check)' } : { 'User-Agent': 'AktuelVitrinBot/1.0 (image check)' },
        signal: AbortSignal.timeout(TIMEOUT),
      });
      if (method === 'HEAD' && (res.status === 405 || res.status === 501 || res.status === 403)) continue;
      return { status: res.status, url, store: o.store, id: o.id };
    } catch (e) {
      if (method === 'GET') return { status: 'error', url, store: o.store, id: o.id, why: String(e.message || e).slice(0, 40) };
    }
  }
  return { status: 0, url, store: o.store, id: o.id };
}

const out = [];
let next = 0;
await Promise.all(Array.from({ length: Math.min(CONC, picked.length) }, async () => {
  while (next < picked.length) {
    const o = picked[next++];
    out.push(await probe(o));
  }
}));

const broken = out.filter((r) => typeof r.status === 'number' && r.status >= 400 && r.status < 500);
const unknown = out.filter((r) => r.status === 'error' || (typeof r.status === 'number' && r.status >= 500) || r.status === 0);
const byStore = {};
for (const b of broken) byStore[b.store] = (byStore[b.store] || 0) + 1;
const summary = Object.entries(byStore).sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s} ${n}`).join(', ');
console.log(`images: ${out.length} checked, ${broken.length} broken (4xx), ${unknown.length} unknown${summary ? ' | ' + summary : ''}`);
for (const b of broken.slice(0, 8)) console.log(`  broken ${b.status} ${b.store} ${b.id} ${b.url}`);
for (const u of unknown.slice(0, 4)) console.log(`  unknown ${u.status} ${u.store} ${u.id} ${u.url}`);
const pct = out.length ? (100 * broken.length / out.length).toFixed(1) : '0';
console.log(`images: ${pct}% of the sample answers 4xx${broken.length ? ' - the card falls back to its named tile' : ''}`);
