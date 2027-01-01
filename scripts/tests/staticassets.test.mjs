// The step the pre-flight was missing, tested on a made-up tree.
//
// The pipeline copied site/*.css|js|png into dist/assets and site/_headers into dist, and the
// pre-flight did not - so it reported /assets/sheets.js as a dead link the run never has, and
// the first pre-flight went red on a step it had skipped. One function now, called by both.
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { copyStaticAssets, STATIC_FILES } from '../staticassets.mjs';

const root = mkdtempSync(join(tmpdir(), 'staticassets-'));
const site = join(root, 'site');
const dist = join(root, 'dist');
mkdirSync(site, { recursive: true });
mkdirSync(dist, { recursive: true });
for (const f of STATIC_FILES) writeFileSync(join(site, f), `/* ${f} */\n`);
writeFileSync(join(site, '_headers'), '/*\n  X-Test: 1\n');

let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.error('FAIL ' + m); } };

const r = copyStaticAssets(dist, { site, run: execFileSync });
ok(r.copied === STATIC_FILES.length, `every static file is copied (copied=${r.copied})`);
for (const f of STATIC_FILES) ok(existsSync(join(dist, 'assets', f)), `${f} lands in dist/assets`);
ok(existsSync(join(dist, '_headers')), '_headers lands in dist');
ok(readFileSync(join(dist, 'assets', 'sheets.js'), 'utf8').includes('sheets.js'), 'the copied file is the real one');

// A site/ with a file removed copies the rest and says how many.
rmSync(join(site, 'og.png'));
const r2 = copyStaticAssets(dist, { site, run: execFileSync });
ok(r2.copied === STATIC_FILES.length - 1, `a missing source file is skipped, not fatal (copied=${r2.copied})`);

// No site/ at all is not a crash: the caller decides what that means.
const r3 = copyStaticAssets(dist, { site: join(root, 'nope'), run: execFileSync });
ok(r3.copied === 0 && /no .* directory/.test(r3.why), 'no site/ is reported, not thrown');

rmSync(root, { recursive: true, force: true });
console.log(failures ? `staticassets: ${failures} failure(s)` : 'staticassets: all checks passed');
process.exit(failures ? 1 : 0);
