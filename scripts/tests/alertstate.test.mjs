// Alert state reaches KV, and the next run reads it back.
//
// The bug this pins: scripts/alert.mjs read and wrote the state with execFileSync and never
// imported it, so the read threw and fell back to the state file in the run's own checkout,
// and the write logged 'alert state not written to KV: execFileSync is not defined'. A run
// standing on an older commit then re-sent conditions another run had already reported.
//
// The proof is the real program, run twice, with a stand-in for wrangler on PATH: the first
// run must write the state through `kv key put`, and the second must read it back through
// `kv key get` and treat its conditions as already reported.
// Run: node scripts/tests/alertstate.test.mjs
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, existsSync, readFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

let pass = 0;
const ok = (cond, msg) => { if (!cond) { console.error('FAIL ' + msg); process.exitCode = 1; } else pass++; };

const root = new URL('../..', import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), 'alertstate-'));
const bin = join(dir, 'bin');
mkdirSync(bin, { recursive: true });

// The stand-in: `kv key get` answers with FAKE_KV_VALUE when it is set, `kv key put` copies
// the --path file to FAKE_KV_OUT and records the key it was given.
const fake = join(bin, 'npx');
writeFileSync(fake, `#!/bin/sh
case "$*" in
  *"kv key get"*)
    if [ -n "$FAKE_KV_VALUE" ] && [ -s "$FAKE_KV_VALUE" ]; then cat "$FAKE_KV_VALUE"; exit 0; fi
    exit 1 ;;
  *"kv key put"*)
    key=""; path=""
    while [ $# -gt 0 ]; do
      case "$1" in
        --path) shift; path="$1" ;;
        alert:*) key="$1" ;;
      esac
      shift
    done
    printf '%s' "$key" > "$FAKE_KV_KEY_OUT"
    cp "$path" "$FAKE_KV_OUT"
    exit 0 ;;
esac
exit 0
`);
chmodSync(fake, 0o755);

const stateFile = join(root, 'data/alert-state.json');
const logFile = join(root, 'data/alert-log.jsonl');
const savedState = existsSync(stateFile) ? readFileSync(stateFile) : null;
const savedLog = existsSync(logFile) ? readFileSync(logFile) : null;

const run = (env) => spawnSync('node', ['scripts/alert.mjs'], {
  cwd: root,
  env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, KV_NAMESPACE_ID: 'ns-test', CLOUDFLARE_API_TOKEN: 'tok-test', RESEND_API_KEY: 're-test', ALERT_TO: 'test@example.invalid', ...env },
  encoding: 'utf8',
  timeout: 60000,
});

try {
  const put = join(dir, 'state.json');
  const keyOut = join(dir, 'key.txt');
  const r1 = run({ FAKE_KV_VALUE: '', FAKE_KV_OUT: put, FAKE_KV_KEY_OUT: keyOut });
  ok(r1.status === 0, `the first run exits 0 (status ${r1.status}, ${(r1.stderr || '').slice(-300)})`);
  ok(!/execFileSync is not defined/.test(r1.stderr || ''), 'no "execFileSync is not defined" in the first run');
  ok(existsSync(put), 'the first run writes the state through wrangler kv key put');
  ok(existsSync(keyOut) && readFileSync(keyOut, 'utf8') === 'alert:state', 'and it writes the alert:state key');
  let written = {};
  try { written = JSON.parse(readFileSync(put, 'utf8')); } catch { /* reported below */ }
  ok(Object.keys(written).length > 0, `the state it writes carries keys (${Object.keys(written).length})`);

  // Second run: the same state comes back from KV, so its conditions are standing.
  const r2 = run({ FAKE_KV_VALUE: put, FAKE_KV_OUT: join(dir, 'state2.json'), FAKE_KV_KEY_OUT: join(dir, 'key2.txt') });
  ok(r2.status === 0, `the second run exits 0 (status ${r2.status})`);
  ok(/key\(s\) from KV/.test(r2.stdout || ''), 'the second run reads its state from KV');
  ok(/already reported/.test(r2.stdout || ''), 'and reports the conditions as already reported');
} finally {
  // The test must not leave the repository's own state behind.
  if (savedState) writeFileSync(stateFile, savedState); else { try { unlinkSync(stateFile); } catch { /* nothing */ } }
  if (savedLog) writeFileSync(logFile, savedLog); else { try { unlinkSync(logFile); } catch { /* nothing */ } }
}

if (process.exitCode) console.error('alertstate: failures above');
else console.log(`alertstate: ${pass} checks passed`);
