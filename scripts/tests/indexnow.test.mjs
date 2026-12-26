// IndexNow is a publish step, so both halves are proved here: which URLs it picks (the
// changed ones, never the whole catalogue) and what it does with the endpoint's answer.
import assert from 'node:assert/strict';
import { changedUrls, submitIndexNow, submitWithRetry, keyFile, INDEXNOW_KEY, MAX_URLS, SITE } from '../indexnow.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const o = (id, extra = {}) => ({ id, store: 'bim', price: 10, title: 'T', image: 'i.jpg', read_at: '2026-12-25T05:00:00Z', ...extra });
const TODAY = '2026-12-26';

// 1. A new offer is submitted.
check('a new offer page is submitted',
  changedUrls({ now: [o('bim-1', { read_at: '2026-12-26T05:00:00Z' })], prev: [], today: TODAY }).urls,
  [`${SITE}/tr/offer/bim-1/`, `${SITE}/tr/store/bim/`]);

// 2. An unchanged offer from a chain not re-read is not submitted.
check('an unchanged offer is not submitted',
  changedUrls({ now: [o('bim-1')], prev: [o('bim-1')], today: TODAY }).urls, []);

// 3. A price move is submitted even when the chain was not re-read today.
check('a price change is submitted',
  changedUrls({ now: [o('bim-1', { price: 12 })], prev: [o('bim-1')], today: TODAY }).urls,
  [`${SITE}/tr/offer/bim-1/`]);

// 4. A re-read chain submits its offers and its store page, once each.
check('a re-read chain submits its pages once',
  changedUrls({
    now: [o('bim-1', { read_at: '2026-12-26T05:00:00Z' }), o('bim-2', { read_at: '2026-12-26T05:00:00Z' })],
    prev: [o('bim-1'), o('bim-2')],
    today: TODAY,
  }).urls,
  [`${SITE}/tr/offer/bim-1/`, `${SITE}/tr/offer/bim-2/`, `${SITE}/tr/store/bim/`]);

// 5. The cap holds and says it did.
const many = Array.from({ length: 25 }, (_, i) => o('bim-' + i, { read_at: '2026-12-26T05:00:00Z' }));
const capped = changedUrls({ now: many, prev: [], today: TODAY, limit: 10 });
check('the cap is applied', [capped.urls.length, capped.total, capped.capped], [10, 26, true]);
check('the cap is never above the protocol limit', MAX_URLS, 10000);

// 6. The key file is the key, at the root.
check('the key file carries the key', keyFile(), { path: `${INDEXNOW_KEY}.txt`, body: INDEXNOW_KEY });
check('the key is 32 hex characters', /^[0-9a-f]{32}$/.test(INDEXNOW_KEY), true);

// 7. The endpoint's answers: 200 and 202 accepted, anything else reported not ok.
const fake = (status) => async () => ({ status });
const okCase = await submitIndexNow([`${SITE}/tr/offer/bim-1/`], { fetchImpl: fake(200) });
check('200 is accepted', [okCase.status, okCase.ok, okCase.sent], [200, true, 1]);
check('202 is accepted', (await submitIndexNow(['u'], { fetchImpl: fake(202) })).ok, true);
check('403 is reported, not thrown', (await submitIndexNow(['u'], { fetchImpl: fake(403) })).ok, false);
check('nothing changed means no request', (await submitIndexNow([], { fetchImpl: async () => { throw new Error('must not be called'); } })).status, 0);

// 8. The request body is what IndexNow expects.
let seen = null;
await submitIndexNow([`${SITE}/tr/offer/bim-1/`], { fetchImpl: async (url, init) => { seen = { url, body: JSON.parse(init.body) }; return { status: 200 }; } });
check('the body names host, key, keyLocation and the URLs',
  [seen.body.host, seen.body.key, seen.body.keyLocation, seen.body.urlList.length],
  ['oferta.com.tr', INDEXNOW_KEY, `${SITE}/${INDEXNOW_KEY}.txt`, 1]);

// 9. What the endpoint answered, not only that it said no. On 26 Dec the run reported
//    "status 403" and the reason had to be guessed; the answer carries it, and the first
//    five URLs say which request it was about.
const answerFake = (status, text) => async () => ({ status, text: async () => text });
const refused = await submitIndexNow([`${SITE}/tr/offer/bim-1/`, `${SITE}/tr/offer/bim-2/`], {
  fetchImpl: answerFake(403, '{"error":"Too many URLs"}\n'),
});
check('the answer is kept', refused.answer, '{"error":"Too many URLs"} ');
check('and the first five URLs are kept', refused.sample.length, 2);

// 10. One retry after a minute, then batches of a thousand. Measured 26 Dec: 2,000 URLs
//     came back 403 while 1,000 came back 200 in the same test.
let waits = [];
const okAfterWait = await submitWithRetry(['u1', 'u2'], {
  fetchImpl: (() => { let n = 0; return async () => (++n === 1 ? { status: 403, text: async () => 'no' } : { status: 200, text: async () => 'ok' }); })(),
  sleep: async (ms) => { waits.push(ms); },
});
check('a refusal is retried once', [okAfterWait.attempts, okAfterWait.retried, okAfterWait.ok], [2, true, true]);
check('and the wait is a minute', waits, [60000]);

let sentSizes = [];
const big = Array.from({ length: 2500 }, (_, i) => `${SITE}/tr/offer/bim-${i}/`);
const batched = await submitWithRetry(big, {
  fetchImpl: async (url, init) => {
    const n = JSON.parse(init.body).urlList.length;
    sentSizes.push(n);
    return n > 1000 ? { status: 403, text: async () => 'too many' } : { status: 200, text: async () => 'ok' };
  },
  sleep: async () => {},
});
check('a refusal that survives the retry is split into thousands',
  [sentSizes[0], sentSizes[1], sentSizes.slice(2)], [2500, 2500, [1000, 1000, 500]]);
check('and the batches that were accepted are the ones counted',
  [batched.ok, batched.sent, batched.batches, batched.batchStatuses.join(',')], [true, 2500, 3, '200,200,200']);

const allRefused = await submitWithRetry(['u'], { fetchImpl: async () => ({ status: 403, text: async () => 'no' }), sleep: async () => {} });
check('a refusal on every batch is reported, not thrown', [allRefused.ok, allRefused.status], [false, 403]);
check('nothing changed is still no request', (await submitWithRetry([])).attempts, 0);

console.log(`indexnow: ${pass} checks passed`);
