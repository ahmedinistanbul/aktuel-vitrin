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
  return { status: res.status, ok: res.status === 200 || res.status === 202, sent: urls.length };
}

export function keyFile() {
  return { path: `${INDEXNOW_KEY}.txt`, body: INDEXNOW_KEY };
}
