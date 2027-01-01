// The asset gate has to catch a tag whose file is not there, and has to stay quiet when
// every path resolves. Both directions, against a made-up tree.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assetGate } from '../assetgate.mjs';

const root = mkdtempSync(join(tmpdir(), 'assetgate-'));
const mk = (p, body) => { const f = join(root, p); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, body); };
let failures = 0;
const check = (name, fn) => { try { fn(); console.log('ok  ' + name); } catch (e) { failures++; console.log('FAIL ' + name + ': ' + e.message); } };
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

// A tree where everything the middleware names exists in dist.
mk('functions/_middleware.js', "const A = '<script src=\"/assets/alert-button.js\" defer></script>';\nconst B = '<script src=\"/assets/header.js\" defer></script>';\n");
mk('functions/assets/header.js', 'console.log(1)\n');
mk('functions/assets/alert-button.js', 'console.log(2)\n');
mk('dist/assets/alert-button.js', 'console.log(2)\n');
mk('dist/assets/header.js', 'console.log(1)\n');
mk('dist/assets/app.css', '.a{color:red}\n');
mk('dist/index.html', '<html><head><link rel="stylesheet" href="/assets/app.css?v=abc123"></head><body><script src="/assets/app.js?v=abc123" defer></script></body></html>');
mk('dist/assets/app.js', 'console.log(3)\n');

check('a complete tree passes and counts what it checked', () => {
  const r = assetGate({ dist: join(root, 'dist'), functions: join(root, 'functions') });
  assert(r.missing.length === 0, 'expected no missing assets, got ' + JSON.stringify(r.missing));
  assert(r.injected.length === 2, 'expected the two injected scripts, got ' + r.injected.join(','));
  assert(r.refs.length === 2, 'expected app.css and app.js, got ' + r.refs.join(','));
  assert(r.pagesChecked === 1, 'expected one page checked, got ' + r.pagesChecked);
});

check('an injected script with no file in dist is caught', () => {
  rmSync(join(root, 'dist/assets/header.js'));
  const r = assetGate({ dist: join(root, 'dist'), functions: join(root, 'functions') });
  assert(r.missing.some((m) => m.path === '/assets/header.js'), 'header.js should be missing: ' + JSON.stringify(r.missing));
  assert(r.missing.every((m) => m.path !== '/assets/alert-button.js'), 'alert-button.js exists and must not be reported');
});

check('a stylesheet a page names but dist does not hold is caught', () => {
  rmSync(join(root, 'dist/assets/app.css'));
  const r = assetGate({ dist: join(root, 'dist'), functions: join(root, 'functions') });
  assert(r.missing.some((m) => m.path === '/assets/app.css'), 'app.css should be missing: ' + JSON.stringify(r.missing));
});

// A picture that left dist for the bucket: the key list says it is there, so it is not
// missing - and a picture nobody uploaded is still missing.
mk('dist/assets/header.js', 'console.log(1)\n');
mk('dist/assets/app.css', '.a{color:red}\n');
const page = (body) => mk('dist/index.html', '<html><head><link rel="stylesheet" href="/assets/app.css"></head><body>' + body + '</body></html>');
const BUCKET = { keys: new Set(['oferta/assets/thumbs/thumb-aaa-480.webp']), prefix: 'oferta' };

check('a picture the bucket holds is not a missing asset', () => {
  page('<img src="/assets/thumbs/thumb-aaa-480.webp">');
  const r = assetGate({ dist: join(root, 'dist'), functions: join(root, 'functions'), bucket: BUCKET });
  assert(r.missing.length === 0, 'nothing should be missing: ' + JSON.stringify(r.missing));
  assert(r.fromBucket.includes('/assets/thumbs/thumb-aaa-480.webp'), 'the bucket answered one picture: ' + JSON.stringify(r.fromBucket));
});

check('a picture nobody uploaded is still a missing asset', () => {
  page('<img src="/assets/thumbs/thumb-aaa-480.webp"><img src="/assets/thumbs/thumb-bbb-480.webp">');
  const r = assetGate({ dist: join(root, 'dist'), functions: join(root, 'functions'), bucket: BUCKET });
  assert(r.missing.some((m) => m.path === '/assets/thumbs/thumb-bbb-480.webp'), 'thumb-bbb was never uploaded and must be reported: ' + JSON.stringify(r.missing));
  assert(r.missing.every((m) => m.path !== '/assets/thumbs/thumb-aaa-480.webp'), 'thumb-aaa is in the bucket and must not be reported');
});

check('without a key list the gate is exactly what it was', () => {
  page('<img src="/assets/thumbs/thumb-aaa-480.webp">');
  const r = assetGate({ dist: join(root, 'dist'), functions: join(root, 'functions') });
  assert(r.missing.some((m) => m.path === '/assets/thumbs/thumb-aaa-480.webp'), 'no bucket means the picture is missing: ' + JSON.stringify(r.missing));
  assert(r.fromBucket.length === 0, 'nothing is answered by a bucket that was not named');
});

check('a stylesheet a page names is still checked against dist, key list or not', () => {
  rmSync(join(root, 'dist/assets/app.css'));
  const r = assetGate({ dist: join(root, 'dist'), functions: join(root, 'functions'), bucket: BUCKET });
  assert(r.missing.some((m) => m.path === '/assets/app.css'), 'the stylesheet is not in dist and not in the key list: ' + JSON.stringify(r.missing));
});

rmSync(root, { recursive: true, force: true });
console.log(failures ? failures + ' failure(s)' : 'asset-gate: all checks passed');
process.exit(failures ? 1 : 0);
