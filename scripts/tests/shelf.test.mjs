// The shelf rule: a word's rows are the group's dominant category, plus a second
// category only where data/shelf-exceptions.json names one with a reason.
import assert from 'node:assert/strict';
import { narrowShelf, dominantCategory } from '../../pipeline/shelf.mjs';

let checks = 0;
const ok = (cond, msg) => { checks++; assert.ok(cond, msg); };
const eq = (a, b, msg) => { checks++; assert.deepEqual(a, b, msg); };

const catOf = new Map([
  ['w1', 'drinks'], ['w2', 'drinks'], ['w3', 'drinks'],
  ['t1', 'toys'], ['t2', 'toys'],
  ['s1', 'supplements'],
  ['p1', 'personal-care'],
  ['f1', 'pantry'], ['f2', 'pantry'], ['f3', 'pantry'],
]);
const row = (id) => [id, id.toUpperCase() + ' title', 100, 'store', '', ''];

// A word whose shelf is mostly drinks keeps the drinks and records what left.
{
  const rows = ['w1', 'w2', 'w3', 't1', 't2', 's1'].map(row);
  const leaving = [];
  const kept = narrowShelf('su', rows, { catOf, leaving });
  eq(kept.map((r) => r[0]), ['w1', 'w2', 'w3'], 'water keeps only the drinks');
  eq(leaving.map((r) => [r.category, r.count]).sort(), [['supplements', 1], ['toys', 2]], 'both leaving categories are recorded');
  ok(leaving.every((r) => r.key === 'su' && r.was === 6 && r.kept === 3), 'a leaving row carries the before and after count');
  ok(leaving.find((r) => r.category === 'toys').sample === 'T1 title', 'a leaving row carries one example title');
}

// A reviewed exception keeps its second category.
{
  const rows = ['f1', 'f2', 'f3', 'p1'].map(row);
  const exceptions = new Map([['zeytinyağı', { extra: ['personal-care'], reason: 'soap base' }]]);
  const kept = narrowShelf('zeytinyağı', rows, { catOf, exceptions });
  eq(kept.map((r) => r[0]).sort(), ['f1', 'f2', 'f3', 'p1'], 'the exception row survives');
  const without = narrowShelf('zeytinyağı', rows, { catOf });
  eq(without.map((r) => r[0]).sort(), ['f1', 'f2', 'f3'], 'without the exception the same row leaves');
}

// One row is not a shelf: it is never narrowed away.
{
  const rows = [row('t1')];
  eq(narrowShelf('anything', rows, { catOf }).length, 1, 'a single-row word is left alone');
}

// An empty shelf stays empty rather than throwing.
{
  eq(narrowShelf('x', [], { catOf }), [], 'empty in, empty out');
}

// The dominant category is the largest group, and its count is the rows it holds.
{
  const d = dominantCategory(['w1', 't1', 't2'].map(row), catOf);
  eq(d.category, 'toys', 'dominant is the larger category');
  eq(d.count, 2, 'dominant count');
}

// An id the category map does not know counts as its own category, so a real aisle
// still wins the shelf and the stray row leaves with the rest.
{
  const rows = ['w1', 'w2', 'zz'].map(row);
  const leaving = [];
  const kept = narrowShelf('odd', rows, { catOf, leaving });
  eq(kept.map((r) => r[0]), ['w1', 'w2'], 'a known aisle wins over a stray row');
  eq(leaving.map((r) => [r.category, r.count]), [[undefined, 1]], 'the stray row is recorded');
}

console.log(`shelf: ${checks} checks passed`);
