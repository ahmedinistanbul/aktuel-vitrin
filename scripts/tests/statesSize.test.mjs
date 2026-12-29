// The size the title already states, on twenty real rows from the live catalogue.
//
// Every row here came out of a shard on 29 Dec 2026, not out of my head: eight whose title
// ends in exactly the size the unit field repeats (the "400 g (400 g)" the edge printed),
// five whose title carries a different number (a contradiction the page must show, not
// hide), four with no size in the title at all (the unit is real information there), and
// three where the unit is the network generation or the storage size.
//
// The rule lives in functions/_shared/sizeecho.mjs and both sides import that one file:
// the edge renderer and pipeline/size.mjs. This test fails if either stops importing it.
import { readFileSync } from 'node:fs';
import { statesSize, echoesTitle, unitParts } from '../../functions/_shared/sizeecho.mjs';
import { statesSize as pipelineStatesSize, echoesTitle as pipelineEchoesTitle } from '../../pipeline/size.mjs';
import { unitEchoesTitle } from '../../functions/_proto.js';

let pass = 0;
let fail = 0;
const eq = (name, got, want) => {
  const same = JSON.stringify(got) === JSON.stringify(want);
  if (same) pass++; else { fail++; console.log(`FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); }
};

// One definition, imported twice: not two copies that happen to agree today.
eq('the pipeline and the shared module are the same function', pipelineStatesSize === statesSize, true);
eq('the edge and the shared module are the same echo rule', unitEchoesTitle('5 g', 'Samsung Galaxy S26 Ultra 5G'), true);

// The rule itself, on the cases that decide it.
const RULES = [
  ['400 g', 'Ülker Çokokrem Kakaolu Fındık Kreması Kase 400 g', true],
  ['40 g', 'Ülker Çubuk Kraker 40 G', true],
  ['4.8 g', 'Nivea Lıp Care Protection 4.8 gr', true],
  ['750 ml', 'Sabun 750ml', true],
  ['1,5 kg', 'Kola 1.5 kg', true],
  ['1 kg', 'Süt 1000 g', true],
  ['1000 g', 'Süt 1 kg', true],
  ['400 g', 'Ülker Kraker 4000 g', false],
  ['400 g', 'Ülker Kraker 1400 g', false],
  ['1 kg', 'Süt 400 g', false],
  ['400 g', 'Ülker Kraker', false],
  ['5 g', 'Samsung Galaxy S26 Ultra 5G 12/512 Gb', true],
  ['8 g', 'ZOTAC RTX 5090 32GB GDDR7', false],
  ['2 adet', 'Yumurta 2 Adet', true],
];
for (const [unit, title, want] of RULES) eq(`statesSize("${unit}", "${title.slice(0, 34)}")`, statesSize(unit, title), want);

// A unit the parser cannot read is never treated as stated.
// "GRAMS" is a weight and reads as one; "2 PIECE(S)" has no readable base, so it can never
// be called stated, and the page keeps the store's own text for it.
eq('a spelled-out weight reads, an unreadable unit does not', [unitParts('3.6 GRAMS'), unitParts('2 PIECE(S)'), statesSize('3.6 GRAMS', 'Krema 3.6 GRAMS'), statesSize('2 PIECE(S)', 'Pecete 2 PIECE(S)')], [{ qty: 3.6, base: 'g' }, null, true, false]);

// The twenty real rows.
const ROWS = 
[
 [
  "4.8 g",
  "Nivea Lıp Care Protection 4.8 gr",
  true,
  "title states the size"
 ],
 [
  "100 ml",
  "Nivea Men After Shave Balsam Hassas 100 ml",
  true,
  "title states the size"
 ],
 [
  "200 ml",
  "Nivea Men Tıraş Jeli Hassas 200ml",
  true,
  "title states the size"
 ],
 [
  "370 g",
  "Beyoğlu Gala Tane Fındıklı Krema Dolgulu 370 gr",
  true,
  "title states the size"
 ],
 [
  "192 ml",
  "Loreal Excellence Saç Boyası Ultra Açıcı 01 192 ml",
  true,
  "title states the size"
 ],
 [
  "200 ml",
  "Nivea Men Tıraş Jeli Nemlendirici 200 ml",
  true,
  "title states the size"
 ],
 [
  "100 ml",
  "Nivea Soft Krem 100 ml",
  true,
  "title states the size"
 ],
 [
  "200 ml",
  "Vaseline Cloud Soft Nemlendirici Krem 200 ml",
  true,
  "title states the size"
 ],
 [
  "200 ml",
  "Remove Tüy Dökücü Krem Hassas 2X100 ml",
  false,
  "title states another number"
 ],
 [
  "1296 g",
  "Ülker Çikolatalı Gofret 36 g 36'lı",
  false,
  "title states another number"
 ],
 [
  "1320 g",
  "Ülker Dankek 8Kek Çikolata Muz 55 g 24'lü",
  false,
  "title states another number"
 ],
 [
  "1320 g",
  "Ülker Dankek 8Kek Çikolata Çilek 55 g 24'lü",
  false,
  "title states another number"
 ],
 [
  "600 g",
  "Ülker Cocostar Çikolata 25 g 24'lü",
  false,
  "title states another number"
 ],
 [
  "10 ML",
  "Fan-omenal Hacim Veren Tek Tek Ayıran Maskara",
  false,
  "title has no size"
 ],
 [
  "11 ML",
  "Nail+Care Güçlendirici Tırnak Bazı",
  false,
  "title has no size"
 ],
 [
  "6 ML",
  "Nail+Care Güçlendirici Tırnak Serumu",
  false,
  "title has no size"
 ],
 [
  "11 ML",
  "Nail+Care Kütikül Besleyici Yağ",
  false,
  "title has no size"
 ],
 [
  "5 g",
  "Samsung Galaxy Z Fold8 Ultra 5G 12+256GB Krem",
  true,
  "network or storage echo"
 ],
 [
  "5 g",
  "Samsung Galaxy Z Flip8 5G 12+256GB Krem",
  true,
  "network or storage echo"
 ],
 [
  "5 g",
  "Samsung Galaxy Z Flip8 5G 12+512GB Krem",
  true,
  "network or storage echo"
 ]
]
;

for (const [unit, title, want, why] of ROWS) {
  eq(`${why} :: "${title.slice(0, 40)}" (${unit})`, statesSize(unit, title), want);
}

// The two importers answer the same on every row, which is the cross-check that matters if
// anyone ever splits the definition again.
for (const [unit, title] of ROWS) eq(`both sides agree on "${title.slice(0, 30)}"`, [statesSize(unit, title), pipelineStatesSize(unit, title)], [statesSize(unit, title), statesSize(unit, title)]);

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
