// The week on the catalogue page is this build's week, not a date from a spread.
//
// Measured 30 Dec: /tr/aktuel/ said "14-20 Aralık 2026" seven times while the site was
// serving a catalogue generated that morning. The label came from pipeline/fetch.mjs, the
// only script that ever computed it; the pipeline's merge copies `...data` and the build
// wrote data.week_label straight out, so the value froze on 18 December.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { weekLabel } from '../../pipeline/week.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const ok = (name, v) => { assert.ok(v, name); pass++; };

// The frozen value, reproduced: this is the label the site was serving.
check('18 December is the week the site was stuck on', weekLabel(new Date('2026-12-18T12:00:00Z')), '14–20 Aralık 2026');
check('30 December is a different week', weekLabel(new Date('2026-12-30T12:00:00Z')), '28 Aralık – 3 Ocak 2027');
check('the Monday belongs to its own week', weekLabel(new Date('2026-12-28T00:00:00Z')), '28 Aralık – 3 Ocak 2027');
check('and so does the Sunday', weekLabel(new Date('2027-01-03T23:00:00Z')), '28 Aralık – 3 Ocak 2027');
check('the next Monday starts a new one', weekLabel(new Date('2027-01-04T00:00:00Z')), '4–10 Ocak 2027');
check('a week inside one month keeps the short form', weekLabel(new Date('2026-12-09T12:00:00Z')), '7–13 Aralık 2026');

// The build computes it; the catalogue's own copy is not what ships.
{
  const build = readFileSync('build.mjs', 'utf8');
  ok('the build stamps the label from its own clock', /week_label: isoWeekLabel\(new Date\(BUILT_AT\)\)/.test(build));
  ok('and no longer passes the catalogue field through', !/week_label: data\.week_label/.test(build));
}
// One implementation: fetch.mjs re-exports rather than keeping its own.
{
  const fetchSrc = readFileSync('pipeline/fetch.mjs', 'utf8');
  ok('fetch.mjs re-exports the shared label', /from '\.\/week\.mjs'/.test(fetchSrc));
  ok('and does not define a second one', !/export function weekLabel/.test(fetchSrc));
}

console.log(`${pass} passed, 0 failed`);
