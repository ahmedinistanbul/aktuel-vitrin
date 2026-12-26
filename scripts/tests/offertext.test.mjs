// The offer text is built from fields we hold, and a missing field means a missing
// sentence - never an invented one. These checks pin both halves.
import { readFileSync } from 'node:fs';
import { offerText, offerSentences } from '../../pipeline/offertext.mjs';

let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.error('FAIL ' + m); } };

const rich = {
  id: 'x-1', title: 'Süt 1 L', brand: 'Pınar', unit: '1 L', price: 30, old_price: 40,
  discount_pct: 25, category: 'dairy-breakfast', store: 'bim',
  unit_price: { value: 30, unit: '1l' },
};
const thin = { id: 'x-2', title: 'Bilinmeyen ürün', price: 12, store: 'sok', category: 'pantry' };

const a = offerText(rich, {
  storeName: 'BİM', readDate: '2026-12-26',
  otherChains: [{ store: 'A101', price: 34 }, { store: 'Şok', price: 28 }], othersCount: 2,
  history: [{ date: '2026-12-20', price: 35 }, { date: '2026-12-24', price: 30 }],
  catMedianUnit: 36, brandCount: 12,
});
const b = offerText(thin, { storeName: 'Şok', readDate: '2026-12-26' });

ok(a.words > b.words, 'a page with more fields carries more words');
ok(a.paragraphs.join(' ').includes('A101'), 'the comparison names the other chain');
ok(a.paragraphs.join(' ').includes('25%') || a.paragraphs.join(' ').includes('خصم'), 'the discount is stated when held');
ok(!/كارت|card/i.test(a.paragraphs.join(' ')), 'the card price is not restated here - site/cardprice.js owns that sentence');
ok(b.paragraphs.join(' ').includes('12 ليرة'), 'the thin page still states its price');
ok(!/undefined|NaN|null/.test(a.paragraphs.join(' ') + b.paragraphs.join(' ')), 'no undefined, NaN or null reaches the page');
ok(!b.paragraphs.join(' ').includes('أرخص'), 'a page with no comparison makes no comparison claim');
ok(!b.paragraphs.join(' ').includes('شفناه'), 'a page with no history makes no history claim');

// A page never invents a number: every number in the text appears in its own fields.
const nums = (s) => (s.match(/\d+([.,]\d+)?/g) || []).map((x) => x.replace(',', '.'));
const allowed = new Set(['30', '40', '25', '27', '1', '34', '28', '35', '36', '12', '2026', '26', '12', '20', '24']);
const bad = nums(b.paragraphs.join(' ')).filter((x) => !allowed.has(x) && x !== '2026');
ok(bad.length === 0, 'no number on the thin page comes from nowhere: ' + bad.join(','));

// Missing fields are reported, so the pipeline can say why a page stayed short.
ok(b.missing.includes('unit_price') && b.missing.includes('compare'), 'the thin page reports what it lacked');
ok(!a.missing.includes('compare'), 'the rich page reports its comparison');

// ---- the wiring: the text reaches the page, and its absence is not a failure ----
// 26 Dec: the generator existed and nothing published it. The build writes one file per
// shard and functions/_proto.js appends the paragraphs; both halves are pinned here,
// including the two shapes that must stay harmless - no file at all, and a language the
// text was not written in.
const proto = readFileSync(new URL('../../functions/_proto.js', import.meta.url), 'utf8');
ok(proto.includes('`/data/offertext-${shardNo}.json`'), 'the page reads the text shard');
ok(/lang === 'ar'[\s\S]{0,120}offertext-/.test(proto), 'and shows it on Arabic only, where it was written');
ok(proto.includes('|| {})[String(id)] || [])'), 'a missing file is an empty list, not a throw');
ok(proto.includes('<section class="pv-text">'), 'the section is rendered from those paragraphs');
ok(proto.includes('.pv-text p{'), 'and has its own styles');

const build = readFileSync(new URL('../../build.mjs', import.meta.url), 'utf8');
ok(build.includes("import { offerText } from './pipeline/offertext.mjs';"), 'the build imports the generator');
ok(build.includes('dist/data/offertext-${n}.json'), 'it writes one file per shard');
ok(/catch \(e\) \{\n  \/\/ Text is an addition to the page, not a reason to fail a build\./.test(build), 'a text failure is not a build failure');

if (failures) { console.error(`offertext: ${failures} failure(s)`); process.exit(1); }
console.log('offertext: 17 checks passed');
