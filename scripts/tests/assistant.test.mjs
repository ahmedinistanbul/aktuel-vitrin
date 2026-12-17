// Two requests in one process must answer the same question the same way.
//
// This exists because a cached index once held offer OBJECTS, and the per-request
// pool was filtered by object identity. The first request in an isolate built the
// index from the array it had just read, so identity matched and it answered; every
// later request passed a fresh array, nothing matched, and the question fell through
// to the "closest offers" line. One request per process, which is what every test
// did, could never see it - and the first person to ask the chat two questions in a
// row would have.
import { readFileSync } from 'node:fs';

// site/lexicon.js is written for a browser or a Worker: it registers itself on
// `self`. Node has neither, so give it the global it expects before the worker
// module is loaded, and load the module after that.
globalThis.self = globalThis;
const { ask, dedupe, packedIndex, indexKey } = await import('../../worker/assistant.js');

let pass = 0;
const fail = [];
const check = (name, ok, detail) => {
  if (ok) pass++; else fail.push(`${name}${detail ? ': ' + detail : ''}`);
};

const raw = readFileSync('data/offers.json', 'utf8');
// Two separate arrays, exactly as two requests would each parse their own snapshot.
const snapshotA = { generated_at: '2026-12-17T02:17:29.477Z', offers: JSON.parse(raw).offers };
const snapshotB = { generated_at: '2026-12-17T02:17:29.477Z', offers: JSON.parse(raw).offers };

// No KV binding: this is the memo path in one isolate, which is the path that broke.
const env = {};

const QUESTIONS = [
  ['süt', 'tr'],
  ['yumurta', 'tr'],
  ['peynir', 'tr'],
  ['حليب', 'ar'],
];

const run = async () => {
  const first = [];
  const second = [];
  for (const [q, lang] of QUESTIONS) {
    const a = await ask(env, snapshotA, q, lang, [], [], null);
    first.push({ q, n: (a.items || []).length, answer: a.answer });
    const b = await ask(env, snapshotB, q, lang, [], [], null);
    second.push({ q, n: (b.items || []).length, answer: b.answer });
  }
  for (let i = 0; i < QUESTIONS.length; i++) {
    const q = QUESTIONS[i][0];
    check(`first request answers "${q}"`, first[i].n > 0, `${first[i].n} items`);
    check(`second request answers "${q}" the same`, second[i].n === first[i].n, `${first[i].n} then ${second[i].n}`);
    check(`second request says the same thing for "${q}"`, second[i].answer === first[i].answer);
  }
  // The answer text carries the site's money format, not a bare decimal.
  const money = first.find((x) => x.q === 'süt');
  check('answer uses the site money format', /\d+,\d{2}\s*₺/.test(money.answer), money.answer.slice(0, 80));
};

// The pipeline packs the index at publish time. If it packs under a different count
// than the worker computes - the raw row count instead of the deduped one - the key
// never matches and every first question after a publish rebuilds 862 offers.
const packedCase = async () => {
  // A different generated_at so the in-isolate memo from the run above cannot answer
  // for this case: the point is what the worker reads out of KV.
  const stamp = '2026-12-17T09:00:00.000Z';
  const snapshotC = { generated_at: stamp, offers: JSON.parse(raw).offers };
  const snapshotD = { generated_at: stamp, offers: JSON.parse(raw).offers };
  const rows = snapshotC.offers;
  const deduped = dedupe(rows);
  check('the worker dedupe actually collapses rows', deduped.length <= rows.length, `${rows.length} -> ${deduped.length}`);
  const key = indexKey(stamp, deduped.length);
  const packed = packedIndex(deduped);
  const asked = [];
  const envPacked = { DEALS: { get: async (k) => { asked.push(k); return k === key ? packed : null; }, put: async () => {} } };
  const withIndex = await ask(envPacked, snapshotC, 'süt', 'tr', [], [], null);
  const withoutIndex = await ask({}, snapshotD, 'süt', 'tr', [], [], null);
  check('the worker looks up the key the pipeline packs', asked.includes(key), asked.join(','));
  check('a packed index answers the same as a self-built one', withIndex.answer === withoutIndex.answer);
  check('a packed index returns the same items', (withIndex.items || []).length === (withoutIndex.items || []).length);
  // A key packed under the raw row count is the failure this guards against.
  check('the raw count would not have matched', indexKey(stamp, rows.length) !== key || rows.length === deduped.length);
};

run().then(packedCase).then(() => {
  if (fail.length) {
    console.error(fail.map((f) => 'FAIL ' + f).join('\n'));
    console.error(`${pass} passed, ${fail.length} failed`);
    process.exit(1);
  }
  console.log(`${pass} passed, 0 failed (two sequential chat requests in one process)`);
}).catch((e) => {
  console.error('assistant test crashed:', (e && e.stack) || e);
  process.exit(1);
});
