// Visit statistics at /istatistik.
//
// The numbers are Cloudflare's own Web Analytics (RUM) for this site: one dataset,
// rumPageloadEventsAdaptiveGroups, filtered to the site's tag and to bot = 0, so a
// crawler is not counted as a reader. The account token is a Worker secret
// (CF_RUM_TOKEN): it is not in this file, not in the repo and never in a page.
//
// The page is private. The password is stored only as a PBKDF2 hash in KV
// (stats:hash), the session is an HMAC over its expiry keyed by a separate KV secret,
// and every number sits behind both. A read that fails says so in words: a page that
// showed 0 when the API was down would be a page that lies about the traffic.
//
// The whole page is rendered here, server side, as one document. No script fetches the
// numbers afterwards: it has to work on a phone on a bad line, and it has to be
// readable in a screenshot.

const ACCOUNT = 'cc5e8465df08ee93871f14c68ee78086';
const SITE_TAG = '9be9accf72fe41958627e4141dcda481';
const GQL = 'https://api.cloudflare.com/client/v4/graphql';
const IST_MS = 3 * 3600 * 1000; // Istanbul has been UTC+3 all year since 2016
const DAY_MS = 24 * 3600 * 1000;
const SESSION_MS = 30 * DAY_MS;
const COOKIE = 'ov_stats';
const PBKDF2_ITER = 100000;
const FAIL_WINDOW_S = 600;
const FAIL_MAX = 8;

const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const ub64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// ---- time, in the reader's own day ------------------------------------------------
// The day a person is in starts at midnight in Istanbul, which is 21:00 UTC the day
// before. Every window on the page is cut on that boundary, so "today" means today
// where Ahmed lives, not a UTC day that ended three hours late.
export function dayStartUtc(nowMs) {
  return Math.floor((nowMs + IST_MS) / DAY_MS) * DAY_MS - IST_MS;
}
export const dayLabel = (ms) => new Date(ms + IST_MS).toISOString().slice(0, 10);
export function istanbulHour(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return new Date(t + IST_MS).getUTCHours();
}
const isoZ = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

// ---- the query -------------------------------------------------------------------
// One round trip, eight aliases. Grouped queries and plain totals are separate because
// a total with no dimensions is one row, and a grouped one is up to 24 or 15.
export function statsQuery(nowMs) {
  const todayStart = dayStartUtc(nowMs);
  const yStart = todayStart - DAY_MS;
  const d7 = todayStart - 6 * DAY_MS;
  const d30 = todayStart - 29 * DAY_MS;
  const g = (alias, gte, { lte, dims, order, limit = 100 } = {}) => {
    const f = [`siteTag: "${SITE_TAG}"`, 'bot: 0', `datetime_geq: "${isoZ(gte)}"`];
    if (lte) f.push(`datetime_leq: "${isoZ(lte)}"`);
    const d = dims ? ` dimensions { ${dims} }` : '';
    const o = order ? `, orderBy: [${order}]` : '';
    return `${alias}: rumPageloadEventsAdaptiveGroups(limit: ${limit}, filter: {${f.join(', ')}}${o}) { count sum { visits }${d} }`;
  };
  const body = [
    g('today', todayStart),
    g('todayHourly', todayStart, { dims: 'datetimeHour', order: 'datetimeHour_ASC' }),
    g('yesterday', yStart, { lte: todayStart }),
    g('last24', nowMs - DAY_MS),
    g('last7', d7),
    g('last30', d30),
    g('topPages', d7, { dims: 'requestPath', order: 'count_DESC', limit: 15 }),
    g('topRefs', d7, { dims: 'refererHost', order: 'count_DESC', limit: 6 }),
    // The first day with data, so the page can say when counting began. It carries its
    // own start: with no datetime_geq the API defaults to a range wider than the 13 weeks
    // it allows and refuses the whole query, which is how the first version of this page
    // came back with an error instead of numbers (measured 27 Dec 2026).
    g('firstDay', nowMs - 90 * DAY_MS, { dims: 'date', order: 'date_ASC', limit: 1 }),
  ].join(' ');
  return `query { viewer { accounts(filter: {accountTag: "${ACCOUNT}"}) { ${body} } } }`;
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const total = (rows) => {
  const r = (rows && rows[0]) || {};
  return { views: num(r.count), visits: num(r.sum && r.sum.visits) };
};

// Turns the API's answer into the shape the page prints. Kept pure so a test can call
// it with a recorded answer and no network.
export function shapeStats(answer, nowMs) {
  const acc = answer && answer.data && answer.data.viewer && answer.data.viewer.accounts && answer.data.viewer.accounts[0];
  if (!acc) return { ok: false, error: 'no account in the answer' };
  const todayStart = dayStartUtc(nowMs);
  const byHour = new Array(24).fill(null).map(() => ({ views: 0, visits: 0 }));
  for (const row of acc.todayHourly || []) {
    const h = istanbulHour(row.dimensions && row.dimensions.datetimeHour);
    if (h === null || h < 0 || h > 23) continue;
    byHour[h].views += num(row.count);
    byHour[h].visits += num(row.sum && row.sum.visits);
  }
  const first = acc.firstDay && acc.firstDay[0] && acc.firstDay[0].dimensions && acc.firstDay[0].dimensions.date;
  return {
    ok: true,
    at: nowMs,
    today: { day: dayLabel(todayStart), ...total(acc.today) },
    yesterday: { day: dayLabel(todayStart - DAY_MS), ...total(acc.yesterday) },
    last24: total(acc.last24),
    last7: { from: dayLabel(todayStart - 6 * DAY_MS), ...total(acc.last7) },
    last30: { from: dayLabel(todayStart - 29 * DAY_MS), ...total(acc.last30) },
    hourly: byHour,
    pages: (acc.topPages || []).map((r) => ({
      path: String((r.dimensions && r.dimensions.requestPath) || ''),
      views: num(r.count),
      visits: num(r.sum && r.sum.visits),
    })),
    refs: (acc.topRefs || []).map((r) => ({
      host: String((r.dimensions && r.dimensions.refererHost) || '(direct)'),
      views: num(r.count),
    })),
    countingSince: first || null,
  };
}

export async function fetchStats(env, nowMs = Date.now()) {
  const token = (env && env.CF_RUM_TOKEN) || '';
  if (!token) return { ok: false, error: 'the analytics token is not set on the worker (CF_RUM_TOKEN)' };
  let res;
  try {
    res = await fetch(GQL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ query: statsQuery(nowMs) }),
    });
  } catch (e) {
    return { ok: false, error: 'the analytics API did not answer: ' + String((e && e.message) || e).slice(0, 160) };
  }
  if (!res.ok) return { ok: false, error: `the analytics API answered HTTP ${res.status}` };
  let body;
  try {
    body = await res.json();
  } catch (e) {
    return { ok: false, error: 'the analytics API answered with something that is not JSON' };
  }
  const err = body && body.errors && body.errors[0] && body.errors[0].message;
  if (err) return { ok: false, error: 'the analytics API refused the query: ' + String(err).slice(0, 200) };
  const out = shapeStats(body, nowMs);
  if (out.ok && !out.today.views && !out.last7.views) {
    // A real zero is possible on a brand new site, but an empty answer with no error is
    // more often a filter that stopped matching. Say which one it looks like.
    out.empty = true;
  }
  return out;
}

// ---- auth --------------------------------------------------------------------------
async function pbkdf2(password, salt, iterations = PBKDF2_ITER) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt);
  return `pbkdf2$${PBKDF2_ITER}$${b64(salt)}$${b64(hash)}`;
}

export async function verifyPassword(password, stored) {
  try {
    const [scheme, iter, saltB64, hashB64] = String(stored).split('$');
    if (scheme !== 'pbkdf2') return false;
    const want = ub64(hashB64);
    const got = await pbkdf2(password, ub64(saltB64), parseInt(iter, 10));
    if (got.length !== want.length) return false;
    let diff = 0;
    for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
    return diff === 0;
  } catch (e) {
    return false;
  }
}

async function sessionKey(env) {
  let k = await env.DEALS.get('stats:sess_key');
  if (!k) {
    k = b64(crypto.getRandomValues(new Uint8Array(32)));
    await env.DEALS.put('stats:sess_key', k);
  }
  return k;
}

async function mac(env, exp) {
  const key = await crypto.subtle.importKey('raw', enc.encode(await sessionKey(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode('stats|' + exp));
  return b64(sig).replace(/[^a-zA-Z0-9]/g, '').slice(0, 40);
}

const cookieOf = (req, name) => {
  const raw = req.headers.get('cookie') || '';
  const m = raw.match(new RegExp('(?:^|; )' + name + '=([^;]+)'));
  return m ? decodeURIComponent(m[1]) : null;
};

export async function signedIn(req, env) {
  const raw = cookieOf(req, COOKIE);
  if (!raw) return false;
  const [exp, sig] = raw.split('.');
  if (!exp || !sig) return false;
  if (!(Number(exp) > Date.now())) return false;
  return (await mac(env, exp)) === sig;
}

// A state-changing POST must say where it came from, and it must be this host. The
// Origin header is the first answer; a browser that omits it still says so in
// Sec-Fetch-Site, and a same-origin navigation form post sends that. Measured 27 Dec
// 2026: the login form in a real browser arrived with no Origin at all and the page
// refused it, which is a sign-in that can never work. Nothing here is trusted alone:
// with no Origin, no Sec-Fetch-Site and no Referer, the request is refused.
function sameOrigin(req, url) {
  const ok = (v) => {
    try {
      return new URL(v).host === url.host;
    } catch (e) {
      return false;
    }
  };
  const origin = req.headers.get('origin');
  if (origin && origin !== 'null') return ok(origin);
  const site = req.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin' || site === 'none';
  const ref = req.headers.get('referer');
  if (ref) return ok(ref);
  return false;
}

const cookie = (value, maxAge) =>
  `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;

// ---- page --------------------------------------------------------------------------
export const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
export function dayName(day) {
  const [y, m, d] = String(day).split('-').map(Number);
  return `${d} ${MONTHS[m - 1] || ''}`;
}
export function clock(ms) {
  const d = new Date(ms + IST_MS);
  const h = d.getUTCHours();
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  const suffix = h < 12 ? 'ص' : 'م';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${min} ${suffix}`;
}

const CSS = `
*{box-sizing:border-box}
body{margin:0;background:#f4f6f3;color:#0f231b;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Tahoma,Arial,sans-serif;padding:16px 14px 40px}
a{color:#103d2c}
header{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:14px}
h1{font-size:19px;margin:0;letter-spacing:-.2px}
.muted{color:#5d6f66;font-size:13px}
.pill{display:inline-block;background:#e4eadf;border-radius:99px;padding:3px 10px;font-size:12px;color:#2c4a3b}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:18px}
.card{background:#fff;border:1px solid #e2e8de;border-radius:14px;padding:12px 13px}
.card h2{margin:0 0 6px;font-size:13px;font-weight:600;color:#41574b}
.big{font-size:30px;font-weight:700;line-height:1.1;letter-spacing:-1px}
.unit{font-size:12px;color:#5d6f66;margin-inline-start:4px}
.sub{margin-top:4px;font-size:13px;color:#2c4a3b}
.wide{grid-column:1/-1}
.bars{display:flex;align-items:flex-end;gap:2px;height:120px;margin:6px 0 2px}
.bars div{flex:1;background:#d5f65b;border-radius:3px 3px 0 0;min-height:2px;position:relative}
.bars div span{position:absolute;inset-inline-start:0;top:-16px;font-size:9px;color:#5d6f66;white-space:nowrap}
.hours{display:flex;justify-content:space-between;font-size:10px;color:#7b8a81;margin-top:2px}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{text-align:start;padding:6px 4px;border-bottom:1px solid #eef1ec}
th{font-size:11px;color:#5d6f66;font-weight:600}
td.p{max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;direction:ltr;text-align:left;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
td.n{font-variant-numeric:tabular-nums;white-space:nowrap}
.notice{background:#fff3f0;border:1px solid #f3c6bb;color:#7d2a17;border-radius:12px;padding:12px;margin-bottom:14px;font-size:14px}
.ok{background:#eef6e6;border:1px solid #cfe3bd;color:#2c4a3b}
form.login{max-width:340px;margin:12vh auto 0;background:#fff;border:1px solid #e2e8de;border-radius:16px;padding:20px}
form.login b{display:block;margin-bottom:6px}
input[type=password]{width:100%;padding:12px;border:1px solid #cfd8cb;border-radius:10px;font-size:16px;margin:10px 0}
button{width:100%;padding:12px;border:0;border-radius:10px;background:#103d2c;color:#fff;font-size:16px;font-weight:600}
footer{margin-top:18px;font-size:12px;color:#6b7b72;line-height:1.7}
@media(min-width:640px){.grid{grid-template-columns:repeat(3,1fr)}body{max-width:760px;margin:0 auto}}
`;

const page = (title, body, head = '') => `<!doctype html><html lang="ar" dir="rtl"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title>
${head}<style>${CSS}</style></head><body>${body}</body></html>`;

const html = (body, status = 200, headers = {}) =>
  new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow',
      'referrer-policy': 'no-referrer',
      ...headers,
    },
  });

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

export function renderLogin(note = '') {
  return page(
    'إحصائيات أوفيرتا',
    `<form class="login" method="post" action="/istatistik/login">
      <b>إحصائيات زيارات أوفيرتا</b>
      <div class="muted">الصفحة دي خاصة بصاحب الموقع. اكتب كلمة السر للدخول.</div>
      ${note ? `<div class="notice" style="margin:10px 0 0">${esc(note)}</div>` : ''}
      <input type="password" name="password" id="password" autocomplete="current-password" required autofocus>
      <button type="submit">دخول</button>
    </form>`
  );
}

function kpi(label, d, extra = '') {
  return `<div class="card"><h2>${esc(label)}</h2>
    <div><span class="big">${d.views.toLocaleString('en-US')}</span><span class="unit">مشاهدة</span></div>
    <div class="sub">${d.visits.toLocaleString('en-US')} زيارة</div>${extra}</div>`;
}

export function renderStats(s, nowMs = Date.now()) {
  if (!s.ok) {
    return page(
      'إحصائيات أوفيرتا',
      `<header><h1>إحصائيات أوفيرتا</h1><a href="/istatistik/logout">خروج</a></header>
       <div class="notice"><b>الأرقام مش متاحة دلوقتي.</b><br>${esc(s.error || 'القراءة فشلت.')}
       <br><span class="muted">آخر محاولة ${clock(nowMs)}. مفيش أرقام بديلة معروضة عشان ما تتقراش صفر على إنه حقيقة.</span></div>`
    );
  }
  const peak = s.hourly.reduce((a, b, i) => (b.views > a.views ? { i, ...b } : a), { i: -1, views: 0, visits: 0 });
  const max = Math.max(1, ...s.hourly.map((h) => h.views));
  const bars = s.hourly
    .map((h, i) => `<div style="height:${Math.round((h.views / max) * 100)}%" title="${i}:00 - ${h.views}"></div>`)
    .join('');
  const pages = s.pages
    .map((p) => `<tr><td class="p">${esc(p.path || '(غير معروف)')}</td><td class="n">${p.views}</td><td class="n">${p.visits}</td></tr>`)
    .join('');
  const refs = s.refs
    .map((r) => `<tr><td class="p">${esc(r.host)}</td><td class="n">${r.views}</td></tr>`)
    .join('');
  const since = s.countingSince ? `العدّاد شغال من ${dayName(s.countingSince)}. ` : '';
  return page(
    'إحصائيات أوفيرتا',
    `<header>
      <div><h1>إحصائيات أوفيرتا</h1><div class="muted">قراءة ${clock(nowMs)} · بتوقيت إستنبول</div></div>
      <div><a class="pill" href="/istatistik">تحديث</a> <a class="pill" href="/istatistik/logout">خروج</a></div>
    </header>
    ${s.empty ? '<div class="notice">الـAPI رجّع صفر لكل الفترات. ممكن تكون فعلاً مفيش زيارات، وممكن الفلتر بطّل يطابق. الأرقام تحت مش مؤكدة.</div>' : ''}
    <div class="grid">
      ${kpi('النهاردة ' + dayName(s.today.day), s.today)}
      ${kpi('أمس ' + dayName(s.yesterday.day), s.yesterday)}
      ${kpi('آخر ٢٤ ساعة', s.last24)}
      ${kpi('آخر ٧ أيام', s.last7, `<div class="muted">من ${dayName(s.last7.from)}</div>`)}
      ${kpi('آخر ٣٠ يوم', s.last30, `<div class="muted">من ${dayName(s.last30.from)}</div>`)}
      <div class="card"><h2>أقوى ساعة النهاردة</h2>
        <div><span class="big">${peak.i >= 0 ? String(peak.i).padStart(2, '0') + ':00' : '-'}</span></div>
        <div class="sub">${peak.views} مشاهدة · ${peak.visits} زيارة</div></div>
    </div>
    <div class="card" style="margin-bottom:14px">
      <h2>الزيارات بالساعة النهاردة</h2>
      <div class="bars" dir="ltr">${bars}</div>
      <div class="hours" dir="ltr"><span>0</span><span>6</span><span>12</span><span>18</span><span>23</span></div>
    </div>
    <div class="card" style="margin-bottom:14px">
      <h2>أكتر الصفحات زيارة (٧ أيام)</h2>
      <table><thead><tr><th>الصفحة</th><th>مشاهدة</th><th>زيارة</th></tr></thead><tbody>${pages || '<tr><td colspan="3" class="muted">مفيش بيانات</td></tr>'}</tbody></table>
    </div>
    <div class="card">
      <h2>المصادر (٧ أيام)</h2>
      <table><thead><tr><th>المصدر</th><th>مشاهدة</th></tr></thead><tbody>${refs || '<tr><td colspan="2" class="muted">مفيش بيانات</td></tr>'}</tbody></table>
    </div>
    <footer>المصدر: Cloudflare Web Analytics (RUM)، بفلتر ياستثناء البوتات. الأرقام من عيّنة، فممكن تفرق بسيط عن العدّاد الداخلي. ${since}${s.countingSince && s.countingSince > s.last30.from ? 'أي فترة أطول من كده فيها أيام قبل ما العدّاد يبدأ، عشان كده رقم الـ٣٠ يوم ممكن يطلع أقل من رقم الأسبوع. ' : ''}الصفحة دي مش متسجلة في البحث.</footer>`
  );
}

// ---- routes ------------------------------------------------------------------------
export async function handleStats(req, env, url) {
  const path = url.pathname.replace(/\/+$/, '') || '/istatistik';
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';

  if (path === '/istatistik/logout') {
    return new Response(null, { status: 302, headers: { location: '/istatistik', 'set-cookie': cookie('', 0), 'cache-control': 'no-store' } });
  }

  if (path === '/istatistik/login' && req.method === 'POST') {
    const failKey = 'stats:fail:' + ip;
    const fails = Number(await env.DEALS.get(failKey)) || 0;
    if (fails >= FAIL_MAX) {
      return html(page('إحصائيات أوفيرتا', `<div class="notice" style="margin:12vh auto 0;max-width:340px">محاولات كتير من نفس المكان. استنى ١٠ دقايق وجرب تاني.</div>`), 429);
    }
    const ct = req.headers.get('content-type') || '';
    let pw = '';
    if (ct.includes('application/json')) pw = String(((await req.json().catch(() => ({}))) || {}).password || '');
    else pw = String(Object.fromEntries(new URLSearchParams(await req.text())).password || '');
    const stored = await env.DEALS.get('stats:hash');
    if (!sameOrigin(req, url)) return html(renderLogin('الطلب جاي من مكان تاني، اتعمل رفض.'), 403);
    if (!stored) return html(renderLogin('كلمة السر لسه ما اتظبطتش على السيرفر.'), 500);
    if (!(await verifyPassword(pw, stored))) {
      await env.DEALS.put(failKey, String(fails + 1), { expirationTtl: FAIL_WINDOW_S });
      return html(renderLogin('كلمة السر غلط.'), 401);
    }
    await env.DEALS.delete(failKey);
    const exp = String(Date.now() + SESSION_MS);
    const value = `${exp}.${await mac(env, exp)}`;
    return new Response(null, {
      status: 302,
      headers: { location: '/istatistik', 'set-cookie': cookie(value, Math.floor(SESSION_MS / 1000)), 'cache-control': 'no-store' },
    });
  }

  if (!(await signedIn(req, env))) {
    if (path === '/istatistik/data.json') return json({ ok: false, error: 'sign in first' }, 401);
    return html(renderLogin());
  }

  const data = await fetchStats(env);
  if (path === '/istatistik/data.json') return json(data);
  return html(renderStats(data));
}
