// When a store page must say its prices are not today's.
//
// Written on 29 Dec 2026 after /store/arcelik/ showed 1,568 offers at 28 Dec prices with
// nothing on the page to say so: the chain's state file dated a merge that carried the old
// rows forward, so the bar that reads the state never fired. The rule now reads the date on
// the prices, and only speaks on a day the chain was due.
import { readFileSync } from 'node:fs';
import { storeBar } from '../storebar.mjs';

let pass = 0;
let fail = 0;
const eq = (name, got, want) => {
  const same = JSON.stringify(got) === JSON.stringify(want);
  if (same) pass++; else { fail++; console.log(`FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); }
};

const NOW = '2026-12-29T08:43:53.812Z'; // a Tuesday, Istanbul morning
const DAILY = [0, 1, 2, 3, 4, 5, 6];
const WEEKLY_WED = [3];

eq('prices read today say nothing', storeBar({ chainDays: DAILY, generatedAt: NOW, priceReadAt: '2026-12-29T06:19:02Z' }), null);
eq('prices from yesterday on a daily chain are dated', storeBar({ chainDays: DAILY, generatedAt: NOW, priceReadAt: '2026-12-28T11:51:31Z' }), { kind: 'dated', day: '2026-12-28' });
eq('a weekly chain is silent on a day it was not due', storeBar({ chainDays: WEEKLY_WED, generatedAt: NOW, priceReadAt: '2026-12-23T10:00:00Z' }), null);
eq('a weekly chain is dated on its own day when the read did not land', storeBar({ chainDays: [2], generatedAt: NOW, priceReadAt: '2026-12-23T10:00:00Z' }), { kind: 'dated', day: '2026-12-23' });
eq('a chain with no schedule is treated as due every day', storeBar({ chainDays: [], generatedAt: NOW, priceReadAt: '2026-12-27T10:00:00Z' }), { kind: 'dated', day: '2026-12-27' });
eq('a chain never read says so, with no date', storeBar({ chainDays: DAILY, generatedAt: NOW, priceReadAt: null, neverRead: true }), { kind: 'never', day: null });
eq('no price date and no never_read flag says nothing', storeBar({ chainDays: DAILY, generatedAt: NOW, priceReadAt: null }), null);
// The day is the Istanbul day, not the UTC one: 21:30Z on the 28th is 00:30 on the 29th in
// Istanbul, so a price read then is today's price and the page says nothing.
eq('the day is the Istanbul day', storeBar({ chainDays: DAILY, generatedAt: NOW, priceReadAt: '2026-12-28T21:30:00Z' }), null);
// One minute earlier is still the 28th there, and the page dates it.
eq('one minute earlier is yesterday in Istanbul', storeBar({ chainDays: DAILY, generatedAt: NOW, priceReadAt: '2026-12-28T20:59:00Z' }), { kind: 'dated', day: '2026-12-28' });

// The two cases that produced this rule, written as the guard against going back to the
// chain's state file: a merge can carry yesterday's rows forward without reading them, and
// a read can land without the merge that follows it. The bar must answer from the price
// date in both, so a state value passed in is ignored on purpose.
eq('a merge that carried yesterday rows forward is dated',
  storeBar({ chainDays: DAILY, generatedAt: NOW, priceReadAt: '2026-12-28T05:01:00Z', stateReadAt: NOW }),
  { kind: 'dated', day: '2026-12-28' });
eq('a read whose merge has not run yet says nothing',
  storeBar({ chainDays: DAILY, generatedAt: NOW, priceReadAt: '2026-12-29T05:30:00Z', stateReadAt: '2026-12-27T05:00:00Z' }),
  null);

// The rule was right and the page still had no bar: storeReadBar() was called only inside
// the legacy topbar, and every store page renders the modern page head, so on 29 Dec the
// live /store/arcelik/ carried 1,568 prices from the 28th with nothing to say so while
// this file was green. The unit tests below prove the rule; these prove the bar reaches
// the layout that actually draws the page.
const build = readFileSync('build.mjs', 'utf8');
const headStart = build.indexOf('<div class="page-head-wrap">');
const legacyStart = build.indexOf('<section class="topbar">');
const modernHead = headStart >= 0 && legacyStart > headStart ? build.slice(headStart, legacyStart) : '';
const legacyHead = legacyStart >= 0 ? build.slice(legacyStart, legacyStart + 4000) : '';
eq('the modern store layout renders the bar', modernHead.includes('storeReadBar(route.store'), true);
eq('the legacy layout still renders it', legacyHead.includes('storeReadBar(route.store'), true);
// Two sheets, two layouts: a store page renders the modern head and loads vitrin.css, and
// on 29 Dec the bar's rule sat only in app.css, so it shipped with no background and no
// border and read as a grey line under the title. The style has to be in the sheet the
// page that draws it actually loads.
for (const sheet of ['site/app.css', 'site/vitrin.css']) {
  eq(`the bar has a style in ${sheet}`, /\.stalebar\s*\{/.test(readFileSync(sheet, 'utf8')), true);
}

// A hold is a decision, not a delay: the page speaks every day, not only on the chain's
// due day. macrocenter served 19 Dec prices for eleven days and said nothing, because
// its next due read was a Thursday.
eq('a held chain names the date on its prices on any day', storeBar({ chainDays: [1, 4], generatedAt: NOW, priceReadAt: '2026-12-19T15:51:40Z', heldSince: '2026-12-19T15:51:40Z' }), { kind: 'dated', day: '2026-12-19' });
// ...and so does a chain whose prices are past the freshness limit, due day or not.
eq('prices past the chain limit speak on a day it was not due', storeBar({ chainDays: [1, 4], generatedAt: NOW, priceReadAt: '2026-12-19T15:51:40Z' }), { kind: 'dated', day: '2026-12-19' });
eq('prices inside the limit stay quiet on a day it was not due', storeBar({ chainDays: [6], generatedAt: NOW, priceReadAt: '2026-12-26T10:00:00Z' }), null);
// A chain that dropped to no offers at all must name the last read that worked instead
// of showing a blank grid.
eq('no prices names the last successful read', storeBar({ chainDays: [1, 4], generatedAt: NOW, priceReadAt: null, lastReadAt: '2026-12-28T00:52:28Z' }), { kind: 'empty', day: '2026-12-28' });
eq('no prices and no read says nothing', storeBar({ chainDays: [1, 4], generatedAt: NOW, priceReadAt: null }), null);

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
