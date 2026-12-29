// A committed JSON file that does not parse turns whatever reads it into a silent no-op.
// data/file-budget.json reached main on 28 Dec in b51ab4e with its merge conflict markers
// still in the file; the build could not parse it and printed "the file stop line is not
// being checked this run", so the file-size stop line was off for every build after that
// and nothing said so. A conflict committed into JSON is not exotic - it is what a rebase
// leaves behind when the file is data and nobody opens it.
//
// It happened again on 29 Dec, in a JSONL file: the Alerts step's autostash pull committed
// three conflict-marker lines into data/pipeline-runs.jsonl, and the run log that every
// later diagnosis is read from was unparseable from that line down. A .jsonl is not one
// JSON document, so JSON.parse on the whole file was never going to see it - each line is
// its own document and each line is parsed here.
//
// This walks every tracked JSON file and parses it. Run: node scripts/tests/jsonvalid.test.mjs
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const SKIP = new Set(['node_modules', 'dist', '.git', '.cache']);
const files = [];
const lines = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else if (name.endsWith('.json')) files.push(p);
    else if (name.endsWith('.jsonl')) lines.push(p);
  }
};
walk(ROOT);

const bad = [];
for (const f of lines) {
  const text = readFileSync(f, 'utf8');
  const rows = text.split('\n');
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i].trim()) continue;
    try { JSON.parse(rows[i]); } catch (e) {
      const marker = /^(<{7}|={7}|>{7})/.test(rows[i]);
      bad.push(`${relative(ROOT, f)} line ${i + 1}: ${e.message}${marker ? ' (merge conflict marker in a JSONL file)' : ''}`);
      break;
    }
  }
}
for (const f of files) {
  const text = readFileSync(f, 'utf8');
  try { JSON.parse(text); } catch (e) {
    const marker = /^(<{7}|={7}|>{7})/m.test(text);
    bad.push(`${relative(ROOT, f)}: ${e.message}${marker ? ' (merge conflict markers in the file)' : ''}`);
  }
}

if (bad.length) {
  for (const b of bad) console.error('FAIL ' + b);
  console.error(`jsonvalid: ${bad.length} of ${files.length} committed JSON files do not parse`);
  process.exit(1);
}
console.log(`jsonvalid: ${files.length} committed JSON files and ${lines.length} JSONL files parse`);
