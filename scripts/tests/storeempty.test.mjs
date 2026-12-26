// An empty store page is a 200 with nothing on it: noindex it while it is empty, index it
// again by itself the moment it has offers.
import assert from 'node:assert/strict';
import { isEmptyStorePage, storeEmptyLine } from '../storeempty.mjs';

let checks = 0;
const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const ok = (c, m) => { checks++; assert.ok(c, m); };

const store = { kind: 'store', store: 'metro' };

eq(isEmptyStorePage(store, [], false), true, 'a store with no offers is empty');
eq(isEmptyStorePage(store, null, false), true, 'no list at all counts as empty');
eq(isEmptyStorePage(store, [], true), true, 'a store held by the publish floor is empty too');
eq(isEmptyStorePage(store, [{ id: 'x' }], false), false, 'one offer and the page is a real page');
eq(isEmptyStorePage(store, [{ id: 'x' }], true), true, 'the floor hides the offers, so the page still shows none');
eq(isEmptyStorePage({ kind: 'search' }, [], false), false, 'a search page with no hits is not a store page');
eq(isEmptyStorePage({ kind: 'home' }, [], true), false, 'only store routes are covered');
eq(isEmptyStorePage(undefined, [], false), false, 'a missing route does not throw');

ok(storeEmptyLine('Metro', 'ar').includes('Metro'), 'the Arabic line names the store');
ok(storeEmptyLine('Metro', 'ar').includes('لا توجد عروض'), 'and says there are no offers now');
ok(storeEmptyLine('Karaca', 'tr').includes('Karaca'), 'Turkish names the store');
ok(storeEmptyLine('Karaca', 'tr').includes('fırsat yok'), 'Turkish says there is nothing on offer');
ok(storeEmptyLine('Avon', 'en').includes('Avon'), 'English names the store');
ok(storeEmptyLine('Avon', 'en').includes('No Avon offers right now'), 'English says there are none now');
eq(storeEmptyLine('Avon', 'ru'), storeEmptyLine('Avon', 'en'), 'an unwritten language falls back to English');
eq(storeEmptyLine('Avon', 'xx'), storeEmptyLine('Avon', 'en'), 'so does an unknown one');

console.log(`storeempty: ${checks} checks passed`);
