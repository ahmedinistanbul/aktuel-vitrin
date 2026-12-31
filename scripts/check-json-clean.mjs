// No commit may carry a JSON file that does not parse.
//
// Three times in three days a rebase left conflict markers in a committed data file:
// data/file-budget.json (29 Dec), data/pipeline-runs.jsonl and data/alert-log.jsonl
// (31 Dec). Each time the file stopped parsing, jsonvalid failed ci on every later
// push, and the site's own gates read the file as empty or skipped it silently.
//
// The mechanism is `git pull --rebase --autostash`: when the stash is re-applied after
// a successful rebase and the re-apply conflicts, git writes the conflict markers into
// the working tree and exits non-zero - but the step has already committed, and a later
// step's `git add -A data` stages the markers and commits them. Nothing in the pipeline
// ever looked at the bytes it was committing.
//
// This is that look. It reads every tracked .json and .jsonl under data/ and
// releases.jsonl, and fails on a conflict marker or a document that does not parse.
// Wire it as a step before the first commit of the run; it costs about a second.
//
// Usage: node scripts/check-json-clean.mjs [root]

import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const root = process.argv[2] || '.';
const MARKER = /^(<{7}|={7}|>{7})( |$)/m;

// Tracked files only: an untracked scratch file is not a commit waiting to happen.
const tracked = execFileSync('git', ['ls-files', 'data', 'releases.jsonl'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter((p) => p && (p.endsWith('.json') || p.endsWith('.jsonl')));

const problems = [];
let documents = 0;
for (const rel of tracked) {
  const path = `${root}/${rel}`;
  if (!existsSync(path)) continue;
  const text = readFileSync(path, 'utf8');
  if (MARKER.test(text)) {
    const line = text.split('\n').findIndex((l) => MARKER.test(l)) + 1;
    problems.push(`${rel} line ${line}: conflict marker`);
    continue;
  }
  if (rel.endsWith('.jsonl')) {
    const rows = text.split('\n');
    for (let i = 0; i < rows.length; i++) {
      if (!rows[i].trim()) continue;
      try { JSON.parse(rows[i]); documents++; } catch (e) {
        problems.push(`${rel} line ${i + 1}: ${e.message}`);
        break;
      }
    }
  } else {
    try { JSON.parse(text); documents++; } catch (e) {
      problems.push(`${rel}: ${e.message}`);
    }
  }
}

if (problems.length) {
  for (const p of problems) console.error(`FAIL ${p}`);
  console.error(`json-clean: ${problems.length} committed file(s) would not parse; refusing this commit`);
  process.exit(1);
}
console.log(`json-clean: ${tracked.length} committed JSON file(s), ${documents} document(s), no conflict markers, all parse`);
