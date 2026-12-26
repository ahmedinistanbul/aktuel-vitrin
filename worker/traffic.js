// First-party traffic counting.
//
// No cookie, no client script, no third party. A page view is counted in the Pages
// middleware (functions/_middleware.js), which sends one short line here and does not
// wait for the answer; the write happens in waitUntil, so the visitor's page never
// waits for it. A failed write can never reach the page: see the guards below.
//
// A unique visitor is a value that cannot be read back as a person:
//   vid = SHA-256(daily salt | IP | user agent | language), first 16 hex characters.
// The salt is random per day, kept with the counts, and deleted after 48 hours, so the
// same person cannot be linked from one day to the next and nothing stored can be
// reversed. The IP and the user agent go into the hash and are never written anywhere.
// No cookie and no browser identifier is involved at all.
//
// A session is one visitor's hits with no gap longer than 30 minutes. Time on site is
// the last hit minus the first inside a session; a single-hit session has no duration
// and is left out of the average rather than counted as zero.
//
// The counts live in a Durable Object, not in D1: the deploy token has no D1 scope, and
// a store that needs an account-level API call to exist is a store that can fail a
// deploy. One object, one writer, exact numbers, and no account id anywhere.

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

// The chips, by name and value, with the number of distinct visitors behind each: a
// press count alone cannot tell one person pressing six chips from six people pressing
// one, and "does anyone use this filter" is a question about people.
const EVENTS = `SELECT name, value, COUNT(*) AS presses, COUNT(DISTINCT vid) AS uniques
  FROM events WHERE day >= ? GROUP BY name, value ORDER BY presses DESC`;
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

export async function visitorId(salt, { ip = '', ua = '', lang = '' } = {}) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(`${salt}|${ip}|${ua}|${lang}`));
  return hex(buf).slice(0, 16);
}

// ---- the arithmetic, kept apart from the storage so it can be tested -------------
const DAILY = `SELECT day, COUNT(*) AS views, COUNT(DISTINCT vid) AS uniques
  FROM hits WHERE day >= ? GROUP BY day ORDER BY day DESC LIMIT 40`;
// A session starts at a visitor's first hit and again after a 30-minute gap.
const SESSIONS = `WITH h AS (
    SELECT day, ts, vid, LAG(ts) OVER (PARTITION BY vid ORDER BY ts) AS prev
    FROM hits WHERE day >= ?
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
    FROM hits WHERE day >= ?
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
const TOP_PAGES = `SELECT path, COUNT(*) AS c FROM hits WHERE day >= ? AND kind = 'page'
  GROUP BY path ORDER BY c DESC LIMIT 20`;
const TOP_OFFERS = `SELECT path, COUNT(*) AS c FROM hits WHERE day >= ? AND kind = 'offer'
  GROUP BY path ORDER BY c DESC LIMIT 20`;
const SOURCES = `SELECT source, COUNT(*) AS c FROM hits WHERE day >= ? GROUP BY source ORDER BY c DESC`;
const LANGS = `SELECT lang, COUNT(*) AS c FROM hits WHERE day >= ? GROUP BY lang ORDER BY c DESC`;
const TODAY = `SELECT COUNT(*) AS views, COUNT(DISTINCT vid) AS uniques FROM hits WHERE day = ?`;

export function summarize(q, { days = 30, today = dayOf(Date.now()) } = {}) {
  const sessByDay = new Map((q.sessions || []).map((r) => [r.day, Number(r.sessions) || 0]));
  const rows = (q.daily || []).map((r) => ({
    day: r.day,
    views: Number(r.views) || 0,
    uniques: Number(r.uniques) || 0,
    sessions: sessByDay.get(r.day) || 0,
  }));
  const views = rows.reduce((n, r) => n + r.views, 0);
  const sessionsTotal = rows.reduce((n, r) => n + r.sessions, 0);
  const d = (q.dwell && q.dwell[0]) || { sessions: 0, ms: 0 };
  const measured = Number(d.sessions) || 0;
  const ms = Number(d.ms) || 0;
  // Average per page uses the classic definition: session time over the page views that
  // could have had a next page (views minus sessions). Single-page sessions add nothing
  // to either side.
  const timedViews = Math.max(views - sessionsTotal, 0);
  return {
    ok: true,
    at: new Date().toISOString(),
    days,
    today: {
      day: today,
      views: Number(q.today && q.today[0] && q.today[0].views) || 0,
      uniques: Number(q.today && q.today[0] && q.today[0].uniques) || 0,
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
    pages: (q.pages || []).map((r) => ({ path: r.path, views: Number(r.c) || 0 })),
    offers: (q.offers || []).map((r) => ({ path: r.path, views: Number(r.c) || 0 })),
    sources: (q.sources || []).map((r) => ({ source: r.source, views: Number(r.c) || 0 })),
    langs: (q.langs || []).map((r) => ({ lang: r.lang, views: Number(r.c) || 0 })),
    // Every named event, with its presses and the people behind them.
    events: (q.events || []).map((r) => ({ name: r.name, value: r.value, presses: Number(r.presses) || 0, uniques: Number(r.uniques) || 0 })),
    note: 'counted here, on this server: no cookie, no third-party script. Cloudflare Web Analytics counts separately and its numbers will differ.',
  };
}

// ---- the store: one Durable Object, one writer, exact counts ----------------------
export class Traffic {
  constructor(state) {
    this.state = state;
    this.sql = state.storage.sql;
    this.ready = false;
  }

  ensure() {
    if (this.ready) return;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS hits (
      day TEXT NOT NULL, ts INTEGER NOT NULL, vid TEXT NOT NULL,
      path TEXT NOT NULL, kind TEXT NOT NULL, lang TEXT NOT NULL, source TEXT NOT NULL)`);
    // One row per named event a visitor causes: the discount chips, and whatever is added
    // next. Same shape as a hit, and the same hashed visitor id, so "how many people used
    // it" is answerable without storing anything that names a person.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS events (
      day TEXT NOT NULL, ts INTEGER NOT NULL, vid TEXT NOT NULL,
      name TEXT NOT NULL, value TEXT NOT NULL, lang TEXT NOT NULL)`);
    this.sql.exec('CREATE TABLE IF NOT EXISTS salts (day TEXT PRIMARY KEY, salt TEXT NOT NULL)');
    this.ready = true;
  }

  saltFor(day) {
    const row = this.sql.exec('SELECT salt FROM salts WHERE day = ?', day).toArray()[0];
    if (row && row.salt) return row.salt;
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    this.sql.exec('INSERT OR IGNORE INTO salts (day, salt) VALUES (?, ?)', day, salt);
    const again = this.sql.exec('SELECT salt FROM salts WHERE day = ?', day).toArray()[0];
    // Yesterday's salt is kept for 48 hours so a session that crosses midnight still
    // counts as one, then dropped: after that the stored hashes cannot be reversed even
    // by someone holding this database.
    try { this.sql.exec('DELETE FROM salts WHERE day < ?', dayOf(Date.now() - 2 * 86400000)); } catch (e) { /* best effort */ }
    return (again && again.salt) || salt;
  }

  async fetch(request) {
    const url = new URL(request.url);
    this.ensure();
    if (url.pathname === '/hit') {
      const body = await request.json().catch(() => null);
      if (!body || !body.path) return new Response('no', { status: 204 });
      const day = body.day || dayOf(body.ts || Date.now());
      const vid = await visitorId(this.saltFor(day), { ip: body.ip, ua: body.ua, lang: body.lang });
      this.sql.exec(
        'INSERT INTO hits (day, ts, vid, path, kind, lang, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
        day, Number(body.ts) || Date.now(), vid, String(body.path).slice(0, 300), body.kind, body.lang, body.source,
      );
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/event') {
      const body = await request.json().catch(() => null);
      if (!body || !body.name) return new Response('no', { status: 204 });
      const day = body.day || dayOf(body.ts || Date.now());
      const vid = await visitorId(this.saltFor(day), { ip: body.ip, ua: body.ua, lang: body.lang });
      this.sql.exec(
        'INSERT INTO events (day, ts, vid, name, value, lang) VALUES (?, ?, ?, ?, ?, ?)',
        day, Number(body.ts) || Date.now(), vid, String(body.name).slice(0, 40), String(body.value || '').slice(0, 20), String(body.lang || 'ar').slice(0, 5),
      );
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/summary') {
      const days = Number(url.searchParams.get('days')) || 30;
      const since = dayOf(Date.now() - days * 86400000);
      const today = dayOf(Date.now());
      const rows = (sql, ...a) => this.sql.exec(sql, ...a).toArray();
      return Response.json(summarize({
        daily: rows(DAILY, since),
        sessions: rows(SESSIONS, since),
        dwell: rows(DWELL, since),
        pages: rows(TOP_PAGES, since),
        offers: rows(TOP_OFFERS, since),
        sources: rows(SOURCES, since),
        langs: rows(LANGS, since),
        today: rows(TODAY, today),
        events: rows(EVENTS, since),
      }, { days, today }));
    }
    if (url.pathname === '/prune') {
      const cutoff = dayOf(Date.now() - KEEP_DAYS * 86400000);
      this.sql.exec('DELETE FROM hits WHERE day < ?', cutoff);
      this.sql.exec('DELETE FROM events WHERE day < ?', cutoff);
      return Response.json({ ok: true });
    }
    return new Response('no', { status: 404 });
  }
}

const stubOf = (env) => env.TRAFFIC.get(env.TRAFFIC.idFromName('oferta'));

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
    const hit = {
      ts,
      day: dayOf(ts),
      path: String(body.p).slice(0, 300),
      kind: /\/offer\//.test(String(body.p)) ? 'offer' : 'page',
      lang: String(body.l || 'ar').slice(0, 5),
      source: sourceOf({ referer: body.r, utm: body.u, host: body.h }),
      ip: req.headers.get('x-v-ip') || '',
      ua: req.headers.get('x-v-ua') || '',
    };
    const write = stubOf(env).fetch('https://traffic/hit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(hit),
    }).catch(() => { /* a counter never breaks anything */ });
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(write);
    else await write;
  } catch (e) { /* a counter never breaks anything */ }
  return noContent();
}

// The discount chips: one event, six values. '' is the chip that clears the filter, and it
// is worth counting too - a visitor who presses "with a discount" and then clears it has
// told us the filter did not help them.
//
// The allowlist is the whole schema. An unknown name or value is not stored, so a stray
// request cannot invent a metric, and the row keeps only the chip, the language and the
// daily-salted visitor hash - never an address, a page, or a session.
export const FILTER_VALUES = ['', 'any', 'card', '20', '30', '50'];
// The named events this site counts, and the whole schema of each. A name that is not here
// is not stored, so a stray request cannot invent a metric. `filter` carries a value from
// its own allowlist; the other three are a press and nothing else.
export const EVENT_NAMES = ['filter', 'basket', 'chat', 'product'];
export function eventRow(body, { ts = Date.now(), ip = '', ua = '' } = {}) {
  if (!body) return null;
  const name = String(body.e || '');
  if (!EVENT_NAMES.includes(name)) return null;
  let value = '';
  if (name === 'filter') {
    value = String(body.v == null ? '' : body.v);
    if (!FILTER_VALUES.includes(value)) return null;
  }
  return { ts, day: dayOf(ts), name, value, lang: String(body.l || 'ar').slice(0, 5), ip, ua };
}

// The owner's own browser is marked by signing in to the panel, and a marked browser is not
// counted: an owner refreshing his own site all evening is not traffic. It is a cookie
// because the counter is first-party and the cookie carries nothing but the mark.
export const INTERNAL_COOKIE = 'ov_i';
export const isInternal = (cookie) => new RegExp('(^|;\\s*)' + INTERNAL_COOKIE + '=1(;|$)').test(String(cookie || ''));

// POST /api/event. Same contract as the page counter: 204 first, write in the background,
// and nothing in here can reach the visitor.
export async function collectEvent(req, env, ctx) {
  const noContent = () => new Response(null, { status: 204 });
  try {
    if (!env || !env.TRAFFIC) return noContent();
    if (req.method !== 'POST') return noContent();
    if (isInternal(req.headers.get('cookie'))) return noContent();
    const body = await req.json().catch(() => null);
    const row = eventRow(body, {
      ip: req.headers.get('cf-connecting-ip') || req.headers.get('x-v-ip') || '',
      ua: (req.headers.get('x-v-ua') || req.headers.get('user-agent') || '').slice(0, 300),
    });
    if (!row) return noContent();
    const write = stubOf(env).fetch('https://traffic/event', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(row),
    }).catch(() => { /* a counter never breaks anything */ });
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(write);
    else await write;
  } catch (e) { /* a counter never breaks anything */ }
  return noContent();
}

// Read for the panel. Cached in the isolate for a minute: the panel is refreshed by one
// person, and a cached read costs no request and no quota.
let summaryCache = { at: 0, data: null };
export async function trafficSummary(env, { days = 30, fresh = false } = {}) {
  if (!env || !env.TRAFFIC) return { ok: false, note: 'no TRAFFIC binding - counting is off' };
  if (!fresh && summaryCache.data && Date.now() - summaryCache.at < 60000) return summaryCache.data;
  try {
    const res = await stubOf(env).fetch(`https://traffic/summary?days=${days}`);
    if (!res.ok) return { ok: false, note: 'the counter answered ' + res.status };
    const data = await res.json();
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
    await stubOf(env).fetch('https://traffic/prune', { method: 'POST' });
    return 1;
  } catch (e) { return 0; }
}
