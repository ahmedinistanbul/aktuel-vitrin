// A run that fails must be able to say why. On 28 Dec the 18:03Z site-only died at the
// file-budget gate and the status push then threw "Cannot access 'kvPut' before
// initialization", so the run reported two errors and the real one was buried under a
// second. The failure path reaches pushStatus before the module has evaluated the const
// arrow that declares kvPut; a function declaration is hoisted and cannot hit that.
// Run: node scripts/tests/statuspush.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const src = readFileSync('scripts/pipeline.mjs', 'utf8');

check('kvPut is a hoisted function declaration, not a const arrow',
  /^function kvPut\(key, path, env, attempts = 3\) \{/m.test(src), true);
check('and no const arrow of that name is left behind',
  /const kvPut\s*=/.test(src), false);
check('pushStatus still writes the status through it',
  /kvPut\('ingest:status'/.test(src), true);

console.log(`statuspush: ${pass} checks passed`);
