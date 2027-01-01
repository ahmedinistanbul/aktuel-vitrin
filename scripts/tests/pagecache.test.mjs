// The page cache decides which pages are copied instead of rendered. A wrong answer is
// a page of stale prices, so every rule that can say "same page" is tested here in both
// directions: the case it must reuse, and the case it must refuse.
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PageCache, pageKindScope, PAGE_KINDS, rowDigests, rowsFingerprint } from '../pagecache.mjs';

const root = mkdtempSync(join(tmpdir(), 'pagecache-'));
let n = 0;
const fresh = (opts = {}) => {
  const dir = opts.dir || join(root, 'c' + (++n));
  mkdirSync(dir, { recursive: true });
  return new PageCache({ dir, code: opts.code || 'code-A', config: opts.config || 'conf-A', enabled: true, log: () => {} });
};
let failures = 0;
const check = (name, fn) => { try { fn(); console.log('ok  ' + name); } catch (e) { failures++; console.log('FAIL ' + name + ': ' + e.message); } };
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

const TOK = (v = 'A') => ({ pageVersion: 'pv' + v, buildStamp: 'stamp' + v, updatedLabel: 'label' + v });
const PAGE = '<html data-generated="stampA" data-offers-src="/data/page.json?v=pvA"><body>labelA</body></html>';

check('a cold cache reuses nothing', () => {
  const c = fresh().open();
  assert(c.state === 'cold', 'expected a cold cache, got ' + c.state);
  assert(c.take('k', TOK()) === null, 'a cold cache must not return a page');
});

check('a page that was put is taken back byte for byte', () => {
  const c = fresh().open();
  c.put('k', PAGE, TOK());
  c.save();
  const d = fresh({ dir: c.dir }).open();
  assert(d.state === 'warm', 'expected a warm cache, got ' + d.state);
  const back = d.take('k', TOK());
  assert(back === PAGE, 'the stored page came back changed');
});

check('a page whose rows changed is not the same page', () => {
  const c = fresh().open();
  const before = rowDigests([{ id: 'a', price: 10 }, { id: 'b', price: 20 }]);
  const after = rowDigests([{ id: 'a', price: 11 }, { id: 'b', price: 20 }]);
  const k1 = c.key({ lang: 'tr', routeId: '/tr/store/bim/', rows: rowsFingerprint([{ id: 'a' }, { id: 'b' }], before), extra: 'x' });
  const k2 = c.key({ lang: 'tr', routeId: '/tr/store/bim/', rows: rowsFingerprint([{ id: 'a' }, { id: 'b' }], after), extra: 'x' });
  assert(k1 !== k2, 'a changed row must change the key');
});

check('a page whose rows were reordered is not the same page', () => {
  const c = fresh().open();
  const d = rowDigests([{ id: 'a' }, { id: 'b' }]);
  const k1 = c.key({ lang: 'tr', routeId: '/r/', rows: rowsFingerprint([{ id: 'a' }, { id: 'b' }], d), extra: '' });
  const k2 = c.key({ lang: 'tr', routeId: '/r/', rows: rowsFingerprint([{ id: 'b' }, { id: 'a' }], d), extra: '' });
  assert(k1 !== k2, 'a reordered list must change the key: the page shows an order');
});

check('the day and the shop stamps are part of the key', () => {
  const c = fresh().open();
  const d = rowDigests([{ id: 'a' }]);
  const rows = rowsFingerprint([{ id: 'a' }], d);
  const a = c.key({ lang: 'tr', routeId: '/r/', rows, extra: '2027-01-01|bim=0|1' });
  const b = c.key({ lang: 'tr', routeId: '/r/', rows, extra: '2027-01-02|bim=0|1' });
  const e = c.key({ lang: 'tr', routeId: '/r/', rows, extra: '2027-01-01|bim=1|2' });
  assert(a !== b && a !== e, 'the day and the store read stamp must move the key');
});

check('a damaged cache file is a miss, not a wrong page', () => {
  const c = fresh().open();
  c.put('k', PAGE, TOK());
  c.save();
  const files = readdirSync(c.genDir).filter((f) => f.endsWith('.html.gz'));
  writeFileSync(join(c.genDir, files[0]), 'not gzip at all');
  const d = fresh({ dir: c.dir }).open();
  assert(d.take('k', TOK()) === null, 'a file that does not match its record must not be served');
  assert(d.rejected === 1, 'the rejection must be counted, got ' + d.rejected);
});

check('a missing cache file is a miss', () => {
  const c = fresh().open();
  c.put('k', PAGE, TOK());
  c.save();
  const files = readdirSync(c.genDir).filter((f) => f.endsWith('.html.gz'));
  rmSync(join(c.genDir, files[0]));
  const d = fresh({ dir: c.dir }).open();
  assert(d.take('k', TOK()) === null, 'a page whose file is gone must be rendered');
});

check('another code version drops the whole generation', () => {
  const c = fresh().open();
  c.put('k', PAGE, TOK());
  c.save();
  const d = fresh({ code: 'code-B', dir: c.dir }).open();
  assert(d.state === 'cold', 'a code change must discard the cache, got ' + d.state);
  assert(d.take('k', TOK()) === null, 'a page from other code must not be served');
});

check('another config drops the whole generation', () => {
  const c = fresh().open();
  c.put('k', PAGE, TOK());
  c.save();
  const d = fresh({ config: 'conf-B', dir: c.dir }).open();
  assert(d.state === 'cold', 'a config change must discard the cache, got ' + d.state);
});

check('an unreadable manifest is a full render', () => {
  const c = fresh().open();
  c.put('k', PAGE, TOK());
  c.save();
  writeFileSync(join(c.genDir, 'manifest.json'), '{ this is not json');
  const d = fresh({ dir: c.dir }).open();
  assert(d.state === 'cold', 'an unreadable manifest must render everything, got ' + d.state);
});

check('the build stamp and the payload version are substituted, not cached', () => {
  const c = fresh().open();
  c.put('k', PAGE, TOK('A'));
  c.save();
  const d = fresh({ dir: c.dir }).open();
  const back = d.take('k', TOK('B'));
  assert(back !== null, 'a page whose only change is the stamp must be reused');
  assert(back.includes('stampB') && back.includes('?v=pvB') && back.includes('labelB'), 'the new stamp was not substituted: ' + back);
  assert(!back.includes('stampA') && !back.includes('pvA') && !back.includes('labelA'), 'the old stamp survived: ' + back);
});

check('a copy that cannot be substituted is rendered again', () => {
  const c = fresh().open();
  c.put('k', '<html>no stamp here</html>', TOK('A'));
  c.save();
  const d = fresh({ dir: c.dir }).open();
  assert(d.take('k', TOK('B')) === null, 'a page without the old stamp must not be trusted');
});

check('pruning removes only the files this generation does not name', () => {
  const c = fresh().open();
  c.put('k', PAGE, TOK());
  writeFileSync(join(c.genDir, 'orphan.html.gz'), 'x');
  c.save();
  const removed = c.prune();
  assert(removed === 1, 'expected one orphan pruned, got ' + removed);
  const left = readdirSync(c.genDir).filter((f) => f.endsWith('.html.gz'));
  assert(left.length === 1, 'the named page must survive, left ' + left.join(','));
});

check('a disabled cache renders everything and writes nothing', () => {
  const dir = join(root, 'off');
  const c = new PageCache({ dir, code: 'c', config: 'g', enabled: false, log: () => {} }).open();
  c.put('k', PAGE, TOK());
  assert(c.take('k', TOK()) === null, 'a disabled cache must not serve pages');
  let listed = [];
  try { listed = readdirSync(dir); } catch { listed = []; }
  assert(listed.length === 0, 'a disabled cache must not write files, found ' + listed.join(','));
});

check('every page kind the build writes names its scope', () => {
  const written = ['home', 'stores', 'aktuel', 'cheapest', 'fiyat', 'calendar', 'list', 'searchIndex', 'monthly', 'best', 'drops', 'baskets', 'catHub', 'compareHub', 'compare', 'search', 'brand', 'deals', 'store', 'catalog'];
  for (const k of written) assert(PAGE_KINDS[k], 'no scope is named for the "' + k + '" page kind');
  assert(pageKindScope('a-kind-added-later') === 'whole', 'an unknown kind must be rendered every build');
});

rmSync(root, { recursive: true, force: true });
if (failures) { console.log(failures + ' failing'); process.exit(1); }
console.log('pagecache: all checks passed');
