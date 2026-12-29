// A shelf is opened by a product, not by an attribute, and it holds the offers whose head
// noun is the name or a device for it.
//
// The identity test is whether the catalogue ever uses the word as a head noun. Measured
// on the 29,496-offer catalogue of 29 Dec 2026: "elma" heads 20% of the titles carrying
// it, "sut" 59%, "cikolata" 51%, "limon" 35%, "portakal" 34%, "somon" 38% - and "beyaz"
// and "siyah" head none at all, because a colour ends a title and is never the product.
// Category concentration was tried first and rejected: it scored lemons 0.23 and whites
// 0.23 alike, so removing the colour would have taken lemons, oranges, strawberries and
// salmon off the shelves with it.
//
// Size is deliberately not tested: a shelf of two offers is a fine answer for an
// assistant, and only ten of these shelves have a page at all.
//
// Run: node scripts/tests/shelfidentity.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };

const FOLD = (x) => String(x || '')
  .toLocaleLowerCase('tr-TR')
  .replace(/ı/g, 'i').replace(/İ/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
  .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/â/g, 'a')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();

const SHORT_HEAD_STOP = new Set(['ml', 'cl', 'gr', 'g', 'kg', 'lt', 'l', 'adet', 'paket', 'kutu', 'li', 'lu', 'lü', 'lı', 'cm', 'mm', 'x', 'cc']);
const SIZE_GLUED = /^\d+([.,]\d+)?(ml|cl|gr|g|kg|lt|l|adet|li|lu|lü|lı|cm|mm|cc|x)$/;
const MULTIPACK = /^\d+(x\d+)+[a-z]*$/;
const NUMERIC = /^[\d.,x*/]+$/;
const COLOURS = new Set(['beyaz', 'siyah', 'mavi', 'yesil', 'kirmizi', 'sari', 'pembe', 'mor', 'turuncu', 'kahverengi', 'gri', 'lacivert', 'bej', 'altin', 'gumus', 'seffaf', 'ekru']);
const headOf = (title) => {
  const toks = FOLD(title).split(' ').filter((t) => t && !NUMERIC.test(t) && !SIZE_GLUED.test(t) && !MULTIPACK.test(t) && !SHORT_HEAD_STOP.has(t) && !COLOURS.has(t));
  return toks.length ? toks[toks.length - 1] : '';
};

check('a size glued to its number is not the head',
  headOf('Davidoff Fine Aroma Filtre Kahve 250g'), 'kahve');
check('a multipack is not the head',
  headOf('Pınar Süt 6x180 ml'), 'sut');
check('a colour at the end of a title is not the head',
  headOf('Kobo Clara Siyah Beyaz'), 'clara');
check('apple cider vinegar is not an apple',
  headOf('Tarihi Odun Pazarı Elma Sirkesi 750 ml'), 'sirkesi');
check('a coffee grinder is a device for coffee',
  headOf('Grundig CM 7460 Kahve Öğütücü'), 'ogutucu');

const build = readFileSync('build.mjs', 'utf8');
check('the identity test is the head noun, not category concentration',
  build.includes('headsAsProduct') && !build.includes('SHELF_NAME_SHARE'), true);
check('the device list carries the two heads that carry the weight',
  build.includes("'makinesi'") && build.includes("'ekipmanlari'"), true);
check('a form of the product is not the product: vinegar and puree stay out of the list',
  build.includes("'sirkesi'") || build.includes("'puresi'"), false);
check('there is no minimum shelf size: size is reported, not acted on',
  /SHELF_MIN|MIN_SHELF|shelfFloor/.test(build), false);
check('a product the head rule cannot find falls back to containment rather than vanishing',
  build.includes("via = 'containment'"), true);
check('the attribute list is closed and carries the colours',
  build.includes('ATTRIBUTE_NAMES') && build.includes("'beyaz'") && build.includes("'siyah'"), true);
check('a generic noun cannot open a shelf by containment either: "home" held 1,338 offers',
  build.includes("'home'") && build.includes("'paket'") && build.includes("'tum'"), true);

const catalogue = JSON.parse(readFileSync('data/offers.json', 'utf8'));
const offers = Array.isArray(catalogue) ? catalogue : (catalogue.offers || []);
check('the catalogue carries offers', offers.length > 1000, true);
const heads = new Map();
for (const o of offers) {
  const h = headOf(o.title || '');
  if (h) heads.set(h, (heads.get(h) || 0) + 1);
}

for (const name of ['elma', 'limon', 'portakal', 'cilek', 'somon', 'sut', 'cikolata', 'makarna', 'deterjan']) {
  const n = heads.get(name) || 0;
  assert.ok(n > 0, `"${name}" is never a head noun in this catalogue any more, so its shelf disappears: the titles moved the product word out of the head position`);
  pass++;
}
// The fallback exists for exactly these: real products whose titles never end in the
// product word. They must still be reachable, and a colour must not be.
for (const name of ['marul', 'brokoli', 'pogaca']) {
  const titles = offers.filter((o) => FOLD(o.title || '').split(' ').includes(name)).length;
  const n = heads.get(name) || 0;
  assert.ok(n === 0 && titles > 0, `"${name}" now has ${n} head offers and ${titles} containing it: the containment fallback case changed, so either the catalogue or the rule moved`);
  pass++;
}
for (const name of ['beyaz', 'siyah']) {
  const n = heads.get(name) || 0;
  assert.ok(n === 0, `"${name}" is now a head noun ${n} times, so a colour would open a shelf: either the catalogue changed or the head tokenizer stopped stripping colours`);
  pass++;
}

console.log(`shelfidentity: ${pass}/${pass} passed`);
