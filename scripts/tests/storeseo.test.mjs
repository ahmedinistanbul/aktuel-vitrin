// The three facts a store page says besides its grid, counted from its own rows.
//
// The page ranks for the chain's name and for product questions ("yunus market su"), so
// the cheapest water on its shelf and the days its catalogue comes out are answers the
// page holds. These are the picks; the build turns them into sentences.
import { topDiscounts, cheapestPerAisle, publishingDays, daysPhrase } from '../storeseo.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, got) => {
  if (cond) { pass++; return; }
  fail++;
  console.error('FAIL ' + name + '  got: ' + JSON.stringify(got));
};

const row = (id, price, old, cat, extra = {}) => ({ id, title: 'row ' + id, price, old_price: old, discount_pct: old ? Math.round((1 - price / old) * 100) : null, category: cat, store: 's', ...extra });

// A discount is a printed old price above the current one - nothing else.
const offers = [
  row('a', 100, 200, 'pantry'),   // 50%
  row('b', 90, 100, 'pantry'),    // 10%
  row('c', 50, null, 'drinks'),   // no old price: not a discount
  row('d', 40, 30, 'drinks'),     // price above the old one: a rise, not a discount
  row('e', 10, 40, 'snacks'),     // 75%
];
const drops = topDiscounts(offers, 5);
ok('the biggest percentage comes first', drops[0].id === 'e', drops.map((d) => d.id));
ok('a row with no old price is not a discount', !drops.some((d) => d.id === 'c'), drops.map((d) => d.id));
ok('a price above its old price is not a discount', !drops.some((d) => d.id === 'd'), drops.map((d) => d.id));
ok('the list is capped at five', topDiscounts(offers.concat(offers, offers), 5).length === 5, topDiscounts(offers.concat(offers, offers), 5).length);
ok('a row with no stored percentage still gets one', (() => {
  const one = topDiscounts([{ id: 'x', title: 'x', price: 75, old_price: 100, category: 'c' }], 1)[0];
  return one && one.pct === 25;
})(), topDiscounts([{ id: 'x', title: 'x', price: 75, old_price: 100, category: 'c' }], 1));

// The cheapest row in an aisle, in the order the aisles were asked for.
const cheap = cheapestPerAisle(offers, [{ slug: 'pantry' }, { slug: 'drinks' }, { slug: 'nope' }], 6);
ok('one row per aisle that has rows', cheap.length === 2, cheap.map((c) => c.slug));
ok('the cheapest row of the aisle is picked', cheap[0].offer.id === 'b', cheap[0].offer.id);
ok('an aisle with no rows is left out', !cheap.some((c) => c.slug === 'nope'), cheap.map((c) => c.slug));
ok('aisles keep the order they were given', cheap[0].slug === 'pantry' && cheap[1].slug === 'drinks', cheap.map((c) => c.slug));
ok('a row with no price never wins an aisle', (() => {
  const one = cheapestPerAisle([{ id: 'z', title: 'z', price: 0, category: 'x' }, { id: 'y', title: 'y', price: 5, category: 'x' }], ['x'], 1);
  return one.length === 1 && one[0].offer.id === 'y';
})(), cheapestPerAisle([{ id: 'z', title: 'z', price: 0, category: 'x' }, { id: 'y', title: 'y', price: 5, category: 'x' }], ['x'], 1));

// Days: deduped, sorted, and "every day" is the caller's sentence, not a list of seven.
ok('days are deduped and sorted', publishingDays([4, 1, 1, 4]).join(',') === '1,4', publishingDays([4, 1, 1, 4]));
ok('a nonsense day is dropped', publishingDays([1, 9, -2, 'x', 3.5]).join(',') === '1', publishingDays([1, 9, -2, 'x', 3.5]));
ok('seven days is every day, not a list', daysPhrase([0, 1, 2, 3, 4, 5, 6], ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']) === null, daysPhrase([0, 1, 2, 3, 4, 5, 6], ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']));
ok('two days read as a pair with the language conjunction', daysPhrase([1, 4], ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'], ' and ') === 'Mo and Th', daysPhrase([1, 4], ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'], ' and '));
ok('one day is just the day', daysPhrase([3], ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']) === 'We', daysPhrase([3], ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']));
ok('no days means no phrase', daysPhrase([], ['Su']) === null, daysPhrase([], ['Su']));


// The rendered block: what a page actually gets.
import { renderStoreSeo } from '../storeseo.mjs';
const T = { hS: 'Schedule', every: (v) => `${v.name} publishes every day${v.date ? `; last read ${v.date}` : ''}.`, some: (v) => `${v.name} publishes on ${v.days}.`, hC: 'Cheapest per aisle', hD: 'Biggest drops', was: (v) => `${v.price} was ${v.old} (${v.pct}%)` };
const names = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

const everyDay = renderStoreSeo({ T, name: 'Shop', date: '27 December', days: [0, 1, 2, 3, 4, 5, 6], dayNames: names });
ok('every day is one sentence, not seven names', everyDay.includes('publishes every day') && !everyDay.includes('Su, Mo'), everyDay.slice(0, 200));
ok('the last read date travels with the sentence', everyDay.includes('last read 27 December'), everyDay.slice(0, 200));

const twoDays = renderStoreSeo({ T, name: 'Shop', date: '', days: [1, 4], dayNames: names, and: ' and ' });
ok('two days read as a pair', twoDays.includes('publishes on Mo and Th'), twoDays.slice(0, 200));

const withLists = renderStoreSeo({
  T, name: 'Shop', date: '', days: [],
  cheap: [{ aisleName: 'Water', aisleHref: '/tr/cat/water/', title: 'Water 0.5 L', href: '/tr/offer/x/', price: '6,95 ₺', per: '13,90 ₺/L' }],
  drops: [{ title: 'Coffee', href: '/tr/offer/y/', price: '9,95 ₺', old: '17,50 ₺', pct: '43' }],
});
ok('no days means no schedule heading', !withLists.includes('Schedule'), withLists.slice(0, 120));
ok('the cheapest row carries its aisle, its price and its unit price', withLists.includes('/tr/cat/water/') && withLists.includes('6,95 ₺') && withLists.includes('13,90 ₺/L'), withLists.slice(0, 400));
ok('the drop carries the old price and the percentage', withLists.includes('17,50 ₺') && withLists.includes('(43%)'), withLists.slice(0, 400));
ok('a store with nothing to say writes nothing', renderStoreSeo({ T, name: 'Shop', date: '', days: [] }) === '', renderStoreSeo({ T, name: 'Shop', date: '', days: [] }));

// The escaper the build passes is used on every string that reaches the page.
const escaped = renderStoreSeo({ T, name: 'Shop', date: '', days: [], cheap: [{ aisleName: 'A&B', aisleHref: '/x/', title: '<b>t</b>', href: '/y/', price: '1' }], esc: (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') });
ok('every injected string is escaped by the caller\'s escaper', escaped.includes('A&amp;B') && escaped.includes('&lt;b&gt;t&lt;/b&gt;'), escaped.slice(0, 300));

if (fail) { console.error(`store seo: ${fail} failed, ${pass} passed`); process.exit(1); }
console.log(`store seo: ${pass} checks passed`);
