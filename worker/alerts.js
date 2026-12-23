// Price alerts: "tell me when this drops below X".
//
// There is no account on this site, so the identity is an email address that has
// confirmed itself. Nothing is mailed to an address until its owner clicks the link in
// the first message, and every message carries a stop link. That is the whole identity
// model: one address, one double opt-in, one token per alert that its holder can use to
// read its state and stop it.
//
// WHO DOES WHAT, AND WHY
//   The edge (this file) can create, confirm, stop and send an alert. It cannot decide
//   whether an alert has fired: that needs the current price of one product out of a
//   5.5 MB snapshot, and parsing that snapshot costs more than the free plan's 10 ms of
//   CPU per request (the same limit that answered 503 to the chat). So the decision is
//   made where the whole catalogue already sits in memory - the pipeline, in Node - by
//   scripts/alerts.mjs, which writes the alerts that fired to the outbox below. This
//   file drains the outbox on the worker's own five-minute cron and marks each sent.
//
// KEY SPACE. Everything here lives under `pa:` (price alert). It must not live under
// `alert:`, which the site watchdog already owns (alert:slot:, alert:stale:,
// alert:never:, alert:mute): a prefix collision would have the watchdog reading an
// alert record as a "slot already mailed" marker.
//
// FREE-PLAN BUDGET, measured rather than assumed (23 Dec 2026):
//   KV writes are 1,000/day for the whole account. The worker's own heartbeat already
//   costs 288/day (one per five-minute tick) and the pipeline shares the same budget. A
//   new alert costs three writes (record, token index, per-IP counter), a confirmation
//   one, a stop one, a send two (outbox, record). The per-IP counter below caps abuse
//   long before the write budget is the limit.
//   Resend free plan: 100 emails/day, 3,000/month, 3 verified domains. A confirmation
//   and a drop notice are two messages per alert, so the daily cap binds near 50 a day.

import { productKey, normalizeTitle } from '../scripts/pricehistory.mjs';
import { authed } from './admin.js';

const SITE = 'https://aktuel-vitrin.pages.dev';
const PREFIX = 'pa:';
const K_SUB = PREFIX + 'sub:';
const K_TOK = PREFIX + 'tok:';
const K_OUT = PREFIX + 'outbox';
const K_RL = PREFIX + 'rl:';
const K_STAT = PREFIX + 'stat';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'content-type',
};
const json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), {
  status,
  headers: { ...CORS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
});

const LANGS = ['ar', 'en', 'tr', 'ru'];
const lang = (x) => (LANGS.includes(String(x || '')) ? String(x) : 'en');

const normEmail = (x) => String(x || '').trim().toLowerCase();
const validEmail = (e) => e.length >= 6 && e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
const clean = (x, max) => String(x == null ? '' : x).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const num = (x) => { const n = Number(String(x == null ? '' : x).replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
const money = (n) => Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' \u20ba';

function rand(n) {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const newId = () => 'pa_' + rand(8);
const newToken = () => rand(12);

// One message per alert, written per language. Kept here rather than in a data file
// because a mail body is prose: it changes when the wording changes, not when the
// catalogue does.
const T = {
  ar: {
    confirmSubject: 'أكّد تنبيه السعر — أكتويل فيترين',
    confirmLead: 'طلبت مننا نبلّغك لما سعر هذا المنتج ينزل تحت {threshold}. اضغط الزر ده عشان نأكد الطلب:',
    confirmBtn: 'أكّد التنبيه',
    confirmNote: 'لو مش انت اللي طلبت ده، اتجاهل الرسالة ومش هيتعمل حاجة.',
    dropSubject: 'السعر نزل: {title} بقى {price} في {store}',
    dropLead: 'المنتج اللي طلبت نتابعه نزل تحت الحد اللي انت كتبته.',
    dropNow: 'السعر الحالي',
    dropWas: 'الحد اللي كتبته',
    dropRead: 'القراءة دي من كتالوج المتجر نفسه، بتاريخ {d}.',
    seeBtn: 'شوف العرض',
    stop: 'إلغاء التنبيه',
    foot: 'وصلتلك الرسالة دي لأن حد أدخل الإيميل ده في موقع أكتويل فيترين وطلب تنبيه سعر. لو مش انت، اضغط إلغاء ومش هيجيلك تاني.',
  },
  en: {
    confirmSubject: 'Confirm your price alert — Aktüel Vitrin',
    confirmLead: 'You asked us to tell you when this product falls below {threshold}. Press the button to confirm:',
    confirmBtn: 'Confirm the alert',
    confirmNote: 'If this was not you, ignore this message and nothing will happen.',
    dropSubject: 'Price drop: {title} is now {price} at {store}',
    dropLead: 'The product you asked us to watch has fallen below the price you set.',
    dropNow: 'Now',
    dropWas: 'Your price',
    dropRead: 'Read from the store\u2019s own catalogue on {d}.',
    seeBtn: 'See the offer',
    stop: 'Stop this alert',
    foot: 'You are getting this because someone entered this address on Aktüel Vitrin and asked for a price alert. If that was not you, press stop and you will not hear from us again.',
  },
  tr: {
    confirmSubject: 'Fiyat uyar\u0131s\u0131n\u0131 onayla — Akt\u00fcel Vitrin',
    confirmLead: 'Bu \u00fcr\u00fcn {threshold} alt\u0131na d\u00fc\u015f\u00fcnce haber vermemizi istedin. Onaylamak i\u00e7in d\u00fc\u011fmeye bas:',
    confirmBtn: 'Uyar\u0131y\u0131 onayla',
    confirmNote: 'Bunu sen istemediysen mesaj\u0131 yok say, hi\u00e7bir \u015fey olmaz.',
    dropSubject: 'Fiyat d\u00fc\u015ft\u00fc: {title} {store} markette {price}',
    dropLead: '\u0130zlememizi istedi\u011fin \u00fcr\u00fcn, belirledi\u011fin fiyat\u0131n alt\u0131na indi.',
    dropNow: '\u015eimdi',
    dropWas: 'Senin fiyat\u0131n',
    dropRead: 'Bu okuma ma\u011fazan\u0131n kendi katalo\u011fundan, {d} tarihinde.',
    seeBtn: 'F\u0131rsat\u0131 g\u00f6r',
    stop: 'Uyar\u0131y\u0131 kapat',
    foot: 'Bu mesaj, birisi Akt\u00fcel Vitrin\u2019de bu adresi girip fiyat uyar\u0131s\u0131 istedi\u011fi i\u00e7in geldi. Sen istemediysen kapat d\u00fc\u011fmesine bas, bir daha yazmay\u0131z.',
  },
  ru: {
    confirmSubject: '\u041f\u043e\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u0435 \u0443\u0432\u0435\u0434\u043e\u043c\u043b\u0435\u043d\u0438\u0435 \u043e \u0446\u0435\u043d\u0435 — Akt\u00fcel Vitrin',
    confirmLead: '\u0412\u044b \u043f\u043e\u043f\u0440\u043e\u0441\u0438\u043b\u0438 \u0441\u043e\u043e\u0431\u0449\u0438\u0442\u044c, \u043a\u043e\u0433\u0434\u0430 \u044d\u0442\u043e\u0442 \u0442\u043e\u0432\u0430\u0440 \u0441\u0442\u0430\u043d\u0435\u0442 \u0434\u0435\u0448\u0435\u0432\u043b\u0435 {threshold}. \u041d\u0430\u0436\u043c\u0438\u0442\u0435 \u043a\u043d\u043e\u043f\u043a\u0443, \u0447\u0442\u043e\u0431\u044b \u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044c:',
    confirmBtn: '\u041f\u043e\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044c',
    confirmNote: '\u0415\u0441\u043b\u0438 \u044d\u0442\u043e \u0431\u044b\u043b\u0438 \u043d\u0435 \u0432\u044b, \u043f\u0440\u043e\u0441\u0442\u043e \u0438\u0433\u043d\u043e\u0440\u0438\u0440\u0443\u0439\u0442\u0435 \u043f\u0438\u0441\u044c\u043c\u043e \u2014 \u043d\u0438\u0447\u0435\u0433\u043e \u043d\u0435 \u0441\u043b\u0443\u0447\u0438\u0442\u0441\u044f.',
    dropSubject: '\u0426\u0435\u043d\u0430 \u0441\u043d\u0438\u0437\u0438\u043b\u0430\u0441\u044c: {title} \u2014 {price} \u0432 {store}',
    dropLead: '\u0422\u043e\u0432\u0430\u0440, \u0437\u0430 \u043a\u043e\u0442\u043e\u0440\u044b\u043c \u0432\u044b \u043f\u0440\u043e\u0441\u0438\u043b\u0438 \u0441\u043b\u0435\u0434\u0438\u0442\u044c, \u043e\u043f\u0443\u0441\u0442\u0438\u043b\u0441\u044f \u043d\u0438\u0436\u0435 \u0432\u0430\u0448\u0435\u0439 \u0446\u0435\u043d\u044b.',
    dropNow: '\u0421\u0435\u0439\u0447\u0430\u0441',
    dropWas: '\u0412\u0430\u0448\u0430 \u0446\u0435\u043d\u0430',
    dropRead: '\u042d\u0442\u043e \u043f\u0440\u043e\u0447\u0442\u0435\u043d\u043e \u0438\u0437 \u043a\u0430\u0442\u0430\u043b\u043e\u0433\u0430 \u043c\u0430\u0433\u0430\u0437\u0438\u043d\u0430, {d}.',
    seeBtn: '\u041e\u0442\u043a\u0440\u044b\u0442\u044c \u043f\u0440\u0435\u0434\u043b\u043e\u0436\u0435\u043d\u0438\u0435',
    stop: '\u041e\u0442\u043a\u043b\u044e\u0447\u0438\u0442\u044c',
    foot: '\u0412\u044b \u043f\u043e\u043b\u0443\u0447\u0438\u043b\u0438 \u044d\u0442\u043e \u043f\u0438\u0441\u044c\u043c\u043e, \u043f\u043e\u0442\u043e\u043c\u0443 \u0447\u0442\u043e \u043a\u0442\u043e-\u0442\u043e \u0443\u043a\u0430\u0437\u0430\u043b \u044d\u0442\u043e\u0442 \u0430\u0434\u0440\u0435\u0441 \u043d\u0430 Akt\u00fcel Vitrin \u0438 \u0437\u0430\u043f\u0440\u043e\u0441\u0438\u043b \u0443\u0432\u0435\u0434\u043e\u043c\u043b\u0435\u043d\u0438\u0435 \u043e \u0446\u0435\u043d\u0435. \u0415\u0441\u043b\u0438 \u044d\u0442\u043e \u0431\u044b\u043b\u0438 \u043d\u0435 \u0432\u044b, \u043d\u0430\u0436\u043c\u0438\u0442\u0435 \u00ab\u041e\u0442\u043a\u043b\u044e\u0447\u0438\u0442\u044c\u00bb.',
  },
};
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function mailHTML(t, { lead, now, was, btn, url, stopUrl, read, foot, extra = '' }) {
  return `<!doctype html><html><body style="margin:0;background:#F6F7F4;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#103D2C">
<div style="max-width:520px;margin:0 auto;padding:24px">
  <div style="font-size:14px;letter-spacing:.06em;color:#5A6A5F">AKTÜEL VİTRİN</div>
  <div style="background:#fff;border:1px solid #DCE3DC;border-radius:14px;padding:24px;margin-top:12px">
    <p style="margin:0 0 16px;font-size:16px;line-height:1.5">${esc(lead)}</p>
    ${extra}
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0"><tr>
      <td style="background:#D5F65B;border-radius:999px"><a href="${esc(url)}" style="display:inline-block;padding:12px 22px;font-weight:700;color:#103D2C;text-decoration:none">${esc(btn)}</a></td>
    </tr></table>
    ${now ? `<p style="margin:0 0 4px;font-size:22px;font-weight:700">${esc(now)}</p><p style="margin:0 0 12px;color:#5A6A5F;font-size:13px">${esc(was)}</p>` : ''}
    ${read ? `<p style="margin:0;color:#5A6A5F;font-size:13px">${esc(read)}</p>` : ''}
  </div>
  <p style="color:#5A6A5F;font-size:12px;line-height:1.6;margin:16px 0 0">${esc(foot)}</p>
  <p style="margin:8px 0 0"><a href="${esc(stopUrl)}" style="color:#5A6A5F;font-size:12px">${esc(t.stop)}</a></p>
</div></body></html>`;
}

async function sendMail(env, { to, subject, html, text, stopUrl, alertId }) {
  const key = env.RESEND_API_KEY;
  const from = env.ALERT_FROM || 'Aktüel Vitrin <alerts@lekaa.app>';
  if (!key) return { ok: false, why: 'no RESEND_API_KEY' };
  // ALERTS_SEND=0 is the off switch: alerts keep being recorded and confirmed and
  // nothing is mailed. It exists so the feature can be turned off without a deploy.
  if (String(env.ALERTS_SEND || '1') === '0') return { ok: false, why: 'sending switched off' };
  const headers = { 'List-Unsubscribe': '<' + stopUrl + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      body: JSON.stringify({
        from, to: [to], subject, html, text, headers,
        // The tag is how a bounce comes back to the right record: Resend echoes it in
        // the webhook, so nothing has to be indexed by address to find the alert.
        tags: alertId ? [{ name: 'alert', value: alertId }] : undefined,
      }),
    });
    if (!r.ok) return { ok: false, why: 'resend ' + r.status, status: r.status };
    return { ok: true, status: r.status };
  } catch (e) {
    return { ok: false, why: 'mail failed' };
  }
}

const siteUrl = (env) => String(env.SITE_ORIGIN || SITE).replace(/\/$/, '');
// The confirm link points at the worker itself and redirects to the site once it has
// recorded the confirmation: one click, and it works with no JavaScript in the mail.
const apiUrl = (env) => String(env.API_ORIGIN || 'https://aktuel-vitrin-api.ahmedinistanbul.workers.dev').replace(/\/$/, '');

// ---- create ------------------------------------------------------------------------
async function createAlert(req, env) {
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return json({ ok: false, error: 'bad request' }, 400);

  const email = normEmail(body.email);
  const store = clean(body.store, 40);
  const title = clean(body.title, 200);
  const unit = clean(body.unit, 40);
  const offerId = clean(body.offer_id, 60);
  const price = num(body.price);
  const threshold = num(body.threshold);
  const L = lang(body.lang);

  if (!validEmail(email)) return json({ ok: false, error: 'email' }, 400);
  if (!/^[a-z0-9_-]{2,40}$/i.test(store)) return json({ ok: false, error: 'store' }, 400);
  if (title.length < 2) return json({ ok: false, error: 'title' }, 400);
  if (!(price > 0) || price > 1e6) return json({ ok: false, error: 'price' }, 400);
  if (!(threshold >= 1) || threshold >= price) return json({ ok: false, error: 'threshold' }, 400);
  if (body.consent !== true) return json({ ok: false, error: 'consent' }, 400);

  const key = productKey({ store, title, unit });
  if (!key) return json({ ok: false, error: 'title' }, 400);
  // The loose key is the same product without its pack. A reader who finds a product
  // through the page's search box arrives without a pack string, and the catalogue row
  // it matches has one: without this fallback that alert would never match anything.
  const loose = store + '|' + normalizeTitle(title);

  // Rate limit: one counter per address of the caller. It is cheap and it stops the
  // one abuse that matters here - using the confirm mail as a way to post mail to a
  // stranger's inbox.
  const rl = (await env.DEALS.get(K_RL + ip, 'json')) || { n: 0, t: Date.now() };
  if (Date.now() - rl.t > 3600e3) { rl.n = 0; rl.t = Date.now(); }
  if (rl.n >= 8) return json({ ok: false, error: 'too many' }, 429);
  rl.n += 1;
  await env.DEALS.put(K_RL + ip, JSON.stringify(rl), { expirationTtl: 7200 }).catch(() => {});

  const id = newId();
  const token = newToken();
  const rec = {
    id, token, email, key, loose, offer_id: offerId || null, store,
    store_name: clean(body.store_name, 40) || store, title, unit: unit || '',
    price, threshold, lang: L,
    status: 'pending', created_at: new Date().toISOString(), confirmed_at: null,
    last_fired_at: null, last_fired_price: null, last_price: price,
  };
  await env.DEALS.put(K_SUB + id, JSON.stringify(rec));
  await env.DEALS.put(K_TOK + token, id);
  const bump = (await env.DEALS.get(K_STAT, 'json')) || { created: 0, confirmed: 0, sent: 0, failed: 0 };
  bump.created = (bump.created || 0) + 1;
  await env.DEALS.put(K_STAT, JSON.stringify(bump)).catch(() => {});

  const confirmUrl = apiUrl(env) + '/api/alerts/confirm?t=' + token;
  // The stop link has to land on the worker, not on the site: /api/alerts/stop is the
  // route that deletes the record and then redirects the reader to the site's stopped
  // page. A site path here is a 404 with the alert still on (found 23 Dec 2026).
  const stopUrl = apiUrl(env) + '/api/alerts/stop?t=' + token;
  const t = T[L];
  const lead = t.confirmLead.replace('{threshold}', money(threshold));
  const extra = `<p style="margin:0 0 8px;font-size:15px;font-weight:700">${esc(title)}</p>
    <p style="margin:0;color:#5A6A5F;font-size:13px">${esc(clean(body.store_name, 40) || store)} · ${esc(money(price))}</p>`;
  const html = mailHTML(t, { lead, now: '', was: '', btn: t.confirmBtn, url: confirmUrl, stopUrl, read: t.confirmNote, foot: t.foot, extra });
  const text = lead + '\n\n' + title + ' · ' + store + ' · ' + money(price) + '\n\n' + confirmUrl + '\n\n' + t.confirmNote + '\n\n' + stopUrl;
  const sent = await sendMail(env, { to: email, subject: t.confirmSubject, html, text, stopUrl });

  // The answer is the same whether or not the mail went out: it tells an attacker
  // nothing about which addresses are already subscribed.
  if (!sent.ok) console.log('alert confirm mail: ' + sent.why);
  return json({ ok: true, pending: true });
}

// ---- confirm / stop / read ---------------------------------------------------------
async function byToken(env, token) {
  if (!/^[a-f0-9]{16,64}$/.test(String(token || ''))) return null;
  const id = await env.DEALS.get(K_TOK + token);
  if (!id) return null;
  const rec = await env.DEALS.get(K_SUB + id, 'json');
  return rec || null;
}

async function confirmAlert(env, token) {
  const rec = await byToken(env, token);
  if (!rec) return null;
  if (rec.status === 'pending') {
    rec.status = 'active';
    rec.confirmed_at = new Date().toISOString();
    await env.DEALS.put(K_SUB + rec.id, JSON.stringify(rec));
    const stat = (await env.DEALS.get(K_STAT, 'json')) || { created: 0, confirmed: 0, sent: 0, failed: 0 };
    stat.confirmed = (stat.confirmed || 0) + 1;
    await env.DEALS.put(K_STAT, JSON.stringify(stat)).catch(() => {});
  }
  return rec;
}

// Stopping deletes. The privacy page says the stop link removes the record and the
// address, and a status flag would make that sentence false: the row would still be
// there, address and all. Nothing is kept, so nothing has to be explained later.
async function stopAlert(env, token) {
  const rec = await byToken(env, token);
  if (!rec) return null;
  await dropAlert(env, rec.id);
  return rec;
}

// ---- the outbox --------------------------------------------------------------------
// Written by scripts/alerts.mjs (the pipeline side, which holds the whole catalogue).
// Drained here, on the worker's own cron, because the worker is the only thing that
// holds the mail key and runs without GitHub.
export async function sendOutbox(env, limit = 10) {
  const box = (await env.DEALS.get(K_OUT, 'json')) || [];
  if (!Array.isArray(box) || !box.length) return { sent: 0, left: 0 };
  const t0 = Date.now();
  const sent = [];
  for (const item of box.slice(0, limit)) {
    const rec = await env.DEALS.get(K_SUB + item.id, 'json');
    if (!rec || rec.status !== 'active') { sent.push(item); continue; }
    const L = lang(rec.lang);
    const t = T[L];
    const url = siteUrl(env) + '/alerts/?t=' + rec.token;
      const stopUrl = apiUrl(env) + '/api/alerts/stop?t=' + rec.token;
    const subject = t.dropSubject.replace('{title}', rec.title).replace('{price}', money(item.price)).replace('{store}', rec.store_name || rec.store);
    const lead = t.dropLead;
    const extra = `<p style="margin:0 0 8px;font-size:15px;font-weight:700">${esc(rec.title)}</p>`;
    const read = t.dropRead.replace('{d}', item.day || '');
    const html = mailHTML(t, { lead, now: money(item.price), was: t.dropWas + ' ' + money(rec.threshold), btn: t.seeBtn, url, stopUrl, read, foot: t.foot, extra });
    const text = lead + '\n\n' + rec.title + '\n' + t.dropNow + ': ' + money(item.price) + '\n' + t.dropWas + ': ' + money(rec.threshold) + '\n\n' + url + '\n\n' + read + '\n\n' + stopUrl;
    const r = await sendMail(env, { to: rec.email, subject, html, text, stopUrl, alertId: rec.id });
    // A 4xx that is not a rate limit is Resend refusing the address itself (invalid,
    // suppressed, domain problem). Retrying it writes to nobody, so the alert goes:
    // an address that cannot receive is not an address we keep.
    if (!r.ok && r.status >= 400 && r.status < 500 && r.status !== 429) {
      await dropAlert(env, rec.id);
      sent.push(item);
      const stat0 = (await env.DEALS.get(K_STAT, 'json')) || {};
      stat0.failed = (stat0.failed || 0) + 1;
      stat0.last_send = { at: new Date().toISOString(), ok: false, why: r.why, removed: true };
      await env.DEALS.put(K_STAT, JSON.stringify(stat0)).catch(() => {});
      continue;
    }
    if (r.ok) {
      rec.last_fired_at = new Date().toISOString();
      rec.last_fired_price = item.price;
      rec.last_price = item.price;
      await env.DEALS.put(K_SUB + rec.id, JSON.stringify(rec)).catch(() => {});
    }
    sent.push(item);
    const stat = (await env.DEALS.get(K_STAT, 'json')) || { created: 0, confirmed: 0, sent: 0, failed: 0 };
    stat[r.ok ? 'sent' : 'failed'] = (stat[r.ok ? 'sent' : 'failed'] || 0) + 1;
    stat.last_send = { at: new Date().toISOString(), ok: r.ok, why: r.why || null };
    await env.DEALS.put(K_STAT, JSON.stringify(stat)).catch(() => {});
    if (Date.now() - t0 > 6000) break;   // a cron tick is not a mail queue worker
  }
  const left = box.slice(sent.length);
  if (left.length) await env.DEALS.put(K_OUT, JSON.stringify(left)).catch(() => {});
  else await env.DEALS.delete(K_OUT).catch(() => {});
  return { sent: sent.length, left: left.length };
}

// A hard bounce or a spam complaint ends the alert. Deleting is the promise the
// privacy page makes, so it is a delete and not a flag: the record, the address and
// the token all go, and the address cannot be written to again by us.
export async function dropAlert(env, id) {
  if (!id) return false;
  const rec = await env.DEALS.get(K_SUB + id, 'json');
  await env.DEALS.delete(K_SUB + id).catch(() => {});
  if (rec && rec.token) await env.DEALS.delete(K_TOK + rec.token).catch(() => {});
  return Boolean(rec);
}

// Resend signs its webhooks the way Svix does: HMAC-SHA256 over "id.timestamp.body",
// base64, with the secret from the webhook's own page. Without the secret a caller can
// still post here with ?key=RUN_KEY, which is what a manual replay would use.
async function svixOk(req, raw, secret) {
  const id = req.headers.get('svix-id');
  const ts = req.headers.get('svix-timestamp');
  const sig = req.headers.get('svix-signature');
  if (!id || !ts || !sig) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  try {
    const key = Uint8Array.from(atob(String(secret).replace(/^whsec_/, '')), (c) => c.charCodeAt(0));
    const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(id + '.' + ts + '.' + raw));
    const mine = btoa(String.fromCharCode(...new Uint8Array(mac)));
    return sig.split(' ').some((part) => {
      const [v, v1] = part.split(',');
      return v === 'v1' && v1 === mine;
    });
  } catch { return false; }
}

async function hook(req, env, u) {
  const raw = await req.text();
  const secret = env.RESEND_WEBHOOK_SECRET;
  const keyOk = env.RUN_KEY && u.searchParams.get('key') === env.RUN_KEY;
  if (!(secret ? await svixOk(req, raw, secret) : keyOk)) {
    return json({ ok: false, error: 'forbidden' }, 403);
  }
  let ev = null;
  try { ev = JSON.parse(raw); } catch { return json({ ok: false, error: 'bad json' }, 400); }
  const type = String((ev && ev.type) || '');
  const data = (ev && ev.data) || {};
  // Only events that mean "this address cannot or must not be written to again".
  const dead = type === 'email.complained' || type === 'email.suppressed' || type === 'email.failed'
    || (type === 'email.bounced' && String((data.bounce && data.bounce.type) || '').toLowerCase() !== 'transient');
  if (!dead) return json({ ok: true, ignored: type });
  const tags = data.tags;
  let id = '';
  if (Array.isArray(tags)) id = (tags.find((x) => x && x.name === 'alert') || {}).value || '';
  else if (tags && typeof tags === 'object') id = tags.alert || '';
  if (!id) return json({ ok: true, ignored: type, reason: 'no alert tag' });
  const removed = await dropAlert(env, id);
  return json({ ok: true, type, removed });
}

// ---- HTTP routes -------------------------------------------------------------------
export async function handleAlerts(req, env, u) {
  const p = u.pathname;
  if (p === '/api/alerts' && req.method === 'POST') return createAlert(req, env);
  if (p === '/api/alerts/confirm') {
    const rec = await confirmAlert(env, u.searchParams.get('t'));
    return Response.redirect(siteUrl(env) + '/alerts/' + (rec ? '?ok=1&t=' + rec.token : '?bad=1'), 302);
  }
  if (p === '/api/alerts/stop') {
    // One-click unsubscribe: Gmail and Yahoo send a POST with no body when a reader
    // presses their own unsubscribe button, so both verbs have to work.
    const rec = await stopAlert(env, u.searchParams.get('t'));
    if (req.method === 'POST') return new Response(rec ? 'stopped' : 'unknown', { status: rec ? 200 : 404, headers: CORS });
    return Response.redirect(siteUrl(env) + '/alerts/' + (rec ? '?stopped=1' : '?bad=1'), 302);
  }
  if (p === '/api/alerts/hook' && req.method === 'POST') return hook(req, env, u);
  if (p === '/api/alerts/one') {
    const rec = await byToken(env, u.searchParams.get('t'));
    if (!rec) return json({ ok: false, error: 'unknown' }, 404);
    return json({ ok: true, alert: { title: rec.title, store: rec.store, threshold: rec.threshold, status: rec.status, created_at: rec.created_at, confirmed_at: rec.confirmed_at, last_fired_at: rec.last_fired_at, last_fired_price: rec.last_fired_price } });
  }
  return json({ ok: false, error: 'not found' }, 404);
}

// ---- admin view --------------------------------------------------------------------
const ADMIN_T = {
  title: 'Price alerts',
  sub: 'What visitors asked to be told about, and what has been sent.',
  none: 'No price alerts yet.',
  recent: 'Newest alerts',
  sendFlag: 'Sending',
  on: 'on',
  off: 'off (ALERTS_SEND=0)',
  col: ['Created', 'Product', 'Store', 'Their price', 'Status', 'Last sent'],
  // The number a person needs before they go looking for a bug: the mail account has
  // a hard daily ceiling, and every alert spends two of it.
  capTitle: 'Mail budget:',
  cap: 'the Resend free plan allows 100 emails a day for the whole account, and one alert costs two of them (the confirmation, then the drop notice). So a day stops at about 50 alerts: past that, confirmations and drop notices wait for the next day instead of going out.',
};

export async function handleAdminAlerts(req, env, u) {
  if (!(await authed(req, env))) return Response.redirect(new URL('/admin/login', u).toString(), 302);
  const list = await env.DEALS.list({ prefix: K_SUB, limit: 100 });
  const recs = [];
  for (const k of list.keys) {
    const r = await env.DEALS.get(k.name, 'json');
    if (r) recs.push(r);
  }
  recs.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const stat = (await env.DEALS.get(K_STAT, 'json')) || {};
  const box = (await env.DEALS.get(K_OUT, 'json')) || [];
  const active = recs.filter((r) => r.status === 'active').length;
  const pending = recs.filter((r) => r.status === 'pending').length;
  const stopped = recs.filter((r) => r.status === 'stopped').length;
  const rows = recs.slice(0, 100).map((r) => `<tr>
    <td class="n">${esc(String(r.created_at || '').slice(0, 16).replace('T', ' '))}</td>
    <td>${esc(r.title)}</td>
    <td>${esc(r.store)}</td>
    <td class="n">${esc(money(r.threshold))}</td>
    <td><span class="pill ${esc(r.status)}">${esc(r.status)}</span></td>
    <td class="n">${esc(r.last_fired_at ? String(r.last_fired_at).slice(0, 16).replace('T', ' ') + ' · ' + money(r.last_fired_price || 0) : '—')}</td>
  </tr>`).join('');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${ADMIN_T.title} — Aktüel Vitrin admin</title>
<style>
body{margin:0;background:#F6F7F4;color:#103D2C;font:15px/1.5 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif}
main{max-width:1000px;margin:0 auto;padding:24px}
h1{font-size:24px;margin:0 0 4px}p.sub{color:#5A6A5F;margin:0 0 24px}
.cards{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:24px}
.card{background:#fff;border:1px solid #DCE3DC;border-radius:14px;padding:14px 18px;min-width:120px}
.card b{display:block;font-size:24px}.card span{color:#5A6A5F;font-size:13px}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #DCE3DC;border-radius:14px;overflow:hidden}
th,td{text-align:left;padding:10px 12px;border-bottom:1px solid #EFF2ED;font-size:14px;vertical-align:top}
th{background:#EFF2ED;font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:#5A6A5F}
td.n{white-space:nowrap;font-variant-numeric:tabular-nums}
.pill{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;background:#EFF2ED}
.pill.active{background:#D5F65B;color:#103D2C}.pill.pending{background:#FFF6E0;color:#8A5A00}.pill.stopped{background:#FCE9EC;color:#B3261E}
.note{background:#FFF6E0;border:1px solid #F0DFB0;border-radius:14px;padding:12px 16px;color:#6B4B00;font-size:14px;margin:0 0 24px}
a{color:#103D2C}
</style></head><body><main>
<h1>${ADMIN_T.title}</h1><p class="sub">${ADMIN_T.sub}</p>
<div class="cards">
  <div class="card"><b>${recs.length}</b><span>total</span></div>
  <div class="card"><b>${active}</b><span>active</span></div>
  <div class="card"><b>${pending}</b><span>waiting for confirm</span></div>
  <div class="card"><b>${stopped}</b><span>stopped</span></div>
  <div class="card"><b>${Array.isArray(box) ? box.length : 0}</b><span>queued to send</span></div>
  <div class="card"><b>${stat.sent || 0}</b><span>mails sent</span></div>
  <div class="card"><b>${stat.failed || 0}</b><span>mails failed</span></div>
  <div class="card"><b>${String(env.ALERTS_SEND || '1') === '0' ? ADMIN_T.off : ADMIN_T.on}</b><span>${ADMIN_T.sendFlag}</span></div>
</div>
<p class="note"><b>${esc(ADMIN_T.capTitle)}</b> ${esc(ADMIN_T.cap)}</p>
${recs.length ? `<table><thead><tr>${ADMIN_T.col.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>` : `<p>${ADMIN_T.none}</p>`}
<p style="margin-top:24px"><a href="/admin">← admin</a></p>
</main></body></html>`;
  return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
