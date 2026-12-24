/* Which answer a two-word search gives. The page used to intersect only the twelve
   rows each word file carries, so "bebek bezi" said nothing while the catalogue held
   thirty-seven offers carrying both words: the rest of a word's shelf lives in the
   more/ shard, which the page fetched only when a visitor asked for more of a single
   word. This file decides from whole shelves, so the intersection is taken over every
   row the build wrote rather than the first twelve.

   It is a plain script (window.AVMATCH) and a CommonJS module, the same shape as
   site/lexicon.js, so the browser and the tests run one implementation and the rules
   cannot drift apart. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AVMATCH = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // rows are [id, title, price, store, unit, thumb], the shape both index files use.
  function ids(rows) {
    var out = [];
    for (var i = 0; i < rows.length; i++) out.push(rows[i][0]);
    return out;
  }

  function intersect(lists) {
    if (!lists.length) return [];
    var first = lists[0];
    var out = [];
    for (var i = 0; i < first.length; i++) {
      var row = first[i], everywhere = true;
      for (var k = 1; k < lists.length; k++) {
        var found = false;
        for (var z = 0; z < lists[k].length; z++) if (lists[k][z][0] === row[0]) { found = true; break; }
        if (!found) { everywhere = false; break; }
      }
      if (everywhere) out.push(row);
    }
    return out;
  }

  // shelves: { word: { top: rows, all: rows } }, where all is null until the more/
  // shard has been read. count: { word: howManyOffersCarryIt } from the index entry.
  // Returns kind 'all' (every word is in the answer), 'one' (the query as a whole has
  // nothing, so the most specific word answers and the page says so) or 'none'.
  function decide(words, shelves, counts) {
    var list = (words || []).filter(Boolean);
    if (!list.length) return { kind: 'none', rows: [], word: '', needsFull: false };

    var tops = [], fulls = [], anyFull = false, allFull = true;
    for (var i = 0; i < list.length; i++) {
      var s = shelves[list[i]] || {};
      tops.push(s.top || []);
      if (s.all) { fulls.push(s.all); anyFull = true; } else { fulls.push(null); allFull = false; }
    }

    if (list.length === 1) {
      var one = tops[0];
      return { kind: one.length ? 'all' : 'none', rows: one, word: list[0], needsFull: !one.length && !shelves[list[0]] };
    }

    // How many offers the smallest word carries. When the intersection already holds
    // every one of them the answer is complete and no shelf has to be fetched. It is
    // not enough for the intersection to be non-empty: "dis macunu" shared one row in
    // the first twelve while the shelves held seventy-four, and the page answered with
    // the one.
    var smallest = Infinity;
    for (var m = 0; m < list.length; m++) {
      var c = counts && counts[list[m]] != null ? Number(counts[list[m]]) : tops[m].length;
      if (c < smallest) smallest = c;
    }
    var both = intersect(tops);
    if (both.length && both.length === smallest) return { kind: 'all', rows: both, word: list.join(' '), needsFull: false };

    // The first twelve of each word are not the word. Read the rest of the shelves and
    // intersect those before saying the catalogue has nothing.
    if (!allFull) return { kind: 'all', rows: [], word: list.join(' '), needsFull: true };

    var everywhere = intersect(fulls);
    if (everywhere.length) return { kind: 'all', rows: everywhere, word: list.join(' '), needsFull: false };

    // Nothing carries every word. Answer on the most specific word that has rows - the
    // one the fewest offers carry - and let the page say which word it answered on.
    var best = '', bestCount = null, bestRows = [];
    for (var j = 0; j < list.length; j++) {
      var w = list[j];
      var rows = (fulls[j] && fulls[j].length) ? fulls[j] : tops[j];
      if (!rows || !rows.length) continue;
      var c = counts && counts[w] != null ? Number(counts[w]) : rows.length;
      if (bestCount === null || c < bestCount) { best = w; bestCount = c; bestRows = rows; }
    }
    if (!best) return { kind: 'none', rows: [], word: '', needsFull: false };
    return { kind: 'one', rows: bestRows, word: best, needsFull: false };
  }

  return { decide: decide, intersect: intersect, ids: ids };
});
