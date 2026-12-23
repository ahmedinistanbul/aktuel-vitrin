// Functional test of the alert endpoints against a fake KV and a fake Resend.
import assert from 'node:assert';
import { handleAlerts, sendOutbox } from '../../worker/alerts.js';

const store = new Map();
const env = {
  DEALS: {
    async get(k, type) { const v = store.get(k); if (v === undefined || v === null) return null; return type === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { store.set(k, v); },
    async delete(k) { store.delete(k); },
    async list({ prefix = '', limit = 1000 } = {}) {
      return { keys: [...store.keys()].filter((k) => k.startsWith(prefix)).slice(0, limit).map((name) => ({ name })) };
    },
  },
  RESEND_API_KEY: 'test-key',
  ALERT_FROM: 'Aktüel Vitrin <alerts@lekaa.app>',
};

const mails = [];
let resendStatus = 200;
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes('api.resend.com')) {
    mails.push(JSON.parse(opts.body));
    return new Response(resendStatus === 200 ? '{"id":"m1"}' : '{"error":"invalid to"}', { status: resendStatus });
  }
  return new Response('not stubbed: ' + u, { status: 500 });
};

const call = async (method, path, body, ip = '1.2.3.4') => {
  const req = new Request('https://api.example' + path, {
    method,
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
    body: body ? JSON.stringify(body) : undefined,
  });
  const res = await handleAlerts(req, env, new URL('https://api.example' + path));
  let json = null;
  try { json = await res.clone().json(); } catch { /* redirects have no body */ }
  return { status: res.status, json, res };
};

const good = {
  email: 'Reader@Example.com', threshold: 40, price: 44.95, lang: 'en',
  offer_id: 'sok-1', store: 'sok', store_name: 'Şok',
  title: 'Bahs. Whey Protein Tozu 406 g', unit: '406 g', consent: true,
};

// 1. validation
assert.equal((await call('POST', '/api/alerts', { ...good, email: 'nope' })).json.error, 'email');
assert.equal((await call('POST', '/api/alerts', { ...good, consent: false })).json.error, 'consent');
assert.equal((await call('POST', '/api/alerts', { ...good, threshold: 60 })).json.error, 'threshold');
assert.equal((await call('POST', '/api/alerts', { ...good, threshold: 0.5 })).json.error, 'threshold');
assert.equal((await call('POST', '/api/alerts', { ...good, title: '' })).json.error, 'title');

// 2. create
const created = await call('POST', '/api/alerts', good);
assert.equal(created.status, 200);
assert.deepEqual(created.json, { ok: true, pending: true });
assert.equal(mails.length, 1, 'one confirmation mail');
const rec = JSON.parse(store.get([...store.keys()].find((k) => k.startsWith('pa:sub:'))));
assert.equal(rec.status, 'pending');
assert.equal(rec.email, 'reader@example.com', 'address normalised');
assert.equal(rec.key, 'sok|bahs whey protein tozu 406g|406g');
assert.equal(rec.loose, 'sok|bahs whey protein tozu 406g');
assert.ok(mails[0].to[0] === 'reader@example.com');
assert.ok(mails[0].html.includes('/api/alerts/confirm?t=' + rec.token), 'confirm link in the mail');
assert.ok(mails[0].headers['List-Unsubscribe'].includes(rec.token), 'unsubscribe header');
// The stop link must reach the worker route that deletes the record. A site path is a
// 404 with the alert still on: that shipped once, on 23 Dec 2026, and it is the one
// promise the privacy page makes in so many words.
assert.ok(mails[0].text.includes('/api/alerts/stop?t=' + rec.token), 'stop link in the confirmation mail');
assert.ok(!mails[0].text.includes('pages.dev/alerts/stop'), 'no site path for stop');

// 3. confirm
const conf = await call('GET', '/api/alerts/confirm?t=' + rec.token);
assert.equal(conf.status, 302);
assert.ok(conf.res.headers.get('location').endsWith('?ok=1&t=' + rec.token));
const afterConfirm = JSON.parse(store.get('pa:sub:' + rec.id));
assert.equal(afterConfirm.status, 'active');

// 4. the pipeline queues a fired alert, the worker sends it
store.set('pa:outbox', JSON.stringify([{ id: rec.id, price: 38.5, day: '2026-12-23', title: rec.title }]));
const out = await sendOutbox(env);
assert.deepEqual(out, { sent: 1, left: 0 });
assert.equal(mails.length, 2, 'drop mail sent');
assert.ok(mails[1].subject.includes('38,50'), 'subject carries the new price: ' + mails[1].subject);
assert.ok(mails[1].html.includes('38,50'));
assert.ok(mails[1].text.includes('/api/alerts/stop?t=' + rec.token), 'stop link in the drop mail');
assert.ok(!mails[1].text.includes('pages.dev/alerts/stop'), 'no site path for stop');
const afterSend = JSON.parse(store.get('pa:sub:' + rec.id));
assert.equal(afterSend.last_fired_price, 38.5);
assert.ok(afterSend.last_fired_at);
assert.equal(store.has('pa:outbox'), false, 'outbox drained');

// 5. an alert that was stopped while queued is skipped, and the queue still drains
store.set('pa:outbox', JSON.stringify([{ id: 'pa_missing', price: 1, day: '2026-12-23' }]));
assert.deepEqual(await sendOutbox(env), { sent: 1, left: 0 });
assert.equal(mails.length, 2, 'no mail for an unknown alert');

// 6. stop, and the one-view
const stop = await call('POST', '/api/alerts/stop?t=' + rec.token);
assert.equal(stop.status, 200);
assert.equal(store.has('pa:sub:' + rec.id), false, 'stopping deletes the record, address included');
assert.equal(store.has('pa:tok:' + rec.token), false, 'and the token with it');
const one = await call('GET', '/api/alerts/one?t=' + rec.token);
assert.equal(one.status, 404, 'a stopped alert has nothing left to read');
assert.equal((await call('GET', '/api/alerts/one?t=deadbeefdeadbeefdeadbeef')).status, 404);
assert.equal((await call('GET', '/api/alerts/one?t=../../etc')).status, 404);

// 7. the per-address rate limit: 8 creations, then 429
let last = null;
for (let i = 0; i < 9; i++) last = await call('POST', '/api/alerts', { ...good, email: 'x' + i + '@example.com' }, '9.9.9.9');
assert.equal(last.status, 429, 'ninth creation from one address is refused');
const other = await call('POST', '/api/alerts', { ...good, email: 'other@example.com' }, '8.8.8.8');
assert.equal(other.status, 200, 'a different address is unaffected');

// 8. a hard bounce, and an address Resend refuses outright
const bounce = { ...good, email: 'gone@example.com' };
const b1 = await call('POST', '/api/alerts', bounce, '7.7.7.7');
assert.equal(b1.status, 200);
const brec = JSON.parse(store.get([...store.keys()].filter((k) => k.startsWith('pa:sub:')).pop()));
await call('GET', '/api/alerts/confirm?t=' + brec.token);

// 8a. Resend refuses the address at send time: the alert goes, nothing is retried
resendStatus = 422;
store.set('pa:outbox', JSON.stringify([{ id: brec.id, price: 30, day: '2026-12-23' }]));
const out2 = await sendOutbox(env);
resendStatus = 200;
assert.deepEqual(out2, { sent: 1, left: 0 }, 'a refused address drains the queue');
assert.equal(store.has('pa:sub:' + brec.id), false, 'and deletes the alert');

// 8b. a bounce webhook deletes the alert it belongs to, and only for a signed caller
const c2 = await call('POST', '/api/alerts', { ...good, email: 'bouncer@example.com' }, '6.6.6.6');
assert.equal(c2.status, 200);
const crec = JSON.parse(store.get([...store.keys()].filter((k) => k.startsWith('pa:sub:')).pop()));
const hookBody = JSON.stringify({ type: 'email.bounced', data: { to: [crec.email], bounce: { type: 'Permanent' }, tags: [{ name: 'alert', value: crec.id }] } });
const hookReq = (extra = {}) => new Request('https://api.example/api/alerts/hook' + (extra.qs || ''), { method: 'POST', headers: { 'content-type': 'application/json' }, body: hookBody });
const { handleAlerts: ha } = await import('../../worker/alerts.js');
const noAuth = await ha(hookReq(), { ...env, RUN_KEY: 'k' }, new URL('https://api.example/api/alerts/hook'));
assert.equal(noAuth.status, 403, 'an unsigned webhook is refused');
const withKey = await ha(hookReq({ qs: '?key=k' }), { ...env, RUN_KEY: 'k' }, new URL('https://api.example/api/alerts/hook?key=k'));
assert.equal(withKey.status, 200);
assert.equal(store.has('pa:sub:' + crec.id), false, 'a permanent bounce deletes the alert');
const delivered = JSON.stringify({ type: 'email.delivered', data: { tags: [{ name: 'alert', value: 'pa_x' }] } });
const okReq = new Request('https://api.example/api/alerts/hook?key=k', { method: 'POST', headers: { 'content-type': 'application/json' }, body: delivered });
const okRes = await ha(okReq, { ...env, RUN_KEY: 'k' }, new URL('https://api.example/api/alerts/hook?key=k'));
assert.equal((await okRes.json()).ignored, 'email.delivered', 'a delivery notice changes nothing');

// 9. the admin view needs the admin session
const adminReq = new Request('https://api.example/admin/alerts');
const adminRes = await (await import('../../worker/alerts.js')).handleAdminAlerts(adminReq, env, new URL('https://api.example/admin/alerts'));
assert.equal(adminRes.status, 302, 'no session -> sign-in');

console.log('all alert endpoint tests passed (' + mails.length + ' mails captured)');
