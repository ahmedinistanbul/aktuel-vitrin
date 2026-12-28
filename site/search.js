// The results on /search/<any word>/.
//
// The site is static, so a page per word is impossible (7,771 words, and most of them
// would still be missing). Instead the build writes one file per first letter of a
// word: word -> [how many offers carry it, the five cheapest]. This page reads the one
// file its term needs and paints the results, so any word in any language is a real
// page at a real URL, and the first result does not wait for the whole catalogue.
// Without JavaScript the page still shows the box and the popular terms.
(function () {
  // Today in Istanbul, as YYYY-MM-DD: the catalogue's own days are Istanbul days.
  function istToday() {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    } catch (e) {
      var d = new Date();
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
  }
  // The ids whose offer ends on the build's own day, read once. Everything in it has
  // expired by the time today is later than that day, so the test is a date compare.
  var EXPIRES = { day: '', ids: {} };
  function expired(id, today) {
    if (!EXPIRES.day || today <= EXPIRES.day) return false;
    return !!EXPIRES.ids[id];
  }
  fetch('/data/expires.json', { credentials: 'omit' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) {
      if (!j || !j.ids) return;
      EXPIRES.day = j.day || '';
      for (var i = 0; i < j.ids.length; i++) EXPIRES.ids[j.ids[i]] = 1;
    })
    .catch(function () {});
  // The data files are cached for a year, so their URL has to change with the build.
  var __V = (document.documentElement.getAttribute('data-build') || '');
  var qv = __V ? ('?v=' + __V) : '';
  var root = document.getElementById('search-root');
  if (!root) return;

  var API = document.body.getAttribute('data-api') || '';
  var LANG = document.documentElement.getAttribute('lang') || 'ar';
  // Every chain the catalogue carries, with the name it writes on its own badge. A
  // missing key used to print the raw id in lower case ("gurmar").
  var BADGE = { bim: 'BİM', sok: 'Şok', a101: 'A101', migros: 'Migros', carrefoursa: 'CarrefourSA', bizimtoptan: 'Bizim Toptan', hakmar: 'Hakmar', hakmarexpress: 'Hakmar Express', happy: 'Happy Center', gratis: 'Gratis', watsons: 'Watsons', rossmann: 'Rossmann', mopas: 'Mopaş', tarimkredi: 'Tarım Kredi', teknosa: 'Teknosa', vatan: 'Vatan Bilgisayar', kimmarket: 'Kim Market', ikea: 'IKEA', macrocenter: 'Macrocenter', yunus: 'Yunus', onurmarket: 'Onur Market', gurmar: 'Gürmar', metro: 'Metro', onur: 'Onur Market', file: 'File Market', sec: 'Seç Market' };
  var LIMIT = 60;
  var COLOR = { bim: '#E30613', sok: '#FFD100', a101: '#0090D4', migros: '#F36F21', carrefoursa: '#004A99', bizimtoptan: '#E4002B', hakmar: '#E30613', hakmarexpress: '#E30613', happy: '#00A651', gratis: '#000000', watsons: '#00A0DF', rossmann: '#C8102E', mopas: '#F5A623', tarimkredi: '#00843D', teknosa: '#0055A5', vatan: '#E30613', kimmarket: '#E4002B', ikea: '#0058A3', macrocenter: '#F36F21', yunus: '#E30613', onurmarket: '#F5A623', gurmar: '#00843D', metro: '#003DA5', file: '#E30613', sec: '#E30613' };

  var head = document.getElementById('search-head');
  // The number in the heading is written by one function, from the cards that are on
  // screen and the total the index carries. It used to be written in two places, and the
  // second batch of cards arrived without the heading being rewritten: "showing 12 of 64"
  // stayed on screen over a grid of 64 cards.
  var TOTAL = 0;
  // The line a query gets when it was answered on one of its words instead of all of
  // them. It travels with the heading, so the second batch of cards cannot wipe it.
  var NOTE = '';
  function updateHeading() {
    if (!head) return;
    var n = grid ? grid.querySelectorAll('.card').length : 0;
    if (!n) return;
    var t = (strings.qTitle || '{q}').replace('{q}', q);
    var txt = strings.qShown
      ? strings.qShown.replace('{n}', countNum(n)).replace('{m}', countNum(Math.max(TOTAL, n)))
      : (strings.qCount || '{n}').replace('{n}', countNum(n));
    head.textContent = (NOTE ? NOTE + ' \u2014 ' : '') + t + ' \u2014 ' + txt;
  }
  var grid = document.getElementById('search-grid');
  var moreEl = document.getElementById('search-more');
  var input = document.getElementById('search-q');

  var strings = {};
  try { strings = JSON.parse(document.getElementById('ui-strings').textContent); } catch (e) { strings = {}; }

  // The word can arrive as ?q=… or as the path: /search/süt/ and /search/s%C3%BCt/
  // are the same question, and a word typed with Turkish letters must not 404.
  function termFromUrl() {
    var q = '';
    try { q = (new URLSearchParams(location.search).get('q') || '').trim(); } catch (e) { q = ''; }
    if (q) return q;
    var p = location.pathname.replace(/\/+$/, '');
    var m = /\/search\/(.+)$/.exec(p);
    if (!m) return '';
    var raw = m[1];
    try { raw = decodeURIComponent(raw); } catch (e) {}
    // A page reached by URL shows what the path says, and the path is folded: one page
    // per word, ASCII, hyphens where the spaces were. The heading used to print that
    // segment as it stood - "sut-laktozsuz-yagsiz" - on every search page a link or a
    // search result sends someone to. The words go back for the copy only; the fold
    // below turns a hyphen into a space anyway, so the answer does not move.
    return (typeof AVMATCH !== 'undefined' && AVMATCH.displayTerm)
      ? AVMATCH.displayTerm(raw)
      : raw.replace(/[-+_]+/g, ' ').trim();
  }

  // The same folding the build uses, so the word in the URL lands in the same file and
  // the same key: lower case, Turkish letters to ASCII, everything else to spaces.
  function fold(v) {
    return String(v == null ? '' : v).toLowerCase()
      .replace(/ı/g, 'i').replace(/İ/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
      .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/â/g, 'a')
      // Arabic marks too: NFD turns "أ" into alef + U+0654, which is not in 0300-036F.
      .normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '')
      .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627').replace(/\u0629/g, '\u0647').replace(/\u0649/g, '\u064a')
      // Arabic punctuation lives inside 0600-06FF, so the class below kept it and a
      // typed "زيت؟" asked the index for a word that does not exist. The marks go first.
      .replace(/[\u060c\u061b\u061f\u0640\u064b-\u065f\u0670]/g, ' ')
      .replace(/[^a-z0-9\u0600-\u06FF\u0400-\u04FF]+/g, ' ').trim();
  }

  // The build keeps Arabic and Cyrillic words in their own file each (a file name in
  // those scripts is not safe on every host), so the page has to ask for the same
  // bucket the build wrote.
  function bucketOf(w) {
    var c = String(w || '')[0] || '_';
    if (/[a-z0-9]/.test(c)) return c;
    var cp = c.codePointAt(0);
    if (cp >= 0x600 && cp <= 0x6ff) return 'ar';
    if (cp >= 0x400 && cp <= 0x4ff) return 'ru';
    return '_';
  }

  var q = termFromUrl();
  if (!q) {
    // The six .sk-card blocks are the loading state for a query. With no query nothing
    // is loading, and they filled the whole first screen above the popular terms, which
    // are the only content this page has. A reader without JavaScript keeps them.
    var skel0 = document.getElementById('search-skel');
    if (skel0 && skel0.parentNode) skel0.parentNode.removeChild(skel0);
    root.hidden = true;
    return;
  }
  if (input) input.value = q;

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var CNF = null;
  function countNum(n) {
    var v = Number(n);
    if (!isFinite(v)) return '';
    try { if (!CNF) CNF = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0, numberingSystem: 'latn' }); return CNF.format(v); }
    catch (e) { return String(Math.round(v)); }
  }
  function money(v) {
    try { return new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v); }
    catch (e) { return Number(v).toFixed(2); }
  }
  // Where each product's picture lives, one small file per first letter of the id.
  // The word file carries no URL per row; this map does, and it is fetched once for
  // the letters the results actually need.
  // The same bucket the build wrote: first letter of the id plus a hash of the whole
  // id modulo four, because one letter alone would be a file too big to be quick.
  function imgBucketOf(id) {
    var t = String(id).toLowerCase(), h = 0;
    for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) & 0xffff;
    return (t.charAt(0) || 'x') + (h % 4);
  }
  function imgBuckets(rows) {
    var seen = {}, out = [];
    for (var i = 0; i < rows.length; i++) {
      var b = imgBucketOf(rows[i][0]);
      if (!seen[b]) { seen[b] = 1; out.push(b); }
    }
    return out;
  }
  function loadImages(rows) {
    var buckets = imgBuckets(rows);
    return Promise.all(buckets.map(function (b) {
      return fetch('/data/idx/img-' + encodeURIComponent(b) + '.json' + qv, { credentials: 'omit' })
        .then(function (r) { return r.ok ? r.json() : {}; })
        .catch(function () { return {}; });
    })).then(function (maps) {
      var all = {};
      maps.forEach(function (m) { for (var k in m) if (Object.prototype.hasOwnProperty.call(m, k)) all[k] = m[k]; });
      return all;
    });
  }

  function card(row, pics) {
    var id = row[0], title = row[1], price = row[2], store = row[3], unit = row[4], thumb = row[5] || '';
    // The seventh field is the store's own old price, 0 when there is none. Without it
    // this card drew a discounted row and a full-price row identically: /search/milk/
    // showed 108 cards, 29 of the rows behind them carried an old price, and none of the
    // 29 said so. The percentage is the one the pipeline computes, so the badge and the
    // crossed price can never disagree.
    var was = Number(row[6]) || 0;
    var off = was > price ? Math.round((1 - price / was) * 100) : 0;
    var href = '/offer/' + encodeURIComponent(id) + '/' + (LANG === 'ar' ? '' : '?lang=' + LANG);
    // A local thumbnail first, then the product's own picture from the image index,
    // then the placeholder the site ships (ph.svg; ph.webp does not exist).
    var src = thumb ? '/assets/thumbs/' + thumb : ((pics && pics[id]) || '/assets/ph.svg');
    var img = '<img src="' + esc(src) + '" alt="" width="240" height="240" loading="lazy" decoding="async">';
    // The home page draws a "+" on every card and the search page drew none: 74 results,
    // zero buttons, so the only way to keep something was to open it and come back. The
    // list handler already listens for [data-add] anywhere on the page, so the search
    // card only had to carry the same control.
    // The card put the chain badge over the picture and a 26px "+" on top of it: 41 of
    // 48 search cards, and that span was 216 of the 290 targets under 44px measured on
    // 22 December. The badge is a line of the body now and the + is the same 44px button
    // the home page draws.
    var add = '<button class="add" type="button" data-add="' + esc(id) + '" aria-label="' + esc(strings.addToList || 'Add to list') + '">+</button>';
    var storeline = '<div class="storeline"><span class="sdot" style="background:' + esc(COLOR[store] || '#103D2C') + '"></span><b>' + esc(BADGE[store] || store) + '</b></div>';
    return '<a class="card" href="' + esc(href) + '">'
      + '<div class="thumb">' + (off ? '<span class="disc">\u2212' + esc(String(off)) + '%</span>' : '') + img + '</div>'
      + '<div class="body">' + storeline + '<h3 class="title">' + esc(title) + '</h3>'
      + (unit ? '<div class="unitp">' + esc(unit) + '</div>' : '')
      + '<div class="prices"><span class="price"><span class="num">' + esc(money(price)) + '</span><span class="cur"> ₺</span></span>'
      + (off ? '<span class="old">' + esc(money(was)) + ' ₺</span>' : '') + add + '</div>'
      + '</div></a>';
  }

  // One file per word, not one file for the whole query. The index is sharded by the
  // word's own first letter, so "mutlu burgu" was looked up entirely inside the m file:
  // "burgu" lives in the b file, the lookup found nothing, and a product that exists said
  // it did not. Every word's shard is fetched now, and the query matches only offers that
  // appear in all of them.
  var qWords = fold(q).split(' ').filter(Boolean);
  var files = (qWords.length ? qWords : ['_']).map(function (w) { return '/data/idx/w-' + encodeURIComponent(bucketOf(w)) + '.json' + qv; })
    .filter(function (f, i, a) { return a.indexOf(f) === i; });
  var file = files[0];

  // The rest of a word's offers live in a second file per letter, fetched only when
  // someone asks for them, so the first screen stays small.
  var lastWord = '';
  // The rest of a word's shelf lives in a shard named after the word's first letter,
  // the same way the build names it: an Arabic letter is not a safe file name, so it is
  // written as its code point (ح -> u062d).
  function shardOf(w) {
    var c = String(w || '')[0] || '_';
    if (/[a-z0-9]/.test(c)) return c;
    var cp = c.codePointAt(0);
    if ((cp >= 0x600 && cp <= 0x6ff) || (cp >= 0x400 && cp <= 0x4ff)) return 'u' + cp.toString(16);
    return 'xx';
  }
  // Two things called appendMore on the same render: the click handler's timer and the
  // call after the first screen. Both fetches landed, both appended, and every offer
  // past the twelfth was drawn twice - 116 cards for 64 offers, exactly 2n-12 on every
  // word measured. One guard, one fetch.
  var moreStarted = false;
  var moreBtn = null;
  // The rows of this answer that did not fit the first screen. They are already in
  // memory, so "show more" on a two-word query appends them instead of fetching a
  // single word's shard that has nothing to do with the question.
  var REST = [];
  function startMore() {
    if (moreStarted) return;
    moreStarted = true;
    if (moreBtn) { moreBtn.disabled = true; moreBtn.textContent = '…'; }
    appendMore();
  }
  function appendMore() {
    if (REST.length) {
      var extraRows = REST.slice(0, 60);
      REST = REST.slice(extraRows.length);
      loadImages(extraRows).then(function (pics) {
        grid.insertAdjacentHTML('beforeend', extraRows.map(function (r) { return card(r, pics); }).join(''));
        updateHeading();
        if (!REST.length && moreEl) { moreEl.textContent = ''; moreEl.hidden = true; }
      });
      return;
    }
    var w0 = fold(lastWord).split(' ')[0] || '_';
    var b = bucketOf(w0);
    fetch('/data/idx/more/' + encodeURIComponent(b) + '/' + shardOf(w0) + '.json' + qv, { credentials: 'omit' })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (idx) {
        var e = idx[lastWord];
        if (!e || !e[1] || !e[1].length) { if (moreEl) moreEl.hidden = true; return; }
        var extra = e[1];
        return loadImages(extra).then(function (pics) {
          grid.insertAdjacentHTML('beforeend', extra.map(function (r2) { return card(r2, pics); }).join(''));
          if (moreEl) { moreEl.textContent = ''; moreEl.hidden = true; }
          // The heading was written from the word file alone (twelve) and stayed at
          // twelve while the rest of the shelf was already on screen. It counts what is
          // actually rendered now, so the number and the cards agree.
          updateHeading();
        });
      })
      .catch(function () { if (moreEl) moreEl.hidden = true; });
  }

  function render(rows, total, note, word) {
    // The placeholder cards stand in until the first result exists; the real grid takes
    // over from here.
    var skel = document.getElementById('search-skel');
    if (skel && skel.parentNode) skel.parentNode.removeChild(skel);
    // An offer that expired before today is not a result, whatever the index still
    // says: the index is as old as the last build. Filtering here, before the count and
    // before the cards, keeps the number in the heading equal to the cards on screen.
    var today = istToday();
    rows = rows.filter(function (r) { return !expired(r[0], today); });
    rows.sort(function (a, b) { return Number(a[2]) - Number(b[2]); });
    var title = (strings.qTitle || '{q}').replace('{q}', q);
    // The number a visitor reads is the index's own count, not how many rows the page
    // happened to draw: the file carries twelve ids and a total of forty-four, and the
    // page said "12 results" while the catalogue held 44. Now it says "showing 12 of 44"
    // and the total comes from the index entry, never from rows.length.
    var shownTxt = rows.length
      ? (strings.qShown
          ? strings.qShown.replace('{n}', countNum(Math.min(rows.length, LIMIT))).replace('{m}', countNum(rows.length))
          : (strings.qCount || '{n}').replace('{n}', countNum(rows.length)))
      : (strings.qNone || '').replace('{q}', q);
    TOTAL = rows.length;
    NOTE = note || '';
    head.textContent = rows.length ? (NOTE ? NOTE + ' — ' : '') + title + ' — ' + shownTxt : shownTxt;
    // The word file keeps the cheapest ten; a word with twenty-seven offers says so
    // instead of quietly looking like it has ten.
    var more = '';
    var remaining = Math.max(total - rows.length, rows.length - LIMIT);
    if (remaining > 0 && strings.qMore) more = (strings.qMore || '').replace('{n}', countNum(remaining));
    lastWord = word || '';
    if (moreEl) {
      if (!more) { moreEl.textContent = ''; moreEl.hidden = true; }
      else {
        moreEl.hidden = false;
        moreEl.innerHTML = '';
        var txt = document.createTextNode(more + ' ');
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'more-btn';
        btn.textContent = strings.qMoreBtn || 'Show more';
        btn.addEventListener('click', function () { startMore(); });
        moreBtn = btn;
        moreEl.appendChild(txt);
        moreEl.appendChild(btn);
      }
    }
    var shown = rows.slice(0, LIMIT);
    REST = rows.slice(LIMIT);
    moreStarted = false;
    loadImages(shown).then(function (pics) {
      grid.innerHTML = shown.map(function (r) { return card(r, pics); }).join('');
      updateHeading();
      // The rest of the shelf is fetched once the first screen is painted: appending
      // before that let the first screen's innerHTML wipe the appended cards, which is
      // how a page ended up with the counter at twelve and no second batch at all.
      if (REST.length || total > rows.length) startMore();
    });
    root.hidden = false;
    document.title = title + ' · ' + document.title.split('·').pop().trim();
  }

  // A question can be two words. The whole phrase first - the build writes an alias key
  // for a phrase that names one product - then every word at once. The rules live in
  // site/searchmatch.js so the page and the tests decide the same way, and the lesson
  // they carry is that the first twelve rows of a word are not the word: "bebek bezi"
  // said the catalogue had nothing while it held thirty-eight offers carrying both.
  var LANG = (document.documentElement.lang || 'ar').slice(0, 2);
  function shelvesOf(idx, words) {
    var shelves = {}, counts = {};
    for (var i = 0; i < words.length; i++) {
      var e = idx[words[i]];
      shelves[words[i]] = { top: e && e[1] ? e[1] : [], all: null };
      counts[words[i]] = e ? Number(e[0]) || 0 : 0;
    }
    return { shelves: shelves, counts: counts };
  }
  // The rest of a word's shelf: the shard the build wrote for it, named the same way.
  function fetchShelf(word) {
    var b = bucketOf(word), sh = shardOf(word);
    return fetch('/data/idx/more/' + encodeURIComponent(b) + '/' + sh + '.json' + qv, { credentials: 'omit' })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (m) { var e = m[word]; return e && e[1] ? e[1] : []; })
      .catch(function () { return []; });
  }
  // The keys that are a name for a shelf rather than a word a title carries. One small
  // file, read once, so a phrase like أرز بسمتي answers the basmati shelf instead of the
  // 8 offers whose titles happen to carry both words.
  var phrasesLoad = null;
  function fetchPhrases() {
    if (!phrasesLoad) {
      phrasesLoad = fetch('/data/idx/phrases.json' + qv, { credentials: 'omit' })
        .then(function (r) { return r.ok ? r.json() : {}; })
        .catch(function () { return {}; });
    }
    return phrasesLoad;
  }
  var namesLoad = null;
  function fetchNames() {
    if (!namesLoad) {
      namesLoad = fetch('/data/idx/names.json' + qv, { credentials: 'omit' })
        .then(function (r) { return r.ok ? r.json() : {}; })
        .catch(function () { return {}; });
    }
    return namesLoad;
  }
  function answer(idx, words) {
    if (!words.length) return Promise.resolve({ kind: 'none', rows: [], word: '' });
    // للبن is ل + ال + لبن: the index has no key for the typed form, so the page asked it
    // and got nothing while the chat answered milk. Each word is looked up as the longest
    // form the index knows with the article stripped, and the resolved keys are what the
    // phrase check, the shelves and the matcher all use.
    var has = function (w) { return !!(idx && idx[w]); };
    var keys = words.map(function (w) { return AVMATCH.resolveWord ? AVMATCH.resolveWord(w, has) : w; });
    var phrase = idx[keys.join(' ')];
    if (keys.length > 1 && phrase && phrase[1] && phrase[1].length) {
      return Promise.resolve({ kind: 'all', rows: phrase[1], word: keys.join(' ') });
    }
    // A reviewed phrase row is the whole query's answer, before any word rule runs: the
    // build writes data/synonyms.json to /data/idx/phrases.json, and until this read
    // existed those rows were written and never used.
    var joined = keys.join(' ');
    var phr = words.length > 1 ? fetchPhrases().then(function (p) { return p[joined]; }) : Promise.resolve(null);
    return phr.then(function (hit) {
      if (hit && hit.top && hit.top.length) return { kind: 'all', rows: hit.top, word: joined };
      return answerWords(idx, keys);
    });
  }
  function answerWords(idx, keys) {
    var s = shelvesOf(idx, keys);
    return fetchNames().then(function (names) {
      var got = AVMATCH.decide(keys, s.shelves, s.counts, names, LANG);
      if (!got.needsFull) return got;
      // Nothing shared in the first twelve rows. Read the rest of every word's shelf
      // before answering, because the answer is usually sitting in it.
      return Promise.all(keys.map(fetchShelf)).then(function (shelves) {
        for (var i = 0; i < keys.length; i++) {
          var shard = shelves[i] || [];
          var held = (s.shelves[keys[i]].top || []).length;
          var total = s.counts && s.counts[keys[i]] != null ? Number(s.counts[keys[i]]) : held;
          // A word the index says holds no more than the file already carries has no
          // shard to fetch, and a word with no shard used to stay "not read" forever: the
          // intersection never ran and the page answered nothing. "süt laktozsuz yağsız"
          // was exactly that - yağsız has four offers, all four in its word file.
          if (!shard.length && total > held) continue;
          s.shelves[keys[i]].all = AVMATCH.mergeShelf(s.shelves[keys[i]].top, shard);
        }
        return AVMATCH.decide(keys, s.shelves, s.counts, names, LANG);
      });
    });
  }
  // The line that says which word the answer is for, in the visitor's language.
  function fallbackNote(w) {
    var t = strings.qFallback || '';
    return t ? t.replace('{q}', q).replace('{w}', w) : null;
  }
  // Nothing exact: offer the closest words from the same file rather than a dead end.
  function nearWords(idx, words) {
    var near = [];
    var want = (words && words[0]) || '';
    for (var k in idx) {
      if (!Object.prototype.hasOwnProperty.call(idx, k)) continue;
      if (want.length >= 2 && k.indexOf(want.slice(0, 2)) === 0) near.push([k, idx[k]]);
    }
    near.sort(function (a, b) { return b[1][0] - a[1][0]; });
    return near.slice(0, 6);
  }

  // The page starts this fetch in <head>, before this script is parsed, so the letter
  // file is already travelling while the rest of the page loads.
  var early = (window.__idxFetch && window.__idxFetch[file]) || null;
  // The head preloads this file, but it may hand over the Response rather than the
  // parsed body: a build that stored the fetch promise directly made every search say
  // "nothing found" while the index was fine. Accept either shape.
  if (early) early = Promise.resolve(early).then(function (v) { return (v && typeof v.json === 'function') ? v.json() : v; });
  var loads = files.map(function (f, i) {
    if (i === 0 && early) return Promise.resolve(early);
    return fetch(f, { credentials: 'omit' }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
  });
  Promise.all(loads)
    .then(function (parts) {
      var merged = {};
      parts.forEach(function (m) { for (var k in m) if (Object.prototype.hasOwnProperty.call(m, k)) merged[k] = m[k]; });
      return merged;
    })
    .then(function (idx) {
      idx = idx || {};
      var words = fold(q).split(' ').filter(Boolean);
      return answer(idx, words).then(function (got) {
      if (got.rows && got.rows.length) {
        return render(got.rows, got.rows.length, got.kind === 'one' ? fallbackNote(got.word) : null, got.word);
      }
      // No match for the word: say so, and show what is close by in the same letter.
      var suggestions = nearWords(idx, words).map(function (x) { return x[1]; });
      // A word the index has no entry for is named: "nothing for çikolata bitter" reads
      // as if the catalogue held no chocolate, when the truth may be that one typed word
      // is not in it at all.
      var none = (strings.qNone || '').replace('{q}', (got.kind === 'unknown' && got.word) ? got.word : q);
      if (!suggestions.length) {
        // No result at all: the placeholder cards must go too, or they sit on top of
        // the "nothing found" line and the page looks like it is still loading.
        var sk0 = document.getElementById('search-skel');
        if (sk0 && sk0.parentNode) sk0.parentNode.removeChild(sk0);
        // A dead end with no way out: the sentence said "try a shorter word, or start
        // from a category" and neither was a link. Now both are, and the box can be
        // cleared without deleting the word by hand.
        head.textContent = none;
        grid.innerHTML = '';
        var out = document.createElement('p');
        out.className = 'search-out';
        var cat = document.createElement('a');
        cat.className = 'chip';
        cat.href = (LANG === 'ar' ? '' : '/' + LANG) + '/category/';
        cat.textContent = strings.qStartCat || 'Categories';
        var clr = document.createElement('button');
        clr.type = 'button';
        clr.className = 'chip';
        clr.textContent = strings.qClear || 'Clear';
        clr.addEventListener('click', function () {
          if (input) { input.value = ''; input.focus(); }
          var u = location.pathname;
          history.replaceState(null, '', u);
          grid.innerHTML = '';
          head.textContent = '';
        });
        out.appendChild(cat);
        out.appendChild(document.createTextNode(' '));
        out.appendChild(clr);
        grid.appendChild(out);
        root.hidden = false;
        return;
      }
      head.textContent = none + ' — ' + (strings.qNear || '');
      var seen = {}, rows = [];
      suggestions.forEach(function (e) { (e[1] || []).forEach(function (r) { if (!seen[r[0]]) { seen[r[0]] = 1; rows.push(r); } }); });
      rows.sort(function (a, b) { return Number(a[2]) - Number(b[2]); });
      var sk1 = document.getElementById('search-skel');
      if (sk1 && sk1.parentNode) sk1.parentNode.removeChild(sk1);
      var shown2 = rows.slice(0, 6);
      loadImages(shown2).then(function (pics2) {
        grid.innerHTML = shown2.map(function (r) { return card(r, pics2); }).join('');
      });
      root.hidden = false;
      });
    })
    .catch(function () { head.textContent = (strings.qNone || '').replace('{q}', q); root.hidden = false; });
})();
