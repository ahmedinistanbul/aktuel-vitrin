// Aktüel Vitrin refresh API.
// A cron every 5 minutes works through a queue of catalogue pages, one page per
// invocation, so each run stays inside the Workers CPU budget. When the queue
// empties it publishes a fresh offers:v1 snapshot that the static site reads.
import { bimTabGroups, parseBimCatalog, parseSokList, sokProductLinks, parseTrDateLabel, parseBizimToptan } from '../pipeline/parse.mjs';
import { SOK_CATEGORY_IDS, classifyBim } from '../pipeline/taxonomy.mjs';
import { buildBasket, readIntent, writeSummary, fallbackSummary, parseIntentLocal } from './basket.js';
import { describeBatch, ask } from './assistant.js';
import { MODEL as MODEL_FOR_DEBUG, textOf } from './basket.js';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: ahmedinistanbul@gmail.com)';
const BIM_URL = 'https://www.bim.com.tr/Categories/100/aktuel-urunler.aspx';
const SOK_URL = 'https://www.sokmarket.com.tr/indirimli-urunler-cms-pl1';
const STATE = 'state:v1';
const SNAPSHOT = 'offers:v1';
const SOK_LIST_PAGES = 12;

const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => iso(new Date(new Date(d + 'T00:00:00Z').getTime() + n * 864e5));

async function getText(url, tries = 2) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      return await getOnce(url);
    } catch (e) {
      last = e;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw last;
}

async function getOnce(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'tr,en;q=0.8',
      'Cache-Control': 'no-cache',
      Referer: 'https://www.bizimtoptan.com.tr/',
    },
    redirect: 'follow',
  });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + url);
  return await res.text();
}

function weekLabel(d) {
  const dt = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = (dt.getUTCDay() + 6) % 7;
  const mon = new Date(dt.getTime() - day * 864e5);
  const sun = new Date(mon.getTime() + 6 * 864e5);
  const mo = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const f = (x) => `${x.getUTCDate()} ${mo[x.getUTCMonth()]}`;
  const range = mon.getUTCMonth() === sun.getUTCMonth() ? `${mon.getUTCDate()}–${f(sun)}` : `${f(mon)} – ${f(sun)}`;
  return `${range} ${sun.getUTCFullYear()}`;
}

async function buildQueue() {
  const today = iso(new Date());
  const home = await getText(BIM_URL);
  const tabs = bimTabGroups(home).map((t) => ({ ...t, win: parseTrDateLabel(t.label, today) })).filter((t) => t.win);
  const aktuel = tabs
    .filter((t) => t.group === 'aktuel' && t.win.start <= addDays(today, 2))
    .sort((a, b) => (a.win.start < b.win.start ? 1 : -1));
  const current = aktuel.filter((t) => t.win.start <= today)[0];
  const upcoming = aktuel.filter((t) => t.win.start > today).slice(0, 1);
  const ranges = tabs.filter((t) => t.group === 'indirim' && t.win.start <= today && t.win.end >= today);
  const eve = tabs.filter((t) => t.group === 'eveteslim' && t.win.start <= today && t.win.end >= today);
  const queue = [];
  queue.push({ kind: 'bizim', url: 'https://www.bizimtoptan.com.tr/gorulmemis-firsatlar' });
  queue.push({ kind: 'bizim', url: 'https://www.bizimtoptan.com.tr/gida-disi/firsat-urunleri' });
  for (const t of [current, ...upcoming, ...ranges, ...eve].filter(Boolean)) {
    queue.push({ kind: 'bim', url: `${BIM_URL}?top=1&Bim_AktuelTarihKey=${t.key}`, label: t.label, group: t.group, valid: t.win });
  }
  for (const [id, slug] of Object.entries(SOK_CATEGORY_IDS)) queue.push({ kind: 'sokcat', url: `${SOK_URL}?kategori=${id}&page=1`, slug });
  for (let p = 1; p <= SOK_LIST_PAGES; p++) queue.push({ kind: 'soklist', url: `${SOK_URL}?page=${p}`, page: p });
  queue.push({ kind: 'bizim', url: 'https://www.bizimtoptan.com.tr/gorulmemis-firsatlar' });
  queue.push({ kind: 'bizim', url: 'https://www.bizimtoptan.com.tr/gida-disi/firsat-urunleri' });
  return {
    id: 'run-' + Date.now(),
    started: new Date().toISOString(),
    queue,
    idx: 0,
    offers: [],
    catmap: {},
    sources: { bim: 0, sok: 0 },
    errors: [],
  };
}

async function tick(env, maxSteps = 1) {
  // Disabled on purpose: offers:v1 has exactly one writer, scripts/publish.sh, and
  // it publishes only after validation, completeness and a comparison against the
  // last good snapshot. The Worker scrape used to write the same key and could
  // replace a newer publication with an older, unvalidated one.
  return { disabled: 'offers:v1 is written only by the gated publisher (scripts/publish.sh)' };
}

async function tickLegacy(env, maxSteps = 1) {
  const snap = await env.DEALS.get(SNAPSHOT, 'json');
  const fresh = snap && Date.now() - new Date(snap.generated_at).getTime() < 6 * 864e5;
  if (fresh) return { skipped: 'snapshot is fresh', generated_at: snap.generated_at };

  let st = await env.DEALS.get(STATE, 'json');
  if (!st) {
    // re-check right before starting a run: another tick may have published
    const again = await env.DEALS.get(SNAPSHOT, 'json');
    if (again && Date.now() - new Date(again.generated_at).getTime() < 6 * 864e5) return { skipped: 'snapshot is fresh' };
    st = await buildQueue();
  }

  for (let step = 0; step < maxSteps && st.idx < st.queue.length; step++) {
    const item = st.queue[st.idx];
    try {
      const html = await getText(item.url);
      if (item.kind === 'bim') {
        for (const o of parseBimCatalog(html, item.url, item.label, item.url, item.group)) {
          o.category = classifyBim(o.title, o.brand);
          o.valid = item.valid;
          st.offers.push(o);
          st.sources.bim++;
        }
      } else if (item.kind === 'bizim') {
        for (const o of parseBizimToptan(html, item.url)) {
          o.category = classifyBim(o.title, o.brand);
          o.valid = null;
          st.offers.push(o);
          st.sources.bizim = (st.sources.bizim || 0) + 1;
        }
      } else if (item.kind === 'sokcat') {
        for (const l of sokProductLinks(html)) if (!st.catmap[l]) st.catmap[l] = item.slug;
      } else if (item.kind === 'soklist') {
        const links = sokProductLinks(html);
        if (!links.length) st.queue = st.queue.filter((q) => !(q.kind === 'soklist' && q.page > item.page));
        for (const o of parseSokList(html)) {
          const path = o.url.replace('https://www.sokmarket.com.tr', '');
          const mapped = st.catmap[path];
          o.category = mapped && mapped !== 'other' ? mapped : classifyBim(o.title, '');
          o.valid = null;
          st.offers.push(o);
          st.sources.sok++;
        }
      }
    } catch (e) {
      st.errors.push({ url: item.url, error: String((e && e.message) || e) });
    }
    st.idx++;
  }

  if (st.idx >= st.queue.length) {
    const seen = new Set();
    const offers = [];
    for (const o of st.offers) {
      if (seen.has(o.id)) continue;
      seen.add(o.id);
      offers.push(o);
    }
    const now = new Date();
    const data = {
      generated_at: now.toISOString(),
      week_label: weekLabel(now),
      sources: [
        { store: 'bim', name: 'BİM', url: BIM_URL, status: offers.some((o) => o.store === 'bim') ? 'ok' : 'empty', offers: offers.filter((o) => o.store === 'bim').length },
        { store: 'sok', name: 'Şok', url: SOK_URL, status: offers.some((o) => o.store === 'sok') ? 'ok' : 'empty', catalog: 'Haftanın Fırsatları', offers: offers.filter((o) => o.store === 'sok').length },
        { store: 'bizimtoptan', name: 'Bizim Toptan', url: 'https://www.bizimtoptan.com.tr/gorulmemis-firsatlar', status: offers.some((o) => o.store === 'bizimtoptan') ? 'ok' : 'empty', offers: offers.filter((o) => o.store === 'bizimtoptan').length },
      ],
      counts: { total: offers.length, bim: offers.filter((o) => o.store === 'bim').length, sok: offers.filter((o) => o.store === 'sok').length },
      errors: st.errors.slice(0, 20),
      offers: offers.map(fixBrandUnit),
    };
    await env.DEALS.put(SNAPSHOT, JSON.stringify(data));
    await env.DEALS.delete(STATE);
    return { published: data.counts, generated_at: data.generated_at };
  }

  await env.DEALS.put(STATE, JSON.stringify(st));
  return { progress: st.idx + '/' + st.queue.length, offers: st.offers.length, errors: st.errors.length };
}

// Description backfill: six model calls of eight products per cron tick, snapshot
// written after every round so a wall-clock cut-off never loses finished lines.
async function describeTick(env, rounds = 6, size = 8) {
  const snap = await env.DEALS.get(SNAPSHOT, 'json');
  if (!snap || !snap.offers || !snap.offers.length) return { done: 0, remaining: 0 };
  const missingOf = () => snap.offers.filter((o) => !o.desc || !o.desc.ar || !o.desc.en || !o.desc.tr).length;
  if (!missingOf()) return { done: 0, remaining: 0 };
  let done = 0;
  for (let i = 0; i < rounds; i++) {
    let r;
    try { r = await describeBatch(env, snap.offers, size); } catch (e) { break; }
    done += r.done;
    if (r.done) await env.DEALS.put(SNAPSHOT, JSON.stringify(snap));
    if (!r.done || !r.remaining) break;
  }
  return { done, remaining: missingOf() };
}

function reinforce(intent, message) {
  const out = { ...(intent || {}) };
  const t = String(message || '').toLowerCase();
  out.avoid = Array.isArray(out.avoid) ? out.avoid.slice() : [];
  out.add_groups = Array.isArray(out.add_groups) ? out.add_groups.slice() : [];
  out.drop_groups = Array.isArray(out.drop_groups) ? out.drop_groups.slice() : [];
  if (/\bşok\b|\bsok\b|شوك/.test(t)) out.only_store = 'sok';
  else if (/\bbim\b|بيم/.test(t)) out.only_store = 'bim';
  if (/daha ucuz|ucuz|cheaper|cheap|أرخص|ارخص/.test(t)) out.cheaper = true;
  if (/içecek|icecek|drink|مشروب/.test(t)) { if (!out.drop_groups.includes('drinks')) out.drop_groups.push('drinks'); }
  if (/atıştırma|atistirma|snack|سناك/.test(t)) { if (!out.drop_groups.includes('snacks')) out.drop_groups.push('snacks'); }
  if (/kahvaltı|kahvalti|breakfast|فطار|إفطار/.test(t)) { if (!out.add_groups.includes('dairy')) out.add_groups.push('dairy'); }
  if (/etsiz|et yok|no meat|بدون لحوم|بدون لحم/.test(t)) { if (!out.avoid.includes('meat-deli')) out.avoid.push('meat-deli'); }
  return out;
}

const SIZE_RE = /^\s*\d+([.,]\d+)?\s*(g|gr|kg|ml|l|lt|cl|adet|ad|li|lu|x|\u00d7)\b/i;
function fixBrandUnit(o) {
  const b = String(o.brand || '').trim();
  const u = String(o.unit || '').trim();
  if (!b || !SIZE_RE.test(b)) return o;
  if (u && !SIZE_RE.test(u)) { o.brand = u; o.unit = b; }
  else { o.brand = ''; o.unit = u || b; }
  return o;
}

// Offers whose own validity window has passed never reach a visitor.
function liveOffers(snap) {
  const today = new Date().toISOString().slice(0, 10);
  return (snap.offers || []).filter((o) => !(o.valid && o.valid.end && o.valid.end < today));
}

const RATE = new Map();
function rateOk(ip, limit = 40, windowMs = 60000) {
  const now = Date.now();
  const rec = RATE.get(ip) || { n: 0, t: now };
  if (now - rec.t > windowMs) { rec.n = 0; rec.t = now; }
  rec.n++;
  RATE.set(ip, rec);
  if (RATE.size > 5000) RATE.clear();
  return rec.n <= limit;
}

// KV-backed limiter for the expensive path (the model), since isolate memory is not shared.
async function kvRate(env, ip, limit = 6, windowSec = 60, bucket = 'rl') {
  const key = bucket + ':' + ip;
  const now = Date.now();
  const cur = await env.DEALS.get(key, 'json');
  if (!cur || now - cur.t > windowSec * 1000) {
    await env.DEALS.put(key, JSON.stringify({ n: 1, t: now }), { expirationTtl: 120 });
    return true;
  }
  if (cur.n >= limit) return false;
  cur.n++;
  await env.DEALS.put(key, JSON.stringify(cur), { expirationTtl: 120 });
  return true;
}

async function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout:' + label)), ms); });
  try { return await Promise.race([promise, timeout]); } finally { clearTimeout(timer); }
}

// What Rubi was asked and whether the model answered. The admin panel reads this,
// so "0 questions" now means nobody asked, not "nothing records them".
async function logRubi(env, entry) {
  try {
    const cur = (await env.DEALS.get('rubi:log', 'json')) || { total: 0, answered_with_products: 0, modelled: 0, last: [] };
    cur.total = (cur.total || 0) + 1;
    if (entry.items > 0) cur.answered_with_products = (cur.answered_with_products || 0) + 1;
    if (entry.model) cur.modelled = (cur.modelled || 0) + 1;
    if (entry.error) { cur.last_error = { at: entry.at, message: String(entry.error).slice(0, 200) }; cur.model_errors = (cur.model_errors || 0) + 1; }
    cur.last = (cur.last || []).concat([entry]).slice(-50);
    cur.updated_at = entry.at;
    await env.DEALS.put('rubi:log', JSON.stringify(cur));
  } catch (e) { /* a log write must never fail a question */ }
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'content-type',
};

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      try { await tick(env, 1); } catch (e) { /* refresh errors must not stop the backfill */ }
      try { await describeTick(env, 6, 8); } catch (e) { /* backfill is best effort */ }
      // A heartbeat every tick, so "nothing happened" can be told apart from
      // "the cron stopped running".
      try { await env.DEALS.put('heartbeat', JSON.stringify({ at: new Date().toISOString() })); } catch (e) { /* KV hiccup */ }
    })());
  },
  async fetch(req, env) {
    const u = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (u.pathname === '/api/offers.json' || u.pathname === '/data/offers.json') {
      const body = (await env.DEALS.get(SNAPSHOT)) || '{"offers":[]}';
      return new Response(body, { headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
    }
    if (u.pathname === '/api/meta.json') {
      const snap = await env.DEALS.get(SNAPSHOT, 'json');
      const st = await env.DEALS.get(STATE, 'json');
      // counts by chain, from the offers themselves: the snapshot's own counts
      // object has been known to list two chains out of four, which reads as if
      // the other two had published nothing.
      const byChain = {};
      for (const o of (snap && snap.offers) || []) byChain[o.store] = (byChain[o.store] || 0) + 1;
      return new Response(
        JSON.stringify({
          generated_at: snap && snap.generated_at,
          counts: { total: (snap && snap.offers && snap.offers.length) || 0, ...byChain },
          week_label: snap && snap.week_label,
          run: st ? { progress: st.idx + '/' + st.queue.length, started: st.started, errors: st.errors.slice(0, 5) } : null,
        }),
        { headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } }
      );
    }
    if (u.pathname === '/api/basket' && req.method === 'POST') {
      const ip = req.headers.get('cf-connecting-ip') || 'unknown';
      if (!rateOk(ip)) return json({ ok: false, error: 'too many requests' }, 429);
      let body;
      try { body = await req.json(); } catch { return json({ ok: false, error: 'bad json' }, 400); }
      const snap = await env.DEALS.get(SNAPSHOT, 'json');
      if (!snap || !snap.offers || !snap.offers.length) return json({ ok: false, error: 'no snapshot yet' }, 503);
      snap.offers = liveOffers(snap);
      const lang = ['ar', 'en', 'tr'].includes(body.lang) ? body.lang : 'en';
      const message = String(body.message || '').slice(0, 400);
      // The structured form never needs the model: budget and period are given.
      const deterministic = body.deterministic === true || (!message.trim() && Number(body.budget) > 0);
      let intent = null;
      let ai = false;
      if (!deterministic) {
        if (!(await kvRate(env, ip))) return json({ ok: false, error: 'too many requests, try again in a minute' }, 429);
        try {
          intent = await withTimeout(readIntent(env, message, lang, body.history), 12000, 'intent');
          ai = !!intent;
        } catch (e) { intent = null; }
      }
      if (!intent) intent = parseIntentLocal(message);
      // reinforce with plain words, so a follow-up works whatever the model returns
      intent = reinforce(intent, message);
      const budget = Number((intent && intent.budget) || body.budget) || 0;
      const period = (intent && intent.period) || body.period || 'week';
      const avoid = Array.isArray(intent && intent.avoid) ? intent.avoid : [];
      const cheaper = !!(intent && intent.cheaper);
      const only_store = (intent && intent.only_store) || null;
      const add_groups = Array.isArray(intent && intent.add_groups) ? intent.add_groups : [];
      const drop_groups = Array.isArray(intent && intent.drop_groups) ? intent.drop_groups : [];
      const prev_ids = Array.isArray(body.prev_ids) ? body.prev_ids : [];
      const basket = buildBasket(snap.offers, { budget, period, avoid, cheaper, only_store, add_groups, drop_groups, prev_ids });
      basket.generated_at = snap.generated_at;
      if (!basket.budget) return json({ ok: true, ai, basket, summary: '', need_budget: true });
      if (!basket.items.length) {
        const cheapest = snap.offers.reduce((m, o) => (o.price > 0 && o.price < m ? o.price : m), Infinity);
        basket.cheapest = Number.isFinite(cheapest) ? cheapest : null;
      }
      let summary = '';
      if (ai) { try { summary = await withTimeout(writeSummary(env, basket, lang, message), 12000, 'summary'); } catch (e) { summary = ''; } }
      if (!summary) summary = fallbackSummary(basket, lang);
      await logRubi(env, { at: new Date().toISOString(), lang, q: ('basket: ' + (message || (budget + ' ' + period))).slice(0, 120), items: basket.items.length, model: ai, error: null, kind: 'basket' });
      return json({ ok: true, ai, basket, summary });
    }
    if (u.pathname === '/api/ai-test') {
      if (!env.RUN_KEY || u.searchParams.get('key') !== env.RUN_KEY) return new Response('forbidden', { status: 403 });
      const model = u.searchParams.get('model') || '@cf/qwen/qwen3-30b-a3b-fp8';
      try {
        const r = await env.AI.run(model, { messages: [{ role: 'user', content: 'Reply with the single word: ok' }], max_tokens: 20 });
        return json({ ok: true, model, response: r });
      } catch (e) {
        return json({ ok: false, model, error: String((e && e.message) || e), stack: String((e && e.stack) || '').slice(0, 300) });
      }
    }
    if (u.pathname === '/api/describe-debug') {
      if (!env.RUN_KEY || u.searchParams.get('key') !== env.RUN_KEY) return new Response('forbidden', { status: 403 });
      const snap = await env.DEALS.get(SNAPSHOT, 'json');
      const one = (snap.offers || []).filter((o) => !o.desc)[0];
      const r = await env.AI.run(MODEL_FOR_DEBUG, {
        messages: [
          { role: 'system', content: 'You describe supermarket products briefly and plainly.' },
          { role: 'user', content: 'Product name (Turkish supermarket): ' + one.title + '\nWrite one plain line in each language saying what the product is and what it is for. Reply with exactly three lines: AR: ... / EN: ... / TR: ...' },
        ],
        max_tokens: 160,
        temperature: 0.2,
      });
      return json({ ok: true, id: one.id, title: one.title, keys: Object.keys(r || {}), rawType: typeof r, raw: r, text: textOf(r) });
    }
    if (u.pathname === '/api/describe') {
      if (!env.RUN_KEY || u.searchParams.get('key') !== env.RUN_KEY) return new Response('forbidden', { status: 403 });
      const snap = await env.DEALS.get(SNAPSHOT, 'json');
      if (!snap || !snap.offers) return json({ ok: false, error: 'no snapshot' }, 503);
      const rounds = Math.min(parseInt(u.searchParams.get('rounds') || '1', 10), 6);
      const size = Math.min(parseInt(u.searchParams.get('size') || '6', 10), 10);
      let done = 0;
      for (let i = 0; i < rounds; i++) {
        const r = await describeBatch(env, snap.offers, size);
        done += r.done;
        if (!r.remaining || !r.done) break;
      }
      if (u.searchParams.get("debug") === "1") return json({ ok: true, done, raw: globalThis.__DEBUG_DESC || null });
      await env.DEALS.put(SNAPSHOT, JSON.stringify(snap));
      const remaining = snap.offers.filter((o) => !o.desc || !o.desc.ar || !o.desc.en || !o.desc.tr).length;
      return json({ ok: true, done, remaining, total: snap.offers.length });
    }
    if (u.pathname === '/api/describe-tick') {
      if (!env.RUN_KEY || u.searchParams.get('key') !== env.RUN_KEY) return new Response('forbidden', { status: 403 });
      const rounds = Math.min(parseInt(u.searchParams.get('rounds') || '6', 10), 12);
      const size = Math.min(parseInt(u.searchParams.get('size') || '8', 10), 10);
      const r = await describeTick(env, rounds, size);
      return json({ ok: true, ...r });
    }
    if (u.pathname === '/admin' || u.pathname.startsWith('/admin/')) {
      const { handleAdmin } = await import('./admin.js');
      return handleAdmin(req, env, u, env.RUN_KEY);
    }
    if (u.pathname === '/api/ingest-status.json') {
      const st = await env.DEALS.get('ingest:status', 'json');
      if (!st) return json({ ok: false, error: 'no runs recorded yet' }, 404);
      // Overdue: a chain whose publication day has passed with no successful run that day.
      // A catalogue day is a Turkish calendar day: judging it in UTC marks a run
      // that happened at 02:42 Istanbul as yesterday's and calls the chain overdue.
      const ist = (d) => new Date(d.toLocaleString('en-US', { timeZone: 'Europe/Istanbul' }));
      const now = new Date();
      const dow = ist(now).getUTCDay();
      const today = ist(now).toISOString().slice(0, 10);
      const chains = (st.chains || []).map((c) => {
        const dueToday = (c.days || []).includes(dow);
        const ranToday = c.last_ok_at && ist(new Date(c.last_ok_at)).toISOString().slice(0, 10) === today;
        return { ...c, overdue: Boolean(dueToday && !ranToday), stale_hours: c.last_ok_at ? Math.round((now - new Date(c.last_ok_at)) / 36e5) : null };
      });
      const hb = await env.DEALS.get('heartbeat', 'json');
      const deploy = await env.DEALS.get('deploy:last', 'json');
      return json({
        ok: true, updated_at: st.updated_at, published_at: deploy ? deploy.at : null, deploy: deploy || null,
        heartbeat: hb ? hb.at : null,
        chains, overdue: chains.filter((c) => c.overdue).map((c) => c.chain), runs: (st.runs || []).slice(-20),
      });
    }
    if (u.pathname === '/api/ask' && req.method === 'POST') {
      // Every question can reach the model, so it is limited like the basket is:
      // a cheap per-isolate counter first, then a shared KV counter.
      const ip = req.headers.get('cf-connecting-ip') || 'unknown';
      if (!rateOk(ip)) return json({ ok: false, error: 'too many requests' }, 429);
      if (!(await kvRate(env, ip, 12, 60, 'rla'))) return json({ ok: false, error: 'too many requests, try again in a minute' }, 429);
      let body;
      try { body = await req.json(); } catch { return json({ ok: false, error: 'bad json' }, 400); }
      const snap = await env.DEALS.get(SNAPSHOT, 'json');
      if (!snap || !snap.offers || !snap.offers.length) return json({ ok: false, error: 'no snapshot yet' }, 503);
      snap.offers = liveOffers(snap);
      const lang = ['ar', 'en', 'tr'].includes(body.lang) ? body.lang : 'en';
      const question = String(body.message || '').slice(0, 300);
      if (!question) return json({ ok: false, error: 'empty question' }, 400);
      try {
        const res = await ask(env, snap, question, lang, body.history, Array.isArray(body.prev_ids) ? body.prev_ids.slice(0, 12) : []);
        await logRubi(env, { at: new Date().toISOString(), lang, q: question.slice(0, 120), items: res.items.length, model: Boolean(res.model), error: res.modelError || null });
        return json({ ok: true, mode: 'answer', answer: res.answer, items: res.items, model: Boolean(res.model), generated_at: snap.generated_at });
      } catch (e) {
        return json({ ok: false, error: String((e && e.message) || e) }, 500);
      }
    }
    if (u.pathname === '/api/run') {
      if (!env.RUN_KEY || u.searchParams.get('key') !== env.RUN_KEY) return new Response('forbidden', { status: 403 });
      const steps = Math.min(parseInt(u.searchParams.get('steps') || '1', 10), 10);
      const r = await tick(env, steps);
      return new Response(JSON.stringify(r), { headers: { ...CORS, 'Content-Type': 'application/json' } });
    }
    // An API path must never answer 200 with HTML or prose: a monitor reading it
    // would call a missing endpoint healthy.
    if (u.pathname.startsWith('/api/')) {
      return json({ ok: false, error: 'unknown endpoint', path: u.pathname }, 404);
    }
    return new Response('Aktüel Vitrin refresh API. See /api/meta.json', { headers: CORS });
  },
};

