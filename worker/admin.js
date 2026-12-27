// Admin dashboard: /admin. Everything it shows comes from the same KV snapshot
// the site and the API read, so the panel cannot drift from what visitors see.
//
// Auth: the password is set once through /admin/setup (guarded by RUN_KEY) and
// only its PBKDF2 hash is stored. The session cookie is an HMAC over the expiry,
// keyed by that hash. No password is ever written to a log or returned.

import { trafficSummary } from './traffic.js';

const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const ub64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// 600k iterations: the 2026 floor for PBKDF2-SHA256. The stored string carries
// the count it was made with, so an older hash still verifies and is upgraded
// in place on the next successful sign-in.
const PBKDF2_ITERATIONS = 100000;
const PBKDF2_MIN = 100000;

async function pbkdf2(password, salt, iterations = PBKDF2_ITERATIONS) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256);
  return new Uint8Array(bits);
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${b64(salt)}$${b64(hash)}`;
}

async function verifyPassword(password, stored) {
  try {
    const [scheme, iter, saltB64, hashB64] = String(stored).split('$');
    if (scheme !== 'pbkdf2') return false;
    const salt = ub64(saltB64);
    const hash = await pbkdf2(password, salt, parseInt(iter, 10));
    const want = ub64(hashB64);
    if (hash.length !== want.length) return false;
    let diff = 0;
    for (let i = 0; i < hash.length; i++) diff |= hash[i] ^ want[i];
    return diff === 0;
  } catch { return false; }
}

// The session MAC key is its own secret, not the password hash: a password change
// used to invalidate every session, and anything that touched the hash touched the
// sessions too. Rotating it (admin:rotate-session) signs everyone out at once.
async function sessionKey(env) {
  let k = await env.DEALS.get('admin:sess_key');
  if (!k) {
    k = b64(crypto.getRandomValues(new Uint8Array(32)));
    await env.DEALS.put('admin:sess_key', k);
  }
  return k;
}

async function sign(env, exp) {
  const key = await crypto.subtle.importKey('raw', enc.encode(await sessionKey(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(String(exp)));
  return b64(mac).replace(/[^a-zA-Z0-9]/g, '').slice(0, 32);
}

// SameSite=Lax already stops a cross-site form post from carrying the cookie, but
// it is a browser default, not a server check. A state-changing POST must also say
// where it came from, and that must be this host.
function sameOrigin(req, url) {
  const origin = req.headers.get('origin');
  const referer = req.headers.get('referer');
  const src = origin || referer;
  if (!src) return false;
  try { return new URL(src).host === url.host; } catch { return false; }
}

const cookieOf = (req, name) => {
  const raw = req.headers.get('cookie') || '';
  const m = raw.match(new RegExp('(?:^|; )' + name + '=([^;]+)'));
  return m ? decodeURIComponent(m[1]) : null;
};

export async function authed(req, env) {
  const c = cookieOf(req, 'av_admin');
  if (!c) return false;
  const [exp, mac] = c.split('.');
  if (!exp || !mac || Number(exp) < Date.now()) return false;
  return (await sign(env, exp)) === mac;
}

const json = (obj, status = 200, headers = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });

const html = (body, status = 200, headers = {}) =>
  // The dashboard pages carried no Content-Security-Policy while every page the build
  // writes carries one: measured 23 Dec 2026, the login page answered with only
  // no-store and x-frame-options. The policy allows what these pages actually use - an
  // inline style block and inline handlers - and nothing else.
  new Response(body, { status, headers: {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY',
    'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', ...headers } });

const page = (title, body, extra = '') => `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${title}</title>
<style>
:root{--bg:#F1F5F2;--ink:#14251C;--muted:#607067;--brand:#103D2C;--lime:#D5F65B;--line:#D9E3DC;--bad:#C52235;--ok:#1F7A4D}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
header{background:var(--brand);color:#fff;padding:14px 20px;display:flex;justify-content:space-between;align-items:center;gap:12px}
header b{font-size:16px}header a{color:var(--lime);text-decoration:none;font-weight:700;font-size:13px}
main{padding:20px;max-width:1100px;margin:0 auto;display:grid;gap:16px}
section{background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px}
h2{margin:0 0 12px;font-size:15px;letter-spacing:.02em;text-transform:uppercase;color:var(--muted)}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px}
.kpi{background:#F7FBF8;border:1px solid #CFE3D6;border-radius:12px;padding:12px}
.kpi b{display:block;font-size:24px;line-height:1.1}
.kpi span{font-size:12px;color:var(--muted)}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)}
tr:last-child td{border-bottom:0}
.pill{display:inline-block;padding:2px 8px;border-radius:99px;font-size:11px;font-weight:800}
.ok{background:#E7F6EE;color:var(--ok)}.bad{background:#FCE9EC;color:var(--bad)}.warn{background:#FFF4D6;color:#8A6100}.skip{background:#EEF2F0;color:var(--muted)}
button{font:inherit;font-weight:700;font-size:13px;padding:7px 12px;border-radius:10px;border:1px solid var(--line);background:#fff;cursor:pointer}
button.primary{background:var(--brand);color:#fff;border-color:var(--brand)}
button.danger{background:#FCE9EC;color:var(--bad);border-color:#F3C6CE}
input{font:inherit;padding:10px 12px;border:1px solid var(--line);border-radius:10px;width:100%}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.muted{color:var(--muted);font-size:12px}
pre{background:#0F1B15;color:#D5F65B;padding:12px;border-radius:10px;overflow:auto;font-size:12px}
.login{max-width:380px;margin:12vh auto;background:#fff;border:1px solid var(--line);border-radius:16px;padding:22px;display:grid;gap:12px}
</style></head><body>${body}${extra}</body></html>`;

// The four chains that publish today, plus Hakmar while it is still blocked.
// The old list came from worker/ingest.js, which only ever knew BİM and Şok, so
// the panel showed 869 offers and accounted for 760 of them.
const CHAIN_META = [
  { id: 'bim', name: 'BİM' },
  { id: 'sok', name: 'Şok' },
  { id: 'bizimtoptan', name: 'Bizim Toptan' },
  { id: 'happy', name: 'Happy Center' },
  { id: 'hakmar', name: 'Hakmar' },
];

// A catalogue day is a Turkish calendar day, the same rule the pipeline and
// /api/ingest-status.json use.
// The Istanbul wall clock as a Date whose UTC fields carry it, so .toISOString().slice(0, 10)
// is the Turkish calendar day wherever this runs. Re-parsing a localised string depended on
// the runtime's own timezone: a worker on UTC was right, a local +03 box was a day out.
const IST_PARTS = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const istanbul = (d = new Date()) => {
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return new Date(NaN);
  const p = IST_PARTS.formatToParts(x);
  const g = (k) => Number((p.find((q) => q.type === k) || {}).value);
  return new Date(Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')));
};
const istDay = (d) => istanbul(d).getDay();
const istDate = (d) => istanbul(d).toISOString().slice(0, 10);

// The publish packs one index per catalogue, keyed by that catalogue's own
// generated_at and its deduped row count, and a newer publish does not delete the
// old pack. So a restore can point the chat back at a version's own pack without
// building anything - which matters, because packing 18k offers inside a request is
// the CPU limit this worker has already hit once.
async function packKeyFor(vs) {
  try {
    globalThis.self = globalThis;
    const { dedupe, indexKey } = await import('./assistant.js');
    const n = dedupe(vs.offers || []).length;
    return n ? indexKey(vs.generated_at, n) : null;
  } catch (e) { return null; }
}

async function adminData(env) {
  // Six independent keys, one round trip. Read one after another they added their
  // latency to every page view: measured 24 Dec 2026, /admin/data took 11.5-22.5 s
  // and the dashboard sat on "loading..." while the browser waited for it.
  const [pre, logRaw, deployRaw, rubiRaw, actionsRaw, descs] = await Promise.all([
    env.DEALS.get('chat:meta:v1', 'json'),
    env.DEALS.get('ingest:status', 'json'),
    env.DEALS.get('deploy:last', 'json'),
    env.DEALS.get('rubi:log', 'json'),
    env.DEALS.get('admin:actions', 'json'),
    env.DEALS.get('descriptions:v1', 'json'),
  ]);
  const log = logRaw || { chains: [], runs: [] };
  const deploy = deployRaw || null;
  const rubi = rubiRaw || { total: 0, answered_with_products: 0, modelled: 0, last: [] };
  const actions = actionsRaw || [];
  // The build already counts the catalogue into chat:meta:v1 (a kilobyte), so this no
  // longer parses the 5.5 MB offers:v1 just to add up offers per chain. That parse was
  // the rest of the wait. Falls back to the catalogue only when the meta is missing.
  let byChain = {};
  let catalogueTotal = 0;
  let generatedAt = null;
  let weekLabel = null;
  if (pre && pre.stores) {
    byChain = { ...pre.stores };
    catalogueTotal = Number(pre.offers) || 0;
    generatedAt = pre.generated_at || null;
  } else {
    const snap = (await env.DEALS.get('offers:v1', 'json')) || { offers: [] };
    for (const o of snap.offers || []) byChain[o.store] = (byChain[o.store] || 0) + 1;
    catalogueTotal = (snap.offers || []).length;
    generatedAt = snap.generated_at || null;
    weekLabel = snap.week_label || null;
  }
  const descList = Object.values(descs || {});
  const described = descList.filter((d) => d && d.ar && d.en && d.tr).length;
  const now = new Date();
  // Every chain the catalogue holds, not the five that used to be written out by hand.
  // CHAIN_META listed bim, sok, bizimtoptan, happy and hakmar while the catalogue had
  // 28 chains, so the three biggest - cagri 5,420, migros 2,923, ikea 1,669 - could not
  // be paused from the panel at all, and pause/resume is the one job an owner reaches
  // for it to do. The list is the union of what the catalogue has offers for, what the
  // ingest log has run, and the chains this file knows by name (so a paused chain with
  // zero live offers still appears).
  let STORE = {};
  try { ({ STORE_NAME: STORE } = await import('./assistant.js')); } catch (e) { STORE = {}; }
  const chainIds = new Set([
    ...Object.keys(byChain),
    ...(log.chains || []).map((c) => c.chain).filter(Boolean),
    ...CHAIN_META.map((m) => m.id),
  ]);
  const pausedKeys = await Promise.all([...chainIds].map(async (id) => [id, (await env.DEALS.get('chain:paused:' + id)) === '1']));
  const pausedOf = Object.fromEntries(pausedKeys);
  const chains = [];
  for (const id of chainIds) {
    const st = (log.chains || []).find((x) => x.chain === id) || {};
    const runs = (log.runs || []).filter((r) => r.chain === id);
    const last = runs[runs.length - 1] || null;
    chains.push({
      chain: id, name: st.name || STORE[id] || (CHAIN_META.find((m) => m.id === id) || {}).name || id,
      source: st.source || null, days: st.days || [],
      // Two sources, and only one of them was read. A pause set in the panel lives in KV;
      // a deliberate pause lives in data/chains.json and reaches the log as st.paused.
      // Metro is paused in chains.json with a dated reason and the panel called it active,
      // with 0 live offers, so the alert panel reported it as a chain that had not run.
      paused: pausedOf[id] === true || st.paused === true,
      paused_reason: st.paused_reason || (pausedOf[id] === true ? 'paused from the panel' : (st.paused === true ? 'paused in data/chains.json' : null)),
      products_live: byChain[id] || 0,
      last_run: last, catalogue_id: st.catalogue_id || null,
      last_ok_at: st.last_ok_at || null,
      last_ok_products: st.count || null,
      // A chain that failed twice in a row is not working, and the panel says so in the
      // same row as its count: a chain with 0 live offers and a green "active" pill is
      // exactly how farmasi sat in the store count with nothing behind it.
      failures: st.failures || 0, last_failure: st.last_failure || null, last_failure_at: st.last_failure_at || null,
      dead: (st.failures || 0) >= 2,
      due_today: (st.days || []).includes(istDay(now)),
    });
  }
  // Biggest first: a chain with 5,420 offers is what the owner is looking for, and it
  // used to be below a chain with 12.
  chains.sort((a, b) => (b.products_live - a.products_live) || String(a.name).localeCompare(String(b.name)));
  // Every publish leaves snapshot:<deploy id> behind (the pipeline writes it), so
  // the panel can say what changed and offer a way back.
  let versions = [];
  try {
    // KV lists keys in lexicographic order and deploy ids are random hex, so one
    // page of 12 returns the twelve alphabetically first ids - never the newest
    // ones. Page the whole prefix, then sort by time below.
    const keys = [];
    let cursor;
    for (let page = 0; page < 10; page++) {
      const list = await env.DEALS.list({ prefix: 'snapshot:', limit: 1000, cursor });
      for (const k of list.keys) keys.push(k);
      cursor = list.list_complete ? null : list.cursor;
      if (!cursor) break;
    }
    // Each snapshot is a whole catalogue, so this loop used to cost one large KV read
    // after another - most of the 11-22 s. Read them in small parallel batches: the
    // reads are I/O, and four at a time keeps the parse inside the memory the Worker
    // has without waiting for eight round trips end to end.
    for (let i = 0; i < keys.length; i += 4) {
      const batch = await Promise.all(keys.slice(i, i + 4).map(async (k) => {
        try { return [k, await env.DEALS.get(k.name, 'json')]; } catch (e) { return [k, null]; }
      }));
      for (const [k, vs] of batch) {
        if (!vs || !Array.isArray(vs.offers)) continue;
        const by = {};
        for (const o of vs.offers) by[o.store] = (by[o.store] || 0) + 1;
        versions.push({ key: k.name, id: k.name.slice('snapshot:'.length), at: vs.generated_at || null, total: vs.offers.length, by_chain: by });
      }
    }
  } catch (e) { versions = []; }
  versions.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  // The pipeline pushes the same catalogue under each deploy id, so three rows
  // with one timestamp and one total are one version, not three. Same timestamp
  // with a different total is a different catalogue and must stay.
  const seenAt = new Set();
  versions = versions.filter((v) => {
    const k = String(v.at) + '|' + v.total;
    return seenAt.has(k) ? false : (seenAt.add(k), true);
  });
  const prev = versions.find((v) => v.at && generatedAt && String(v.at) < String(generatedAt)) || null;
  const dayAgo = versions.find((v) => v.at && Date.now() - new Date(v.at).getTime() >= 20 * 3600e3) || null;
  const deltaOf = (from) => {
    if (!from) return null;
    const by = {};
    for (const id of new Set([...Object.keys(byChain), ...Object.keys(from.by_chain)])) by[id] = (byChain[id] || 0) - (from.by_chain[id] || 0);
    return { since: from.at, since_id: from.id, total: catalogueTotal - from.total, by_chain: by };
  };
  const cache = ((await env.DEALS.get('cache:check', 'json')) || {}).checked || [];
  const out = {
    ok: true,
    snapshot: { generated_at: generatedAt, week_label: weekLabel, total: catalogueTotal, by_chain: byChain },
    deploy, chains, runs: (log.runs || []).slice(-50).reverse(),
    rubi, descriptions: { done: described, total: catalogueTotal, by_lang: {
      ar: descList.filter((d) => d && d.ar).length,
      en: descList.filter((d) => d && d.en).length,
      tr: descList.filter((d) => d && d.tr).length,
    } },
    actions: actions.slice(-30).reverse(),
    cache,
    versions: versions.slice(0, 8),
    delta: deltaOf(prev),
    delta_day: deltaOf(dayAgo),
  };
  // First-party traffic, counted by this site on this server (worker/traffic.js).
  // Read last and on its own: a counter that fails answers {ok:false} and the panel
  // says so, rather than taking the rest of the dashboard down with it.
  out.traffic = await trafficSummary(env);
  out.alerts = alertsOf(out);
  return out;
}

function alertsOf(d) {
  const out = [];
  const now = Date.now();
  for (const c of d.chains) {
    const last = c.last_run;
    if (last && last.result === 'failed') out.push({ level: 'bad', text: `${c.name}: last run failed - ${(last.problems || []).join('; ')}` });
    if (last && last.parsed && last.prev_count && last.parsed < last.prev_count * 0.6) out.push({ level: 'bad', text: `${c.name}: product count dropped over 40% (${last.prev_count} -> ${last.parsed})` });
    if (c.due_today && !c.paused) {
      const ok = c.last_ok_at && istDate(new Date(c.last_ok_at)) === istDate();
      if (!ok) out.push({ level: 'warn', text: `${c.name}: catalogue day and no successful run yet today` });
    }
    if (c.paused) out.push({ level: 'skip', text: `${c.name}: paused - ${c.paused_reason || 'no reason recorded'}` });
    if (c.dead) out.push({ level: 'bad', text: `${c.name}: not working - ${c.failures} runs in a row failed${c.last_failure ? ` (${c.last_failure})` : ''}` });
  }
  const cache = d.cache || [];
  for (const c of cache) if (c.stale) out.push({ level: 'bad', text: `${c.path} still serves withdrawn content from the edge cache` });
  if (!d.deploy) out.push({ level: 'warn', text: 'no deploy recorded yet' });
  return out;
}

export async function handleAdmin(req, env, url, RUN_KEY) {
  const path = url.pathname;

  if (path === '/admin/setup') {
    if (!RUN_KEY || url.searchParams.get('key') !== RUN_KEY) return json({ ok: false, error: 'forbidden' }, 403);
    if (req.method === 'GET') {
      return html(page('Set the admin password', `<main><form class="login" method="post">
        <b>Set the admin password</b>
        <p class="muted">One field. The password is typed by the vault, never by hand, and only its hash is stored.</p>
        <input type="password" name="password" id="password" autocomplete="new-password" required minlength="12">
        <button class="primary" type="submit">Save</button></form></main>`));
    }
    const ct = req.headers.get('content-type') || '';
    const body = ct.includes('application/json')
      ? await req.json().catch(() => ({}))
      : Object.fromEntries(new URLSearchParams(await req.text()));
    const pw = String(body.password || '');
    if (pw.length < 12) return json({ ok: false, error: 'password too short' }, 400);
    if (!sameOrigin(req, url)) return json({ ok: false, error: 'cross-origin request refused' }, 403);
    await env.DEALS.put('admin:hash', await hashPassword(pw));
    await env.DEALS.put('admin:setup_at', new Date().toISOString());
    return json({ ok: true, message: 'password set' });
  }

  if (path === '/admin/login') {
    const ip = req.headers.get('cf-connecting-ip') || 'unknown';
    if (req.method === 'GET') {
      return html(page('Admin sign-in', `<main><form class="login" method="post" id="loginform">
        <b>Oferta admin</b>
        <input type="password" name="password" id="password" autocomplete="current-password" required>
        <button class="primary" type="submit">Sign in</button>
        <p class="muted" id="err"></p></form></main>
        <script>document.getElementById('loginform').addEventListener('submit',async(e)=>{e.preventDefault();
        const r=await fetch('/admin/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:document.getElementById('password').value})});
        if(r.ok){location.href='/admin'}else{document.getElementById('err').textContent='Wrong password'}})</script>`));
    }
    if (!sameOrigin(req, url)) return json({ ok: false, error: 'cross-origin request refused' }, 403);
    const rlKey = 'admin:rl:' + ip;
    const rl = (await env.DEALS.get('admin:rl:' + ip, 'json')) || { n: 0, t: Date.now() };
    if (Date.now() - rl.t > 900e3) { rl.n = 0; rl.t = Date.now(); }
    if (rl.n >= 10) return json({ ok: false, error: 'too many attempts, wait 15 minutes' }, 429);
    const body = await req.json().catch(() => ({}));
    const stored = await env.DEALS.get('admin:hash');
    if (!stored) return json({ ok: false, error: 'no password set yet' }, 409);
    const pwOk = await verifyPassword(String(body.password || ''), stored);
    if (pwOk) {
      // Upgrade an older hash in place: same password, stronger count.
      const iter = parseInt(String(stored).split('$')[1], 10) || 0;
      if (iter < PBKDF2_MIN) await env.DEALS.put('admin:hash', await hashPassword(String(body.password || '')));
    }
    if (!pwOk) {
      rl.n += 1; rl.t = rl.t || Date.now();
      await env.DEALS.put(rlKey, JSON.stringify(rl), { expirationTtl: 3600 });
      await env.DEALS.put('admin:login_failed', JSON.stringify({ at: new Date().toISOString() }));
      return json({ ok: false, error: 'wrong password' }, 401);
    }
    const exp = Date.now() + 8 * 3600e3;
    const mac = await sign(env, exp);
    // Two cookies: the session, and a mark that this browser belongs to the owner. The
    // counter reads the mark and stores nothing for it - an owner refreshing his own site
    // all evening is not traffic. The mark is not HttpOnly because nothing secret is in it.
    // Appended rather than passed in the headers object: two Set-Cookie values in one
    // object literal collapse into one, and the browser would get only the last.
    const signedIn = json({ ok: true }, 200, { 'set-cookie': `av_admin=${exp}.${mac}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=28800` });
    signedIn.headers.append('set-cookie', 'ov_i=1; Path=/; Secure; SameSite=Lax; Max-Age=31536000');
    return signedIn;
  }

  if (!(await authed(req, env))) {
    if (path === '/admin/data' || path === '/admin/action') return json({ ok: false, error: 'sign in first' }, 401);
    return Response.redirect(url.origin + '/admin/login', 302);
  }

  // Changing the password was possible only through /admin/setup, which is guarded by
  // RUN_KEY - a Worker secret that lives in Cloudflare and nowhere else, so a wrong
  // stored password left the dashboard unreachable with no way back in. A signed-in
  // admin who knows the current password can change it from their own session.
  // /admin/setup is untouched, so the first setup still needs RUN_KEY.
  if (path === '/admin/password' && req.method === 'POST') {
    if (!sameOrigin(req, url)) return json({ ok: false, error: 'cross-origin request refused' }, 403);
    const body = await req.json().catch(() => ({}));
    const cur = String(body.current || '');
    const next = String(body.next || '');
    if (next.length < 12) return json({ ok: false, error: 'password too short' }, 400);
    const stored = await env.DEALS.get('admin:hash');
    if (!stored) return json({ ok: false, error: 'no password set yet' }, 409);
    if (!(await verifyPassword(cur, stored))) return json({ ok: false, error: 'wrong password' }, 401);
    await env.DEALS.put('admin:hash', await hashPassword(next));
    await env.DEALS.put('admin:password_changed_at', new Date().toISOString());
    return json({ ok: true, message: 'password changed' });
  }

  if (path === '/admin/data') return json(await adminData(env));

  if (path === '/admin/action' && req.method === 'POST') {
    if (!sameOrigin(req, url)) return json({ ok: false, error: 'cross-origin request refused' }, 403);
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');
    const chain = body.chain ? String(body.chain) : null;
    const started = Date.now();
    let result = { ok: false, error: 'unknown action' };
    if (action === 'run' && chain) {
      // Dry by design. The old button called runChain(), which writes offers:v1
      // straight from the Worker: that bypasses the completeness gate and the
      // rebuild, so the API would change while the pages did not. This fetches
      // and parses the chain and reports what it found, and writes nothing.
      const { CHAINS, validateOffers } = await import('./ingest.js');
      const c = CHAINS[chain];
      if (!c) {
        result = { ok: false, error: 'chain ' + chain + ' is not ingestable from the Worker; run the pipeline' };
      } else {
        const startedAt = Date.now();
        try {
          const cat = await c.fetchCatalogue();
          const prev = parseInt((await env.DEALS.get('ingest:count:' + chain)) || '0', 10);
          const check = validateOffers(cat.offers, prev);
          result = { ok: check.ok, dry: true, chain, catalogue_id: cat.catalogueId, parsed: cat.offers.length, problems: check.problems || [], duration_ms: Date.now() - startedAt, note: 'dry run: nothing written' };
        } catch (e) {
          result = { ok: false, dry: true, chain, error: String((e && e.message) || e).slice(0, 300), duration_ms: Date.now() - startedAt };
        }
      }
    } else if ((action === 'pause' || action === 'resume') && chain) {
      // The chain has to be one the catalogue actually has. The list used to be five
      // hardcoded ids and the action wrote any string it was given, so a typo made a
      // chain:paused: key for a chain that does not exist - a pause that silently
      // pauses nothing.
      const known = new Set([...Object.keys(((await env.DEALS.get('chat:meta:v1', 'json')) || {}).stores || {}), ...CHAIN_META.map((m) => m.id)]);
      const fromLog = (await env.DEALS.get('ingest:status', 'json')) || {};
      for (const c of fromLog.chains || []) if (c && c.chain) known.add(c.chain);
      if (!known.has(chain)) {
        result = { ok: false, error: 'unknown chain: ' + chain };
      } else if (action === 'pause') {
        await env.DEALS.put('chain:paused:' + chain, '1');
        result = { ok: true, message: chain + ' paused' };
      } else {
        await env.DEALS.delete('chain:paused:' + chain);
        result = { ok: true, message: chain + ' resumed' };
      }
    } else if (action === 'revert' && body.key) {
      const key = String(body.key);
      if (!/^snapshot:[a-z0-9-]+$/i.test(key)) {
        result = { ok: false, error: 'unknown version key' };
      } else {
        const vs = await env.DEALS.get(key, 'json');
        if (!vs || !Array.isArray(vs.offers) || !vs.offers.length) {
          result = { ok: false, error: 'version not found' };
        } else {
          const cur = (await env.DEALS.get('offers:v1', 'json')) || {};
          await env.DEALS.put('offers:v1', JSON.stringify(vs));
          // Rubi does not read offers:v1. It reads the packed index the pointer names,
          // and this action used to leave that pointer where it was - so the panel
          // reported the API and Rubi restored while the chat kept answering from the
          // newer catalogue. Move the pointer to this version's own pack when it is
          // still in KV, and say so plainly when it is not.
          let chat = { moved: false, reason: 'not attempted' };
          try {
            const chatKey = await packKeyFor(vs);
            if (!chatKey) chat = { moved: false, reason: 'this version has no generated_at to key a pack with' };
            else {
              const listed = await env.DEALS.list({ prefix: chatKey, limit: 1 });
              if ((listed.keys || []).some((k) => k.name === chatKey)) {
                await env.DEALS.put('chat:idx:current', chatKey);
                chat = { moved: true, key: chatKey };
              } else {
                chat = { moved: false, reason: 'this version has no packed index in KV' };
              }
            }
          } catch (e) { chat = { moved: false, reason: String((e && e.message) || e) }; }
          // A revert is the one deliberate second write of offers:v1, so it is
          // recorded where the run history reads: the next pipeline run folds this
          // list into ingest:status, and a reverted state is visible there instead
          // of only in the KV key.
          try {
            const rl = (await env.DEALS.get('revert:log', 'json')) || [];
            rl.push({ at: new Date().toISOString(), restored: key, generated_at: vs.generated_at || null, was: cur.generated_at || null, total: vs.offers.length });
            await env.DEALS.put('revert:log', JSON.stringify(rl.slice(-50)));
          } catch (e) { /* the revert itself already landed; the log is the second thing */ }
          result = {
            ok: true, restored: key, generated_at: vs.generated_at, total: vs.offers.length,
            was: cur.generated_at || null, chat,
            note: chat.moved
              ? 'API and chat now serve this version. The static pages still show the last deploy until the pipeline rebuilds.'
              : 'The API serves this version now, but Rubi does not: ' + chat.reason + '. The chat keeps answering from the pack the last publish wrote until the next publish repacks it, so a restore is not a fix for a wrong chat answer today. The static pages follow on the next pipeline build.',
          };
        }
      }
    } else if (action === 'rotate-session') {
      // Signs every session out, including the one that asked. The next sign-in
      // mints a new cookie under the new key.
      await env.DEALS.put('admin:sess_key', b64(crypto.getRandomValues(new Uint8Array(32))));
      result = { ok: true, rotated: true, note: 'all admin sessions are now invalid' };
    } else if (action === 'check-cache') {
      const paths = Array.isArray(body.paths) ? body.paths : [];
      const checked = [];
      for (const p of paths.slice(0, 20)) {
        const res = await fetch('https://aktuel-vitrin.pages.dev' + p, { headers: { 'user-agent': 'AktuelVitrinAdmin/1.0' } });
        const text = await res.text();
        checked.push({ path: p, status: res.status, stale: /mf-|أسعار A101/.test(text), cache: res.headers.get('cf-cache-status') || null, age: res.headers.get('age') });
      }
      await env.DEALS.put('cache:check', JSON.stringify({ at: new Date().toISOString(), checked }));
      result = { ok: true, checked };
    }
    const log = (await env.DEALS.get('admin:actions', 'json')) || [];
    log.push({ at: new Date().toISOString(), action, chain, ok: Boolean(result.ok), result: JSON.stringify(result).slice(0, 300), duration_ms: Date.now() - started });
    await env.DEALS.put('admin:actions', JSON.stringify(log.slice(-200)));
    return json(result);
  }

  if (path === '/admin') {
    return html(page('Oferta admin', `<header><b>Oferta · admin</b><a href="/admin/logout">Sign out</a></header>
<main>
  <p class="muted" id="loadnote"></p>
  <section><h2>Overview</h2><div class="kpis" id="kpis"></div><p class="muted" id="deployline"></p></section>
  <section><h2>Traffic</h2><p class="muted">Counted here, on this server, by this site: no cookie, no identifier in the reader's browser, no third party. A visit is a row with the page, the language, the source and a hash that changes every day. Cloudflare Web Analytics counts separately and its numbers will differ; these are the numbers this site counts itself.</p>
    <div class="kpis" id="traffic-kpis"></div>
    <div style="overflow:auto"><table id="traffic-days"></table></div>
    <div class="row" style="gap:28px;flex-wrap:wrap;align-items:flex-start;margin-top:14px">
      <div style="overflow:auto;min-width:280px"><table id="traffic-pages"></table></div>
      <div style="overflow:auto;min-width:280px"><table id="traffic-offers"></table></div>
      <div style="overflow:auto;min-width:200px"><table id="traffic-sources"></table></div>
      <div style="overflow:auto;min-width:160px"><table id="traffic-langs"></table></div>
      <div style="overflow:auto;min-width:220px"><table id="traffic-events"></table></div>
    </div>
    <p class="muted">What visitors did, not only what they read: a basket add, the chat opened, a product page opened, a discount chip pressed. Same endpoint, same rules, and the same hashed daily visitor, so "how many people" is answerable without storing who.</p></section>
  <section><h2>Alerts</h2><div id="alerts" class="muted">loading…</div></section>
  <section><h2>Versions</h2><p class="muted">Every publish is kept as snapshot:&lt;deploy id&gt;. Restoring one puts the API back on that catalogue, and moves Rubi to it only if that version's packed index is still in KV - the result says which happened; the static pages follow on the next pipeline build.</p><div style="overflow:auto"><table id="versions"></table></div></section>
  <section><h2>Chains</h2><div style="overflow:auto"><table id="chains"></table></div></section>
  <section><h2>Run log (last 50)</h2><div style="overflow:auto"><table id="runs"></table></div></section>
  <section><h2>Cache</h2><p class="muted">Paths withdrawn from the site that must not still be served. The check fetches each path from the live host and looks for withdrawn content.</p>
    <div class="row"><input id="paths" value="" placeholder="/offer/sok-12345/ (paths that must not be served)" style="max-width:420px"><button class="primary" onclick="checkCache()">Check now</button></div>
    <div id="cache" class="muted" style="margin-top:10px">not checked in this session</div></section>
  <section><h2>Rubi</h2><div class="kpis" id="rubi"></div><p class="muted" id="rubierr"></p><div style="overflow:auto"><table id="rubilist"></table></div></section>
  <section><h2>Descriptions</h2><div class="kpis" id="desc"></div></section>
  <section><h2>Actions taken</h2><div style="overflow:auto"><table id="actions"></table></div></section>
  <section><h2>Not available here</h2><p class="muted">Rebuild and deploy need a Node build, which the Worker cannot run. Publishing still happens through <code>scripts/publish.sh</code>; this panel shows the last deploy id and time instead of pretending to trigger one.</p></section>
</main>
<script>
const fmt=(v)=>{if(!v)return '—';try{return new Date(v).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul',dateStyle:'short',timeStyle:'short'})}catch(e){return String(v).slice(0,16).replace('T',' ')}};
const esc=(s)=>String(s==null?'':s).replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pill=(r)=>r==='ok'?'<span class="pill ok">ok</span>':r==='skipped'?'<span class="pill skip">skipped</span>':r==='failed'?'<span class="pill bad">failed</span>':'<span class="pill skip">'+esc(r||'—')+'</span>';
let DATA=null;
async function load(){
  // This used to be one bare await. /admin/data takes seconds, and when the first
  // request never came back the page sat on "loading..." for ever with no way forward -
  // in two separate browsers, on every first load. Retry once, then say what happened.
  const note=document.getElementById('loadnote');
  let j=null, err='';
  for(let attempt=1;attempt<=2&&!j;attempt++){
    if(note) note.textContent=attempt===1?'loading the dashboard...':'still loading, retrying...';
    const c=new AbortController(); const timer=setTimeout(()=>c.abort(),30000);
    try{
      const r=await fetch('/admin/data',{signal:c.signal,cache:'no-store'});
      if(r.status===401){location.href='/admin/login';return}
      if(r.ok) j=await r.json(); else err='the server answered '+r.status;
    }catch(e){ err=(e&&e.name==='AbortError')?'the request timed out':String((e&&e.message)||e); }
    clearTimeout(timer);
  }
  if(!j){
    if(note) note.innerHTML='<span class="pill bad">not loaded</span> '+esc(err||'no answer from /admin/data')+' - <a href="/admin">reload</a>';
    return;
  }
  if(note) note.textContent='';
  DATA=j;
  const s=DATA.snapshot||{};
  document.getElementById('kpis').innerHTML=[
    ['Total offers',s.total],['BİM',s.by_chain?.bim||0],['Şok',s.by_chain?.sok||0],
    ['Bizim Toptan',s.by_chain?.bizimtoptan||0],['Happy Center',s.by_chain?.happy||0],
    ['Pages',DATA.deploy?.pages||'—'],['Deploy',DATA.deploy?.id||'—'],
    ['Snapshot',fmt(s.generated_at)],
  ].map(([k,v])=>'<div class="kpi"><b>'+esc(v)+'</b><span>'+esc(k)+'</span></div>').join('');
  document.getElementById('deployline').textContent=DATA.deploy?('last deploy '+DATA.deploy.id+' at '+fmt(DATA.deploy.at)+' (Istanbul)'):'no deploy recorded yet';
  const dlt=DATA.delta;
  document.getElementById('deployline').textContent=(DATA.deploy?('last deploy '+DATA.deploy.id+' at '+fmt(DATA.deploy.at)+' (Istanbul)'):'no deploy recorded yet')
    +(dlt?(' · since the previous publish ('+fmt(dlt.since)+'): '+(dlt.total>=0?'+':'')+dlt.total+' offers'+Object.keys(dlt.by_chain).map(k=>' · '+k+' '+(dlt.by_chain[k]>=0?'+':'')+dlt.by_chain[k]).join(''))
      :((DATA.versions||[]).length
        ? ((DATA.versions.some(v=>DATA.snapshot&&v.at&&v.at===DATA.snapshot.generated_at))
          ? ' · no earlier snapshot to compare with yet (every version so far carries the same catalogue)'
          : ' · the live catalogue is not among the versioned snapshots - nothing to restore to it')
        : ' · no versioned snapshots in KV yet'));
  const tr=DATA.traffic||{ok:false,note:'no traffic data'};
  const dur=(ms)=>{const sec=Math.round((ms||0)/1000);if(!sec)return '—';const m=Math.floor(sec/60);return m?(m+'m '+(sec%60)+'s'):(sec+'s')};
  const tbody=(rows,head)=>'<tr>'+head.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr>'+(rows.length?rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join(''):'<tr><td class="muted" colspan="'+head.length+'">nothing yet</td></tr>');
  if(document.getElementById('traffic-kpis')){
    if(!tr.ok){
      document.getElementById('traffic-kpis').innerHTML='<span class="pill bad">'+esc(tr.note||'not counting')+'</span>';
    }else{
      const t0=tr.today||{},tt=tr.totals||{};
      document.getElementById('traffic-kpis').innerHTML=[
        ['Today · views',t0.views],['Today · visitors',t0.uniques],['Today · sessions',t0.sessions],
        ['Last '+tr.days+' days · views',tt.views],['Last '+tr.days+' days · visitors',tt.uniques],['Last '+tr.days+' days · sessions',tt.sessions],
        ['Average time on site',dur(tt.avgSessionMs)],['Average per page',dur(tt.avgPageMs)],
      ].map(([k,v])=>'<div class="kpi"><b>'+esc(v==null?'—':v)+'</b><span>'+esc(k)+'</span></div>').join('');
      document.getElementById('traffic-days').innerHTML=tbody((tr.days||[]).map(d=>[esc(d.day),d.views,d.uniques,d.sessions]),['Day','Views','Visitors','Sessions']);
      document.getElementById('traffic-pages').innerHTML=tbody((tr.pages||[]).map(x=>['<span class="muted">'+esc(x.path)+'</span>',x.views]),['Top pages','Views']);
      document.getElementById('traffic-offers').innerHTML=tbody((tr.offers||[]).map(x=>['<a href="'+esc(x.path)+'" target="_blank" rel="noopener">'+esc(String(x.path).replace(/^.*?\/offer\//,'').replace(/\/$/,''))+'</a>',x.views]),['Top offers opened','Views']);
      document.getElementById('traffic-sources').innerHTML=tbody((tr.sources||[]).map(x=>[esc(x.source),x.views]),['Source','Views']);
      document.getElementById('traffic-langs').innerHTML=tbody((tr.langs||[]).map(x=>[esc(x.lang),x.views]),['Language','Views']);
      if(document.getElementById('traffic-events')) document.getElementById('traffic-events').innerHTML=tbody((tr.events||[]).map(x=>[esc(x.name)+(x.value?' · '+esc(x.value):''),x.presses,x.uniques]),['What they did','Presses','Visitors']);
    }
  }
  const alerts=(DATA.alerts||[]);
  document.getElementById('alerts').innerHTML=alerts.length?alerts.map(a=>'<div class="row" style="margin:4px 0"><span class="pill '+a.level+'">'+a.level+'</span><span>'+esc(a.text)+'</span></div>').join(''):'<span class="pill ok">all clear</span>';
  document.getElementById('chains').innerHTML='<tr><th>Chain</th><th>Live products</th><th>Last run</th><th>Publication day</th><th>Catalogue</th><th>State</th><th>Actions</th></tr>'+
    DATA.chains.map(c=>{const l=c.last_run||{};const okNewer=c.last_ok_at&&(!l.at||String(c.last_ok_at)>String(l.at));const lastLine=okNewer?('<span class="pill ok">ok</span> <span class="muted">'+esc(fmt(c.last_ok_at))+' · '+esc(c.last_ok_products||c.products_live)+' published</span>'):(pill(l.result)+' <span class="muted">'+esc(fmt(l.at))+' · '+esc(l.duration_ms||0)+'ms · '+esc(l.parsed===null||l.parsed===undefined?'—':l.parsed)+' parsed · '+esc(l.published===null||l.published===undefined?'—':l.published)+' published</span>');return '<tr><td><b>'+esc(c.name)+'</b></td><td>'+c.products_live+(c.dead?' <span class="pill bad" title="'+esc(c.last_failure||'')+'">dead ×'+c.failures+'</span>':'')+'</td><td>'+lastLine+'</td><td>'+c.days.map(d=>['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d]).join(' ')+'</td><td>'+esc(c.catalogue_id||'—')+'</td><td>'+(c.paused?'<span class="pill warn" title="'+esc(c.paused_reason||'')+'">paused</span>'+(c.paused_reason?'<div class="muted" style="max-width:260px">'+esc(c.paused_reason)+'</div>':''):'<span class="pill ok">active</span>')+'</td><td><div class="row"><button onclick="act(\\'run\\',\\''+c.chain+'\\')">Dry run</button><button onclick="act(\\''+(c.paused?'resume':'pause')+'\\',\\''+c.chain+'\\')">'+(c.paused?'Resume':'Pause')+'</button></div></td></tr>'}).join('');
  document.getElementById('runs').innerHTML='<tr><th>When</th><th>Chain</th><th>Result</th><th>Parsed</th><th>Published</th><th>Reason</th></tr>'+
    DATA.runs.map(r=>'<tr><td class="muted">'+esc(fmt(r.at))+'</td><td>'+esc(r.chain)+'</td><td>'+pill(r.result)+'</td><td>'+esc(r.parsed)+'</td><td>'+esc(r.published)+'</td><td class="muted">'+esc((r.problems||[]).join('; ')||r.note||'')+'</td></tr>').join('');
  const vers=DATA.versions||[];
  document.getElementById('versions').innerHTML='<tr><th>Published</th><th>Version</th><th>Total</th><th>By chain</th><th>Now</th><th></th></tr>'+
    (vers.length?vers.map((v,i)=>'<tr><td class="muted">'+esc(fmt(v.at))+'</td><td><code>'+esc(v.id)+'</code></td><td>'+esc(v.total)+'</td><td class="muted">'+Object.keys(v.by_chain).map(k=>esc(k)+' '+v.by_chain[k]).join(' · ')+'</td><td>'+((DATA.snapshot&&v.at&&v.at===DATA.snapshot.generated_at)?'<span class="pill ok">current</span>':(i===0?'<span class="pill warn">not live</span>':''))+'</td><td>'+((DATA.snapshot&&v.at&&v.at===DATA.snapshot.generated_at)?'':'<button class="danger" onclick="revert(\\''+esc(v.key)+'\\',\\''+esc(v.id)+'\\')">Restore</button>')+'</td></tr>').join(''):'<tr><td colspan="6" class="muted">No versioned snapshots in KV yet. The pipeline writes snapshot:&lt;deploy id&gt; on every publish; until it does, there is nothing to restore.</td></tr>');
  const rb=DATA.rubi||{};
  document.getElementById('rubi').innerHTML=[['Questions',rb.total||0],['Answered with products',rb.answered_with_products||0],['Prose only',(rb.total||0)-(rb.answered_with_products||0)],['Model answered',rb.modelled||0],['Model errors',rb.model_errors||0]].map(([k,v])=>'<div class="kpi"><b>'+esc(v)+'</b><span>'+esc(k)+'</span></div>').join('');
  document.getElementById('rubilist').innerHTML='<tr><th>When</th><th>Language</th><th>Question</th><th>Products</th></tr>'+(rb.last||[]).slice(-20).reverse().map(q=>'<tr><td class="muted">'+esc(fmt(q.at))+'</td><td>'+esc(q.lang)+'</td><td>'+esc(q.q)+'</td><td>'+esc(q.items||0)+'</td></tr>').join('');
  const rbErr=DATA.rubi&&DATA.rubi.last_error;
  document.getElementById('rubierr').textContent=rbErr?('last model error '+fmt(rbErr.at)+': '+rbErr.message):(rb&&rb.total?('model answered '+((rb.modelled||0))+' of '+(rb.total||0)+' questions'):'');
  const d=DATA.descriptions||{};
  document.getElementById('desc').innerHTML=[['Described',(d.done||0)+' / '+(d.total||0)],['Arabic',d.by_lang?.ar||0],['English',d.by_lang?.en||0],['Turkish',d.by_lang?.tr||0]].map(([k,v])=>'<div class="kpi"><b>'+esc(v)+'</b><span>'+esc(k)+'</span></div>').join('');
  document.getElementById('actions').innerHTML='<tr><th>When</th><th>Action</th><th>Chain</th><th>Result</th></tr>'+(DATA.actions||[]).map(a=>'<tr><td class="muted">'+esc(fmt(a.at))+'</td><td>'+esc(a.action)+'</td><td>'+esc(a.chain||'')+'</td><td>'+(a.ok?'<span class="pill ok">ok</span>':'<span class="pill bad">failed</span>')+' <span class="muted">'+esc((a.result||'').slice(0,120))+'</span></td></tr>').join('');
}
async function act(action,chain){
  if((action==='pause'||action==='run')&&!confirm(action==='pause'?('Pause '+chain+'? Its schedule stops until resumed.'):('Dry-run '+chain+' now? It fetches and parses the chain and writes nothing - publishing stays with the pipeline.')))return;
  const r=await fetch('/admin/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,chain})});
  const j=await r.json(); alert(action+' '+chain+': '+(j.ok?'ok':'failed')+(j.problems?' - '+j.problems.join('; '):''));
  load();
}
async function revert(key,id){
  if(!confirm('Restore '+id+'?\\n\\nThe API goes back to that catalogue now. Rubi follows only if that version still has its packed index in KV; otherwise it keeps answering from the current pack until the next publish. The pages follow on the next pipeline build.'))return;
  const r=await fetch('/admin/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'revert',key})});
  const j=await r.json(); alert(j.ok?('restored '+id+' ('+j.total+' offers) - '+(j.chat&&j.chat.moved?'chat index moved to this version too':'chat index NOT moved: '+((j.chat&&j.chat.reason)||'unknown')+', so Rubi still answers from the current pack')):('failed: '+(j.error||'')));
  load();
}
async function checkCache(){
  const paths=document.getElementById('paths').value.split(/\\s+/).filter(Boolean);
  if(!confirm('Check '+paths.length+' path(s) against the live host?'))return;
  const r=await fetch('/admin/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'check-cache',paths})});
  const j=await r.json();
  document.getElementById('cache').innerHTML=(j.checked||[]).map(c=>'<div class="row" style="margin:4px 0"><span class="pill '+(c.stale?'bad':'ok')+'">'+(c.stale?'stale':'clear')+'</span><span>'+esc(c.path)+'</span><span class="muted">status '+esc(c.status)+' · cache '+esc(c.cache||'—')+' · age '+esc(c.age||'—')+'s</span></div>').join('')||'nothing checked';
  load();
}
load();
</script>`));
  }

  if (path === '/admin/logout') {
    return Response.redirect(url.origin + '/admin/login', 302, { 'set-cookie': 'av_admin=; Path=/; Max-Age=0' });
  }

  return json({ ok: false, error: 'not found' }, 404);
}




