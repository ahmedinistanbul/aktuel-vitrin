// The card price. CarrefourSA and Rossmann print a price that needs their own loyalty
// card, and the owner's instruction was to publish it and make it clear. Clear means:
// shown beside the price with a label, never as a saving, never as a discount, and never
// in a ranking - a card price that wins a sort is a price nobody can pay.
// Run: node scripts/tests/cardprice.test.mjs
import { readFileSync } from 'node:fs';
import CARD from '../cardprice-shim.mjs';

let pass = 0;
const fail = [];
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};

const LANGS = ['ar', 'en', 'tr', 'ru', 'fa', 'ur', 'es', 'fr', 'de'];

// 1. Nine labels and nine sentences, and none of them claims a saving.
for (const l of LANGS) {
  check(`${l} has a label`, typeof CARD.label(l), 'string');
  check(`${l} has a sentence`, typeof CARD.sentence(l), 'string');
}
check('every language is covered by the label table', LANGS.filter((l) => !CARD.LABEL[l]), []);
check('every language is covered by the sentence table', LANGS.filter((l) => !CARD.SENTENCE[l]), []);
check('an unknown language falls back to English', CARD.label('xx'), CARD.LABEL.en);

// The Arabic is the owner's own wording and must not drift.
check('the Arabic label is the owner wording', CARD.LABEL.ar, 'سعر الكارت');

// No label sells anything: the sentence may only use the words for discount in order to
// deny them, and the short label uses none of them at all.
const SAVE_WORDS = { ar: ['خصم', 'توفير', 'عرض'], en: ['save', 'saving', 'discount', 'deal'], tr: ['indirim', 'tasarruf', 'fırsat'], ru: ['скидк', 'эконом', 'акци'], fa: ['تخفیف', 'صرفه'], ur: ['رعایت', 'بچت'], es: ['descuento', 'ahorr', 'oferta'], fr: ['remise', 'économi', 'promo'], de: ['rabatt', 'spar', 'angebot'] };
for (const l of LANGS) {
  const lab = CARD.label(l).toLowerCase();
  const hit = (SAVE_WORDS[l] || []).filter((w) => lab.includes(w));
  check(`${l} label sells nothing`, hit, []);
}
for (const l of LANGS) {
  const sent = CARD.sentence(l).toLowerCase();
  const denial = /not a discount|no es un descuento|n'est pas une remise|kein rabatt|не скидка|وهو ليس|تخفیف نیست|رعایت نہیں|indirim değildir/i.test(CARD.sentence(l));
  check(`${l} sentence denies the discount`, denial, true);
}

// 2. The line only exists when there is a card price below the shelf price.
const money = (v) => Number(v).toFixed(2);
check('no card price, no line', CARD.cardLine({ price: 100 }, 'en', money), '');
check('a card price above the price is not a card price', CARD.cardLine({ price: 100, card_price: 120 }, 'en', money), '');
check('a card price equal to the price is not shown', CARD.cardLine({ price: 100, card_price: 100 }, 'en', money), '');
const line = CARD.cardLine({ price: 269, card_price: 232.7 }, 'en', money);
check('a lower card price is shown', line.includes('Card price'), true);
check('the card price amount is shown', line.includes('232.70'), true);
check('the line carries its own class only', /class="cardprice"/.test(line) && !/save|discount|old/i.test(line), true);
check('the shelf price is not replaced', line.includes('269'), false);

// 3. The offer page carries a sentence, not only a badge.
const note = CARD.pageNote({ price: 269, card_price: 232.7 }, 'en', money);
check('the page note is a sentence', note.includes('Card price: you pay this with the store'), true);
check('the page note carries the amount', note.includes('232.70'), true);
check('no page note without a card price', CARD.pageNote({ price: 269 }, 'en', money), '');

// 4. The catalogue contract: a card price never became the price.
const data = JSON.parse(readFileSync(new URL('../../data/offers.json', import.meta.url)));
const withCard = (data.offers || []).filter((o) => o.card_price != null);
check('some offers carry a card price', withCard.length > 0, true);
check('no offer is priced at its card price', withCard.filter((o) => Number(o.price) === Number(o.card_price)).length, 0);
check('every card price is below its price', withCard.filter((o) => Number(o.card_price) >= Number(o.price)).length, 0);

// 5. One renderer. card_price is data: a reader that fills it has to name it, the data
// files carry it and PAGE_FIELDS passes it to the page. All of that is allowed. What is
// not allowed is a second renderer - markup, a label string or a class built from
// card_price anywhere outside site/cardprice.js - and a ranking that reads it, because a
// card price that wins a sort is a price a shopper cannot pay.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Files that emit markup or UI. Any of them may pass card_price through as data, but the
// only one allowed to turn it into HTML is site/cardprice.js.
const RENDER = new Set([
  'site/app.js', 'site/list.js', 'site/search.js', 'site/sheets.js', 'site/searchmatch.js',
  'build.mjs', 'chat-build.mjs', 'functions/_proto.js', 'functions/_alerts-page.js',
  'worker/admin.js', 'worker/index.js', 'worker/assistant.js',
]);
// Files whose job is to produce the field. Naming it here is the point of them.
const READERS = new Set([
  'scripts/read/capture.mjs', 'scripts/read/parse-carrefoursa.mjs',
  'scripts/ingest/chains/rossmann.mjs', 'scripts/ingest/chains/carrefoursa.mjs',
  'scripts/cardprice-shim.mjs', 'scripts/tests/cardprice.test.mjs',
]);

const files = [];
const walk = (dir) => {
  for (const f of readdirSync(dir)) {
    if (f === 'node_modules' || f === '.git' || f === 'dist' || f === 'data') continue;
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!/\.(mjs|js)$/.test(f)) continue;
    files.push({ rel: p.replace(/^\.\//, ''), src: readFileSync(p, 'utf8') });
  }
};
walk('.');

const mentions = files.filter((f) => /card_price|cardPrice/.test(f.src)).map((f) => f.rel);

// 5a. No markup built from card_price outside the renderer.
const markup = [];
for (const f of files) {
  if (f.rel === 'site/cardprice.js') continue;
  for (const line of f.src.split('\n')) {
    if (!/card_price|cardPrice/.test(line)) continue;
    if (/<\/?[a-z]/.test(line) && !/^\s*(\/\/|\*)/.test(line)) markup.push(f.rel + ': ' + line.trim().slice(0, 80));
  }
}
check('no file builds card-price markup outside site/cardprice.js', markup, []);

// 5b. No label text outside the one table. The nine labels are the owner's words and
// they live in site/cardprice.js; a copy in a template is how a label drifts.
const labelCopies = [];
for (const f of files) {
  if (f.rel === 'site/cardprice.js' || !RENDER.has(f.rel)) continue;
  for (const [lang, text] of Object.entries(CARD.LABEL)) {
    if (f.src.includes(text)) labelCopies.push(f.rel + ' (' + lang + ')');
  }
}
check('the nine labels live only in site/cardprice.js', labelCopies, []);

// 5c. No ranking reads it: sort, comparison, cheapest, discount and saving all read price.
const rankings = [];
for (const f of files) {
  if (f.rel === 'site/cardprice.js') continue;
  for (const line of f.src.split('\n')) {
    if (!/card_price|cardPrice/.test(line)) continue;
    if (/PAGE_FIELDS|^\s*\/\//.test(line)) continue;
    if (f.rel === 'scripts/tests/cardprice.test.mjs') continue;
    if (/cheapest|sort\(|\bsort\b|compare|discount|saving|best_?price|lowest/i.test(line)) {
      rankings.push(f.rel + ': ' + line.trim().slice(0, 80));
    }
  }
}
check('card_price never enters a sort, a comparison or a cheapest line', rankings, []);

// 5d. Nothing prices an offer at its card price.
const priced = [];
for (const f of files) {
  for (const line of f.src.split('\n')) {
    if (!/card_price|cardPrice/.test(line)) continue;
    if (/(^|[^_\w])price\s*[:=][^,\n]*card_?[Pp]rice/.test(line)) priced.push(f.rel + ': ' + line.trim().slice(0, 80));
  }
}
check('no file sets price from card_price', priced, []);

// 5e. The renderer is the only place that emits it, and the page loads it before app.js.
check('site/cardprice.js is the only renderer', mentions.includes('site/cardprice.js'), true);
const buildSrc = files.find((f) => f.rel === 'build.mjs').src;
check('the build ships the renderer', /copyFileSync\('site\/cardprice\.js'/.test(buildSrc), true);
const tags = [...buildSrc.matchAll(/<script src="\$\{asset\('cardprice\.js'\)\}" defer><\/script>/g)].map((m) => m.index);
check('both page templates load the renderer', tags.length, 2);
const appTags = [...buildSrc.matchAll(/<script src="\$\{asset\('app\.js'\)\}" defer><\/script>/g)].map((m) => m.index);
check('the renderer loads before app.js on every page', tags.filter((t) => appTags.some((a) => a > t)).length, 2);


// 5f. And the offer page can actually get the sentence where it runs. The Functions
// bundle carries only functions/, so the first version of this page failed at deploy
// time with "Could not resolve ../site/cardprice.js" while every Node test passed. The
// sentence now travels as data: the build writes it into /data/offer-ui.json from the
// one table, and the page reads that file.
const protoSrc = files.find((f) => f.rel === 'functions/_proto.js').src;
const escaping = [...protoSrc.matchAll(/^\s*import\s+[^'"]*['"](\.\.[^'"]+)['"]/gm)].map((m) => m[1]);
check('functions/_proto.js imports nothing from outside the bundle', escaping, []);
check('the offer page reads the sentence from the data file', /ui\.cardNote|cardNote\)\s*\|\|/.test(protoSrc) && /\(ui && ui\.cardNote\)/.test(protoSrc), true);
check('and the build writes it there from the one table', /cardNote: Object\.fromEntries\(LANGS\.map\(\(l\) => \[l, AVCARD\.sentence\(l\)\]\)\)/.test(buildSrc), true);

if (fail.length) {
  console.log(`cardprice: ${pass} passed, ${fail.length} FAILED`);
  for (const f of fail) console.log('  ' + f);
  process.exit(1);
}
console.log(`cardprice: ${pass} checks passed`);
