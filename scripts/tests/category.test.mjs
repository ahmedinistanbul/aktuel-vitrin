// What aisle an offer sits in. Two misfiles were on the live pages on 25 Dec: two Sera
// rubbish bags under fruit and veg because the bag is lemon-scented, and an Oral-B
// toothbrush under cleaning because its name also says "Derinlemesine Temizlik".
//
// The rule: the object in the title decides, not the scent or the benefit printed next to
// it. These fixtures pin that, and pin what must NOT move - a holder is not a toothbrush,
// a baby's brushing set stays with the baby, a real lemon stays in fruit and veg, and a
// fridge stays an appliance.
// Run: node scripts/tests/category.test.mjs
import assert from 'node:assert/strict';
import { normalizeCategory } from '../../pipeline/taxonomy.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const cat = (raw, title) => normalizeCategory(raw, title, 'cagri');

// The two live misfiles, from the aisle the chain gave them.
check('a lemon-scented rubbish bag is not fruit',
  cat('fruits-vegetables', 'Sera Çöp Torbası Büzgülü Büyük Limon 65x70 10 lu'), 'cleaning');
check('nor is a strawberry-scented one',
  cat('fruits-vegetables', 'Parex Büzgülü Çöp Torbası Büyük Çilek Kokulu 10 lu'), 'cleaning');
check('a soap-scented bag is not personal care',
  cat('personal-care', 'Parex Büzgülü Orta Boy Beyaz Sabun Kokulu Çöp Torbası'), 'cleaning');
check('a fridge bag is not electronics',
  cat('electronics', "Benri Buzdolabı Poşeti Orta Boy 30'lu"), 'cleaning');
check('a toothbrush with a typo in its name is personal care',
  cat('cleaning', 'Oral -B Diş Fırçaso Pro Expert Derınlemesıne Temizlik Orta'), 'personal-care');
check('a bin is a home thing', cat('other', 'Sensörlü Çöp Kovası ~ 12 L'), 'home-living');

// And what must not move.
check('a toothbrush holder is not a toothbrush', cat('other', 'DRAGAN diş fırçalık'), 'other');
check('a baby brushing set stays with the baby',
  cat('baby-kids', 'Babydream Bebek Diş Fırçalama Öğrenme Seti 2 adet'), 'baby-kids');
check('a real lemon stays in fruit and veg', cat('fruits-vegetables', 'Limon 500 g'), 'fruits-vegetables');
check('a fridge stays an appliance', cat('electronics', 'Buzdolabı No Frost 400 L'), 'electronics');
check('a bag of pickles stays food',
  cat('fruits-vegetables', 'Aysan Plastik Torba Salatalık Turşusu 700 gr'), 'fruits-vegetables');

// The same rule read on the other side, found by the visitor gate on 25 Dec: 20 rows whose
// name contradicted the aisle they were published under. A cologne is not a lemon, a body
// lotion is not the pantry, a laundry detergent named after vinegar is not a drink, and a
// bag of crisps is a snack wherever the chain filed it.
check('a lemon cologne is personal care, not fruit',
  cat('fruits-vegetables', 'Eyüp Sabri Tuncer Limon Kolonyası 400 ml'), 'personal-care');
check('a cocoa body lotion is personal care, not the pantry',
  cat('pantry', 'Nivea Kakao Vücut Losyonu 200 Ml'), 'personal-care');
check('a foot lotion is personal care, not a drink',
  cat('drinks', 'Fusswohl Ayak Bakım Losyonu Çay Ağacı Yağı İçerikli 75 ml'), 'personal-care');
check('a laundry detergent named after vinegar is cleaning',
  cat('drinks', 'Rinso Toz Çamaşır Deterjanı Beyaz Sirke ve Çamaşır Soda 8 Kg'), 'cleaning');
check('a bag of crisps in personal care is a snack',
  cat('personal-care', 'Patos Taco Baharatlı Mısır Cipsi 185 G'), 'snacks');
check('"Taco" in a name is not the hairband word',
  cat('personal-care', 'Ülker Go Ahead Protein Cipsi Taco Aromalı 55 g'), 'snacks');

// And the cases the new words must not claim.
check('a baby cologne stays in the baby aisle',
  cat('baby-kids', 'Dalin Bebek Kolonyası Çiçek Bahçesi 150 ml'), 'baby-kids');
check('a bag of frozen fries is not a bag of crisps',
  cat('frozen', 'SuperFresh Patates Cips Kesim Patates 400 G'), 'frozen');
check('a pan for crisps is not a bag of crisps',
  cat('home-living', 'Mehtap Granit Cips Tencere 22 cm'), 'home-living');
check('a lotioned tissue stays paper',
  cat('paper', "Selpak Losyonlu Mendil 10'lu"), 'paper');
check('a dish soap named after lotion stays cleaning',
  cat('cleaning', 'Pril Losyon Aloe Vera 1.405 L'), 'cleaning');

console.log(`category: ${pass} checks passed`);
