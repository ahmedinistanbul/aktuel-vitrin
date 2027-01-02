// A shelf holds the product, not the thing next to it.
//
// Two rows proved the opposite on 2 Jan 2027. "Karaca Mito Su Bardağı" is a drinking glass,
// and it sat on the water shelf because "bardagi" was listed among the device heads - the
// heads that name a tool for the shelf's subject, like a coffee grinder or a water
// dispenser. A glass is not a tool for water; it is tableware. And "Koyu Kahve" is a hair
// dye whose shade name is the last word of the title, so the widened membership below put
// 59 personal-care rows on the coffee shelf.
//
// Measured on the 2 Jan catalogue: the share of shelf rows sitting in the shelf's own top
// category had fallen from 79.0% (30 Dec build) to 67.5%, the water shelf to 58.3% drinks
// with 27 glasses on it, the coffee shelf to 48.3% with 59 personal-care rows.
//
// Two rules hold it now, and this pins both:
//   1. "bardagi" is not a device head;
//   2. the widened membership keeps the category agreement, so a row from another aisle
//      never joins a shelf on its head noun alone.
//
// Run: node scripts/tests/shelfdishware.test.mjs
import { readFileSync } from 'node:fs';

let failures = 0;
const ok = (cond, msg) => { if (!cond) { failures++; console.error('FAIL ' + msg); } };

const src = readFileSync(new URL('../../build.mjs', import.meta.url), 'utf8');

// 1. The device heads, read from the build itself.
const line = src.split('\n').find((l) => l.includes('const DEVICE_HEADS = new Set(['));
ok(Boolean(line), 'the build still declares DEVICE_HEADS');
const heads = (line.match(/'[a-z]+'/g) || []).map((s) => s.replace(/'/g, ''));
ok(!heads.includes('bardagi'), 'a drinking glass is not a device head (DEVICE_HEADS: ' + heads.join(',') + ')');
for (const keep of ['makinesi', 'sebili']) {
  ok(heads.includes(keep), 'a real device head stays: ' + keep);
}

// 2. The widened membership keeps the category agreement. The guard has to sit in the loop
//    that walks a name's own rows, before the head test, so a row from another aisle is
//    dropped whatever its head says.
const widened = src.slice(src.indexOf('Widened membership'));
const loop = widened.slice(0, widened.indexOf('const nameHeads'));
ok(loop.includes('shelfCats.has(catOf.get(row[0]))'), 'the widened membership keeps the category agreement');
ok(loop.indexOf('shelfCats.has(catOf.get(row[0]))') < loop.indexOf('headWordOf(titleOf.get(row[0])'),
  'the category guard runs before the head test, so it cannot be skipped by a matching head');

// 3. The rows that started this are real, so the test is about the catalogue and not about
//    a hypothetical title.
const cat = JSON.parse(readFileSync(new URL('../../data/offers.json', import.meta.url), 'utf8'));
const offers = cat.offers || cat;
const STOP = new Set(['ml', 'cl', 'gr', 'g', 'kg', 'lt', 'l', 'adet', 'paket', 'kutu', 'li', 'lu', 'lü', 'lı', 'cm', 'mm', 'x', 'cc']);
const COLOURS = new Set(['beyaz', 'siyah', 'mavi', 'yesil', 'kirmizi', 'sari', 'pembe', 'mor', 'turuncu', 'kahverengi', 'gri', 'lacivert', 'bej', 'altin', 'gumus', 'seffaf', 'ekru']);
const fold = (s) => String(s || '').toLocaleLowerCase('tr-TR')
  .replace(/ı/g, 'i').replace(/İ/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
  .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/â/g, 'a')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const head = (t) => {
  const toks = fold(t).split(' ')
    .filter((w) => w && !/^[\d.,x*/]+$/.test(w) && !/^\d+([.,]\d+)?(ml|cl|gr|g|kg|lt|l|adet|li|lu|lü|lı|cm|mm|cc|x)$/.test(w)
      && !/^\d+(x\d+)+[a-z]*$/.test(w) && !STOP.has(w) && !COLOURS.has(w));
  return toks.length ? toks[toks.length - 1] : '';
};
const glasses = offers.filter((o) => head(o.title) === 'bardagi' && fold(o.title).split(' ').includes('su'));
ok(glasses.length > 0, 'the catalogue still holds "Su Bardağı" rows the water shelf must not take (' + glasses.length + ')');
const dye = offers.filter((o) => head(o.title) === 'kahve' && o.category === 'personal-care');
ok(dye.length > 0, 'the catalogue still holds hair dye whose last word is "kahve" (' + dye.length + ')');

if (failures) { console.error(`shelfdishware: ${failures} failure(s)`); process.exit(1); }
console.log(`shelfdishware: device heads ${heads.length}, ${glasses.length} "Su Bardağı" rows, ${dye.length} "kahve" personal-care rows`);
