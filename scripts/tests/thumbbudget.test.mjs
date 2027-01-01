// The manifest names only pictures the deployment really serves.
//
// On 1 Jan the deploy died at asset-gate: 558 pictures the 30 Dec deployment served were
// named by built pages and absent from dist. A manifest that names a file the cache does
// not hold names it for ever - nothing re-fetches a file the budget has no room for - so
// every run after it names it too. The pruning is a function so it can be seen to work on
// a made-up cache rather than discovered by a gate after an 80-minute build.
import { pruneManifest, OLD_WIDTHS } from '../thumbbudget.mjs';

let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.error('FAIL ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`);

// A cache holding one picture, a manifest naming two live offers and one archived.
const man = () => ({
  'vatan-1': { files: { 480: 'thumb-aaa-480.webp' } },
  'vatan-2': { files: { 480: 'thumb-bbb-480.webp' } },
  'bim-gone': { files: { 480: 'thumb-ccc-480.webp' } },
});
const live = new Set(['vatan-1', 'vatan-2']);
const present = new Set(['thumb-aaa-480.webp']);

const r = pruneManifest(man(), { live, present });
ok(r.keep.has('thumb-aaa-480.webp'), 'a picture the cache holds is shipped');
ok(!r.keep.has('thumb-bbb-480.webp'), 'a picture the cache does not hold is not shipped');
ok(r.unsent === 1, `the dropped entry is counted (unsent=${r.unsent})`);
ok(r.archived === 1, `the archived offer is counted (archived=${r.archived})`);
ok(!r.man['vatan-2'].files || !r.man['vatan-2'].files[480], 'the missing width key is gone from the manifest');
ok(r.man['vatan-2'], 'the offer itself stays: only the picture it cannot have is dropped');
ok(!r.man['bim-gone'], 'an offer the site no longer publishes leaves the manifest');

// The old widths go whether or not their file is here, and they are never shipped.
const old = { 'vatan-1': { files: { 320: 'thumb-aaa-320.webp', 480: 'thumb-aaa-480.webp' } } };
const ro = pruneManifest(old, { live, present: new Set(['thumb-aaa-320.webp', 'thumb-aaa-480.webp']) });
ok(!ro.keep.has('thumb-aaa-320.webp'), 'a 320 file is never shipped');
ok(ro.keep.has('thumb-aaa-480.webp'), 'the 480 file beside it still is');
ok(ro.archived === 1, 'the superseded width is counted');
ok(OLD_WIDTHS.test('thumb-x-640.webp') && !OLD_WIDTHS.test('thumb-x-480.webp'), 'the old-width rule names 320 and 640 only');

// A manifest read from dist instead of the cache says nothing about what the cache holds,
// so it is trusted as it stands: dropping every entry would empty every card.
const rn = pruneManifest(man(), { live, present: new Set(), trustPresent: false });
ok(rn.keep.has('thumb-bbb-480.webp'), 'without the cache the manifest is not pruned for absence');
ok(rn.unsent === 0, 'and nothing is counted as unsent');

// One file shared by two offers is shipped once and kept by both.
const shared = { a: { files: { 480: 'thumb-s-480.webp' } }, b: { files: { 480: 'thumb-s-480.webp' } } };
const rs = pruneManifest(shared, { live: new Set(['a', 'b']), present: new Set(['thumb-s-480.webp']) });
eq([...rs.keep], ['thumb-s-480.webp'], 'a shared picture is kept once');
ok(rs.man.a.files[480] && rs.man.b.files[480], 'and both offers keep naming it');

// No manifest at all is the first-run case and must not throw.
const r0 = pruneManifest(null, { live, present });
ok(r0.keep.size === 0 && r0.unsent === 0, 'no manifest means nothing to keep');

console.log(`thumbbudget: ${failures ? 'FAILED' : 'checks passed'}, ${failures} failure(s)`);
process.exit(failures ? 1 : 0);
