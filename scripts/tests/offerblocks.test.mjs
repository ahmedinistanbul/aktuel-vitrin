// Two blocks under an offer page, and neither may read as a price comparison.
//
// The similar block comes from the matcher's same-product groups. A price inside it would
// turn "the same product" into "cheaper there", which is the one thing it must never say,
// so the markup is checked for a price, for Product/Offer markup, and for the words that
// would make it a comparison. The related block is other offers of the same kind: it keeps
// its prices and must be labelled as that, never as similar products.
// Run: node scripts/tests/offerblocks.test.mjs
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { selectRelated, RELATED_MAX, SIMILAR_MAX } from '../relblocks.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const proto = readFileSync('functions/_proto.js', 'utf8');

// The block's own markup, cut out of the source so the assertions read the shipped code.
const similarAt = proto.indexOf('const similarHtml');
assert.ok(similarAt > 0, 'the similar block is still in _proto.js');
const similarBlock = proto.slice(similarAt, proto.indexOf('const L = LABELS', similarAt));
check('the similar block renders no price', /money\(|pv-p2|price/.test(similarBlock), false);
check('the similar block carries no Product or Offer markup', /itemprop|Product|Offer/.test(similarBlock), false);
check('the similar block links only by offer path', similarBlock.includes('offerPath(sid)'), true);

const relatedAt = proto.indexOf('const relatedHtml');
const relatedBlock = proto.slice(relatedAt, similarAt);
check('the related block keeps its price', relatedBlock.includes('pv-p2'), true);
check('the related block is not labelled as similar products', /t\.similar/.test(relatedBlock), false);

// Headings: the two blocks must not share one, and the similar block is the only place the
// words "similar products" appear.
check('the similar section uses its own heading', proto.includes('<h2>${esc(t.similar)}</h2>'), true);
check('the related section uses the same-kind heading', proto.includes('<h2>${esc(t.samekind)}</h2>'), true);
check('neither block is the old shared heading', proto.includes('<h2>${esc(t.related)}</h2>'), false);

// Every language the page is served in carries both labels, and none of them calls the
// block a comparison.
const langs = ['ar', 'en', 'tr', 'ru', 'fa', 'de', 'fr', 'es', 'ur'];
for (const l of langs) {
  const m = new RegExp(`(?:^|\\n)\\s*${l}: \\{[^}]*similar: '([^']+)'`, 'm').exec(proto)
    || new RegExp(`T\\.${l} = \\{[^}]*similar: '([^']+)'`).exec(proto);
  assert.ok(m, `language ${l} carries a similar label`);
  const label = m[1].toLowerCase();
  assert.ok(!/same product|cheaper|compare|daha ucuz|karşılaştır/.test(label), `${l}: ${label}`);
  const k = new RegExp(`(?:^|\\n)\\s*${l}: \\{[^}]*samekind: '([^']+)'`, 'm').exec(proto)
    || new RegExp(`T\\.${l} = \\{[^}]*samekind: '([^']+)'`).exec(proto);
  assert.ok(k, `language ${l} carries a same-kind label`);
  pass++;
}
check('Turkish says similar products', /similar: 'Benzer ürünler'/.test(proto), true);
check('Turkish says other offers of the same kind', /samekind: 'Aynı türden diğer fırsatlar'/.test(proto), true);

// The selection itself.
const mk = (id, title, store, price, t) => ({ id, title, store, price, t });
const offers = [
  mk('a', 'Sütaş Krema Yemeklik 200 ml', 'a101', 50, 'yağlı'),
  mk('b', 'Sütaş Krema Yemeklik 200 ml', 'migros', 55, 'yağlı'),
  mk('c', 'Tto-x Yüz Temizleme Köpüğü 200 ml', 'gratis', 60, 'yağlı'),
  mk('d', 'Sütaş Krema Yemeklik 200 ml', 'sok', 0, 'yağlı'),
  mk('e', 'Sütaş Krema Yemeklik 200 ml', 'bim', 58, null),
];
const rel = selectRelated(offers);
check('a same-kind offer with a second shared word is related', (rel.get('a') || []).map((x) => x.id), ['b']);
check('a shared type word alone is not enough', (rel.get('a') || []).some((x) => x.id === 'c'), false);
check('a row with no price is never related', (rel.get('a') || []).some((x) => x.id === 'd'), false);
check('a row with no type is never related', (rel.get('a') || []).some((x) => x.id === 'e'), false);
check('an offer with nothing of its kind gets no block', rel.has('c'), false);

const many = [mk('x', 'Sütaş Krema Yemeklik 200 ml', 'x', 50, 'yağlı')];
for (let i = 0; i < 20; i++) many.push(mk('r' + i, 'Sütaş Krema Yemeklik 200 ml', 's' + i, 50 + i, 'yağlı'));
check('the strip is capped at RELATED_MAX', (selectRelated(many).get('x') || []).length, RELATED_MAX);
check('RELATED_MAX is 12', RELATED_MAX, 12);
check('SIMILAR_MAX is 6', SIMILAR_MAX, 6);

// The writer: a related card carries a price, a similar card never does.
const dir = mkdtempSync(join(tmpdir(), 'offerblocks-'));
mkdirSync(join(dir, 'shards'), { recursive: true });
writeFileSync(join(dir, 'shards', 'index.json'), JSON.stringify({ a: 0, b: 0 }));
writeFileSync(join(dir, 'rows.json'), JSON.stringify(offers));
execFileSync('node', ['scripts/relblocks.mjs', join(dir, 'rel'), join(dir, 'shards'), join(dir, 'rows.json')], { stdio: 'pipe' });
const body = JSON.parse(readFileSync(join(dir, 'rel', 'shard-0.json'), 'utf8'));
check('the related card is id, title, store, price', body.related.a[0].length, 4);
check('the related card carries a real price', body.related.a[0][3], 55);
check('no similar card is written with a price',
  Object.values(body.similar).every((list) => list.every((c) => c.length === 3)), true);

console.log(`offer blocks: ${pass} checks passed`);
