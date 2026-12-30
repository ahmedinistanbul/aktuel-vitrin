// Descriptions are built from the listing or not at all.
//
// The gate this holds used to fail 165 of 177 good descriptions on their numbers alone -
// "2.879,00" read as three tokens, "500ml" as one word, "TL" as prose. So the normaliser is
// tested first, and the gate is tested for what it is for: a claim the listing never made.
import assert from 'node:assert/strict';
import { parseTrNumber, normalise, describe, validate, factsOf, LANGS } from '../descgen.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const ok = (name, v) => { assert.ok(v, name); pass++; };

// --- numbers are numbers, not punctuation
check('a Turkish grouped price is one number', parseTrNumber('2.879,00'), 2879);
check('a decimal comma is a decimal', parseTrNumber('1,5'), 1.5);
check('a grouped thousand with no decimal', parseTrNumber('1.234'), 1234);
check('a price with the currency stuck to it', parseTrNumber('32,50 TL'), 32.5);
check('two groups', parseTrNumber('1.234.567'), 1234567);
check('nothing', parseTrNumber(''), null);

check('a glued unit splits off the number', normalise('500ml'), '500 ml');
check('a decimal size keeps its value', normalise('1,5 kg'), '1.5 kg');
check('a code is not a unit', normalise('A101'), 'A101');
check('a two-part pack', normalise('2x100g'), '2 x 100 g');
check('the currency suffix', normalise('2.879,00 TL'), '2879.00 TL');

// --- a full offer fills every frame
const full = {
  id: 'a101-1', title: 'Pınar Süt 1 L', brand: 'Pınar', size_text: '1 L', category: 'dairy-breakfast',
  price: 32.5, old_price: 39.9, discount_pct: 19, unit_price: { value: 32.5, unit: 'L' },
  valid: { end: '2027-01-05' }, catalog: { name: '30 Aralık Kataloğu' }, store: 'a101',
};
const ctx = { catName: 'Süt ve Kahvaltılık', storeName: 'A101' };
for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']) {
  const r = describe({ ...full, id }, ctx);
  ok(`frame for ${id} validates (${r.why})`, r.text.length > 0 && validate(r.text, { ...full, id }, ctx).ok);
}
check('the same offer always reads the same', describe(full, ctx).text, describe(full, ctx).text);
ok('and it is Turkish prose, not a label dump', /\./.test(describe(full, ctx).text));

// --- the gate refuses what the listing did not say
const good = describe(full, ctx).text;
ok('the good text passes', validate(good, full, ctx).ok);
{
  const v = validate(good + ' Organik sertifikalıdır.', full, ctx);
  check('a claim the listing never made is refused', v.ok, false);
  ok('and the word is named', v.why.join(' ').includes('organik'), v.why.join(' '));
}
{
  const v = validate(good.replace(/32,50 TL/, '99,90 TL'), full, ctx);
  check('a price that is not the listing price is refused', v.ok, false);
  ok('and the number is named', v.why.join(' ').includes('99.9'), v.why.join(' '));
}
check('a two-line stub is under the word floor', validate('Pınar Süt 1 L, 32,50 TL.', full, ctx).ok, false);

// --- a size the title already states is not repeated
{
  const o = { ...full, id: 'rep-1', title: 'Banvit Piliç Jumbo Sosis 330 G', size_text: '330 g', brand: 'Banvit' };
  const text = describe(o, ctx).text;
  const hits = (text.match(/330/g) || []).length;
  check('the size appears once, through the title', hits, 1);
  ok('and the sentence still stands on its own (' + text + ')', text.length > 0 && validate(text, o, ctx).ok);
  ok('the size still counts as a field used', validate(text, o, ctx).fields.includes('ambalaj'));
}
{
  const o = { ...full, id: 'rep-2', title: 'Pınar Süt 1 L', size_text: '1 L' };
  const text = describe(o, ctx).text;
  check('a size in the title is not restated there either', (text.match(/1 L/g) || []).length, 1);
}

// --- thin listings stay empty
const thin = { id: 'arcelik-9', title: 'Arçelik Buzdolabı', brand: 'Arçelik', price: 18999, store: 'arcelik' };
{
  const r = describe(thin, { storeName: 'Arçelik' });
  check('title+brand+price is not enough for a description', r.text, '');
  ok('and it says why', /data fields/.test(r.why), r.why);
}
check('an offer with no price gets nothing', describe({ id: 'x', title: 'Bir ürün', store: 'bim' }, {}).text, '');

// --- facts come from the offer, not from a catalogue of guesses
{
  const f = factsOf(full, ctx);
  check('the facts are the listing fields', Object.keys(f).sort(), ['ambalaj', 'birim', 'eski', 'fiyat', 'indirim', 'katalog', 'kategori', 'marka', 'market', 'son', 'urun'].sort());
  check('the campaign end is written in Turkish', f.son, '5 Ocak 2027');
}

// --- three languages, one set of rules
{
  const catNames = { tr: 'Süt ve Kahvaltılık', ar: 'ألبان وإفطار', en: 'Dairy & Breakfast' };
  const c3 = { ...ctx, catNames };
  check('three languages have frames', LANGS, ['tr', 'ar', 'en']);
  for (const lang of LANGS) {
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']) {
      const o = { ...full, id };
      const r = describe(o, c3, lang);
      ok(`${lang} frame for ${id} validates (${r.why})`, r.text.length > 0 && validate(r.text, o, c3, lang).ok);
    }
  }
  const tr = describe(full, c3, 'tr').text;
  const ar = describe(full, c3, 'ar').text;
  const en = describe(full, c3, 'en').text;
  ok('the three read differently', tr !== ar && tr !== en && ar !== en);
  ok('the Arabic is Arabic', /[\u0600-\u06FF]/.test(ar) && !/[\u0600-\u06FF]/.test(en));
  ok('the Turkish words do not appear in the English one', !/kategorisinde|markası|fiyatı/.test(en), en);
  check('a language with no slot gets nothing', describe(full, c3, 'de').text, '');
  // the vocabularies are per language: Arabic text is not judged against Turkish words
  check('Arabic text fails the Turkish vocabulary', validate(ar, full, c3, 'tr').ok, false);
}

console.log(`${pass} passed, 0 failed`);
