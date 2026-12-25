// First-party traffic counting.
//
// No cookie, no client script, no third party. A page view is counted in the Pages
// middleware (functions/_middleware.js), which sends one short line here and does not
// wait for the answer; the write happens in waitUntil, so the visitor's page never
// waits for it. A failed write can never reach the page: see the three guards below.
//
// A unique visitor is a value that cannot be read back as a person:
//   vid = SHA-256(daily salt | IP | user agent | language), first 16 hex characters.
// The salt is random per day, lives in D1, and is deleted after 48 hours, so the same
// person cannot be linked from one day to the next and nothing stored can be reversed.
// The IP and the user agent go into the hash and are never written anywhere. No cookie
// and no browser identifier is involved at all.
//
// A session is one visitor's hits with no gap longer than 30 minutes. Time on site is
// the last hit minus the first inside a session; a single-hit session has no duration
// and is left out of the average rather than counted as zero.

const SESSION_GAP_MS = 30 * 60 * 1000;
const KEEP_DAYS = 180;
// Turkey has been on one offset since 2016, so a day is a fixed shift, not a timezone
// database. 00:30 in Istanbul belongs to the new day, which is the day the reader is in.
const DAY_SHIFT_MS = 3 * 3600 * 1000;
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export function dayOf(ts) {
  return new Date(Number(ts) + DAY_SHIFT_MS).toISOString().slice(0, 10);
}

const SEARCH = /(^|\.)(google|bing|yandex|duckduckgo|brave|ecosia|qwant|startpage|search|yahoo)\.[a-z.]+$/i;
const WHATSAPP = /(^|\.)(whatsapp\.com|wa\.me|whatsapp\.net)$/i;

// Only the category is kept. The referring URL never leaves this function.
export function sourceOf({ referer = '', utm = '', host = '' } = {}) {
  const ref = String(referer || '').toLowerCase().replace(/^www\./, '');
  const u = String(utm || '').toLowerCase();
  if (WHATSAPP.test(ref) || u === 'whatsapp' || u === 'wa') return 'whatsapp';
  if (!ref) return 'direct';
  if (host && ref === String(host).toLowerCase().replace(/^www\./, '')) return 'internal';
  if (SEARCH.test(ref)) return 'search';
  return 'other';
}

// One salt per day, cached in the isolate for the life of that day. Two isolates racing
// to create it both write the same row: INSERT OR IGNORE, then read back what won, so a
// visitor counted by two isolates still hashes to the same value.
let saltCache = { day: '', salt: '' };
async function saltFor(db, day) {
  if (saltCache.day === day && saltCache.salt) return saltCache.salt;
  const row = await db.prepare('SELECT salt FROM salts WHERE day = ?1').bind(day).first();
  let salt = row && row.salt;
  if (!salt) {
    salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    await db.prepare('INSERT OR IGNORE INTO salts (day, salt) VALUES (?1, ?2)').bind(day, salt).run();
    const again = await db.prepare('SELECT salt FROM salts WHERE day = ?1').bind(day).first();
    salt = (again && again.salt) || salt;
    // Yesterday's salt is kept for 48 hours so a session that crosses midnight still
    // counts as one, then dropped: after that the stored hashes cannot be reversed even
    // by someone holding this database.
    try { await db.prepare('DELETE FROM salts WHERE day < ?1').bind(dayOf(Date.now() - 2 * 86400000)).run(); } catch (e) { /* best effort */ }
  }
  saltCache = { day, salt };
  return salt;
}

export async function visitorId(db, day, { ip = '', ua = '', lang = '' } = {}) {
  const salt = await saltFor(db, day);
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(`${salt}|${ip}|${ua}|${lang}`));
  return hex(buf).slice(0, 16);
}

// POST /api/collect. The answer is 204 before anything is written, and nothing in here
// can throw out to the caller: a counter that can fail a page is worse than no counter.
export async function collectTraffic(req, env, ctx) {
  const noContent = () => new Response(null, { status: 204 });
  try {
    if (!env || !env.TRAFFIC) return noContent(); // no binding: silent no-op
    if (req.method !== 'POST') return noContent();
    const body = await req.json().catch(() => null);
    if (!body || !body.p) return noContent();
    const ts = Number(body.t) || Date.now();
    const day = dayOf(ts);
    const hit = {
      day,
      ts,
      path: String(body.p).slice(0, 300),
      kind: /\/offer\//.test(String(body.p)) ? 'offer' : 'page',
      lang: String(body.l || 'ar').slice(0, 5),
      source: sourceOf({ referer: body.r, utm: body.u, host: body.h }),
    };
    const ip = req.headers.get('x-v-ip') || '';
    const ua = req.headers.get('x-v-ua') || '';
    const write = (async () => {
      const id = await visitorId(env.TRAFFIC, day, { ip, ua, lang: hit.lang });
      await env.TRAFFIC.prepare(
        'INSERT INTO hits (day, ts, vid, path, kind, lang, source) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)',
      ).bind(hit.day, hit.ts, id, hit.path, hit.kind, hit.lang, hit.source).run();
    })().catch(() => { /* a D1 error is logged by the panel's own read, never here */ });
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(write);
    else await write;
  } catch (e) { /* a counter never breaks anything */ }
  return noContent();
}

const DAILY = `SELECT day, COUNT(*) AS views, COUNT(DISTINCT vid) AS uniques
  FROM hits WHERE day >= ?1 GROUP BY day ORDER BY day DESC LIMIT 40`;
// A session starts at a visitor's first hit and again after a 30-minute gap.
const SESSIONS = `WITH h AS (
    SELECT day, ts, vid, LAG(ts) OVER (PARTITION BY vid ORDER BY ts) AS prev
    FROM hits WHERE day >= ?1
  ), s AS (
    SELECT day, ts, vid,
      SUM(CASE WHEN prev IS NULL OR ts - prev > ${SESSION_GAP_MS} THEN 1 ELSE 0 END)
        OVER (PARTITION BY vid ORDER BY ts) AS sess
    FROM h
  )
  SELECT day, COUNT(DISTINCT vid || '#' || sess) AS sessions FROM s GROUP BY day`;
// Total time inside sessions that have more than one hit. The last page's reading time
// is not known without a beacon, and this is the honest half of the measurement.
const DWELL = `WITH h AS (
    SELECT ts, vid, LAG(ts) OVER (PARTITION BY vid ORDER BY ts) AS prev
    FROM hits WHERE day >= ?1
  ), s AS (
    SELECT ts, vid,
      SUM(CASE WHEN prev IS NULL OR ts - prev > ${SESSION_GAP_MS} THEN 1 ELSE 0 END)
        OVER (PARTITION BY vid ORDER BY ts) AS sess
    FROM h
  )
  SELECT COUNT(*) AS sessions, COALESCE(SUM(dur), 0) AS ms FROM (
    SELECT vid, sess, MAX(ts) - MIN(ts) AS dur, COUNT(*) AS n
    FROM s GROUP BY vid, sess HAVING n > 1
  )`;
const TOP_PAGES = `SELECT path, COUNT(*) AS c FROM hits WHERE day >= ?1 AND kind = 'page'
  GROUP BY path ORDER BY c DESC LIMIT 20`;
const TOP_OFFERS = `SELECT path, COUNT(*) AS c FROM hits WHERE day >= ?1 AND kind = 'offer'
  GROUP BY path ORDER BY c DESC LIMIT 20`;
const SOURCES = `SELECT source, COUNT(*) AS c FROM hits WHERE day >= ?1 GROUP BY source ORDER BY c DESC`;
const LANGS = `SELECT lang, COUNT(*) AS c FROM hits WHERE day >= ?1 GROUP BY lang ORDER BY c DESC`;
const TODAY = `SELECT COUNT(*) AS views, COUNT(DISTINCT vid) AS uniques FROM hits WHERE day = ?1`;

// Read for the panel. Cached in the isolate for a minute: the panel is refreshed by one
// person, and a cached read costs no KV write and no D1 quota.
let summaryCache = { at: 0, data: null };
export async function trafficSummary(env, { days = 30, fresh = false } = {}) {
  if (!env || !env.TRAFFIC) return { ok: false, note: 'no TRAFFIC binding - counting is off' };
  if (!fresh && summaryCache.data && Date.now() - summaryCache.at < 60000) return summaryCache.data;
  const since = dayOf(Date.now() - days * 86400000);
  const today = dayOf(Date.now());
  try {
    const [daily, sessions, dwell, pages, offers, sources, langs, now] = await env.TRAFFIC.batch([
      env.TRAFFIC.prepare(DAILY).bind(since),
      env.TRAFFIC.prepare(SESSIONS).bind(since),
      env.TRAFFIC.prepare(DWELL).bind(since),
      env.TRAFFIC.prepare(TOP_PAGES).bind(since),
      env.TRAFFIC.prepare(TOP_OFFERS).bind(since),
      env.TRAFFIC.prepare(SOURCES).bind(since),
      env.TRAFFIC.prepare(LANGS).bind(since),
      env.TRAFFIC.prepare(TODAY).bind(today),
    ]);
    const sessByDay = new Map((sessions.results || []).map((r) => [r.day, Number(r.sessions) || 0]));
    const rows = (daily.results || []).map((r) => ({
      day: r.day,
      views: Number(r.views) || 0,
      uniques: Number(r.uniques) || 0,
      sessions: sessByDay.get(r.day) || 0,
    }));
    const views = rows.reduce((n, r) => n + r.views, 0);
    const sessionsTotal = rows.reduce((n, r) => n + r.sessions, 0);
    const d = (dwell.results && dwell.results[0]) || { sessions: 0, ms: 0 };
    const measured = Number(d.sessions) || 0;
    const ms = Number(d.ms) || 0;
    // Average per page uses the classic definition: session time divided by the page
    // views that could have a next page (views minus sessions). Single-page sessions
    // contribute no time to either side.
    const timedViews = Math.max(views - sessionsTotal, 0);
    const data = {
      ok: true,
      at: new Date().toISOString(),
      days,
      today: {
        day: today,
        views: Number(now.results && now.results[0] && now.results[0].views) || 0,
        uniques: Number(now.results && now.results[0] && now.results[0].uniques) || 0,
        sessions: sessByDay.get(today) || 0,
      },
      totals: {
        views,
        uniques: rows.reduce((n, r) => n + r.uniques, 0),
        sessions: sessionsTotal,
        avgSessionMs: measured ? Math.round(ms / measured) : 0,
        avgPageMs: timedViews ? Math.round(ms / timedViews) : 0,
        measuredSessions: measured,
      },
      days: rows,
      pages: (pages.results || []).map((r) => ({ path: r.path, views: Number(r.c) || 0 })),
      offers: (offers.results || []).map((r) => ({ path: r.path, views: Number(r.c) || 0 })),
      sources: (sources.results || []).map((r) => ({ source: r.source, views: Number(r.c) || 0 })),
      langs: (langs.results || []).map((r) => ({ lang: r.lang, views: Number(r.c) || 0 })),
      note: 'counted here, on this server: no cookie, no third-party script. Cloudflare Web Analytics counts separately and its numbers will differ.',
    };
    summaryCache = { at: Date.now(), data };
    return data;
  } catch (e) {
    return { ok: false, note: 'counter read failed: ' + String((e && e.message) || e) };
  }
}

// Old hits go at 180 days. Called from the worker's own cron, never from a page view.
export async function pruneTraffic(env) {
  if (!env || !env.TRAFFIC) return 0;
  try {
    const cutoff = dayOf(Date.now() - KEEP_DAYS * 86400000);
    const r = await env.TRAFFIC.prepare('DELETE FROM hits WHERE day < ?1').bind(cutoff).run();
    return Number(r && r.meta && r.meta.changes) || 0;
  } catch (e) { return 0; }
}
