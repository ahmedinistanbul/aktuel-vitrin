// IndexNow: one POST tells Bing, Yandex, Seznam and Naver which URLs changed, with no
// account, no Webmaster Tools and no verification beyond a key file at the site root.
//
// Why here: Search Console on 26 Dec 2026 showed the site's home page indexed and its
// offer and store pages not crawled at all - "Discovered - currently not indexed" for a
// store page, "URL is unknown to Google" for an offer page. Bing, which takes IndexNow,
// sent 15 visits in the same window Google sent 3. This is the one channel that needs
// nobody's account, so it runs from the pipeline like everything else.
//
// The key is public by design: it is served at https://oferta.com.tr/<key>.txt, and a
// search engine reads it there to prove the submitter controls the host.
export const SITE = 'https://oferta.com.tr';
export const INDEXNOW_KEY = '1f2e37577a54b62a92b4edb3dbbaca21';
export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
// IndexNow refuses a request carrying more than 10,000 URLs.
export const MAX_URLS = 10000;

const same = (a, b) => String(a === null || a === undefined ? '' : a) === String(b === null || b === undefined ? '' : b);
const day = (v) => (v ? String(v).slice(0, 10) : '');

// What actually changed in this run, as URLs. An offer is changed when it is new, when
// its price, title or picture moved, or when the chain was re-read today - the last one
// because a re-read rewrites the page even when nothing visible differs. A chain that was
// re-read also changed its store page.
//
// The cap is the point of the whole thing: a submission that repeats seventy thousand
// unchanged URLs teaches the engine to ignore the ones that did change.
export function changedUrls({ now = [], prev = [], site = SITE, lang = 'tr', today = null, limit = MAX_URLS } = {}) {
  const prevById = new Map((prev || []).map((o) => [o.id, o]));
  const urls = [];
  const seen = new Set();
  const push = (u) => { if (!seen.has(u)) { seen.add(u); urls.push(u); } };
  const stores = new Set();
  for (const o of now || []) {
    if (!o || !o.id) continue;
    const p = prevById.get(o.id);
    const reread = today && day(o.read_at) === today;
    const moved = !p || !same(p.price, o.price) || !same(p.title, o.title) || !same(p.image, o.image);
    if (reread) stores.add(o.store);
    if (reread || moved) push(`${site}/${lang}/offer/${o.id}/`);
  }
  for (const s of stores) if (s) push(`${site}/${lang}/store/${s}/`);
  return { urls: urls.slice(0, limit), total: urls.length, capped: urls.length > limit };
}

// 200 and 202 are both accepted; anything else is the endpoint's answer and gets said out
// loud rather than thrown, because a search engine's bad minute must not fail a publish.
export async function submitIndexNow(urls, { site = SITE, key = INDEXNOW_KEY, fetchImpl = fetch, timeoutMs = 15000, endpoint = INDEXNOW_ENDPOINT } = {}) {
  if (!urls || !urls.length) return { status: 0, ok: true, sent: 0, note: 'nothing changed' };
  const body = {
    host: new URL(site).host,
    key,
    keyLocation: `${site}/${key}.txt`,
    urlList: urls,
  };
  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  // What the endpoint said, not just that it said no. On 26 Dec the pipeline reported
  // "status 403" and the reason had to be guessed at; the answer carries it.
  let answer = '';
  try { answer = String(await res.text()).replace(/\s+/g, ' ').slice(0, 300); } catch (e) { answer = `(no readable body: ${e.message})`; }
  return { status: res.status, ok: res.status === 200 || res.status === 202, sent: urls.length, answer, sample: urls.slice(0, 5) };
}

const sleepDefault = (ms) => new Promise((r) => setTimeout(r, ms));
const chunk = (list, size) => {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

// A submit that does not give up on the first no, and does not hammer the endpoint either.
//
// Measured 26 Dec: a 2,000-URL post came back 403 while a 1,000-URL post in the same test
// came back 200, so the refusal was about the size and not about the key. The sequence is
// therefore: send, and if it is refused wait a minute and send once more (a bad minute at
// the endpoint is not a policy); if it is still refused, send the same URLs in batches of
// a thousand and report every batch's status. Nothing here throws: a search engine's
// answer must not fail a publish that has already deployed.
export async function submitWithRetry(urls, {
  fetchImpl = fetch, sleep = sleepDefault, waitMs = 60000, batchSize = 1000, ...opts
} = {}) {
  if (!urls || !urls.length) return { status: 0, ok: true, sent: 0, attempts: 0, note: 'nothing changed' };
  const first = await submitIndexNow(urls, { fetchImpl, ...opts });
  if (first.ok) return { ...first, attempts: 1 };
  await sleep(waitMs);
  const second = await submitIndexNow(urls, { fetchImpl, ...opts });
  if (second.ok) return { ...second, attempts: 2, retried: true, firstStatus: first.status, firstAnswer: first.answer };
  // Still refused: the size was the problem, so the size is what changes.
  const batches = [];
  for (const part of chunk(urls, batchSize)) {
    const r = await submitIndexNow(part, { fetchImpl, ...opts });
    batches.push({ sent: r.sent, status: r.status, ok: r.ok, answer: r.answer });
  }
  const sent = batches.filter((b) => b.ok).reduce((n, b) => n + b.sent, 0);
  const last = batches[batches.length - 1] || { status: second.status, answer: second.answer };
  return {
    status: last.status,
    ok: batches.every((b) => b.ok),
    sent,
    attempts: 2,
    retried: true,
    firstStatus: first.status,
    firstAnswer: first.answer,
    secondAnswer: second.answer,
    batches: batches.length,
    batchSize,
    batchStatuses: batches.map((b) => b.status),
    answer: last.answer,
    sample: urls.slice(0, 5),
  };
}

export function keyFile() {
  return { path: `${INDEXNOW_KEY}.txt`, body: INDEXNOW_KEY };
}
