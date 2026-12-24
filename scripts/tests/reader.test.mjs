// The reader fingerprint decides whether a chain whose module changed gets read again
// even though its state says it already merged today. cagri, 24 December: the discount
// reader shipped at 18:12 and the chain never re-read. These are the cases that decide
// whether the fix works or turns into a re-read of everything, every run.
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PATHS, READER_VERSION, readerHash, readerDue, readerDueFrom, isDue } from '../ingest/lib.mjs';

let pass = 0;
const fail = [];
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};

// A real chain, read against whatever its state actually holds. The first version of this
// asserted the state carried no reader - true only until the first run with this code
// wrote one, which is exactly what happened, and the test then failed on a correct state.
// The contract is what matters: no stored reader, or the current one, is not a change.
check('a chain whose reader is absent or current is not due', readerDue('bim').due, false);
check('a stored reader is either absent or the current hash', [null, readerHash('bim')].includes(readerDue('bim').stored), true);

// Missing is not changed, in both directions.
check('no stored reader is not a change', readerDueFrom(undefined, 'abc'), false);
check('no current reader is not a change', readerDueFrom('abc', null), false);
check('an empty string is not a change', readerDueFrom('', 'abc'), false);

// The comparison itself.
check('the same reader is not a change', readerDueFrom('abc123', 'abc123'), false);
check('a different reader is a change', readerDueFrom('abc123', 'def456'), true);

// The hash: per chain, stable, and it moves when READER_VERSION moves.
const bim = readerHash('bim');
check('the hash is sixteen hex characters', /^[0-9a-f]{16}$/.test(bim || ''), true);
check('the hash is stable across calls', readerHash('bim'), bim);
check('two chains hash differently', readerHash('bim') !== readerHash('a101'), true);
check('a chain with no module has no hash', readerHash('__no_such_chain__'), null);

// The version is part of the hash, so bumping it re-reads every chain on purpose.
const lib = await import('node:fs').then((fs) => fs.readFileSync('scripts/ingest/lib.mjs', 'utf8'));
check('READER_VERSION is declared', /export const READER_VERSION = \d+;/.test(lib), true);

// The due check end to end, on a state directory of our own so the repo's is untouched.
const real = PATHS.state;
const dir = mkdtempSync(join(tmpdir(), 'reader-'));
try {
  PATHS.state = dir;
  const chain = { id: 'bim', days: [] };
  const stateFile = join(dir, 'bim.json');
  const today = new Date().toISOString();

  writeFileSync(stateFile, JSON.stringify({ last_ok_at: today, count: 124 }));
  check('merged today, no reader: not due', isDue(chain).due, false);
  check('merged today, no reader: no reader flag', isDue(chain).readerChanged, false);

  writeFileSync(stateFile, JSON.stringify({ last_ok_at: today, count: 124, reader: bim }));
  check('merged today under the current reader: not due', isDue(chain).due, false);

  // The case that shipped the cagri miss: merged this morning, module fixed at noon.
  writeFileSync(stateFile, JSON.stringify({ last_ok_at: today, count: 124, reader: 'deadbeefdeadbeef' }));
  const d = isDue(chain);
  check('merged today under an older reader: due', d.due, true);
  check('merged today under an older reader: says why', d.readerChanged, true);

  // Once the read lands, the state carries the current reader and the chain settles.
  writeFileSync(stateFile, JSON.stringify({ last_ok_at: today, count: 124, reader: bim }));
  check('after the re-read: not due again', isDue(chain).due, false);

  // A cleared state is the 541f830 case: it must not mark every chain due at once.
  writeFileSync(stateFile, JSON.stringify({}));
  check('a cleared state is not due', isDue(chain).due, false);
} finally {
  PATHS.state = real;
  rmSync(dir, { recursive: true, force: true });
}

if (fail.length) {
  console.log(`reader: ${pass} passed, ${fail.length} FAILED`);
  for (const f of fail) console.log('  ' + f);
  process.exit(1);
}
console.log(`reader: ${pass} checks passed`);
