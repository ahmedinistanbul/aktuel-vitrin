// A unit price computed from a name is only as good as the name. Watsons states its size
// nowhere else, so the rule is: one number and one unit, or no unit price at all.
import assert from 'node:assert/strict';
import { strictSize } from '../ingest/chains/watsons.mjs';

let checks = 0;
const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };

eq(strictSize('Nivea Cilt Bakım Kremi 250 ml'), { litres: 0.25 }, 'one number, one unit');
eq(strictSize('Elseve Şampuan 500 ML'), { litres: 0.5 }, 'the unit is case-insensitive');
eq(strictSize('Garnier 1 lt Şampuan'), { litres: 1 }, 'a litre');
eq(strictSize('Watsons Pamuk 100 Adet'), { pieces: 100 }, 'a stated piece count');
eq(strictSize('Kahve 500 g'), { grams: 500 }, 'grams');
eq(strictSize('Un 2,5 kg'), { grams: 2500 }, 'a decimal weight');

eq(strictSize('Elseve 150 ml + Saç Kremi 175 ml Set'), null, 'two sizes: no unit price');
eq(strictSize("Oral-B Yedek Başlık 6'lı"), null, 'a count written as a suffix is not read');
eq(strictSize('Oral-B Diş Fırçası 2\'li Siyah'), null, 'nor 2\'li');
eq(strictSize('Kalem 4x30'), null, 'a coded multipack is not read');
eq(strictSize('Parfüm 50 ml 2 x 100 ml'), null, 'both a size and a coded pack: not read');
eq(strictSize('Makyaj Süngeri'), null, 'no size at all: no unit price');
eq(strictSize('Ürün 1000 Adet'), null, 'an implausible piece count is not divided on');
eq(strictSize('Ürün 1 Adet'), null, 'one piece is not a unit price');
eq(strictSize(''), null, 'an empty name is not a size');
eq(strictSize(undefined), null, 'and neither is a missing one');

console.log(`watsonssize: ${checks} checks passed`);
