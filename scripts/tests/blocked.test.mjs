// A chain we published and then lost keeps its page, with both numbers on it. Measured
// 25 Dec: karaca read 30 of the 4,575 its catalogue states and published nothing; metro
// was off. Both answered 404, which tells a shopper the shop does not exist.
import assert from 'node:assert/strict';
import { blockedChains, chainHistory } from '../blocked.mjs';

let checks = 0;
const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const ok = (c, m) => { checks++; assert.ok(c, m); };

const chains = {
  karaca: { name: 'Karaca', source: 'https://www.karaca.com/indirimli-urunler' },
  metro: { name: 'Metro', source: 'https://www.metro-tr.com/' },
  hakmar: { name: 'Hakmar', source: 'https://hakmar.com.tr/indirim/' },
  a101: { name: 'A101', source: 'https://www.a101.com.tr/' },
};
const runs = [
  { steps: [
    { step: 'fetch-parse-validate', detail: 'a101: 169 published (169 parsed) | karaca: 30 published (30 parsed) | metro: unchanged (10 on sale) | hakmar: off' },
  ] },
  { steps: [
    { step: 'fetch-parse-validate', detail: 'a101: unchanged (169 on sale) | karaca: skipped, already merged today at 21:10Z, no newer read | metro: off | hakmar: off' },
    // The step's own verdict wraps the chain's line; the numbers are one level in.
    { step: 'publish-floor', detail: 'blocked: karaca: read 30 of 4575 the chain advertises (1%) - under the 60% floor, so it publishes nothing' },
  ] },
];

const h = chainHistory(runs);
eq(h.get('karaca').read, 30, 'the numbers are read out of the publish-floor line');
eq(h.get('karaca').stated, 4575, 'and the chain\'s own total with them');
ok(h.get('karaca').publishedBefore, 'karaca published before');
ok(!h.get('hakmar').publishedBefore, 'hakmar never published');

const offers = [{ store: 'a101' }];
const blocked = blockedChains({ offers, chains, runs });
eq(blocked.map((b) => b.id).sort(), ['karaca', 'metro'], 'only the chains we lost are blocked');
const karaca = blocked.find((b) => b.id === 'karaca');
eq([karaca.read, karaca.stated], [30, 4575], 'karaca carries both numbers');
ok(karaca.note.startsWith('read 30 of 4575'), 'and the substantive note, not the skip');
const metro = blocked.find((b) => b.id === 'metro');
eq([metro.read, metro.stated], [null, null], 'a chain we simply could not read carries no numbers');

// A chain with offers now is never blocked, whatever its history says.
eq(blockedChains({ offers: [{ store: 'a101' }, { store: 'karaca' }], chains, runs }).map((b) => b.id), ['metro'], 'a chain that published this week is not blocked');

// A chain nobody curated and nobody reads gets no page: no name, no source.
eq(blockedChains({ offers: [], chains: {}, runs: [{ steps: [{ step: 'fetch-parse-validate', detail: 'ghost: off' }] }] }), [], 'an uncurated chain gets no page');

// No history at all: the build still runs, with nothing blocked.
eq(blockedChains({ offers: [], chains, runs: [] }), [], 'no history, no blocked pages');

console.log(`blocked: ${checks} checks passed`);
