// The collector has one job above all others: never be the reason a visitor's page
// fails. So every case here breaks it on purpose - no binding, a database that throws
// on the call, a write that fails later, a write that never finishes - and the answer
// must still be 204 and the background promise must still resolve.
import assert from 'node:assert';
import { collectTraffic, trafficSummary, sourceOf, dayOf } from '../../worker/traffic.js';

const hit = { p: '/', l: 'ar', r: '', t: Date.UTC(2026, 11, 25, 9, 0) };
const req = (body = hit, headers = {}) => new Request('https://api.example/api/collect', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-v-ip': '203.0.113.9', 'x-v-ua': 'Mozilla/5.0', ...headers },
  body: JSON.stringify(body),
});

// 1. No binding at all: the deploy landed before the database, and nothing must break.
let waited = [];
let res = await collectTraffic(req(), {}, { waitUntil: (p) => waited.push(p) });
assert.equal(res.status, 204, 'no binding -> 204');
assert.equal(waited.length, 0, 'no binding -> nothing scheduled');

// 2. A database that throws the moment it is touched.
waited = [];
res = await collectTraffic(req(), { TRAFFIC: { prepare() { throw new Error('D1 is down'); } } }, { waitUntil: (p) => waited.push(p) });
assert.equal(res.status, 204, 'a throwing database -> 204');
assert.deepEqual((await Promise.allSettled(waited)).map((s) => s.status), ['fulfilled'], 'the write promise never rejects');

// 3. The realistic failure: the write itself fails after the answer has gone out.
const later = { prepare: () => ({ bind: () => ({ first: async () => ({ salt: 'fixed-salt' }), run: async () => { throw new Error('write quota exceeded'); } }) }) };
waited = [];
res = await collectTraffic(req(), { TRAFFIC: later }, { waitUntil: (p) => waited.push(p) });
assert.equal(res.status, 204, 'a failing write -> 204');
assert.equal((await Promise.allSettled(waited))[0].status, 'fulfilled', 'a failed write is swallowed');

// 4. A slow write must not hold the answer. The response comes back while the write is
//    still pending, which is the whole point of waitUntil.
let release;
const gate = new Promise((r) => { release = r; });
let finished = false;
const slow = { prepare: () => ({ bind: () => ({ first: async () => ({ salt: 'fixed-salt' }), run: async () => { await gate; } }) }) };
waited = [];
res = await collectTraffic(req(), { TRAFFIC: slow }, { waitUntil: (p) => waited.push(p.then(() => { finished = true; })) });
assert.equal(res.status, 204, 'a slow write -> 204');
assert.equal(finished, false, 'the answer came back before the write finished');
release();
await Promise.allSettled(waited);
assert.equal(finished, true, 'and the write completed on its own afterwards');

// 5. A healthy write stores exactly one row, with the day and the kind worked out.
const rows = [];
const db = {
  prepare(sql) {
    return {
      bind(...args) {
        return {
          first: async () => (sql.includes('FROM salts') ? { salt: 'fixed-salt' } : null),
          run: async () => { if (sql.includes('INSERT INTO hits')) rows.push(args); return { meta: { changes: 1 } }; },
        };
      },
    };
  },
};
waited = [];
res = await collectTraffic(req({ p: '/tr/offer/sok-12345/', l: 'tr', r: 'www.google.com', t: Date.UTC(2026, 11, 25, 9, 0) }), { TRAFFIC: db }, { waitUntil: (p) => waited.push(p) });
await Promise.allSettled(waited);
assert.equal(res.status, 204);
assert.equal(rows.length, 1, 'one page view -> one row');
const [day, , vid, path, kind, lang, source] = rows[0];
assert.equal(day, '2026-12-25', 'the day is the site day, not UTC');
assert.equal(vid.length, 16, 'the visitor id is a 16-character hash');
assert.equal(path, '/tr/offer/sok-12345/');
assert.equal(kind, 'offer', 'an offer path is counted as an offer');
assert.equal(lang, 'tr');
assert.equal(source, 'search', 'a Google referrer is search');

// 6. A visitor is a hash that cannot be read back: same day and same browser is one
//    value, a different day is a different value.
const vidFor = async (ts) => {
  const seen = [];
  await collectTraffic(req({ ...hit, t: ts }), { TRAFFIC: { prepare: () => ({ bind: (...a) => ({ first: async () => (a[0] === dayOf(ts) ? { salt: 'day-' + dayOf(ts) } : { salt: 'day-' + dayOf(ts) }), run: async () => { seen.push(a); } }) }) } }, { waitUntil: (p) => seen.push(p) });
  await Promise.allSettled(seen);
  const row = seen.find((x) => Array.isArray(x));
  return row ? row[2] : '';
};
const sameDay = await vidFor(Date.UTC(2026, 11, 25, 9, 0));
const sameDayLater = await vidFor(Date.UTC(2026, 11, 25, 18, 0));
const nextDay = await vidFor(Date.UTC(2026, 11, 26, 9, 0));
assert.equal(sameDay, sameDayLater, 'the same browser on the same day is one visitor');
assert.notEqual(sameDay, nextDay, 'the same browser on another day is not linkable');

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

// 9. The panel read with no binding says so instead of throwing.
const none = await trafficSummary({});
assert.equal(none.ok, false);
assert.match(none.note, /TRAFFIC/);

console.log('all traffic collector tests passed (4 deliberate breakages, 1 stored row, 9 source cases)');
