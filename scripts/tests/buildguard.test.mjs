// Which commit a run may build, proved in a real repository.
//
// 1 Jan: a dispatch named 0c06786, the bot committed a run log to main, and the run checked
// out 0c06786 while main had moved. The old guard demanded equality and refused the run
// before it started - ten minutes of runner and the day's deploy, lost to a commit that
// touches no code. The rule now is ancestry, and it is a script so it can be run here.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = mkdtempSync(join(tmpdir(), 'buildguard-'));
let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.error('FAIL ' + m); } };
const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8' });
const commit = (msg) => {
  writeFileSync(join(root, 'f.txt'), msg);
  git('add', '.');
  git('commit', '-q', '-m', msg);
  return git('rev-parse', 'HEAD').stdout.trim();
};
const SCRIPT = join(process.cwd(), 'scripts/buildguard.sh');
const guard = (head, want, main) => {
  // In the temp repository: the guard asks git about ancestry, and git answers for the
  // repository it is standing in.
  const r = spawnSync('bash', [SCRIPT, head, want, main], { cwd: root, encoding: 'utf8' });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
};

git('init', '-q', '-b', 'main');
git('config', 'user.email', 't@t');
git('config', 'user.name', 't');
const a = commit('a');
const b = commit('b');
const c = commit('c');
// A commit that is not on main at all.
git('checkout', '-q', '-b', 'side', a);
const side = commit('side');
git('checkout', '-q', 'main');

const r1 = guard(b, b, c);
ok(r1.code === 0, 'HEAD is the commit the run was told to build');

const r2 = guard(c, b, c);
ok(r2.code === 0, `HEAD ahead of WANT and on main is allowed (${r2.out.trim()})`);
ok(/is ahead of .* and on main/.test(r2.out), 'and it says so');

const r3 = guard(b, c, c);
ok(r3.code !== 0, 'HEAD behind WANT is refused');
ok(/does not descend/.test(r3.out), 'and the refusal names why');

const r4 = guard(side, b, c);
ok(r4.code !== 0, 'a commit that was never main is refused');

const r5 = guard(side, side, c);
ok(r5.code !== 0, 'even when that commit is the one the run asked for');
ok(/is not on main/.test(r5.out), 'and the refusal says it is not on main');

rmSync(root, { recursive: true, force: true });
console.log(failures ? `buildguard: ${failures} failure(s)` : 'buildguard: all checks passed');
process.exit(failures ? 1 : 0);
