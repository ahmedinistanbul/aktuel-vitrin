// A manual dispatch of late-ingest must ingest what is owed, not nothing.
//
// On 28 Dec a person dispatched late-ingest to get vatan's new firsat rows into the
// catalogue. The run went green and printed "no file-fed chain owes an ingest - every
// pushed read is already merged" while data/vatan.json's read_at was four hours newer
// than data/state/vatan.json's last_ok_at. Cause: a workflow_dispatch has an empty
// github.event.before, so `git diff --name-only "$BEFORE" "$AFTER"` became
// `git diff --name-only HEAD` - the working tree against HEAD, which is empty in a fresh
// checkout - and the owed set came back empty.
//
// A dispatch now reads the owed set from the files instead of a diff. This test runs the
// shipped node block against fixtures, both ways, so a green lie cannot come back.
// Run: node scripts/tests/latedispatch.test.mjs
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const yml = readFileSync('.github/workflows/late-ingest.yml', 'utf8').split('\n');
const startAt = yml.findIndex((l) => l.includes("node - <<'NODE'"));
assert.ok(startAt > 0, 'the chain-naming step still runs a node block');
let endAt = startAt + 1;
while (endAt < yml.length && yml[endAt].trim() !== 'NODE') endAt++;
const script = yml.slice(startAt + 1, endAt).join('\n');

check('the step reads the event name', yml.some((l) => /EVENT:\s*\$\{\{\s*github\.event_name\s*\}\}/.test(l)), true);
check('a manual dispatch no longer diffs', /process\.env\.EVENT === 'workflow_dispatch'/.test(script), true);

const fixture = ({ readAt, lastOk, fileFed = true, paused = false, extra = {} }) => {
  const dir = mkdtempSync(join(tmpdir(), 'latedispatch-'));
  mkdirSync(join(dir, 'data', 'state'), { recursive: true });
  writeFileSync(join(dir, 'data', 'chains.json'), JSON.stringify({
    vatan: { name: 'Vatan', file_fed: fileFed, paused, enabled: true },
    migros: { name: 'Migros', file_fed: false, enabled: true },
    ...extra,
  }));
  writeFileSync(join(dir, 'data', 'vatan.json'), JSON.stringify({ read_at: readAt, items: [] }));
  writeFileSync(join(dir, 'data', 'state', 'vatan.json'), JSON.stringify({ last_ok_at: lastOk }));
  return dir;
};

const run = (dir, env) => {
  try {
    return execFileSync('node', ['-'], {
      cwd: dir, input: script, encoding: 'utf8',
      env: { PATH: process.env.PATH, ...env },
    }).trim().split('\n').filter(Boolean).sort();
  } catch (e) { return ['EXIT ' + e.status]; }
};

const READ = '2026-12-28T09:07:48.874Z';
const EARLIER = '2026-12-28T05:32:41.664Z';

// The case that failed: a read newer than its merge, dispatched by hand.
check('a manual dispatch finds the chain that owes a read',
  run(fixture({ readAt: READ, lastOk: EARLIER }), { EVENT: 'workflow_dispatch', BEFORE: '', AFTER: 'HEAD' }),
  ['vatan']);

// Already merged: still nothing to do, and that answer has to be the true one.
check('a manual dispatch stays quiet when the read is already merged',
  run(fixture({ readAt: EARLIER, lastOk: READ }), { EVENT: 'workflow_dispatch', BEFORE: '', AFTER: 'HEAD' }),
  []);

// A chain the pipeline does not publish from a file is never named, dispatch or push.
check('a chain that is not file-fed is never named',
  run(fixture({ readAt: READ, lastOk: EARLIER, fileFed: false }), { EVENT: 'workflow_dispatch', BEFORE: '', AFTER: 'HEAD' }),
  []);

check('a paused chain is never named',
  run(fixture({ readAt: READ, lastOk: EARLIER, paused: true }), { EVENT: 'workflow_dispatch', BEFORE: '', AFTER: 'HEAD' }),
  []);

// A push still uses the diff, and still names only the file it touched.
const repo = fixture({ readAt: READ, lastOk: EARLIER });
const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', stdio: 'pipe' });
git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
git('add', '-A'); git('commit', '-qm', 'one');
const first = git('rev-parse', 'HEAD').trim();
writeFileSync(join(repo, 'README.md'), 'x');
git('add', '-A'); git('commit', '-qm', 'two');
const second = git('rev-parse', 'HEAD').trim();

check('a push that touches no chain file names nothing',
  run(repo, { EVENT: 'push', BEFORE: first, AFTER: second }), []);

writeFileSync(join(repo, 'data', 'vatan.json'), JSON.stringify({ read_at: READ, items: ['changed'] }));
git('add', '-A'); git('commit', '-qm', 'three');
const third = git('rev-parse', 'HEAD').trim();

check('a push that touches the chain file names that chain',
  run(repo, { EVENT: 'push', BEFORE: second, AFTER: third }), ['vatan']);

console.log(`late dispatch: ${pass} checks passed`);
