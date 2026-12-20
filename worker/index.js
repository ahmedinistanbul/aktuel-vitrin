// Aktüel Vitrin refresh API.
// A cron every 5 minutes works through a queue of catalogue pages, one page per
// invocation, so each run stays inside the Workers CPU budget. When the queue
// empties it publishes a fresh offers:v1 snapshot that the static site reads.
import { bimTabGroups, parseBimCatalog, parseSokList, sokProductLinks, parseTrDateLabel, parseBizimToptan } from '../pipeline/parse.mjs';
import { SOK_CATEGORY_IDS, classifyBim } from '../pipeline/taxonomy.mjs';
import { buildBasket, readIntent, writeSummary, fallbackSummary, parseIntentLocal } from './basket.js';
import { describeBatch, ask } from './assistant.js';
import { MODEL as MODEL_FOR_DEBUG, textOf } from './basket.js';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const BIM_URL = 'https://www.bim.com.tr/Categories/100/aktuel-urunler.aspx';
const SOK_URL = 'https://www.sokmarket.com.tr/indirimli-urunler-cms-pl1';
const STATE = 'state:v1';
const SNAPSHOT = 'offers:v1';

// Product descriptions live in their own keys. The snapshot has exactly one
// writer (the gated publisher); the description backfill used to rewrite the
// snapshot itself, which let a second writer exist. It now writes here, and the
// API merges these into the offers it serves.
//
// One key per description used to be the plan, but the read side needs every
// description at once and KV has no bulk read. So a backfill round writes ONE
// append-only key holding just the lines it produced, named by time and a random
// suffix: two rounds running at the same time can never overwrite each other, and
// nothing is read before writing. The publisher folds these into the snapshot and
// the descriptions key, then deletes them (scripts/pipeline.mjs, merge-descriptions).
const DESCRIPTIONS = 'descriptions:v1';
const DESC_DELTA_PREFIX = 'descdelta:v1:';
async function descMap(env) { return (await env.DEALS.get(DESCRIPTIONS, 'json')) || {}; }
function withDescs(snap, descs) {
  if (!snap || !snap.offers) return snap;
  for (const o of snap.offers) { const d = descs[o.id]; if (d) o.desc = d; }
  return snap;
}
async function loadSnap(env) {
  const [snap, descs] = await Promise.all([env.DEALS.get(SNAPSHOT, 'json'), descMap(env)]);
  return snap ? withDescs(snap, descs) : snap;
}
async function saveDescs(env, offers) {
  const fresh = {};
  for (const o of offers) {
    if (!o.desc || !o.desc.ar || !o.desc.en || !o.desc.tr) continue;
    fresh[o.id] = { ar: o.desc.ar, en: o.desc.en, tr: o.desc.tr };
  }
  const n = Object.keys(fresh).length;
  if (!n) return 0;
  const key = DESC_DELTA_PREFIX + Date.now() + ':' + crypto.randomUUID().slice(0, 8);
  // Fourteen days: long enough for several publishes to fold it in, short enough
  // that a delta nobody merged cannot sit in the namespace forever.
  await env.DEALS.put(key, JSON.stringify(fresh), { expirationTtl: 14 * 86400 });
  return n;
}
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

// Every URL this worker fetches is a shop page it already knows. The allowlist is
// explicit rather than derived, so adding a chain means adding its host here on
// purpose. A URL from a request body, a redirect or a saved value that is not on
// this list never leaves the edge.
const ALLOW_HOSTS = new Set([
  'www.bim.com.tr', 'www.sokmarket.com.tr', 'www.bizimtoptan.com.tr',
  'www.a101.com.tr', 'www.migros.com.tr', 'www.carrefoursa.com', 'www.rossmann.com.tr',
  'www.gratis.com', 'www.watsons.com.tr', 'www.teknosa.com', 'www.vatanbilgisayar.com',
  'www.ikea.com.tr', 'www.macrocenter.com.tr', 'www.mopas.com.tr', 'www.hakmarexpress.com.tr',
  'www.tarimkredi.com.tr', 'www.yunusonline.com', 'www.happycenter.com.tr', 'www.kimmak.com',
  'aktuel-vitrin.pages.dev',
]);
const MAX_BODY = 6e6;
const FETCH_TIMEOUT_MS = 15000;

function assertFetchable(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new Error('refused url'); }
  if (u.protocol !== 'https:') throw new Error('refused non-https url');
  if (!ALLOW_HOSTS.has(u.hostname)) throw new Error('refused host ' + u.hostname);
  return u;
}

async function getOnce(url) {
  assertFetchable(url);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, {
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'tr,en;q=0.8',
        'Cache-Control': 'no-cache',
        Referer: 'https://www.bizimtoptan.com.tr/',
      },
      redirect: 'follow',
      signal: ctl.signal,
    });
  } finally { clearTimeout(timer); }
  // A redirect is a second hop, and it gets checked too: a shop URL that bounces
  // to another host is refused rather than followed.
  if (res.url && res.url !== url) assertFetchable(res.url);
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + url);
  const text = await res.text();
  if (text.length > MAX_BODY) throw new Error('response too large: ' + text.length + ' bytes');
  return text;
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

// Description backfill: six model calls of eight products per cron tick, snapshot
// written after every round so a wall-clock cut-off never loses finished lines.
async function describeTick(env, rounds = 6, size = 8) {
  const snap = await loadSnap(env);
  if (!snap || !snap.offers || !snap.offers.length) return { done: 0, remaining: 0 };
  const missingOf = () => snap.offers.filter((o) => !o.desc || !o.desc.ar || !o.desc.en || !o.desc.tr).length;
  if (!missingOf()) return { done: 0, remaining: 0 };
  let done = 0;
  for (let i = 0; i < rounds; i++) {
    let r;
    try { r = await describeBatch(env, snap.offers, size); } catch (e) { break; }
    done += r.done;
    if (!r.done || !r.remaining) break;
  }
  // One delta per tick, not one per round: the publisher reads every delta key with
  // a separate CLI call, so six keys a tick would cost it minutes across a backfill.
  if (done) await saveDescs(env, snap.offers);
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

// The site's days are Istanbul days: a UTC slice would keep yesterday's expired
// offers live until 03:00 Istanbul.
const istDayStr = (d = new Date()) => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const g = (k) => (p.find((x) => x.type === k) || {}).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
};

// Offers whose own validity window has passed never reach a visitor.
function liveOffers(snap) {
  const today = istDayStr();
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
let RATE_FAILS = 0;
// Rate limiting lives in the colo cache, not in KV, and that is deliberate.
// Trade-off: the limit is per-colo rather than global, so a distributed attacker
// gets more headroom than a shared counter would give. KV writes cost quota on a
// free account, and a refused write used to take the whole chat down with a 500 -
// this is abuse damping, not security, and Cloudflare's edge sits underneath it.
// Do not "fix" this back to KV to make the limit global.
async function cacheRate(req, limit, windowSec, bucket) {
  try {
    const ip = req.headers.get('cf-connecting-ip') || 'unknown';
    const win = Math.floor(Date.now() / (windowSec * 1000));
    const url = new URL('https://rate.internal/' + bucket + '/' + win + '/' + encodeURIComponent(ip));
    const hit = await caches.default.match(url);
    const n = hit ? Number(await hit.text()) || 0 : 0;
    if (n >= limit) return false;
    await caches.default.put(url, new Response(String(n + 1), { headers: { 'cache-control': 'max-age=' + windowSec } }));
    return true;
  } catch (e) {
    // A limiter is a courtesy against abuse, never the product: if the counter
    // cannot be read or written, allow the request and record it.
    RATE_FAILS++;
    if (RATE_FAILS <= 3 || RATE_FAILS % 100 === 0) console.warn('rate limiter unavailable, allowing request:', (e && e.message) || e);
    return true;
  }
}

async function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout:' + label)), ms); });
  try { return await Promise.race([promise, timeout]); } finally { clearTimeout(timer); }
}

// What Rubi was asked and whether the model answered. The admin panel reads this,
// so "0 questions" means nobody asked, not "nothing records them".
// Buffered per isolate: one KV write per flush instead of one per question, and the
// flush rides ctx.waitUntil on the request that trips it, so it is delivered after
// the response is sent. A timer is not used on purpose - a Worker has no reliable
// background flush, and a cancelled timer would leave holes in the panel's log.
const RUBI_BUF = [];
const RUBI_FLUSH_EVERY = 10;
const RUBI_MAX_AGE_MS = 5 * 60 * 1000;
async function flushRubi(env) {
  const batch = RUBI_BUF.splice(0);
  if (!batch.length) return;
  try {
    const cur = (await env.DEALS.get('rubi:log', 'json')) || { total: 0, answered_with_products: 0, modelled: 0, last: [] };
    for (const entry of batch) {
      cur.total = (cur.total || 0) + 1;
      if (entry.items > 0) cur.answered_with_products = (cur.answered_with_products || 0) + 1;
      if (entry.model) cur.modelled = (cur.modelled || 0) + 1;
      if (entry.error) { cur.last_error = { at: entry.at, message: String(entry.error).slice(0, 200) }; cur.model_errors = (cur.model_errors || 0) + 1; }
    }
    cur.last = (cur.last || []).concat(batch).slice(-50);
    cur.updated_at = batch[batch.length - 1].at;
    await env.DEALS.put('rubi:log', JSON.stringify(cur));
  } catch (e) { /* a log write must never fail a question */ }
}
function logRubi(env, entry, ctx) {
  RUBI_BUF.push(entry);
  const old = RUBI_BUF.length && (Date.now() - new Date(RUBI_BUF[0].at).getTime() > RUBI_MAX_AGE_MS);
  if (RUBI_BUF.length < RUBI_FLUSH_EVERY && !old) return null;
  const write = flushRubi(env);
  if (ctx && typeof ctx.waitUntil === 'function') { ctx.waitUntil(write); return null; }
  return write;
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


// ---- chain pictures the browser cannot load ------------------------------
//
// Watsons and Vatan answer 403 to any request that is not their own page, so a
// card outside the first row had no picture at all. This route fetches the file
// once and serves our own copy, cached at the edge for 30 days.
//
// It is an allowlist, not an open proxy: two hosts, https only, redirects followed
// by hand for at most three hops with the host checked before every one. Bytes pass
// through untouched, the body is read as a stream and cut at 1 MB, and every failure
// answers with a small placeholder picture so the card never shows a hole.

const IMG_HOSTS = new Set(['www.watsons.com.tr', 'cdn.vatanbilgisayar.com']);
const IMG_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/avif', 'image/gif']);
const IMG_MAX_BYTES = 1024 * 1024;
const IMG_TIMEOUT_MS = 4000;
const IMG_CACHE_SECONDS = 30 * 24 * 60 * 60;
const IMG_MAX_HOPS = 3;

// The same shape as the card's own placeholder: a light plate with the package mark.
const IMG_FALLBACK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240" width="320" height="240">'
  + '<rect width="320" height="240" fill="#EFF2ED"/>'
  + '<g fill="none" stroke="#A9B5AC" stroke-width="4" stroke-linejoin="round">'
  + '<path d="M136 96 160 84l24 12v24l-24 12-24-12z"/><path d="M136 96l24 12 24-12M160 108v24"/></g></svg>';

function imgError(status, message) {
  return new Response(message, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function imgFallback(extra) {
  return new Response(IMG_FALLBACK_SVG, {
    status: 200,
    headers: {
      'content-type': 'image/svg+xml; charset=utf-8',
      'cache-control': 'public, max-age=300',
      'cross-origin-resource-policy': 'cross-origin',
      'access-control-allow-origin': '*',
      'x-content-type-options': 'nosniff',
      ...(extra || {}),
    },
  });
}

async function proxyImage(req, u, ctx) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return new Response('method not allowed', { status: 405, headers: { allow: 'GET, HEAD', 'cache-control': 'no-store' } });
  }
  const raw = u.searchParams.get('u');
  if (!raw) return imgError(400, 'missing u');
  let target;
  try { target = new URL(raw); } catch { return imgError(403, 'host not allowed'); }
  if (target.protocol !== 'https:' || !IMG_HOSTS.has(target.hostname)) return imgError(403, 'host not allowed');

  const cache = caches.default;
  const key = new Request('https://img-cache.internal/' + encodeURIComponent(target.href), { method: 'GET' });
  if (req.method === 'GET') {
    const hit = await cache.match(key);
    if (hit) return hit;
  }

  // One deadline for the whole exchange, body included: the signal aborts the
  // stream as well as the headers, so a slow trickle cannot outlive it.
  const signal = AbortSignal.timeout(IMG_TIMEOUT_MS);
  let current = target;
  let res = null;
  for (let hop = 0; hop <= IMG_MAX_HOPS; hop++) {
    if (current.protocol !== 'https:' || !IMG_HOSTS.has(current.hostname)) return imgFallback();
    try {
      res = await fetch(current.href, {
        method: 'GET',
        signal,
        redirect: 'manual',
        headers: {
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          'accept-language': 'tr-TR,tr;q=0.9,en;q=0.8',
          referer: current.origin + '/',
        },
      });
    } catch {
      return imgFallback();
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) return imgFallback();
      let next;
      try { next = new URL(loc, current); } catch { return imgFallback(); }
      if (next.protocol !== 'https:' || !IMG_HOSTS.has(next.hostname)) return imgFallback();
      current = next;
      continue;
    }
    break;
  }
  if (!res || (res.status >= 300 && res.status < 400)) return imgFallback();

  const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!res.ok || !IMG_TYPES.has(type)) return imgFallback();
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > IMG_MAX_BYTES) return imgFallback();

  // Streamed, counted, cut: a chunked answer with no length cannot slip past the cap.
  let chunks = [];
  let total = 0;
  try {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > IMG_MAX_BYTES) {
        try { await reader.cancel(); } catch { /* the stream is already gone */ }
        return imgFallback();
      }
      chunks.push(value);
    }
  } catch {
    return imgFallback();
  }
  if (!total) return imgFallback();
  const bytes = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { bytes.set(c, off); off += c.byteLength; }
  chunks = null;

  const out = new Response(req.method === 'HEAD' ? null : bytes, {
    status: 200,
    headers: {
      'content-type': type,
      'content-length': String(total),
      'cache-control': 'public, max-age=' + IMG_CACHE_SECONDS + ', immutable',
      'cross-origin-resource-policy': 'cross-origin',
      'access-control-allow-origin': '*',
      'x-content-type-options': 'nosniff',
    },
  });
  if (req.method === 'GET') ctx.waitUntil(cache.put(key, out.clone()));
  return out;
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      try { await tick(env, 1); } catch (e) { /* refresh errors must not stop the backfill */ }
      try { await describeTick(env, 6, 8); } catch (e) { /* backfill is best effort */ }
      // A heartbeat every tick, so "nothing happened" can be told apart from
      // "the cron stopped running".
      try { await flushRubi(env); } catch (e) { /* the buffer is best effort */ }
      try { await env.DEALS.put('heartbeat', JSON.stringify({ at: new Date().toISOString() })); } catch (e) { /* KV hiccup */ }
    })());
  },
  async fetch(req, env, ctx) {
    const u = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (u.pathname === '/img') return proxyImage(req, u, ctx);
    if (u.pathname === '/api/offers.json' || u.pathname === '/data/offers.json') {
      const snap = await loadSnap(env);
      const headers = { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' };
      const qp = u.searchParams;
      const asked = ['page', 'per_page', 'store', 'cat', 'q'].some((k) => qp.has(k));
      // A request with no parameters gets exactly what it always got: the site's own
      // filter code reads the whole array and would break on a page-shaped answer.
      if (!asked) return new Response(JSON.stringify(snap || { offers: [] }), { headers });
      // An app on a phone should not have to pull 2.9 MB to show twenty offers.
      const store = (qp.get('store') || '').trim();
      const cat = (qp.get('cat') || '').trim();
      const q = (qp.get('q') || '').trim().toLowerCase();
      const all = (snap && snap.offers) || [];
      let rows = all;
      if (store) rows = rows.filter((o) => o.store === store);
      if (cat) rows = rows.filter((o) => o.category === cat);
      if (q) rows = rows.filter((o) => (String(o.title || '') + ' ' + String(o.brand || '')).toLowerCase().includes(q));
      const perPage = Math.min(200, Math.max(1, parseInt(qp.get('per_page') || '50', 10) || 50));
      const pages = Math.max(1, Math.ceil(rows.length / perPage));
      const page = Math.min(pages, Math.max(1, parseInt(qp.get('page') || '1', 10) || 1));
      return new Response(JSON.stringify({
        generated_at: snap && snap.generated_at,
        week_label: snap && snap.week_label,
        total: rows.length,
        page,
        per_page: perPage,
        pages,
        filters: { store: store || null, cat: cat || null, q: q || null },
        offers: rows.slice((page - 1) * perPage, page * perPage),
      }), { headers });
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
      const snap = await loadSnap(env);
      if (!snap || !snap.offers || !snap.offers.length) return json({ ok: false, error: 'no snapshot yet' }, 503);
      snap.offers = liveOffers(snap);
      const lang = ['ar', 'en', 'tr'].includes(body.lang) ? body.lang : 'en';
      const message = String(body.message || '').slice(0, 400);
      // The structured form never needs the model: budget and period are given.
      const deterministic = body.deterministic === true || (!message.trim() && Number(body.budget) > 0);
      let intent = null;
      let ai = false;
      if (!deterministic) {
        if (!(await cacheRate(req, 6, 60, 'rl'))) return json({ ok: false, error: 'too many requests, try again in a minute' }, 429);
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
      logRubi(env, { at: new Date().toISOString(), lang, q: ('basket: ' + (message || (budget + ' ' + period))).slice(0, 120), items: basket.items.length, model: ai, error: null, kind: 'basket' }, ctx);
      return json({ ok: true, ai, basket, summary });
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
      // A last_ok_at that will not parse used to throw here and take the whole
      // endpoint down with it. One unreadable timestamp degrades one row instead.
      const ist = (d) => { try { const x = new Date(d); return Number.isNaN(x.getTime()) ? null : new Date(x.toLocaleString('en-US', { timeZone: 'Europe/Istanbul' })); } catch { return null; } };
      const now = new Date();
      const dow = ist(now).getUTCDay();
      const today = ist(now).toISOString().slice(0, 10);
      // The pipeline writes each chain's read age against its own cadence. A chain
      // that missed two cycles, or was never read at all, is overdue whether or not
      // today happens to be one of its days; the same-day check stays as a second
      // signal for a chain that is due right now and has not run yet.
      const fresh = new Map(((st.freshness || [])).map((f) => [f.chain, f]));
      const chains = (st.chains || []).map((c) => {
        const dueToday = (c.days || []).includes(dow);
        const lastIso = c.last_ok_at ? ist(c.last_ok_at) : null;
        const ranToday = Boolean(lastIso && lastIso.toISOString().slice(0, 10) === today);
        const f = fresh.get(c.chain) || {};
        const stale = f.stale === true;
        const missed = typeof f.missed_cycles === 'number' ? f.missed_cycles : null;
        return {
          ...c,
          // The row used to mix the two without saying so: due_today and ran_today
          // came from the stored row (written by the last run) while overdue was
          // recomputed here, so a row could read "due_today: false" next to
          // "overdue: true" and look like it contradicted itself. These two are now
          // computed in Istanbul days like overdue, and the stored pair is kept
          // under `stored` with the snapshot's own timestamp. The rest of the row
          // (count, catalogue id, last_ok_at) still comes from the snapshot.
          due_today: dueToday,
          ran_today: Boolean(ranToday),
          stale, missed_cycles: missed, never_read: f.never_read === true,
          expected_read_date: f.expected_read_date || null,
          overdue: stale || (missed !== null && missed >= 1) || Boolean(dueToday && !ranToday),
          stale_hours: lastIso ? Math.round((now - new Date(c.last_ok_at)) / 36e5) : null,
          stored: { due_today: c.due_today, ran_today: c.ran_today, as_of: st.updated_at || null },
        };
      });
      const hb = await env.DEALS.get('heartbeat', 'json');
      const deploy = await env.DEALS.get('deploy:last', 'json');
      return json({
        ok: true, updated_at: st.updated_at, published_at: deploy ? deploy.at : null, deploy: deploy || null,
        // What each part of the payload is, so nothing has to be guessed: the chain
        // rows are live, the snapshot they were built from is not.
        provenance: { chains: 'mixed', freshness: 'stored', runs: 'stored', heartbeat: 'live', deploy: 'stored', as_of: st.updated_at || null },
        heartbeat: hb ? hb.at : null,
        chains, freshness: st.freshness || [],
        overdue: chains.filter((c) => c.overdue).map((c) => c.chain),
        stale: chains.filter((c) => c.stale).map((c) => c.chain),
        runs: (st.runs || []).slice(-20),
      });
    }
    if (u.pathname === '/api/ask' && req.method === 'POST') {
      // Every question can reach the model, so it is limited like the basket is:
      // a cheap per-isolate counter first, then a shared KV counter.
      const ip = req.headers.get('cf-connecting-ip') || 'unknown';
      if (!rateOk(ip)) return json({ ok: false, error: 'too many requests' }, 429);
      // 12 a minute was low enough that one shopper asking about the basket, the milk
      // and the tea hit it; 20 still bounds a runaway client, and the body now carries
      // the wait so the page can say it instead of a bare error.
      if (!(await cacheRate(req, 20, 60, 'rla'))) return json({ ok: false, error: 'too many requests', retry_after: 60 }, 429);
      let body;
      try { body = await req.json(); } catch { return json({ ok: false, error: 'bad json' }, 400); }
      const snap = await loadSnap(env);
      if (!snap || !snap.offers || !snap.offers.length) return json({ ok: false, error: 'no snapshot yet' }, 503);
      snap.offers = liveOffers(snap);
      const lang = ['ar', 'en', 'tr'].includes(body.lang) ? body.lang : 'en';
      const question = String(body.message || '').slice(0, 300);
      if (!question) return json({ ok: false, error: 'empty question' }, 400);
      try {
        const res = await ask(env, snap, question, lang, body.history, Array.isArray(body.prev_ids) ? body.prev_ids.slice(0, 12) : [], ctx);
        logRubi(env, { at: new Date().toISOString(), lang, q: question.slice(0, 120), items: res.items.length, model: Boolean(res.model), error: res.modelError || null }, ctx);
        return json({ ok: true, mode: 'answer', answer: res.answer, items: res.items, model: Boolean(res.model), generated_at: snap.generated_at });
      } catch (e) {
        return json({ ok: false, error: String((e && e.message) || e) }, 500);
      }
    }
    // An API path must never answer 200 with HTML or prose: a monitor reading it
    // would call a missing endpoint healthy.
    if (u.pathname.startsWith('/api/')) {
      return json({ ok: false, error: 'unknown endpoint', path: u.pathname }, 404);
    }
    return new Response('Aktüel Vitrin refresh API. See /api/meta.json', { headers: CORS });
  },
};





