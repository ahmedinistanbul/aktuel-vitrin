// The water shelf must be water, in every build.
//
// "Otacı Botanics+ Makyaj Temizleyici Misel Su 400 ml" sat on the water shelf (60 rows,
// one of them a makeup remover) in build e33fcb30, was gone in 52b51fde and ffc652b9, and
// was back in the next one. Nothing changed in the row: the shelf kept the categories that
// hold at least a fifth of its rows, so whether a stray cosmetics row survived depended on
// how the rest of the catalogue fell that hour. A measurement that moves on its own is not
// a measurement.
//
// Two rules now hold it still, and this pins both:
//   1. the title is read by its own words - a makeup remover is personal care, so it is not
//      on a drinks shelf in the first place (pipeline/taxonomy.mjs);
//   2. the water group names what it is not, in data/aliases.json, so a title that ends in
//      "su" cannot reach the shelf by that ending alone (build.mjs).
import { readFileSync } from 'node:fs';
import { normalizeCategory } from '../../pipeline/taxonomy.mjs';

let failures = 0;
const ok = (cond, msg) => { if (!cond) { failures++; console.error('FAIL ' + msg); } };

// 1. The category rule.
const MICEL = 'Otacı Botanics+ Makyaj Temizleyici Misel Su 400 ml';
ok(normalizeCategory('drinks', MICEL, 'rossmann') === 'personal-care', 'a micellar water is personal care, not a drink: ' + normalizeCategory('drinks', MICEL, 'rossmann'));
for (const water of ['Erikli Su 0,5 L', 'Saka Su 5 L', 'İçme Suyu 19 L', 'Hayat Su 0,5 L']) {
  ok(normalizeCategory('drinks', water, 'migros') === 'drinks', 'drinking water stays a drink: ' + water + ' -> ' + normalizeCategory('drinks', water, 'migros'));
}

// 2. The group's own not-list, and that it is the one the build reads.
const aliases = JSON.parse(readFileSync(new URL('../../data/aliases.json', import.meta.url), 'utf8'));
const water = (aliases.groups || []).find((g) => (g.tr || []).length === 1 && g.tr[0] === 'su' && (g.en || []).includes('water'));
ok(Boolean(water), 'the water group is still the group named "su"');
ok(Array.isArray(water && water.not) && water.not.includes('misel'), 'the water group names "misel" among what it is not');

// 3. On today's catalogue the rule catches what the category rule cannot: any offer whose
//    head word is "su" and whose title carries a not-word is a row the shelf must drop.
const cat = JSON.parse(readFileSync(new URL('../../data/offers.json', import.meta.url), 'utf8'));
const offers = cat.offers || cat;
const STOP = new Set(['ml', 'cl', 'gr', 'g', 'kg', 'lt', 'l', 'adet', 'paket', 'kutu', 'li', 'lu', 'lü', 'lı', 'cm', 'mm', 'x']);
const fold = (s) => String(s || '')
  .replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase()
  .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u')
  .replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/â/g, 'a').replace(/î/g, 'i');
const head = (t) => {
  const toks = fold(t).split(' ').filter((w) => w && !/^\d+([.,]\d+)?$/.test(w) && !STOP.has(w));
  return toks.length ? toks[toks.length - 1] : '';
};
const nots = (water && water.not ? water.not : []).map(fold);
const headSu = offers.filter((o) => head(o.title) === 'su');
ok(headSu.length > 0, 'the catalogue still has offers whose head word is "su" (' + headSu.length + ')');
const stray = headSu.filter((o) => nots.some((w) => fold(o.title).includes(w)));
// The stored category in data/offers.json is the one the last run wrote; the build reads
// the title again through the same rule, so the durable claim is about the rule, not the
// stored value.
const stillDrinks = stray.filter((o) => normalizeCategory(o.category, o.title, o.store) === 'drinks');
ok(stillDrinks.length === 0, 'every "su" offer that carries a not-word reads as something other than a drink: ' + stillDrinks.map((o) => o.title).slice(0, 3).join(' | '));

if (failures) { console.error(`watershelf: ${failures} failure(s)`); process.exit(1); }
console.log(`watershelf: ${headSu.length} "su" offers, ${stray.length} carry a not-word, ${stillDrinks.length} of them still read as a drink`);
