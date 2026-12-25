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

console.log(`category: ${pass} checks passed`);
