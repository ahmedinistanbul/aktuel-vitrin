// A paused chain is in neither side of the comparison.
//
// 1 Jan: kimmarket was paused on 30 Dec, its 109 rows were still in the published snapshot,
// and the build had dropped them from the catalogue it renders. The gate compared 109 pages
// that do not exist against 0 offers and refused a deploy that was right. Both sides now ask
// the same function which chains are in the site.
import { chainDrift, isChainOff, countBy } from '../chaininvariant.mjs';

let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.error('FAIL ' + m); } };

const cfg = { kimmarket: { paused: true }, metro: { paused: true }, file: { enabled: false }, bim: { enabled: true } };
const onSale = (l) => l.filter((o) => !o.ended);

// The 1 Jan shape: the paused chain is in the snapshot and not in the catalogue.
const r1 = chainDrift({
  published: [{ store: 'kimmarket' }, { store: 'kimmarket' }, { store: 'bim' }],
  offers: [{ store: 'bim' }],
  cfg,
  onSale,
});
ok(r1.drifted.length === 0, `a paused chain is not drift (drifted=${r1.drifted.join(',')})`);
ok(r1.built.bim === 1 && r1.live.bim === 1, 'the chain that is in the site still has to agree');
ok(!('kimmarket' in r1.built), 'the paused chain is not counted as built');

// The rule itself, both ways.
const r2 = chainDrift({
  published: [{ store: 'bim' }, { store: 'bim' }],
  offers: [{ store: 'bim' }, { store: 'bim' }, { store: 'bim' }],
  cfg,
  onSale,
});
ok(r2.drifted.includes('bim'), 'a chain that grew is drift');

const r3 = chainDrift({
  published: [{ store: 'bim' }, { store: 'bim' }],
  offers: [{ store: 'bim' }, { store: 'bim', ended: true }],
  cfg,
  onSale,
});
ok(r3.drifted.includes('bim'), 'an offer that ended and is still in the snapshot is drift');

// A held chain whose offers are still on sale agrees with itself: pages = on sale.
const held = { offers: [{ store: 'avon' }, { store: 'avon' }] };
const r4 = chainDrift({ published: held.offers, offers: held.offers, cfg: { avon: { enabled: true } }, onSale });
ok(r4.drifted.length === 0, 'a held chain that is still on sale agrees with itself');
ok(r4.built.avon === 2 && r4.live.avon === 2, `pages = on sale for a held chain (${r4.built.avon} vs ${r4.live.avon})`);

// An excluded chain contributes nothing to either side, whatever it holds.
const r5 = chainDrift({ published: [{ store: 'metro' }, { store: 'file' }], offers: [{ store: 'metro' }], cfg, onSale });
ok(r5.drifted.length === 0, 'a disabled chain and a paused chain contribute nothing');

ok(isChainOff(cfg, 'kimmarket') && isChainOff(cfg, 'file') && !isChainOff(cfg, 'bim'), 'the predicate reads paused and enabled, not one of them');
ok(!isChainOff({}, 'anything'), 'an unknown chain is not off');
ok(countBy([{ store: 'a' }, { store: 'a' }, { store: 'b' }]).a === 2, 'countBy counts per store');

console.log(failures ? `chaininvariant: ${failures} failure(s)` : 'chaininvariant: all checks passed');
process.exit(failures ? 1 : 0);
