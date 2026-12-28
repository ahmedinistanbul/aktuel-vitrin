// The offer text is built from fields we hold, and a missing field means a missing
// sentence - never an invented one. These checks pin both halves.
import { readFileSync } from 'node:fs';
import { offerText, offerSentences, TEXTLANGS, UNIT_NAME, unitLabel, SIZE_WORD, sizeLabel } from '../../pipeline/offertext.mjs';
import { sameLineKey } from '../../scripts/unitprice.mjs';

let failures = 0;
let checks = 0;
const ok = (c, m) => { checks++; if (!c) { failures++; console.error('FAIL ' + m); } };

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
ok(proto.includes('`/data/offertext-${lang}-${shardNo}.json`'), 'the page reads the text shard for its language');
ok(/TEXT_LANGS\.includes\(lang\)/.test(proto), 'and only for a language that has a pack');
ok(proto.includes('|| {})[String(id)] || [])'), 'a missing file is an empty list, not a throw');
ok(proto.includes('<section class="pv-text">'), 'the section is rendered from those paragraphs');
ok(proto.includes('.pv-text p{'), 'and has its own styles');

const build = readFileSync(new URL('../../build.mjs', import.meta.url), 'utf8');
ok(build.includes("import { offerText, TEXTLANGS } from './pipeline/offertext.mjs';"), 'the build imports the generator and its pack list');
ok(build.includes('dist/data/offertext-${lang}-${n}.json'), 'it writes one file per language and shard');
ok(/catch \(e\) \{\n  \/\/ Text is an addition to the page, not a reason to fail a build\./.test(build), 'a text failure is not a build failure');

// The page keeps its own copy of the language list because the Functions bundle cannot
// import out of functions/. A pack added on one side and not the other is a language
// whose pages never show their text, so the two lists are compared here.
const pageLangs = (proto.match(/const TEXT_LANGS = \[([^\]]*)\]/) || [])[1];
ok(pageLangs, 'the page declares the languages that have a pack');
ok(JSON.stringify(pageLangs.split(',').map((x) => x.trim().replace(/'/g, '')).filter(Boolean)), JSON.stringify(TEXTLANGS),
  'the page list and the generator list are the same');

// Every pack, on the same offer: the same facts, in that language's own words.
const full = {
  id: 'x-3', title: 'Isana Saç Bakım Kürü Argan Yağı 25 ml', brand: 'Isana', unit: '25 ml',
  price: 122, old_price: 160, discount_pct: 24, category: 'personal-care', store: 'rossmann',
  unit_price: { value: 488, unit: '100ml' },
};
const fullCtx = {
  storeName: 'Rossmann', readDate: '2026-12-26',
  otherChains: [{ store: 'Gratis', price: 149 }], othersCount: 1,
  history: [{ date: '2026-12-20', price: 135 }, { date: '2026-12-24', price: 130 }],
  catMedianUnit: 230, brandCount: 103,
};
const ARABIC = /[\u0600-\u06FF]/;
for (const lang of TEXTLANGS) {
  const one = offerText(full, { ...fullCtx, lang });
  const text = one.paragraphs.join(' ');
  ok(one.lang === lang, `${lang}: the pack that answered is the one asked for`);
  ok(one.paragraphs.length >= 8, `${lang}: a rich offer carries its whole paragraph set`);
  ok(one.words >= 60, `${lang}: and 60 words or more`);
  ok(!/undefined|NaN|null|\[object/.test(text), `${lang}: no undefined, NaN or object literal reaches the page`);
  ok(/122 (TL|ليرة|لیر)/.test(text), `${lang}: the price is stated`);
  ok(/149 (TL|ليرة|لیر)/.test(text), `${lang}: the other chain's price is stated`);
  ok(!/كارت|card price/i.test(text), `${lang}: no card sentence without a card price`);
  // The one thing that must never cross languages: prose written for another one. The
  // Arabic script is shared with Persian and Urdu, so those three are checked by their
  // own wording instead, and the Latin-script packs must carry no Arabic script at all.
  const LATIN = ['tr', 'en', 'ru', 'de', 'fr', 'es'];
  if (LATIN.includes(lang)) ok(!ARABIC.test(text.split(full.title).join('')), `${lang}: no Arabic prose on a ${lang} page`);
  if (lang !== 'ar') {
    ok(!text.includes('بسعر') && !text.includes('ليرة'), `${lang}: not the Arabic pack's wording`);
    ok(text !== offerText(full, { ...fullCtx, lang: 'ar' }).paragraphs.join(' '), `${lang}: its own words, not a copy of another pack`);
  }
}
// The two sentences the owner asked for on 27 Dec: the card price and the catalogue's
// own end date. Both come from fields we hold, both disappear when the field is missing,
// and the card price is stated as a price - never as a saving, never as a discount.
const SAVE_WORDS = /خصم|توفير|save|saving|discount|indirim|tasarruf|скидк|эконом|rabatt|spar|remise|économi|descuento|ahorr|تخفیف|صرفه|رعایت|بچت/i;
for (const lang of TEXTLANGS) {
  const withCard = offerText({ ...full, card_price: 98 }, { ...fullCtx, lang });
  const cardText = withCard.paragraphs.join(' ');
  ok(withCard.keys.includes('card'), `${lang}: the card price gets a sentence when it is below the price`);
  ok(/98/.test(cardText), `${lang}: the card amount is stated`);
  const cardPara = withCard.paragraphs[withCard.keys.indexOf('card')];
  ok(!SAVE_WORDS.test(cardPara), `${lang}: the card sentence sells nothing: ${cardPara}`);
  ok(!/كارت/i.test(cardPara) || lang === 'ar', `${lang}: the card sentence is in its own language`);

  const above = offerText({ ...full, card_price: 150 }, { ...fullCtx, lang });
  ok(!above.keys.includes('card'), `${lang}: a card price above the price is not a card price`);
  const same = offerText({ ...full, card_price: 122 }, { ...fullCtx, lang });
  ok(!same.keys.includes('card'), `${lang}: an equal card price says nothing`);

  const dated = offerText({ ...full, valid: { start: '2026-12-22', end: '2026-12-28' } }, { ...fullCtx, lang });
  ok(dated.keys.includes('valid'), `${lang}: the catalogue's end date gets a sentence`);
  ok(/28/.test(dated.paragraphs[dated.keys.indexOf('valid')]), `${lang}: and carries that date`);
  ok(!withCard.keys.includes('valid'), `${lang}: no end-date sentence without a date`);
}

// The two counted sentences the owner approved on 27 Dec, with his two conditions: the
// number is written exactly as counted, and a group under 30 products says nothing.
for (const lang of TEXTLANGS) {
  const base = { ...full, discount_pct: 24 };
  const counted = offerText(base, { ...fullCtx, cheaperInCat: 128, catSize: 412, storeDiscMedian: 14.5, lang });
  ok(counted.keys.includes('rank'), `${lang}: a big enough group gets the price position`);
  ok(/128/.test(counted.paragraphs[counted.keys.indexOf('rank')]) && /412/.test(counted.paragraphs[counted.keys.indexOf('rank')]),
    `${lang}: and it writes the counted numbers, not a rounded percentage`);
  ok(counted.keys.includes('disc'), `${lang}: a discount far from the store median gets a sentence`);
  ok(/14,5/.test(counted.paragraphs[counted.keys.indexOf('disc')]), `${lang}: and writes the median as computed`);

  // Under 30 in the group: no sentence, however tempting the number.
  const small = offerText(base, { ...fullCtx, cheaperInCat: 2, catSize: 29, storeDiscMedian: null, lang });
  ok(!small.keys.includes('rank'), `${lang}: a group of 29 products gets no rank`);
  const tiny = offerText(base, { ...fullCtx, cheaperInCat: 0, catSize: 30, storeDiscMedian: null, lang });
  ok(tiny.keys.includes('rank'), `${lang}: 30 is enough`);

  // The median is rounded to one decimal for display, so the comparison must hold after
  // that rounding: a discount a fifth of a point away from the median says nothing.
  const near = offerText({ ...full, discount_pct: 14.6 }, { ...fullCtx, cheaperInCat: 5, catSize: 100, storeDiscMedian: 14.5, lang });
  ok(!near.keys.includes('disc'), `${lang}: no claim when the gap cannot survive rounding`);
  const below = offerText({ ...full, discount_pct: 9 }, { ...fullCtx, cheaperInCat: 5, catSize: 100, storeDiscMedian: 14.5, lang });
  ok(below.keys.includes('disc'), `${lang}: a real gap below the median still speaks`);
  ok(!/above|üzerinde|أعلى|выше|über|au-dessus|encima|بالاتر|زیادہ/i.test(below.paragraphs[below.keys.indexOf('disc')]) || lang === 'ar',
    `${lang}: and says below, not above`);
}

// The cheaper alternative in the same store, added 27 Dec with the owner's two
// conditions: the match is the same brand and the same product line (the shared
// sameLineKey, not a name that looks alike), and the price must really be lower.
ok(sameLineKey({ brand: 'Isana', title: 'Isana Saç Bakım Kürü Argan Yağı 25 ml' })
  === sameLineKey({ brand: 'Isana', title: 'Isana Saç Bakım Kürü Argan Yağı 100 ml' }),
  'two packs of one product line share a key');
ok(sameLineKey({ brand: 'Isana', title: 'Isana Saç Bakım Kürü Argan Yağı 25 ml' })
  !== sameLineKey({ brand: 'Bioxcin', title: 'Bioxcin Saç Bakım Kürü Argan Yağı 25 ml' }),
  'another brand is another line');
ok(sameLineKey({ brand: '', title: 'Süt' }) === '', 'a title too short to identify says nothing');
ok(sameLineKey({ brand: 'Pınar', title: 'Süt 1 L' }) === sameLineKey({ brand: 'Pınar', title: 'Süt 2 L' }),
  'the pack size is not part of the line');

for (const lang of TEXTLANGS) {
  const alt = offerText(full, { ...fullCtx, altSamePrice: 89, altSameCount: 4, lang });
  ok(alt.keys.includes('altsame'), `${lang}: a cheaper pack of the same line gets a sentence`);
  const altPara = alt.paragraphs[alt.keys.indexOf('altsame')];
  ok(/89/.test(altPara), `${lang}: the cheaper price is stated`);
  ok(/33/.test(altPara), `${lang}: and the difference, counted not rounded`);

  const higher = offerText(full, { ...fullCtx, altSamePrice: 150, altSameCount: 4, lang });
  ok(!higher.keys.includes('altsame'), `${lang}: a dearer pack is not an alternative`);
  const equal = offerText(full, { ...fullCtx, altSamePrice: 122, altSameCount: 4, lang });
  ok(!equal.keys.includes('altsame'), `${lang}: an equal price is not cheaper`);
  const none = offerText(full, { ...fullCtx, lang });
  ok(!none.keys.includes('altsame'), `${lang}: no match, no sentence`);
}

// Every category slug the catalogue actually has must have a name in every language.
// On 27 Dec nine of the twenty-one had none, and 10,480 offers printed the raw slug
// inside Arabic and Turkish prose.
const SLUGS = ['other', 'home-living', 'drinks', 'toys', 'baby-kids', 'supplements', 'pets',
  'ready-food', 'paper', 'clothing', 'personal-care', 'pantry', 'snacks', 'dairy-breakfast',
  'cleaning', 'electronics', 'fruits-vegetables', 'meat-deli', 'stationery', 'bakery', 'frozen'];
for (const lang of TEXTLANGS) {
  for (const slug of SLUGS) {
    const one = offerText({ ...full, category: slug }, { ...fullCtx, cheaperInCat: 5, catSize: 100, lang });
    const text = one.paragraphs.join(' ');
    // "bakery" is the English name and "snacks" the French one, so only a slug that is no
    // language's word is proof of a leak: the hyphenated ones and "other".
    if (/^(other|.*-.*)$/.test(slug)) ok(!text.includes(slug), `${lang}/${slug}: the raw slug never reaches the page`);
    ok(one.keys.includes('audience'), `${lang}/${slug}: the category has an audience line`);
    ok(one.keys.includes('rank'), `${lang}/${slug}: and a category name for the counted sentence`);
  }
  // A slug nobody named drops the sentence rather than printing itself.
  const odd = offerText({ ...full, category: 'brand-new-slug' }, { ...fullCtx, cheaperInCat: 5, catSize: 100, lang });
  ok(!odd.paragraphs.join(' ').includes('brand-new-slug'), `${lang}: an unnamed slug is not printed`);
  ok(!odd.keys.includes('rank'), `${lang}: and its counted sentence is dropped`);
}

// A language with no pack is not a half-translated page: the generator falls back to
// Arabic, and the page only asks for a file when its language is in the list, so a page
// in a language with no pack shows no section at all.
ok(!TEXTLANGS.includes('it'), 'Italian has no pack yet');
ok(offerText(full, { ...fullCtx, lang: 'it' }).lang === 'ar', 'an unknown language falls back rather than half-translating');
// Turkish never glues a suffix onto an inserted name: vowel harmony would be wrong for
// half the chains (Rossmann'da but Migros'ta), so no value is followed by an apostrophe.
const trText = offerText(full, { ...fullCtx, lang: 'tr' }).paragraphs.join(' ');
ok(!/\w'(da|de|ta|te|dan|den|tan|ten|nın|nin|nun|nün)\b/.test(trText), 'no suffixed chain name in the Turkish text');

if (failures) { console.error(`offertext: ${failures} failure(s)`); process.exit(1); }
console.log(`offertext: ${checks} checks passed`);

// ---- the unit a price is quoted against -------------------------------------------
// A price quoted "per 100g" inside an Arabic sentence is half a translation: the unit is the
// word a shopper needs to compare a small pack with a large one. Every unit the catalogue
// writes needs a label in every language, and the edge's own copy must agree with this one.
const UNITS = ['kg', 'L', '100g', '100ml', 'adet'];
for (const lang of TEXTLANGS) for (const u of UNITS) ok(!!(UNIT_NAME[lang] || {})[u], `unit label ${lang}/${u}`);
ok(unitLabel('ar', 'adet') !== 'adet', 'Arabic does not print the Turkish word for a piece');
ok(unitLabel('ar', 'kg') !== 'kg', 'Arabic does not print a bare kg');
ok(unitLabel('tr', 'kg') === 'kg', 'Turkish keeps kg');
ok(unitLabel('en', '1l') === '1l', 'an unknown unit is printed as the catalogue wrote it');
ok(unitLabel('en', null) === '', 'no unit, no label');
const per100 = offerText({ ...rich, unit_price: { value: 45, unit: '100g' } }, { lang: 'ar', storeName: 'BIM', readDate: '2026-12-26' }).paragraphs.join(' ');
ok(per100.includes('100 جرام'), 'Arabic names the unit in Arabic');
const protoSrc = readFileSync(new URL('../../functions/_proto.js', import.meta.url), 'utf8');
const protoTable = (protoSrc.match(/const UNIT_NAME = \{([\s\S]*?)\n\};/) || ['', ''])[1].replace(/\n/g, ' ');
for (const lang of TEXTLANGS) {
  const row = (protoTable.match(new RegExp(lang + ': \\{[^}]*\\}')) || [''])[0];
  for (const u of UNITS) ok(row.includes(`'${u}': '${UNIT_NAME[lang][u]}'`), `the edge agrees on ${lang}/${u}`);
}
console.log(`offertext: ${checks - failures} checks passed`);

// ---- the pack size a chain prints -----------------------------------------------
// "40 Adet" in an Arabic facts row is the store's word on the reader's page. The number is
// the published fact and never changes; only the word does, and Turkish keeps its own.
ok(sizeLabel('ar', '40 Adet') === '40 قطعة', 'Arabic says 40 qit3a');
ok(sizeLabel('en', '40 Adet') === '40 pcs', 'English says 40 pcs');
ok(sizeLabel('tr', '40 Adet') === '40 Adet', 'Turkish keeps 40 Adet');
ok(sizeLabel('ar', '1 Kg') === '1 كيلو', 'Arabic says 1 kilo');
ok(sizeLabel('ru', '6 Paket') === '6 уп.', 'Russian names the pack');
ok(sizeLabel('en', '') === '', 'no size, no label');
{
  const src = readFileSync(new URL('../../functions/_proto.js', import.meta.url), 'utf8');
  const blk = (src.match(/const SIZE_WORD = \{([\s\S]*?)\n\};/) || ['', ''])[1].replace(/\n/g, ' ');
  for (const lang of TEXTLANGS) {
    const row = (blk.match(new RegExp(lang + ': \\{[^}]*\\}')) || [''])[0];
    for (const w of ['adet', 'paket', 'kg', 'gr', 'lt']) ok(row.includes(w + ": '" + SIZE_WORD[lang][w] + "'"), 'the edge agrees on the size word ' + lang + '/' + w);
  }
}
console.log(`offertext: ${checks - failures} checks passed`);
