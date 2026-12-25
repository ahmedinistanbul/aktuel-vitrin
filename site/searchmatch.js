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
  // Where each language puts the head of a phrase built from two nouns. A phrase whose
  // two names sit in different aisles is one noun modifying the other, and the head is
  // the thing the shopper wants: "milk coffee" is coffee, "حليب شوكولاتة" is milk.
  // A language not listed here falls to head-first, which is the common case; adding a
  // language means deciding where its head goes, not inheriting an answer.
  var HEAD = {
    tr: 'last',   // çikolatalı süt, sütlü kahve: the head is the last word
    en: 'last',   // milk coffee, chocolate milk
    de: 'last',   // Milchkaffee; Kaffee mit Milch
    ar: 'first',  // حليب شوكولاتة: the head comes first
    fa: 'first',
    ur: 'first',
    ru: 'first',  // кофе с молоком
    fr: 'first',  // café au lait
    es: 'first',  // café con leche
  };

  // rows are [id, title, price, store, unit, thumb], the shape both index files use.
  // The Arabic article and its prepositions arrive attached: للبن is ل + ال + لبن, and
  // حليب may arrive as الحليب or بالحليب. The chat has stripped them for weeks; the page
  // never did, so للبن answered nothing on /search/ while Rubi answered milk. Same rule,
  // one implementation, so the two paths cannot disagree again.
  function bareForms(word) {
    var w = String(word || '');
    var alts = [];
    // The article with a preposition in front of it: باللبن, كالحليب.
    var prep = w.match(/^(وال|بال|كال|فال)/);
    if (prep && w.length > prep[0].length + 2) alts.push(w.slice(prep[0].length));
    // The article on its own: الحليب.
    if (/^ال/.test(w) && w.length > 3) alts.push(w.slice(2));
    // A preposition glued straight onto the word: وحليب. This is also how للبن is built -
    // ل + ال + لبن - so stripping the first letter is what reaches the milk.
    if (/^[وفبكل]/.test(w) && w.length > 3) alts.push(w.slice(1));
    // للبن also reads as بن, which is coffee: kept last, so it answers only when nothing
    // longer is a word.
    if (/^لل/.test(w) && w.length > 3) alts.push(w.slice(2));
    // A form that still starts with the article is not a word: باللبن gave اللبن as well
    // as لبن, and the longer of the two is not the answer.
    var out = [w];
    for (var i = 0; i < alts.length; i++) {
      var a = alts[i];
      if (!a || out.indexOf(a) >= 0) continue;
      if (/^ال/.test(a) && alts.some(function (b) { return b && b !== a && !/^ال/.test(b); })) continue;
      out.push(a);
    }
    return out;
  }

  // Which key a typed word should be looked up as: the word itself when the index knows
  // it, otherwise the longest form with the article stripped that the index does know.
  function resolveWord(word, has) {
    var forms = bareForms(word);
    for (var i = 0; i < forms.length; i++) if (has(forms[i])) return forms[i];
    return word;
  }

  function ids(rows) {
    var out = [];
    for (var i = 0; i < rows.length; i++) out.push(rows[i][0]);
    return out;
  }

  // The shard is the rest of a shelf, not the shelf. A word file carries the first
  // twelve rows and the build writes the remainder to more/<bucket>/<shard>.json, so the
  // whole shelf is the two files joined. Treating the shard as the whole shelf dropped
  // every row that lived in both: "süt" answered 148 of its 160 offers, and "süt
  // laktozsuz" answered 7 of the 12 offers that carry both words.
  function mergeShelf(top, shard) {
    var out = [], seen = {};
    var lists = [top || [], shard || []];
    for (var i = 0; i < lists.length; i++) {
      for (var k = 0; k < lists[i].length; k++) {
        var row = lists[i][k];
        if (!row || row[0] == null) continue;
        var id = String(row[0]);
        if (seen[id]) continue;
        seen[id] = 1;
        out.push(row);
      }
    }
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
  function decide(words, shelves, counts, names, lang) {
    var list = (words || []).filter(Boolean);
    if (!list.length) return { kind: 'none', rows: [], word: '', needsFull: false };

    var tops = [], fulls = [], anyFull = false, allFull = true;
    for (var i = 0; i < list.length; i++) {
      var s = shelves[list[i]] || {};
      tops.push(s.top || []);
      if (s.all) { fulls.push(s.all); anyFull = true; } else { fulls.push(null); allFull = false; }
    }

    if (list.length === 1) {
      // The first twelve of a word file are not the word. "süt" carries 136 offers and
      // the page answered with the twelve the file carries, with no control to reach the
      // rest and no hint that 124 were missing: the shard was read only for a two-word
      // query or when the twelve shared nothing. When the index says the word has more
      // rows than we hold, the answer asks for the shard through the same path the
      // two-word case already uses.
      var s0 = shelves[list[0]] || {};
      var have = (s0.all && s0.all.length) ? s0.all : (s0.top || []);
      var total = (counts && counts[list[0]] != null) ? Number(counts[list[0]]) : have.length;
      return { kind: have.length ? 'all' : 'none', rows: have, word: list[0], needsFull: have.length > 0 && total > have.length };
    }

    // How many offers the smallest word carries. When the intersection already holds
    // every one of them the answer is complete and no shelf has to be fetched. It is
    // not enough for the intersection to be non-empty: "dis macunu" shared one row in
    // the first twelve while the shelves held seventy-four, and the page answered with
    // the one.
    // A query where not one word is in the index is not a query that matched nothing:
    // "çikolata bitter" and "zzzz qqqq" used to read the same. If some word is known, the
    // rules below answer on it and the page says which word it answered on; if none is,
    // the answer names a word the catalogue does not carry.
    var known = 0;
    for (var u = 0; u < list.length; u++) {
      var su = shelves[list[u]];
      var cu = counts && counts[list[u]] != null ? Number(counts[list[u]]) : 0;
      if (cu || (su && ((su.top && su.top.length) || (su.all && su.all.length)))) known++;
    }
    if (!known) return { kind: 'unknown', rows: [], word: list[0], needsFull: false };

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

    // Two names in one phrase: one of them is what the shopper means.
    //   Different aisles ("milk coffee", "حليب شوكولاتة"): one word modifies the other,
    //     so the head wins, and the head is where the language puts it. Getting this
    //     wrong shows a coffee shopper the dairy aisle, or the other way round.
    //   Same aisle ("أرز بسمتي", "شاي ليبتون"): one word narrows the other, so the
    //     narrower shelf wins. This is the case head-order alone gets wrong in Arabic,
    //     because Arabic puts the narrowing word second.
    // The failure mode of the first branch is someone typing the two names in the wrong
    // order; of the second, a phrase where the shopper wanted the wider shelf.
    var named = [];
    for (var q2 = 0; q2 < list.length; q2++) {
      if (!names || !names[list[q2]]) continue;
      named.push({ word: list[q2], count: counts && counts[list[q2]] != null ? Number(counts[list[q2]]) : tops[q2].length });
    }
    if (named.length > 1) {
      var first = named[0], last = named[named.length - 1];
      var headLast = HEAD[lang] === 'last';
      var pickWord;
      if (names[first.word] !== names[last.word]) {
        pickWord = headLast ? last.word : first.word;
      } else {
        pickWord = first.count <= last.count ? first.word : last.word;
      }
      var pk = list.indexOf(pickWord);
      var pshelf = shelves[pickWord] || {};
      var prows = pshelf.all || pshelf.top || (pk >= 0 ? tops[pk] : []);
      var pcount = counts && counts[pickWord] != null ? Number(counts[pickWord]) : prows.length;
      return { kind: 'name', rows: prows, word: pickWord, needsFull: !pshelf.all && pcount > prows.length };
    }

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

  // What a search page prints for the question it was asked. The URL carries one page
  // per word in its folded form - ASCII, hyphens where the spaces were - so a visitor who
  // arrives from a link or from Google sees the path segment, and the heading used to
  // print it as it stood: "sut-laktozsuz-yagsiz", reading like a URL rather than a
  // question. The words go back for the copy; the fold that matches them is downstream
  // and treats a hyphen and a space the same, so nothing about the answer moves.
  function displayTerm(v) {
    return String(v == null ? '' : v).replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  return { decide: decide, intersect: intersect, mergeShelf: mergeShelf, ids: ids, bareForms: bareForms, resolveWord: resolveWord, displayTerm: displayTerm };
});
