// The size gate: a deployment file that is too big is refused before the upload, and every
// file over the line is named at once.
//
// Run 53190511345 built for 45 minutes and died at the deploy on one file,
// dist/data/shard-rows.json at 31.9 MiB. The build's own file count had passed (it counts
// files, not bytes), and the file was a build intermediate that no visitor asks for.
import { mkdtempSync, mkdirSync, rmSync, openSync, ftruncateSync, closeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SIZE_LIMIT, filesBySize, overLimit, mib } from '../sizegate.mjs';

let pass = 0;
let fail = 0;
const check = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { pass++; return; }
  fail++;
  console.error(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};

// A file of a claimed size, without writing the bytes: sparse, so a 30 MiB case costs nothing.
const sparse = (path, bytes) => {
  mkdirSync(join(path, '..'), { recursive: true });
  const fd = openSync(path, 'w');
  ftruncateSync(fd, bytes);
  closeSync(fd);
};

const dir = mkdtempSync(join(tmpdir(), 'sizegate-'));
try {
  sparse(join(dir, 'data/shard-rows.json'), 32 * 1024 * 1024);
  sparse(join(dir, 'data/offers.json'), 18 * 1024 * 1024);
  sparse(join(dir, 'assets/thumbs/a.webp'), 1024);
  sparse(join(dir, 'index.html'), 2048);
  sparse(join(dir, 'data/big-2.json'), 30 * 1024 * 1024);

  // The line is 24 MiB: a file on a provider's 25 MiB limit is a file whose next edit
  // breaks the deploy.
  check('the line is 24 MiB', SIZE_LIMIT, 24 * 1024 * 1024);

  // Every file over the line is named, not the first one found: the point of the gate is
  // that a run does not go red twice for two files it could have seen together.
  check('both files over the line are refused, in size order',
    overLimit(dir).map((f) => f.path.replace(dir + '/', '')),
    ['data/shard-rows.json', 'data/big-2.json']);

  check('a file under the line is not refused',
    overLimit(dir).some((f) => f.path.endsWith('offers.json')), false);

  // The whole tree is read, nested directories included, largest first: the log prints the
  // head of this list on every run so the headroom is visible before a build grows into it.
  check('the whole tree is walked, largest first',
    filesBySize(dir).map((f) => f.path.replace(dir + '/', '')),
    ['data/shard-rows.json', 'data/big-2.json', 'data/offers.json', 'index.html', 'assets/thumbs/a.webp']);

  check('a missing directory is no files, not a throw',
    filesBySize(join(dir, 'nope')), []);

  check('sizes read as MiB', mib(32 * 1024 * 1024), '32.0 MiB');

  // A tree that fits says nothing and deploys.
  const small = join(dir, 'small');
  sparse(join(small, 'data/offers.json'), 18 * 1024 * 1024);
  check('a tree under the line refuses nothing', overLimit(small), []);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

if (fail) { console.error(`size gate: ${fail} failed, ${pass} passed`); process.exit(1); }
console.log(`size gate: ${pass} checks passed`);
