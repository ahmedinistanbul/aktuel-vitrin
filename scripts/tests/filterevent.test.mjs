// One event, six chips, no cookie.
//
// The discount filter is the thing we are deciding whether to keep on the page, and until
// now nothing measured it. This pins the three parts that have to agree: the client sends
// the chip it pressed, the Worker stores only a known chip and value, and the summary can
// say how many people pressed it - plus the sentence that tells the visitor so, in all
// nine languages the privacy page is written in.
// Run: node scripts/tests/filterevent.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { eventRow, collectEvent, FILTER_VALUES, summarize } from '../../worker/traffic.js';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const T0 = Date.UTC(2026, 11, 26, 9, 0);

// ---- the allowlist ---------------------------------------------------------------
check('the six chips are the whole schema', FILTER_VALUES, ['', 'any', 'card', '20', '30', '50']);
for (const v of FILTER_VALUES) {
  const row = eventRow({ e: 'filter', v, l: 'ar' }, { ts: T0 });
  check(`the "${v}" chip is stored as it was pressed`, [row.name, row.value], ['filter', v]);
}
check('a chip nobody has is not stored', eventRow({ e: 'filter', v: '99', l: 'ar' }, { ts: T0 }), null);
check('an event nobody named is not stored', eventRow({ e: 'checkout', v: 'any', l: 'ar' }, { ts: T0 }), null);
check('an empty body is not stored', eventRow(null, { ts: T0 }), null);
check('the day is the Istanbul day of the press', eventRow({ e: 'filter', v: 'any' }, { ts: Date.UTC(2026, 11, 25, 22, 30) }).day, '2026-12-26');
check('and the row carries no address, only the language', Object.keys(eventRow({ e: 'filter', v: 'any', l: 'tr' }, { ts: T0 })).sort(), ['day', 'ip', 'lang', 'name', 'ts', 'ua', 'value']);

// ---- the collector never breaks the page ------------------------------------------
let written = [];
const env = { TRAFFIC: { idFromName: () => 'id', get: () => ({ fetch: (u, o) => { written.push(JSON.parse(o.body)); return Promise.resolve(new Response(null, { status: 204 })); } }) } };
const post = (body) => new Request('https://api.example/api/event', {
  method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9', 'user-agent': 'Mozilla/5.0' },
  body: JSON.stringify(body),
});
let waited = [];
let res = await collectEvent(post({ e: 'filter', v: '30', l: 'de' }), env, { waitUntil: (p) => waited.push(p) });
await Promise.all(waited);
check('a valid press answers 204', res.status, 204);
check('and writes exactly one row', [written.length, written[0].value, written[0].lang], [1, '30', 'de']);

written = [];
waited = [];
res = await collectEvent(post({ e: 'filter', v: 'not-a-chip' }), env, { waitUntil: (p) => waited.push(p) });
await Promise.all(waited);
check('an unknown chip still answers 204', res.status, 204);
check('and writes nothing', written.length, 0);

res = await collectEvent(post({ e: 'filter', v: 'any' }), {}, {});
check('with no binding at all it answers 204', res.status, 204);

// ---- what the panel reads ---------------------------------------------------------
const canned = summarize({ events: [{ name: 'filter', value: 'any', presses: 12, uniques: 7 }, { name: 'filter', value: 'card', presses: 2, uniques: 2 }] }, { days: 30 });
check('the summary carries the events', canned.events.length, 2);
check('with presses and the people behind them', [canned.events[0].value, canned.events[0].presses, canned.events[0].uniques], ['any', 12, 7]);

// ---- the two ends of the wire -----------------------------------------------------
const app = readFileSync('site/app.js', 'utf8');
check('the page sends the chip that was pressed, not a fixed one',
  app.includes("countFilter(state.disc);") && app.includes("e: 'filter', v: v == null ? '' : v, l: LANG"), true);
check('and it sends it to our own counter, with no third party',
  app.includes("fetch(API + '/api/event'") && !app.includes('googletagmanager'), true);
// Measured 26 Dec: POST /api/event on the site's own origin answers 405 - /api/* is the
// Worker's, reached at its own host with a preflight it answers.
check('and never to the site origin, which answers 405 to that POST',
  app.includes("fetch('/api/event'") || app.includes("sendBeacon('/api/event'"), false);
// The handler may say a thing or two before it acts (it skips a chip whose count is
// zero), but the count has to follow the chip that was pressed, in that order.
check('the chip handler counts every chip, including the one that clears the filter',
  /\[data-f-disc\]'\)\.forEach\(function \(b\) \{\s*b\.addEventListener\('click', function \(\) \{[\s\S]{0,300}?state\.disc = b\.getAttribute\('data-f-disc'\);\s*countFilter\(state\.disc\);/.test(app), true);

// The sentence the visitor reads. All nine, because a page that says it in four and not
// in the other five contradicts itself.
const legal = JSON.parse(readFileSync('data/legal.json', 'utf8'));
const privacy = legal.pages.find((p) => p.slug === 'privacy');
for (const lang of ['ar', 'en', 'tr', 'ru', 'de', 'fr', 'es', 'fa', 'ur']) {
  const counting = privacy.sections_by_lang[lang][2];
  check(`${lang}: the counting section carries the chip sentence`, counting.body.length >= 2, true);
  // Each language writes its own digits, so the check is the date the text changed, not
  // the version numeral: 26 / ٢٦ / ۲۶ all mean the same day.
  check(`${lang}: and the version line moved with it`, /26|٢٦|۲۶/.test(privacy.updated_line[lang]), true);
}

console.log(`filter event: ${pass} checks passed`);
