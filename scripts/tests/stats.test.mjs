// The statistics page is read on a phone, at night, by the owner. Two things must not be
// wrong: which day a number belongs to, and what the page says when the API fails.
//
//   1. "today" is the Istanbul day, not the UTC day: a visit at 00:30 local belongs to
//      the new day, and one at 23:30 UTC the evening before belongs to it too.
//   2. an hour bucket is the local hour.
//   3. a failed read is said in words, and no zero is printed as if it were traffic.
//   4. the password check is the real one: right password in, wrong password out.
import { dayStartUtc, dayLabel, istanbulHour, shapeStats, statsQuery, renderStats, renderLogin, hashPassword, verifyPassword, esc, dayName, clock } from '../../worker/stats.js';

let pass = 0;
const fail = [];
const ok = (name, cond, detail) => { if (cond) pass += 1; else fail.push(`${name}${detail ? ' - ' + detail : ''}`); };

// --- the day boundary ---------------------------------------------------------------
// 2026-12-27 00:30 Istanbul = 2026-12-26 21:30 UTC.
const lateNight = Date.parse('2026-12-26T21:30:00Z');
ok('00:30 local starts the new local day', dayLabel(dayStartUtc(lateNight)) === '2026-12-27', dayLabel(dayStartUtc(lateNight)));
// 2026-12-27 23:30 Istanbul = 20:30 UTC.
const evening = Date.parse('2026-12-27T20:30:00Z');
ok('23:30 local is still the same local day', dayLabel(dayStartUtc(evening)) === '2026-12-27', dayLabel(dayStartUtc(evening)));
// 20:59 UTC on the 27th is 23:59 local: the same day. 21:00 UTC is the next one.
ok('the boundary sits at 21:00 UTC', dayLabel(dayStartUtc(Date.parse('2026-12-27T20:59:00Z'))) === '2026-12-27'
  && dayLabel(dayStartUtc(Date.parse('2026-12-27T21:00:00Z'))) === '2026-12-28');

// --- the hour bucket ----------------------------------------------------------------
ok('21:00Z is hour 0 locally', istanbulHour('2026-12-26T21:00:00Z') === 0, String(istanbulHour('2026-12-26T21:00:00Z')));
ok('20:00Z is hour 23 locally', istanbulHour('2026-12-27T20:00:00Z') === 23, String(istanbulHour('2026-12-27T20:00:00Z')));
ok('a broken timestamp is null, not hour 0', istanbulHour('not-a-date') === null);

// --- the query ----------------------------------------------------------------------
const q = statsQuery(evening);
ok('the query excludes bots', /bot: 0/.test(q), q.slice(0, 120));
ok('the query is scoped to the site tag', /9be9accf72fe41958627e4141dcda481/.test(q));
ok('the query asks for hourly rows', /todayHourly: rumPageloadEventsAdaptiveGroups/.test(q) && /datetimeHour/.test(q));
ok('the query asks for top pages', /topPages: rumPageloadEventsAdaptiveGroups/.test(q) && /requestPath/.test(q));
ok('the query has no token in it', !/Bearer|authorization/i.test(q));
// Every alias must carry its own start. Without one the API picks a range wider than the
// 13 weeks it allows and refuses the whole query: measured on the live worker, 27 Dec.
ok('every alias is bounded by a start time', (q.match(/datetime_geq/g) || []).length === (q.match(/rumPageloadEventsAdaptiveGroups\(/g) || []).length,
  `${(q.match(/datetime_geq/g) || []).length} starts for ${(q.match(/rumPageloadEventsAdaptiveGroups\(/g) || []).length} aliases`);

// --- the shape, from a recorded answer ----------------------------------------------
const answer = {
  data: {
    viewer: {
      accounts: [{
        today: [{ count: 143, sum: { visits: 79 } }],
        yesterday: [{ count: 245, sum: { visits: 83 } }],
        last24: [{ count: 143, sum: { visits: 79 } }],
        last7: [{ count: 820, sum: { visits: 376 } }],
        last30: [{ count: 710, sum: { visits: 280 } }],
        todayHourly: [
          { count: 7, sum: { visits: 3 }, dimensions: { datetimeHour: '2026-12-26T21:00:00Z' } },
          { count: 16, sum: { visits: 13 }, dimensions: { datetimeHour: '2026-12-27T15:00:00Z' } },
          // two rows in one hour must add up, not replace
          { count: 4, sum: { visits: 2 }, dimensions: { datetimeHour: '2026-12-27T15:00:00Z' } },
        ],
        topPages: [{ count: 362, sum: { visits: 226 }, dimensions: { requestPath: '/' } }],
        topRefs: [{ count: 444, dimensions: { refererHost: 'oferta.com.tr' } }],
        firstDay: [{ dimensions: { date: '2026-12-24' } }],
      }],
    },
  },
};
const s = shapeStats(answer, evening);
ok('today is read from the total row', s.ok && s.today.views === 143 && s.today.visits === 79);
ok('yesterday is its own day', s.yesterday.views === 245 && s.yesterday.day === '2026-12-26');
ok('hour 0 is the first local hour', s.hourly[0].views === 7, String(s.hourly[0].views));
ok('two rows in one hour add up', s.hourly[18].views === 20 && s.hourly[18].visits === 15, JSON.stringify(s.hourly[18]));
ok('the hour list has 24 buckets', s.hourly.length === 24);
ok('top pages keep their path', s.pages[0].path === '/' && s.pages[0].views === 362);
ok('the counter start is carried', s.countingSince === '2026-12-24');

// --- failures are said in words ------------------------------------------------------
const broken = renderStats({ ok: false, error: 'the analytics API answered HTTP 502' }, evening);
ok('a failed read says it failed', /الأرقام مش متاحة/.test(broken));
ok('a failed read names the reason', /HTTP 502/.test(broken));
ok('a failed read prints no traffic number', !/class="big"/.test(broken));
const noAccount = shapeStats({ data: { viewer: { accounts: [] } } }, evening);
ok('an empty answer is not a zero', noAccount.ok === false);

// --- the login page -------------------------------------------------------------------
const login = renderLogin();
ok('the login page shows no number', !/class="big"/.test(login));
ok('the login page is not indexable', /noindex/.test(login));

// --- the password ---------------------------------------------------------------------
const stored = await hashPassword('a-test-password-1234');
ok('the right password verifies', await verifyPassword('a-test-password-1234', stored));
ok('a wrong password does not', !(await verifyPassword('a-test-password-1235', stored)));
ok('the stored hash carries its iteration count', /^pbkdf2\$100000\$/.test(stored));
ok('a broken stored hash is refused, not thrown', !(await verifyPassword('x', 'nonsense')));

// --- text -------------------------------------------------------------------------------
ok('a path is escaped', esc('/a<b>"c"') === '/a&lt;b&gt;&quot;c&quot;');
ok('a day is named in Arabic', dayName('2026-12-27') === '27 ديسمبر', dayName('2026-12-27'));
ok('the clock is 12-hour local', clock(Date.parse('2026-12-27T20:30:00Z')) === '11:30 م', clock(Date.parse('2026-12-27T20:30:00Z')));
ok('midnight reads 12 am, not 0', clock(Date.parse('2026-12-26T21:00:00Z')) === '12:00 ص', clock(Date.parse('2026-12-26T21:00:00Z')));

console.log(`${pass} passed, ${fail.length} failed`);
if (fail.length) { for (const f of fail) console.log('FAIL: ' + f); process.exit(1); }
