// A paused chain is in neither side of the comparison, and drift is an id the snapshot
// publishes that the catalogue does not hold - not a difference in counts.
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
ok(r2.drifted.length === 0, 'a catalogue that grew is not drift: the snapshot is what the build published');

const r3 = chainDrift({
  published: [{ store: 'bim' }, { store: 'bim' }],
  offers: [{ store: 'bim' }, { store: 'bim', ended: true }],
  cfg,
  onSale,
});
// 2 Jan: hakmar's snapshot kept 251 rows, ten past their end date, and the count comparison
// with an expiry filter on one side only called that a contradiction. Both sides are ids now.
ok(r3.drifted.length === 0, 'an offer past its end date is not drift while the catalogue still holds it');

// A held chain whose offers are still on sale agrees with itself: pages = on sale.
const held = { offers: [{ store: 'avon' }, { store: 'avon' }] };
const r4 = chainDrift({ published: held.offers, offers: held.offers, cfg: { avon: { enabled: true } }, onSale });
ok(r4.drifted.length === 0, 'a held chain that is still on sale agrees with itself');
ok(r4.built.avon === 2 && r4.live.avon === 2, `pages = on sale for a held chain (${r4.built.avon} vs ${r4.live.avon})`);

// The case drift is for: a page in the snapshot for an id the catalogue does not hold.
const r6 = chainDrift({ published: [{ store: 'bim', id: 'b1' }, { store: 'bim', id: 'b2' }], offers: [{ store: 'bim', id: 'b1' }], cfg });
ok(r6.drifted.includes('bim'), 'an id the catalogue does not hold is drift');
ok(r6.orphans.bim.length === 1 && r6.orphans.bim[0] === 'b2', 'and it is named');

// An excluded chain contributes nothing to either side, whatever it holds.
const r5 = chainDrift({ published: [{ store: 'metro' }, { store: 'file' }], offers: [{ store: 'metro' }], cfg, onSale });
ok(r5.drifted.length === 0, 'a disabled chain and a paused chain contribute nothing');

// 2 Jan, run 53282963411: twelve mf-hakmar ids the snapshot published and the catalogue did
// not hold, because they were rows the chain kept from its previous read. mergecarry names
// them in the chain's own state; the gate reads that record instead of calling them drift.
const r7 = chainDrift({
  published: [{ store: 'hakmar', id: 'mf-hakmar-2CED' }, { store: 'hakmar', id: 'mf-hakmar-16JS' }, { store: 'hakmar', id: 'h1' }],
  offers: [{ store: 'hakmar', id: 'h1' }],
  cfg,
  carried: { hakmar: new Set(['mf-hakmar-2CED', 'mf-hakmar-16JS']) },
});
ok(r7.drifted.length === 0, `a carried row is not drift (drifted=${r7.drifted.join(',')})`);
ok((r7.carried.hakmar || []).length === 2, 'and the count of carried rows is reported');

// publish-guard's rule, the same one: an id is not a product. The same chain and the same
// title under a new id is a regenerated id, not a page without a catalogue row.
const r8 = chainDrift({
  published: [{ store: 'a101', id: 'a101-1', title: 'Süt 1 L' }, { store: 'a101', id: 'a101-2', title: 'Ekmek 200 g' }],
  offers: [{ store: 'a101', id: 'a101-9', title: 'SÜT 1 L' }],
  cfg,
});
ok(!r8.drifted.includes('a101-2') || r8.orphans.a101.length === 1, 'the regenerated id is not drift');
ok(r8.orphans.a101.length === 1 && r8.orphans.a101[0] === 'a101-2', 'the id with no trace of its product still is');

// A carried record for one chain says nothing about another chain's ids.
const r9 = chainDrift({
  published: [{ store: 'bim', id: 'b1' }],
  offers: [],
  cfg,
  carried: { hakmar: new Set(['b1']) },
});
ok(r9.drifted.includes('bim'), 'a carried id is only carried for the chain that recorded it');

// The Market Fiyatı sample: rebuilt from data/market.json on every build, so the previous
// build's ids leave the catalogue when the source's sample rotates. 2 Jan: 12 of hakmar's
// 253, and two runs failed on it.
const r10 = chainDrift({
  published: [{ store: 'hakmar', id: 'mf-hakmar-2CED' }, { store: 'hakmar', id: 'mf-hakmar-16JS' }, { store: 'hakmar', id: 'h-real' }],
  offers: [{ store: 'hakmar', id: 'mf-hakmar-NEW1' }],
  cfg,
});
ok(!(r10.rebuilt.hakmar || []).includes('h-real'), 'a real hakmar row is never counted as a rotated sample');
ok((r10.rebuilt.hakmar || []).length === 2, 'and the two rotated ids are counted as rebuilt');
ok(r10.orphans.hakmar.length === 1 && r10.orphans.hakmar[0] === 'h-real', 'a real hakmar row that vanished is still drift');

// The build's own removals: a second miss, an ended campaign, a duplicate under a new id.
const r11 = chainDrift({
  published: [{ store: 'bim', id: 'b1' }, { store: 'bim', id: 'b2' }],
  offers: [],
  cfg,
  dropped: { bim: new Set(['b1', 'b2']) },
});
ok(r11.drifted.length === 0, 'a row the build removed on purpose is not drift');
ok((r11.dropped.bim || []).length === 2, 'and both are counted as dropped');

// A held chain publishes its last good read while the hold applies: 2 Jan, mediamarkt's
// Roborock row was on the site and not in that day's read, and the gate called it drift.
const r12 = chainDrift({
  published: [{ store: 'mediamarkt', id: 'mediamarkt-agg-1698367736' }],
  offers: [{ store: 'mediamarkt', id: 'mediamarkt-agg-1226493241' }],
  cfg,
  held: new Set(['mediamarkt']),
});
ok(r12.drifted.length === 0, 'a held chain is not drift');
ok((r12.held.mediamarkt || []).length === 1, 'and the row is counted as held');
// The same row without a hold is drift: the exclusion is the hold, not the chain.
const r13 = chainDrift({
  published: [{ store: 'mediamarkt', id: 'mediamarkt-agg-1698367736' }],
  offers: [{ store: 'mediamarkt', id: 'mediamarkt-agg-1226493241' }],
  cfg,
});
ok(r13.drifted.includes('mediamarkt'), 'without a hold the same row is drift');

ok(isChainOff(cfg, 'kimmarket') && isChainOff(cfg, 'file') && !isChainOff(cfg, 'bim'), 'the predicate reads paused and enabled, not one of them');
ok(!isChainOff({}, 'anything'), 'an unknown chain is not off');
ok(countBy([{ store: 'a' }, { store: 'a' }, { store: 'b' }]).a === 2, 'countBy counts per store');

console.log(failures ? `chaininvariant: ${failures} failure(s)` : 'chaininvariant: all checks passed');
process.exit(failures ? 1 : 0);
