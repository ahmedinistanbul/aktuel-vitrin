// /store/arcelik/ said "كتالوج Arçelik الأسبوعي — عروض هذا الأسبوع" over 1,568 rows that
// carry no discount at all: Arçelik and Vestel are the manufacturer's own catalogues,
// read off each product page's JSON-LD, and neither publishes a discount rate. A page
// that calls a list price "this week's offers" is telling a shopper there is a saving
// where there is none.
//
// The fix is a flag on the chain, a heading without the word "weekly", and one line in
// every language on the store page and on the offer page - the offer page is drawn at
// the edge by functions/_proto.js, whose bundle carries only functions/, so the line has
// to reach it as data through /data/offer-ui.json.
// Run: node scripts/tests/listprice.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { makerNote } from '../../functions/_proto.js';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const LANGS = ['ar', 'en', 'tr', 'ru', 'fa', 'de', 'fr', 'es', 'ur'];

const chains = JSON.parse(readFileSync('data/chains.json', 'utf8'));
check('Arçelik is a manufacturer catalogue', chains.arcelik.manufacturer, true);
check('Vestel is a manufacturer catalogue', chains.vestel.manufacturer, true);
check('a supermarket chain is not', Boolean(chains.bim.manufacturer), false);

const build = readFileSync('build.mjs', 'utf8');

// Every language carries the line and the heading, or one of the nine pages is silent.
for (const l of LANGS) {
  check(`MAKER_NOTE has ${l}`, new RegExp(`^  ${l}: '`, 'm').test(build.slice(build.indexOf('const MAKER_NOTE'), build.indexOf('const MAKER_NOTE') + 2000)), true);
  check(`MAKER_STORE has ${l}`, new RegExp(`^  ${l}: \\{ h1:`, 'm').test(build.slice(build.indexOf('const MAKER_STORE'), build.indexOf('const MAKER_STORE') + 4000)), true);
}

// The heading must not promise a week or an offer: those are the two words the live page
// used over a catalogue that has neither.
const weekly = ['الأسبوعي', 'هذا الأسبوع', 'weekly', 'this week', 'haftanın', 'bu hafta', 'semaine', 'Woche', 'неделе', 'هفتگی', 'اس ہفتے', 'semana'];
const makerTable = build.slice(build.indexOf('const MAKER_STORE'), build.indexOf('const storeH1'));
const makerStrings = [...makerTable.matchAll(/`([^`]*)`/g)].map((m) => m[1]);
check('the maker headings are read from the table', makerStrings.length >= 18, true);
for (const w of weekly) {
  check(`no maker heading says "${w}"`, makerStrings.some((x) => x.includes(w)), false);
}

// The wiring: the flag decides the heading, and both pages print the line.
check('the store heading goes through the maker table', /const storeH1 = \(lang, s\) => \(MAKER\.has\(s\.id\)/.test(build), true);
check('the store title goes through the maker table', /const storeTitle = \(lang, s, count\) => \(MAKER\.has\(s\.id\)/.test(build), true);
check('the store page prints the line', /MAKER\.has\(s\.id\) \? `<p class="sfacts__maker">/.test(build), true);
check('the built offer page prints the line', /MAKER\.has\(o\.store\) \? `<div class="makernote">/.test(build), true);
check('the line reaches the edge renderer as data', /listPrice: \{ stores: \[\.\.\.MAKER\], text: MAKER_NOTE \}/.test(build), true);

const proto = readFileSync('functions/_proto.js', 'utf8');
check('the edge reads the chain list from the data file', /const lp = ui && ui\.listPrice;/.test(proto), true);
check('the edge refuses a chain that is not on the list', /!lp\.stores\.includes\(String\(o && o\.store\)\)/.test(proto), true);
check('the edge prints the line on the offer page', /\$\{makerNote\(o, lang, ui\)\}/.test(proto), true);

// The edge renderer, called for real: the line appears for a manufacturer's offer and
// for nothing else, in the language of the page.
const ui = { listPrice: { stores: ['arcelik', 'vestel'], text: { ar: 'أسعار قائمة المصنع، مش عرض خصم', tr: 'Üretici liste fiyatı, indirim değil', en: 'Manufacturer list price, not a discount' } } };
check('the edge prints the line for Arçelik', makerNote({ store: 'arcelik' }, 'ar', ui), '<p class="makernote">أسعار قائمة المصنع، مش عرض خصم</p>');
check('the edge prints it in Turkish on the Turkish page', makerNote({ store: 'vestel' }, 'tr', ui), '<p class="makernote">Üretici liste fiyatı, indirim değil</p>');
check('the edge prints nothing for a supermarket', makerNote({ store: 'bim' }, 'ar', ui), '');
check('the edge prints nothing when the data file has no list', makerNote({ store: 'arcelik' }, 'ar', {}), '');

console.log(`listprice: ${pass} checks passed`);
