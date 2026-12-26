// The API must serve the catalogue the site publishes, not the chat's deduped pack.
//
// On 26 Dec the site published 24,469 offers and /api/offers.json answered 23,659: the
// search box and every filter chip read that array, so 810 offers (ikea, karaca) existed
// on the site and could not be found. This pins the route to the published catalogue and
// the pipeline to a check that fails when the two counts differ.
import { readFileSync } from 'node:fs';

let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.error('FAIL ' + m); } };

const worker = readFileSync(new URL('../../worker/index.js', import.meta.url), 'utf8');
const pipeline = readFileSync(new URL('../pipeline.mjs', import.meta.url), 'utf8');
const assistant = readFileSync(new URL('../../worker/assistant.js', import.meta.url), 'utf8');

ok(/loadCatalogue\(env\)/.test(worker), 'the offers route reads the published catalogue');
ok(/env\.DEALS\.get\('offers:v1'/.test(worker), 'and it reads offers:v1, the file the site serves');
ok(/\|\| \(await loadChat\(env\)\)/.test(worker), 'the chat pack stays as a fallback only');
ok(/the API serves \$\{apiTotal\} offers but the site publishes \$\{built\}/.test(pipeline),
  'the pipeline fails when the API and the site disagree on the count');
ok(/apiTotal === built/.test(pipeline), 'and it waits for KV before it judges');

// Russian was the one language missing from the fallback sentences.
for (const name of ['NO_EXACT', 'NOT_COVERED', 'STORE_MISS', 'NO_ATTRIBUTE']) {
  const m = assistant.match(new RegExp('const ' + name + ' = \\{([\\s\\S]*?)\\n\\};'));
  ok(m && /^\s{2}ru:/m.test(m[1]), name + ' carries Russian');
}
ok(/QUESTION_WORDS/.test(assistant), 'question words are stripped before the exact-match check');

if (failures) { console.error(`api catalogue: ${failures} failure(s)`); process.exit(1); }
console.log('api catalogue: 8 checks passed');
