// A store page must print when that chain's prices were actually read.
//
// The bug this pins: the page took the pipeline's freshness record before the
// offers' own read_at, so CarrefourSA - a file-fed chain read at 06:46 - printed
// 07:35, the build time. A page that says the data is fresher than it is cannot be
// caught by looking at the page alone, so the choice is tested here.
import { lastReadAt } from '../storepage.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, got) => {
  if (cond) { pass++; return; }
  fail++;
  console.error('FAIL ' + name + '  got: ' + JSON.stringify(got));
};

const fileFed = lastReadAt({
  store: 'carrefoursa',
  offers: [
    { store: 'carrefoursa', read_at: '2026-12-19T03:46:00.000Z' },
    { store: 'carrefoursa', read_at: '2026-12-19T03:52:00.000Z' },
    { store: 'migros', read_at: '2026-12-19T04:40:00.000Z' },
  ],
  fresh: [{ chain: 'carrefoursa', last_read_at: '2026-12-19T04:35:08.672Z' }],
  generatedAt: '2026-12-19T04:40:00.000Z',
});
ok('file-fed chain uses the offers read_at, not the build time',
  fileFed === '2026-12-19T03:52:00.000Z', fileFed);
ok('file-fed chain never reports the freshness/build time when its rows carry one',
  fileFed !== '2026-12-19T04:35:08.672Z' && fileFed !== '2026-12-19T04:40:00.000Z', fileFed);

const pipelineFed = lastReadAt({
  store: 'watsons',
  offers: [{ store: 'watsons' }, { store: 'watsons' }],
  fresh: [{ chain: 'watsons', last_read_at: '2026-12-18T21:53:30.292Z' }],
  generatedAt: '2026-12-19T04:40:00.000Z',
});
ok('pipeline chain uses its recorded last read',
  pipelineFed === '2026-12-18T21:53:30.292Z', pipelineFed);

const nothing = lastReadAt({
  store: 'happy',
  offers: [{ store: 'migros', read_at: '2026-12-19T03:00:00.000Z' }],
  fresh: [{ chain: 'migros', last_read_at: '2026-12-19T03:00:00.000Z' }],
  generatedAt: '2026-12-19T04:40:00.000Z',
});
ok('a chain with nothing recorded falls back to the build time',
  nothing === '2026-12-19T04:40:00.000Z', nothing);

const badDate = lastReadAt({
  store: 'a101',
  offers: [{ store: 'a101', read_at: 'not a date' }, { store: 'a101', read_at: '2026-12-19T02:00:00.000Z' }],
  fresh: [{ chain: 'a101', last_read_at: '2026-12-19T04:35:00.000Z' }],
  generatedAt: '2026-12-19T04:40:00.000Z',
});
ok('an unparseable read_at is ignored', badDate === '2026-12-19T02:00:00.000Z', badDate);

console.log(`storepage: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
