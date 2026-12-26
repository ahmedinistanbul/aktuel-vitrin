// The collector has one job above all others: never be the reason a visitor's page
// fails. So every case here breaks it on purpose - no binding, a namespace that throws,
// a write that fails, a write that never finishes - and the answer must still be 204 and
// the background promise must still resolve.
//
// The store is tested against a real in-memory SQLite, because the queries that count
// sessions and time on site are the part most likely to be wrong in a way no fake would
// catch.
import assert from 'node:assert';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { collectTraffic, collectEvent, eventRow, EVENT_NAMES, isInternal, trafficSummary, pruneTraffic, sourceOf, dayOf, visitorId, summarize, Traffic } from '../../worker/traffic.js';

// Today at 09:00 UTC, not a fixed date: the summary's "today" is the day the clock says,
// and a hardcoded 25 Dec made this file fail on its own arithmetic the next morning - it
// asserted "all four are today" against a day that had stopped being today.
const T0 = (() => { const d = new Date(); d.setUTCHours(9, 0, 0, 0); return d.getTime(); })();
const hit = { p: '/', l: 'ar', r: '', t: T0 };
const req = (body = hit, headers = {}) => new Request('https://api.example/api/collect', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-v-ip': '203.0.113.9', 'x-v-ua': 'Mozilla/5.0', ...headers },
  body: JSON.stringify(body),
});

// 1. No binding at all: the deploy landed before the object, and nothing must break.
let waited = [];
let res = await collectTraffic(req(), {}, { waitUntil: (p) => waited.push(p) });
assert.equal(res.status, 204, 'no binding -> 204');
assert.equal(waited.length, 0, 'no binding -> nothing scheduled');

// 2. A namespace that throws the moment it is touched.
waited = [];
const throwing = { TRAFFIC: { idFromName() { throw new Error('no such namespace'); } } };
res = await collectTraffic(req(), throwing, { waitUntil: (p) => waited.push(p) });
assert.equal(res.status, 204, 'a throwing namespace -> 204');
assert.equal(waited.length, 0, 'nothing was scheduled');

// 3. The realistic failure: the write itself fails after the answer has gone out.
waited = [];
const failing = { TRAFFIC: { idFromName: () => 'id', get: () => ({ fetch: async () => { throw new Error('object unavailable'); } }) } };
res = await collectTraffic(req(), failing, { waitUntil: (p) => waited.push(p) });
assert.equal(res.status, 204, 'a failing write -> 204');
assert.equal((await Promise.allSettled(waited))[0].status, 'fulfilled', 'a failed write is swallowed');

// 4. A slow write must not hold the answer: that is the whole point of waitUntil.
let release;
const gate = new Promise((r) => { release = r; });
let finished = false;
const slow = { TRAFFIC: { idFromName: () => 'id', get: () => ({ fetch: async () => { await gate; return new Response(null, { status: 204 }); } }) } };
waited = [];
res = await collectTraffic(req(), slow, { waitUntil: (p) => waited.push(p.then(() => { finished = true; })) });
assert.equal(res.status, 204, 'a slow write -> 204');
assert.equal(finished, false, 'the answer came back before the write finished');
release();
await Promise.allSettled(waited);
assert.equal(finished, true, 'and the write completed on its own afterwards');

// 5. A healthy hit is forwarded once, with the day, the kind and the source worked out.
const sent = [];
const capturing = { TRAFFIC: { idFromName: () => 'id', get: () => ({ fetch: async (u, o) => { sent.push(JSON.parse(o.body)); return new Response(null, { status: 204 }); } }) } };
waited = [];
res = await collectTraffic(req({ p: '/tr/offer/sok-12345/', l: 'tr', r: 'www.google.com', t: T0 }), capturing, { waitUntil: (p) => waited.push(p) });
await Promise.allSettled(waited);
assert.equal(res.status, 204);
assert.equal(sent.length, 1, 'one page view -> one write');
assert.equal(sent[0].day, dayOf(T0), 'the day is the site day, not UTC');
assert.equal(sent[0].kind, 'offer', 'an offer path is counted as an offer');
assert.equal(sent[0].source, 'search', 'a Google referrer is search');
assert.equal(sent[0].lang, 'tr');

// 6. A visitor is a hash that cannot be read back: same salt is one value, a new day's
//    salt is a different one.
const a = await visitorId('salt-25', { ip: '1.2.3.4', ua: 'UA', lang: 'ar' });
const b = await visitorId('salt-25', { ip: '1.2.3.4', ua: 'UA', lang: 'ar' });
const c = await visitorId('salt-26', { ip: '1.2.3.4', ua: 'UA', lang: 'ar' });
assert.equal(a, b, 'the same browser on the same day is one visitor');
assert.notEqual(a, c, 'the same browser on another day is not linkable');
assert.equal(a.length, 16);
assert.ok(!a.includes('1.2.3.4'), 'the address cannot be read out of the value');

// 7. Sources, in the words the panel shows.
assert.equal(sourceOf({ referer: 'wa.me' }), 'whatsapp');
assert.equal(sourceOf({ referer: 'l.whatsapp.net' }), 'whatsapp');
assert.equal(sourceOf({ referer: 'chat.whatsapp.com' }), 'whatsapp');
assert.equal(sourceOf({ utm: 'whatsapp' }), 'whatsapp');
assert.equal(sourceOf({ referer: 'www.google.com' }), 'search');
assert.equal(sourceOf({ referer: 'yandex.com.tr' }), 'search');
assert.equal(sourceOf({ referer: 'duckduckgo.com' }), 'search');
assert.equal(sourceOf({}), 'direct');
assert.equal(sourceOf({ referer: 'oferta.com.tr', host: 'oferta.com.tr' }), 'internal');
assert.equal(sourceOf({ referer: 'example.org' }), 'other');

// 8. The day turns over at midnight in Istanbul, not in UTC.
assert.equal(dayOf(Date.UTC(2026, 11, 24, 20, 59)), '2026-12-24');
assert.equal(dayOf(Date.UTC(2026, 11, 24, 21, 30)), '2026-12-25');

// 9. The object itself, against a real SQLite: four hits, two visitors, three sessions.
const db = new DatabaseSync(':memory:');
const sqlOf = (db) => ({
  exec(query, ...params) {
    const stmt = db.prepare(query);
    if (/^\s*(select|with)/i.test(query)) return { toArray: () => stmt.all(...params) };
    stmt.run(...params);
    return { toArray: () => [] };
  },
});
const obj = new Traffic({ storage: { sql: sqlOf(db) } });
const send = (o) => obj.fetch(new Request('https://traffic/hit', { method: 'POST', body: JSON.stringify(o) }));
const row = (mins, ip, path, lang, source, kind) => ({ ts: T0 + mins * 60000, day: dayOf(T0 + mins * 60000), path, kind, lang, source, ip, ua: 'UA' });
assert.equal((await send(row(0, '1.1.1.1', '/', 'ar', 'direct', 'page'))).status, 204);
assert.equal((await send(row(5, '1.1.1.1', '/offer/sok-1/', 'ar', 'whatsapp', 'offer'))).status, 204);
assert.equal((await send(row(50, '1.1.1.1', '/', 'ar', 'internal', 'page'))).status, 204);
assert.equal((await send(row(1, '2.2.2.2', '/tr/', 'tr', 'search', 'page'))).status, 204);

const sum = await (await obj.fetch(new Request('https://traffic/summary?days=30'))).json();
assert.equal(sum.ok, true);
assert.equal(sum.totals.views, 4, 'four page views');
assert.equal(sum.totals.uniques, 2, 'two visitors');
assert.equal(sum.totals.sessions, 3, 'the 45-minute gap starts a new session');
assert.equal(sum.totals.measuredSessions, 1, 'only one session has more than one hit');
assert.equal(sum.totals.avgSessionMs, 300000, '5 minutes inside that session');
assert.equal(sum.totals.avgPageMs, 300000, '5 minutes over (4 views - 3 sessions)');
assert.equal(sum.today.views, 4, 'all four are today');
assert.equal(sum.pages.find((p) => p.path === '/').views, 2, 'the home page was opened twice');
assert.equal(sum.offers[0].path, '/offer/sok-1/', 'the offer page is counted as an offer');
assert.equal(sum.sources.find((s) => s.source === 'direct').views, 1);
assert.equal(sum.langs.find((l) => l.lang === 'ar').views, 3);

// 10. The same arithmetic, fed by hand, so a wrong query cannot hide behind a right one.
const canned = summarize({
  daily: [{ day: '2026-12-25', views: 10, uniques: 4 }, { day: '2026-12-24', views: 6, uniques: 3 }],
  sessions: [{ day: '2026-12-25', sessions: 5 }, { day: '2026-12-24', sessions: 4 }],
  dwell: [{ sessions: 6, ms: 540000 }],
  pages: [{ path: '/', c: 7 }], offers: [{ path: '/offer/sok-1/', c: 3 }],
  sources: [{ source: 'whatsapp', c: 9 }], langs: [{ lang: 'ar', c: 12 }],
  today: [{ views: 10, uniques: 4 }],
}, { days: 30, today: '2026-12-25' });
assert.equal(canned.totals.views, 16);
assert.equal(canned.totals.sessions, 9);
assert.equal(canned.today.views, 10);
assert.equal(canned.totals.avgSessionMs, 90000, '540s over 6 measured sessions');
assert.equal(canned.totals.avgPageMs, 77143, '540s over (16 views - 9 sessions) = 77142.86');

// 11. Reads that fail answer ok:false instead of taking the dashboard down.
assert.equal((await trafficSummary({})).ok, false);
const badStatus = { TRAFFIC: { idFromName: () => 'id', get: () => ({ fetch: async () => new Response('no', { status: 500 }) }) } };
assert.equal((await trafficSummary(badStatus, { fresh: true })).ok, false);
const broken = { TRAFFIC: { idFromName: () => 'id', get: () => ({ fetch: async () => { throw new Error('D1 unreachable'); } }) } };
const dead = await trafficSummary(broken, { fresh: true });
assert.equal(dead.ok, false);
assert.match(dead.note, /D1 unreachable/);

// 12. Retention, and a prune that cannot throw.
assert.equal(await pruneTraffic({}), 0);
assert.equal(await pruneTraffic(broken), 0);
await obj.fetch(new Request('https://traffic/prune', { method: 'POST' }));
const after = await (await obj.fetch(new Request('https://traffic/summary?days=30'))).json();
assert.equal(after.totals.views, 4, 'a prune inside the retention window deletes nothing');

// 13. The panel's client script must parse: it is a template string inside the worker,
//     where one stray backslash is invisible until a browser refuses the whole script.
const adminSrc = readFileSync(new URL('../../worker/admin.js', import.meta.url), 'utf8');
const scripts = [...adminSrc.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
assert.ok(scripts.length >= 1, 'the admin page carries a client script');
// The page is a template literal, so a backslash is written twice in the source and
// arrives once in the browser. Undo that before parsing.
for (const code of scripts) new vm.Script(code.replace(/\\\\/g, '\\'));
assert.match(adminSrc, /id="traffic-kpis"/, 'the panel has a traffic section');
assert.match(adminSrc, /trafficSummary/, 'and the panel reads the counter');

console.log('all traffic collector tests passed (4 deliberate breakages, a real SQLite store, 9 source cases, the panel arithmetic, and a parsed admin script)');

// 12. The four named events, and the whole schema of each: a name that is not on the list
// is not stored, so a stray request cannot invent a metric.
assert.deepEqual(EVENT_NAMES, ['filter', 'basket', 'chat', 'product']);
assert.equal(eventRow({ e: 'basket', l: 'tr' }).name, 'basket', 'basket add is counted');
assert.equal(eventRow({ e: 'chat' }).name, 'chat', 'chat opened is counted');
assert.equal(eventRow({ e: 'product' }).name, 'product', 'product page opened is counted');
assert.equal(eventRow({ e: 'filter', v: '30' }).value, '30', 'a chip keeps its value');
assert.equal(eventRow({ e: 'pwn' }), null, 'an unknown name is refused');
assert.equal(eventRow({ e: 'filter', v: '99' }), null, 'an unknown chip value is refused');
assert.equal(eventRow({ e: 'basket', v: 'anything' }).value, '', 'a press carries no value');

// 13. The owner's own browser is marked by signing in to the panel and is not counted.
assert.equal(isInternal('a=1; ov_i=1; b=2'), true);
assert.equal(isInternal('ov_i=1'), true);
assert.equal(isInternal('a=1'), false);
assert.equal(isInternal(''), false);
assert.equal(isInternal('ov_i=0'), false);

let internalWrites = 0;
const counting = { TRAFFIC: { idFromName: () => 'id', get: () => ({ fetch: async () => { internalWrites++; return new Response(null, { status: 204 }); } }) } };
const internalReq = new Request('https://api.example/api/event', {
  method: 'POST',
  headers: { 'content-type': 'application/json', cookie: 'ov_i=1' },
  body: JSON.stringify({ e: 'basket', l: 'ar' }),
});
const internalWaited = [];
const internalRes = await collectEvent(internalReq, counting, { waitUntil: (p) => internalWaited.push(p) });
await Promise.all(internalWaited);
assert.equal(internalRes.status, 204, 'an internal visit still answers 204');
assert.equal(internalWrites, 0, 'and writes nothing');

const countedReq = new Request('https://api.example/api/event', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ e: 'basket', l: 'ar' }),
});
const countedWaited = [];
const countedRes = await collectEvent(countedReq, counting, { waitUntil: (p) => countedWaited.push(p) });
await Promise.all(countedWaited);
assert.equal(countedRes.status, 204);
assert.equal(internalWrites, 1, 'a visitor press is written in the background');

// 14. A broken store still answers 204 for an event.
const brokenRes = await collectEvent(countedReq, { TRAFFIC: { idFromName() { throw new Error('gone'); } } }, { waitUntil: () => {} });
assert.equal(brokenRes.status, 204, 'a broken store never fails a visitor');

console.log('traffic: all checks passed');
