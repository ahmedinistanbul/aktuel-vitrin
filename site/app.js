/* Oferta — filters, sort, load-more over the page's own offers.
   Filter state lives in the URL (?store=&cat=&disc=&price=&sort=&q=) so it
   survives a language switch, and is mirrored in localStorage. */
(function () {
  // A role="checkbox" element says whether it is checked with aria-checked; aria-pressed
  // is the button state and on a checkbox it is a second, conflicting answer.
  function setSel(x, on) {
    if (x.getAttribute('role') === 'checkbox') x.setAttribute('aria-checked', String(on));
    else x.setAttribute('aria-pressed', String(on));
  }

  var grid = document.getElementById('grid');
  if (!grid) return;
  // The offers arrive as a separate cacheable file rather than inline in every page.
  // The cards on the first screen are already in the HTML, so nothing waits on this
  // fetch to paint; it is pulled at idle, and any search, filter or sort that lands
  // first simply waits for the same request.
  var dataEl = document.getElementById('page-data');
  var ALL = [];
  var loaded = false;
  var loading = null;
  // The service worker keeps the shell and the last offers payload for a weak
  // connection. It never caches /api: a stale price is worse than no price.
  try {
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      var hadWorker = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('/sw.js').catch(function () {});
      // Chrome checks for a new worker at most about once a day on its own, so a
      // fixed worker could sit unused for a day while the old one kept serving the
      // home page at a store URL whenever a navigation failed. Ask on every load.
      navigator.serviceWorker.getRegistration().then(function (r) { if (r) r.update().catch(function () {}); }).catch(function () {});
      // A visitor who already had a worker keeps the old one's pages until it is
      // replaced. Once the new worker takes over, reload once so the deploy is what
      // they see - guarded so a worker that keeps changing cannot loop the page.
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!hadWorker) return;
        try { if (sessionStorage.getItem('av:sw-reloaded') === '1') return; sessionStorage.setItem('av:sw-reloaded', '1'); } catch (e) {}
        location.reload();
      });
    }
  } catch (e) {}

  var SRC = document.documentElement.getAttribute('data-offers-src') || '/data/page.json';
  function loadAll() {
    if (loaded) return Promise.resolve(ALL);
    if (loading) return loading;
    loading = fetch(SRC, { credentials: 'omit' })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (j) { ALL = Array.isArray(j) ? j : (j && j.offers) || []; loaded = ALL.length > 0; return ALL; })
      .catch(function () { return ALL; });
    return loading;
  }
  if (dataEl) {
    try { var inline = JSON.parse(dataEl.textContent); if (Array.isArray(inline) && inline.length) { ALL = inline; loaded = true; } } catch (e) {}
  }
  var LANG = document.documentElement.getAttribute('data-lang') || 'tr';
  var T = JSON.parse(document.getElementById('ui-strings').textContent);
  var PAGE = 40;
  var BADGE = { bim: 'B\u0130M', sok: '\u015eok', bizimtoptan: 'Bizim Toptan', migros: 'Migros', gratis: 'Gratis' };
  var OFFER_BASE = document.documentElement.getAttribute('data-offer-base') || '/offer/';
  var API = 'https://aktuel-vitrin-api.ahmedinistanbul.workers.dev';
  var GEN = document.documentElement.getAttribute('data-generated') || '';
  var scopeStore = grid.getAttribute('data-scope-store') || '';
  var scopeCat = grid.getAttribute('data-scope-cat') || '';

  var PRICE_BANDS = {
    'u50': function (p) { return p < 50; },
    '50-100': function (p) { return p >= 50 && p < 100; },
    '100-200': function (p) { return p >= 100 && p < 200; },
    '200p': function (p) { return p >= 200; },
  };

  // The first screen decides whether a visitor stays: staples first, ending soonest
  // inside that, and at most two of the same product side by side. Discount stays
  // an option in the sort menu, not the default.
  var STAPLE = { pantry: 1, 'dairy-breakfast': 1, 'meat-deli': 1, 'fruits-vegetables': 1, bakery: 1, frozen: 1, drinks: 1 };
  function smartOrder(list) {
    var endKey = function (o) { return (o.valid && o.valid.end) ? o.valid.end : '9999-12-31'; };
    var ordered = list.slice().sort(function (a, b) {
      var d = (STAPLE[b.category] ? 1 : 0) - (STAPLE[a.category] ? 1 : 0);
      if (d) return d;
      var ea = endKey(a), eb = endKey(b);
      if (ea < eb) return -1; if (ea > eb) return 1;
      return a.price - b.price;
    });
    var seen = {}, kept = [];
    for (var i = 0; i < ordered.length; i++) {
      var o = ordered[i];
      var k = (o.brand || '') + '|' + String(o.title || '').slice(0, 18).toLowerCase();
      var n = seen[k] || 0;
      if (n >= 2 && kept.length < 40) continue;
      seen[k] = n + 1; kept.push(o);
    }
    // Dealt out chain by chain, the same order the server renders, so the first
    // screen shows more than one shop and the page does not reshuffle on load.
    var q = {}, order2 = [];
    for (var j = 0; j < kept.length; j++) {
      var st = kept[j].store;
      if (!q[st]) { q[st] = []; order2.push(st); }
      q[st].push(kept[j]);
    }
    var out = [], more = true;
    while (more) {
      more = false;
      for (var m = 0; m < order2.length; m++) {
        var next = q[order2[m]].shift();
        if (next) { out.push(next); more = true; }
      }
    }
    return out;
  }
  var state = { store: scopeStore || '', cat: scopeCat || '', disc: '', price: '', q: '', sort: 'smart', shown: PAGE };

  function readUrl() {
    var u = new URLSearchParams(location.search);
    if (!scopeStore && u.get('store')) state.store = u.get('store');
    if (!scopeCat && u.get('cat')) state.cat = u.get('cat');
    if (u.get('disc')) state.disc = u.get('disc');
    if (u.get('price')) state.price = u.get('price');
    if (u.get('sort')) state.sort = u.get('sort');
    if (u.get('q')) state.q = u.get('q');
  }
  function writeUrl() {
    var u = new URLSearchParams();
    if (state.store && !scopeStore) u.set('store', state.store);
    if (state.cat && !scopeCat) u.set('cat', state.cat);
    if (state.disc) u.set('disc', state.disc);
    if (state.price) u.set('price', state.price);
    if (state.sort && state.sort !== 'disc') u.set('sort', state.sort);
    if (state.q) u.set('q', state.q);
    var qs = u.toString();
    try { history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '')); } catch (e) {}
    try { localStorage.setItem('av:filters', qs); } catch (e) {}
    document.querySelectorAll('[data-lang-link]').forEach(function (a) {
      var base = a.getAttribute('data-href') || a.getAttribute('href');
      if (!a.getAttribute('data-href')) a.setAttribute('data-href', base);
      a.setAttribute('href', base + (qs ? '?' + qs : ''));
    });
  }

  // Counts read like the prices: "9.466", not "9466". One formatter, used by every
  // counter on the page.
  var CNF = null;
  function countNum(n) {
    var v = Number(n);
    if (!isFinite(v)) return '';
    try { if (!CNF) CNF = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0, numberingSystem: 'latn' }); return CNF.format(v); }
    catch (e) { return String(Math.round(v)); }
  }
  function money(v) {
    var loc = 'tr-TR';
    try {
      return new Intl.NumberFormat(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2, numberingSystem: 'latn' }).format(v) + ' \u20BA';
    } catch (e) { return v.toFixed(2) + ' \u20BA'; }
  }
  function catName(slug) { return T.cats[slug] || ''; }
  function catLabel(o) {
    if (o.store === 'bim') {
      var v = o.valid;
      if (!v) return T.catalogue;
      var d = new Date(v.start + 'T12:00:00Z'), d2 = new Date(v.end + 'T12:00:00Z');
      var f = function (x) { return x.getUTCDate() + ' ' + T.months[x.getUTCMonth()]; };
      var s = v.start === v.end ? f(d) : (d.getUTCMonth() === d2.getUTCMonth() ? d.getUTCDate() + '\u2013' + f(d2) : f(d) + ' \u2013 ' + f(d2));
      return T.catalogue + ' ' + s;
    }
    return T.weekDeals;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function img(o) { return o.store === 'sok' ? o.image.replace('width=216,height=216', 'width=400,height=400') : o.image; }
  function moneyNum(v) {
    var loc = 'tr-TR';
    try {
      return new Intl.NumberFormat(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2, numberingSystem: 'latn' }).format(v);
    } catch (e) { return v.toFixed(2); }
  }
  function stampIso(s) {
    var m = String(s || '').match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
    return m ? m[3] + '-' + m[2] + '-' + m[1] : '';
  }
  function endLabel(o) {
    // A live shelf price carries the date we read it, not a catalogue end date.
    if (o.source === 'marketfiyati') {
      var stamp = stampIso(o.price_stamped);
      if (!stamp) return '';
      var sd = new Date(stamp + 'T12:00:00Z');
      return (T.priceReadOn || T.endsOn).replace('{d}', sd.getUTCDate() + ' ' + T.months[sd.getUTCMonth()]);
    }
    var iso = (o.valid && o.valid.end) || '';
    if (!iso) return '';
    var d = new Date(iso + 'T12:00:00Z');
    var label = d.getUTCDate() + ' ' + T.months[d.getUTCMonth()];
    return T.endsOn.replace('{d}', label);
  }
  // The card from the design system, built here exactly as build.mjs builds it in
  // the HTML: filtering and sorting replace the grid, and a filter that turned the
  // new cards back into the old ones would be a visible regression. Same fields,
  // same link, same data-add hook for the list.
  var V2 = (document.body.getAttribute('data-design') === 'v2');
  var SAVE_L = { ar: '\u062a\u0648\u0641\u064a\u0631', tr: 'Tasarruf', en: 'Save', ru: '\u042d\u043a\u043e\u043d\u043e\u043c\u0438\u044f' };
  var DOT = { bim: '#E4002B', sok: '#F5A623', a101: '#0E7BC4', migros: '#EE4023', carrefoursa: '#004E9F',
    hakmar: '#E30613', hakmarexpress: '#E30613', bizimtoptan: '#E4002B', tarimkredi: '#00843D',
    happy: '#D6001C', gratis: '#B01C7A', watsons: '#00A3A1', teknosa: '#0057A0', vatan: '#E30613',
    rossmann: '#0B5EA8', kimmarket: '#E30613', yunus: '#E30613', mopas: '#E4002B',
    macrocenter: '#00539B', ikea: '#0058A3', gurmar: '#00843D' };
  function cardV2(o) {
    var lang = document.documentElement.lang || 'ar';
    var save = (o.old_price && Number(o.old_price) > Number(o.price)) ? Number(o.old_price) - Number(o.price) : 0;
    // The card price comes from the one renderer in site/cardprice.js, which owns the
    // labels and the rule that it is shown only below the shelf price. Nothing here
    // builds that markup, so the label cannot drift into a second copy.
    var cardLine = (window.AVCARD && window.AVCARD.cardLine) ? window.AVCARD.cardLine(o, lang, moneyNum) : '';
    var href = OFFER_BASE + o.id + '/';
    var src = img(o);
    var up = o.unit_price ? '\u2066' + esc(moneyNum(o.unit_price.value)) + ' \u20BA/' + esc(o.unit_price.unit) + '\u2069' : '';
    return '<article class="card">' +
      '<a class="card__plate" href="' + esc(href) + '" tabindex="-1">' +
      (o.discount_pct ? '<span class="badge-off num">\u2212' + esc(String(o.discount_pct)) + '%</span>' : '') +
      (src ? '<img src="' + esc(src) + '" alt="' + esc((o.brand ? o.brand + ' ' : '') + o.title) + '" width="400" height="300" loading="lazy" decoding="async" onerror="this.onerror=null;this.classList.add(&quot;broken&quot;)">' : '') +
      // The tile the server-rendered cards draw. Without it a chain CDN that answers 4xx
      // left an empty plate on every card this script renders - the whole filtered grid.
      '<span class="thumb-ph"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M3 7.5 12 3l9 4.5v9L12 21 3 16.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/></svg><b>' + esc(o.title) + '</b></span>' +
      '</a>' +
      '<div class="card__body">' +
      '<div class="store"><span class="store__dot" style="background:' + (DOT[o.store] || '#103D2C') + '"></span><b>' + esc(BADGE[o.store] || o.store) + '</b></div>' +
      (o.brand ? '<div class="brandline">' + esc(o.brand) + '</div>' : '<div class="brandline"></div>') +
      '<h3 class="card__title"><a href="' + esc(href) + '">' + esc(o.title) + '</a></h3>' +
      // The size the pipeline parsed from the title wins over the store's unit field:
      // "1 Adet" under a 300 g sausage is a wrong line, and the server-rendered cards
      // already draw the parsed size. A card without one falls back to the unit.
      '<div class="card__sub num">' + ((o.size_text || o.unit) ? '\u2066' + esc(o.size_text || o.unit) + '\u2069' : '') + '</div>' +
      '<div class="price"><div class="price__l">' +
      (save > 0 ? '<div class="saving num">' + esc((SAVE_L[lang] || SAVE_L.en) + ' ' + money(save)) + '</div>' : '') +
      '<div class="price__row"><span class="price__now num">' + esc(moneyNum(o.price)) + '</span><span class="price__cur">\u20BA</span>' +
      (o.old_price ? '<span class="price__was num">' + esc(moneyNum(o.old_price)) + ' \u20BA</span>' : '') + '</div>' +
      cardLine +
      (up ? '<div class="price__unit num">' + up + '</div>' : '') +
      '</div><button class="add" type="button" data-add="' + esc(o.id) + '" aria-label="' + esc(T.addToList || '') + '">+</button></div>' +
      '</div></article>';
  }
  function card(o) {
    if (V2) return cardV2(o);
    var end = endLabel(o);
    return '<a class="card" href="' + esc(OFFER_BASE + o.id + '/') + '">' +
      '<div class="thumb">' + (o.discount_pct ? '<span class="disc">\u2212' + o.discount_pct + '%</span>' : '') + '<button class="addbtn" type="button" data-add="' + esc(o.id) + '" aria-label="' + esc(T.addToList || '') + '">+</button>' +
      '<span class="store ' + o.store + '">' + (BADGE[o.store] || o.store) + '</span>' +
      '<img src="' + esc(img(o)) + '" alt="' + esc((o.brand ? o.brand + ' ' : '') + o.title) + '" width="400" height="320" loading="lazy" decoding="async" onerror="this.style.visibility=\'hidden\'"></div>' +
      '<div class="body"><h3 class="title">' + esc(o.title) + '</h3>' +
      (o.unit ? '<div class="unit">' + '\u2066' + esc(o.unit) + '\u2069' + '</div>' : '') +
      '<div class="prices"><span class="price"><span class="num">' + esc(moneyNum(o.price)) + '</span><span class="cur">\u20BA</span></span>' +
      (o.old_price ? '<span class="old">' + money(o.old_price) + '</span>' : '') + '</div>' +
      ((window.AVCARD && window.AVCARD.cardLine) ? window.AVCARD.cardLine(o, document.documentElement.lang || 'ar', moneyNum) : '') +
      (o.unit_price ? '<div class="unitp">' + '\u2066' + esc(moneyNum(o.unit_price.value)) + ' \u20BA/' + esc(o.unit_price.unit) + '\u2069' + '</div>'
        : (o.unit ? '' : '<div class="unitp muted">' + esc(T.noSize || '') + '</div>')) +
      (end ? '<div class="meta endline"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 11h18"/></svg>' + esc(end) + '</div>' : '') +
      '</div></a>';
  }

  function isCardOnly(o) { return !!o.card_price; }
  // "Reduced" is the chain printing an old price above the price: old_price > price.
  // A card-only price used to count as a saving too, which made the chip that says
  // "with a discount" show rows whose only claim is a card price - and made its own
  // count impossible to state honestly. The card price keeps its own chip.
  function isReduced(o) { return Number(o.old_price) > Number(o.price); }
  function hasSaving(o) { return isReduced(o); }

  function discLabel(v) {
    if (v === 'any') return T.discAny || 'With a discount';
    if (v === 'card') return T.discCard || 'Card-only price';
    return T.disc + ' ' + v + '%+';
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var band = PRICE_BANDS[state.price];
    var out = ALL.filter(function (o) {
      if (state.store && o.store !== state.store) return false;
      if (state.cat && o.category !== state.cat) return false;
      // Three states, then the percentage steps. "any" is a row that carries a saving at
      // all, because a chain can print a card price with no printed percentage and those
      // rows were disappearing from every discount view. This is a yes/no question, never
      // a comparison: cardprice.js keeps the card price out of every ranking, and a card
      // price that wins a sort is a price a shopper cannot pay.
      if (state.disc === 'card') { if (!isCardOnly(o)) return false; }
      else if (state.disc === 'any') { if (!isReduced(o)) return false; }
      else if (state.disc && !((o.discount_pct || 0) >= Number(state.disc))) return false;
      if (band && !band(o.price)) return false;
      if (q) {
        var L = window.AVLEX;
        var hay = (o.title + ' ' + (o.brand || '') + ' ' + catName(o.category)).toLowerCase();
        var score = 0;
        if (L) {
          score = L.scoreOffer(state.q, o, catName(o.category));
          if (!score) return false;
        } else if (hay.indexOf(q) === -1) return false;
        o._rank = score;
      }
      return true;
    });
    // A search ranks by relevance first; the chosen sort only breaks ties. Otherwise
    // a 50%-off bra beats a litre of milk for the query "süt".
    // An offer with no picture still answers the query; it just never outranks one
    // with a picture at the same relevance. One chain's whole bulletin is page scans,
    // so its 109 offers would otherwise take the top of every search they match.
    var pic = function (o) { return o && o.image && String(o.image).trim() ? 1 : 0; };
    if (q) out.sort(function (a, b) { return pic(b) - pic(a) || (b._rank || 0) - (a._rank || 0); });
    else if (state.sort === 'smart') out = smartOrder(out);
    else if (state.sort === 'disc') out.sort(function (a, b) { return (b.discount_pct || 0) - (a.discount_pct || 0) || a.price - b.price; });
    else if (state.sort === 'asc') out.sort(function (a, b) { return a.price - b.price; });
    else if (state.sort === 'desc') out.sort(function (a, b) { return b.price - a.price; });
    return out;
  }

  function renderActive() {
    var box = document.getElementById('active-filters');
    if (!box) return;
    var pills = [];
    function pill(kind, value, label) {
      pills.push('<button class="pill" data-clear="' + kind + '" data-value="' + esc(value) + '">' + esc(label) + ' <span aria-hidden="true">\u00d7</span></button>');
    }
    if (state.store) pill('store', state.store, (BADGE[state.store] || state.store));
    if (state.cat) pill('cat', state.cat, catName(state.cat));
    if (state.disc) pill('disc', state.disc, discLabel(state.disc));
    if (state.price) pill('price', state.price, T.price + ' ' + T.priceBands[state.price]);
    if (state.q) pill('q', state.q, '\u201c' + state.q + '\u201d');
    box.innerHTML = pills.length
      ? '<span class="active-label">' + esc(T.activeFilters) + '</span>' + pills.join('') + '<button class="pill clear" data-clear="all">' + esc(T.clearAll) + '</button>'
      : '';
    document.querySelectorAll('[data-clear]').forEach(function (b) {
      if (b._bound) return;
      b._bound = true;
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-clear');
        if (k === 'all') { state.store = scopeStore || ''; state.cat = scopeCat || ''; state.disc = ''; state.price = ''; state.q = ''; if (q) q.value = ''; syncChips(); }
        else { state[k] = (k === 'store' ? (scopeStore || '') : k === 'cat' ? (scopeCat || '') : ''); if (k === 'q' && q) q.value = ''; syncChips(); }
        render(true);
      });
    });
  }

  function syncChips() {
    document.querySelectorAll('[data-f-store]').forEach(function (x) { setSel(x, x.getAttribute('data-f-store') === state.store); });
    document.querySelectorAll('[data-f-cat]').forEach(function (x) { setSel(x, x.getAttribute('data-f-cat') === state.cat); });
    document.querySelectorAll('[data-f-disc]').forEach(function (x) { setSel(x, x.getAttribute('data-f-disc') === state.disc); });
    document.querySelectorAll('[data-f-price]').forEach(function (x) { setSel(x, x.getAttribute('data-f-price') === state.price); });
    var sel = document.getElementById('sort');
    if (sel) sel.value = state.sort;
    document.querySelectorAll('.sorts [data-sort]').forEach(function (b) {
      if (b.getAttribute('data-sort') === state.sort) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
  }

  // The number beside each discount option is the number of offers it would show with
  // the rest of the filters as they stand. Build time writes the same numbers for a
  // visitor without JavaScript; from the moment the list is loaded, these are the
  // numbers that are true, and they move when the store, category, price or search does.
  function refreshDiscCounts() {
    var chips = document.querySelectorAll('[data-f-disc]');
    if (!chips.length || !ALL.length) return;
    var band = PRICE_BANDS[state.price];
    var q = state.q.trim();
    var ql = q.toLowerCase();
    var base = ALL.filter(function (o) {
      if (state.store && o.store !== state.store) return false;
      if (state.cat && o.category !== state.cat) return false;
      if (band && !band(o.price)) return false;
      if (q) {
        var L = window.AVLEX;
        if (L) { if (!L.scoreOffer(state.q, o, catName(o.category))) return false; }
        else if ((o.title + ' ' + (o.brand || '') + ' ' + catName(o.category)).toLowerCase().indexOf(ql) === -1) return false;
      }
      return true;
    });
    var nOf = function (v) {
      if (v === '') return base.length;
      if (v === 'card') return base.filter(isCardOnly).length;
      if (v === 'any') return base.filter(isReduced).length;
      return base.filter(function (o) { return (o.discount_pct || 0) >= Number(v); }).length;
    };
    chips.forEach(function (b) {
      var v = b.getAttribute('data-f-disc');
      var n = nOf(v);
      var span = b.querySelector('.n');
      if (span) span.textContent = countNum(n);
      // A chip that would show nothing says so instead of opening an empty grid; the
      // one that is already selected stays clickable so the reader can leave it.
      if (!n && v !== state.disc) b.setAttribute('aria-disabled', 'true');
      else b.removeAttribute('aria-disabled');
    });
  }

  function render(reset) {
    if (!loaded) {
      // Nothing to filter yet: keep the server-rendered cards on screen and render
      // once the file arrives, so a fast tap never blanks the grid.
      loadAll().then(function () { if (loaded) render(reset); });
      return;
    }
    var list = filtered();
    // The apply button says how many offers it will show, not how many the page
    // holds: "show 12 offers" while twelve are on screen, never 869.
    var apply = document.getElementById('sheet-apply');
    if (apply && T.showAll) apply.textContent = T.showAll.replace('{n}', countNum(list.length));
    if (reset) state.shown = PAGE;
    grid.innerHTML = list.slice(0, state.shown).map(card).join('');
    var cnt = document.getElementById('count');
    if (cnt) cnt.textContent = T.shown.replace('{n}', countNum(Math.min(state.shown, list.length))).replace('{m}', countNum(list.length));
    // The header says how many offers the reader is looking at, not how many the
    // page was built with: filtered to BİM it used to keep saying 869.
    var top = document.getElementById('topcount');
    if (top) top.textContent = countNum(list.length);
    var more = document.getElementById('more-btn');
    if (more) more.style.display = list.length > state.shown ? '' : 'none';
    var empty = document.getElementById('empty');
    if (empty) {
      empty.style.display = list.length ? 'none' : '';
      var msg = document.getElementById('empty-msg');
      if (msg) {
        var bits = [];
        if (state.store) bits.push(BADGE[state.store] || state.store);
        if (state.cat) bits.push(catName(state.cat));
        if (state.disc) bits.push(discLabel(state.disc));
        if (state.price) bits.push(T.price + ' ' + T.priceBands[state.price]);
        if (state.q) bits.push('\u201c' + state.q + '\u201d');
        msg.textContent = bits.length ? T.emptyWhy.replace('{f}', bits.join(' + ')) : T.noResults;
      }
    }
    refreshDiscCounts();
    renderActive();
    writeUrl();
  }

  var q = document.getElementById('q');
  document.querySelectorAll('[data-f-store]').forEach(function (b) {
    b.addEventListener('click', function () { state.store = b.getAttribute('data-f-store'); syncChips(); render(true); });
  });
  document.querySelectorAll('[data-f-cat]').forEach(function (b) {
    // The category name is a real link to that category's page, so a visitor without
    // JavaScript still has a route to it. The checkbox still filters in place, so a
    // click on the link must not also flip the filter under the reader.
    b.addEventListener('click', function (e) {
      if (e.target && e.target.closest && e.target.closest('a')) return;
      state.cat = b.getAttribute('data-f-cat'); syncChips(); render(true);
    });
  });
  // One event per chip press, counted on our own server: no cookie, no third party, and
  // nothing that names a person (see /privacy/). sendBeacon so a tap never waits on the
  // network; fetch keepalive where it is missing. A counter that can break a filter is
  // worse than no counter, so nothing here is allowed to throw.
  function countFilter(v) {
    try {
      // The counter is the Worker, not this origin: /api/* on the site answers 405 to a
      // POST (measured 26 Dec), and the Worker allows this origin with a preflight it
      // answers itself. keepalive so a tap that navigates away still lands.
      fetch(API + '/api/event', {
        method: 'POST',
        mode: 'cors',
        keepalive: true,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ e: 'filter', v: v == null ? '' : v, l: LANG })
      }).catch(function () {});
    } catch (e) { /* a counter never breaks a filter */ }
  }
  // The three other things worth counting, on the same endpoint and the same rules: 204
  // first, nothing that names a person, and a counter that can never break the page.
  // Basket add, chat opened, product page opened.
  function countEvent(name) {
    try {
      fetch(API + '/api/event', {
        method: 'POST',
        mode: 'cors',
        keepalive: true,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ e: name, l: LANG })
      }).catch(function () {});
    } catch (e) { /* a counter never breaks anything */ }
  }
  // One delegation, so a list re-rendered after a filter still counts: the handler is on
  // the document, not on the button that was there when the page loaded.
  document.addEventListener('click', function (e) {
    var t = e.target;
    var add = t && t.closest ? t.closest('[data-add]') : null;
    if (add) countEvent('basket');
    var fab = t && t.closest ? t.closest('.rubi-fab, .rubi-ask') : null;
    if (fab) countEvent('chat');
  }, true);
  // An offer page is a product opened. Once per page view, not once per interaction.
  try { if (/\/offer\//.test(location.pathname)) countEvent('product'); } catch (e) { /* nothing */ }

  document.querySelectorAll('[data-f-disc]').forEach(function (b) {
    b.addEventListener('click', function () {
      // A chip whose count is zero opens an empty grid; it says so instead of doing it.
      if (b.getAttribute('aria-disabled') === 'true') return;
      state.disc = b.getAttribute('data-f-disc');
      countFilter(state.disc);
      syncChips(); render(true);
    });
  });
  document.querySelectorAll('[data-f-price]').forEach(function (b) {
    b.addEventListener('click', function () { state.price = b.getAttribute('data-f-price'); syncChips(); render(true); });
  });
  if (q) {
    var t;
    q.addEventListener('input', function () {
      clearTimeout(t);
      t = setTimeout(function () { state.q = q.value; render(true); }, 140);
    });
  }
  var sort = document.getElementById('sort');
  if (sort) sort.addEventListener('change', function () { state.sort = sort.value; render(true); });
  // The design's sort control is a row of buttons, not a select. Same state, same
  // render: the select stays for the phone filter sheet and the two stay in step.
  var sortRow = document.querySelector('.sorts');
  if (sortRow) sortRow.addEventListener('click', function (e) {
    var b = e.target.closest('[data-sort]');
    if (!b) return;
    state.sort = b.getAttribute('data-sort');
    render(true);
  });
  var more = document.getElementById('more-btn');
  if (more) more.addEventListener('click', function () { state.shown += PAGE; render(false); });

  readUrl();
  if (q && state.q) q.value = state.q;
  syncChips();
  var wantsView = !!(state.q || state.store !== (scopeStore || '') || state.cat !== (scopeCat || '') || state.disc || state.price || state.sort !== 'smart');
  if (loaded) render(true);
  else if (wantsView) render(true);          // a filtered URL renders once the file lands
  // The offers file is the whole catalogue: 6.4 MB of JSON, 1.14 MB over the wire in
  // brotli (measured 26 Dec - the 527 KB in this comment was from a smaller catalogue),
  // and about a second of parsing on a phone. Pulling it while the first screen was
  // still painting took bandwidth from the product image that is the LCP and showed up
  // in TBT (measured 1,020 ms on a throttled phone). Nothing above the fold needs it:
  // the first cards are already in the HTML. So the first real interaction starts it -
  // a pointer down or a key press, which is what a tap on the filter button is.
  function warm() {
    if (loaded || loading) return;
    // A product page carries its own offer in the HTML and shows nothing that comes
    // from the catalogue file: 527 KB of other offers would be downloaded for a page
    // that cannot use it, and it competes with that page's picture for the connection.
    if (document.body && document.body.hasAttribute('data-offer')) return;
    loadAll();
  }
  document.addEventListener('pointerdown', warm, { once: true, passive: true });
  document.addEventListener('keydown', warm, { once: true });
  // There used to be a fourth trigger: four seconds after load, warm() regardless. That
  // gave the whole catalogue to every visitor, including the ones who read one page and
  // left - the exact cost this was meant to avoid. Every way of reaching the filter goes
  // through a pointer or a key press first, so the timer bought nothing.

  function refreshFromApi() {
    if (!API || !window.fetch) return;
    fetch(API + '/api/meta.json', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (m) {
        if (!m || !m.generated_at) return null;
        if (GEN && new Date(m.generated_at) <= new Date(GEN)) return null;
        return fetch(API + '/api/offers.json', { cache: 'no-store' })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (!d || !d.offers || !d.offers.length) return;
            ALL = d.offers;
            var tot = document.getElementById('stat-total');
            if (tot) tot.textContent = countNum(d.offers.length);
            var st = document.getElementById('stat-stores');
            if (st && d.counts) st.innerHTML = 'B\u0130M <b>' + d.counts.bim + '</b> \u00b7 \u015eok <b>' + d.counts.sok + '</b>';
            var up = document.getElementById('stat-updated');
            if (up) {
              try {
                up.textContent = new Intl.DateTimeFormat(LANG === 'tr' ? 'tr-TR' : LANG === 'ar' ? 'ar' : 'en-GB', {
                  timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', numberingSystem: 'latn'
                }).format(new Date(d.generated_at));
              } catch (e) {}
            }
            render(true);
          });
      })
      .catch(function () {});
  }
  // grid pages show exactly the snapshot they were built from; no live swap
  // The header's store menu had no handler at all: the button carried
  // aria-expanded="false" and nothing ever changed it, so the chains behind it were
  // unreachable from any page. One delegated handler opens it, closes it on a second
  // press, on a click outside and on Escape, and keeps aria-expanded honest.
  function closeNavMore() {
    var open = document.querySelectorAll('.navmore.open');
    for (var i = 0; i < open.length; i++) {
      open[i].classList.remove('open');
      var b = open[i].querySelector('.navmore-btn');
      if (b) b.setAttribute('aria-expanded', 'false');
    }
  }
  document.addEventListener('click', function (e) {
    var t = e.target;
    var btn = t.closest ? t.closest('.navmore-btn') : null;
    if (btn) {
      var box = btn.parentElement;
      var on = box.classList.toggle('open');
      btn.setAttribute('aria-expanded', on ? 'true' : 'false');
      e.preventDefault();
      return;
    }
    if (!(t.closest && t.closest('.navmore'))) closeNavMore();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' || e.key === 'Esc') closeNavMore();
  });
})();

/* Language switcher: one small control that shows the current language as a two-letter
   code and opens the other eight stacked behind it. The nine-pill row could not fit a
   phone, overflowed to the right in RTL and showed its tail (UR ES FR DE) with the current
   language hidden. The markup is reused, not rebuilt: the same links move into the panel,
   so every language keeps its href, its lang attribute and its aria-current. */
(function () {
  function build(row) {
    if (row.dataset.langpick) return;
    var links = [].slice.call(row.querySelectorAll('a'));
    if (links.length < 2) return;
    row.dataset.langpick = '1';
    var current = row.querySelector('a[aria-current]') || links[0];
    var wrap = document.createElement('div');
    wrap.className = 'langpick';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'langpick-btn';
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-haspopup', 'true');
    btn.setAttribute('aria-label', current.lang ? 'Language: ' + current.lang.toUpperCase() : 'Language');
    var code = current.querySelector('.lg-s');
    btn.innerHTML = '<span>' + (code ? code.textContent.trim() : current.lang.toUpperCase()) + '</span>' +
      '<svg viewBox="0 0 10 6" width="10" height="6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    var list = document.createElement('ul');
    list.className = 'langpick-list';
    list.hidden = true;
    links.forEach(function (a) {
      var li = document.createElement('li');
      li.appendChild(a);
      list.appendChild(li);
    });
    wrap.appendChild(btn);
    wrap.appendChild(list);
    row.appendChild(wrap);
    row.classList.add('has-langpick');

    function set(open) {
      wrap.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      list.hidden = !open;
    }
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      set(!wrap.classList.contains('open'));
    });
    list.addEventListener('click', function (e) {
      if (e.target.closest('a')) set(false);
    });
    document.addEventListener('click', function (e) {
      if (!wrap.contains(e.target)) set(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && wrap.classList.contains('open')) {
        set(false);
        btn.focus();
      }
    });
  }
  function init() {
    [].forEach.call(document.querySelectorAll('.langs, .lang'), build);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

/* Sort control: the four bordered boxes become one control that opens the same four
   choices, so the count, the filter and the sort sit on one row instead of two. The
   original buttons move into the panel, so the page's own sort handler keeps working. */
(function () {
  function menu(sorts) {
    if (sorts.dataset.sortmenu) return;
    var items = [].slice.call(sorts.querySelectorAll('button[data-sort]'));
    if (!items.length) return;
    sorts.dataset.sortmenu = '1';
    var active = items.filter(function (b) { return b.getAttribute('aria-current') === 'true'; })[0] || items[0];
    var wrap = document.createElement('div');
    wrap.className = 'sortmenu';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sortmenu-btn';
    btn.setAttribute('aria-haspopup', 'true');
    btn.setAttribute('aria-expanded', 'false');
    var label = document.createElement('span');
    label.textContent = active.textContent.trim();
    btn.appendChild(label);
    btn.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 10 6" width="10" height="6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>');
    var list = document.createElement('ul');
    list.className = 'sortmenu-list';
    list.hidden = true;
    items.forEach(function (b) {
      var li = document.createElement('li');
      li.appendChild(b);
      list.appendChild(li);
      b.addEventListener('click', function () {
        label.textContent = b.textContent.trim();
        set(false);
      });
    });
    wrap.appendChild(btn);
    wrap.appendChild(list);
    sorts.appendChild(wrap);
    sorts.classList.add('has-sortmenu');
    function set(open) {
      wrap.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      list.hidden = !open;
    }
    set(false);
    btn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); set(!wrap.classList.contains('open')); });
    document.addEventListener('click', function (e) { if (!wrap.contains(e.target)) set(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && wrap.classList.contains('open')) { set(false); btn.focus(); } });
  }
  function closeButton(nav) {
    if (!nav || nav.dataset.closebtn) return;
    nav.dataset.closebtn = '1';
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'drawer-close';
    b.setAttribute('aria-label', 'إغلاق');
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    nav.insertBefore(b, nav.firstChild);
    b.addEventListener('click', function () {
      var t = document.querySelector('.navtoggle');
      if (t) t.click();
    });
  }
  function init() {
    [].forEach.call(document.querySelectorAll('.sorts'), menu);
    /* the header toggle already shows a cross right above the drawer; a second X inside it
       read as a duplicate, so the close control stays in the header. */
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

/* Drawer groups: chains first, then the pages, each with an inline mark. */

/* Drawer: the six bare items become two groups with a mark each.
   - المتاجر: the five chains the header already carries, plus كل المتاجر, which is the
     page of every chain (/stores/) - the other 23 links that used to sit behind the
     المزيد popup are all on that page, so nothing becomes unreachable.
   - الصفحات: the eight pages that were behind the same popup, inline.
   Inline SVG only: no icon files, no new requests, same 1.7 stroke as the funnel. */
(function () {
  function go() {
    var nav = document.querySelector('.nav');
    if (!nav || nav.dataset.grouped) return;
    var list = nav.querySelector('.navmore-list');
    var head = nav.querySelector('.head-nav');
    if (!list || !head) return;
    nav.dataset.grouped = '1';

    var P = {
      bag: 'M4 9h16l-1 11H5L4 9Zm4 0V7a4 4 0 0 1 8 0v2',
      grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
      scale: 'M12 4v16M5 8h14M7 8l-3 6h6zM17 8l-3 6h6z',
      basket: 'M4 9h16l-2 11H6L4 9Zm4 0 4-5 4 5',
      up: 'M12 19V5m0 0-6 6m6-6 6 6',
      down: 'M12 5v14m0 0 6-6m-6 6-6-6',
      chart: 'M4 18h16M7 18v-6M12 18V7M17 18v-9',
      cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
      check: 'M4 4h16v16H4zM8 12l3 3 5-6',
      find: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 4 4'
    };
    var ICON = {
      '/stores/': P.grid, '/compare/': P.scale, '/baskets/': P.basket, '/best/': P.up,
      '/drops/': P.down, '/prices/': P.chart, '/calendar/': P.cal, '/list/': P.check,
      '/search/': P.find
    };
    function svg(d) {
      return '<svg class="d-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" ' +
        'stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="' + d + '"/></svg>';
    }
    function mark(el, d) { el.classList.add('d-item'); el.insertAdjacentHTML('afterbegin', svg(d)); }
    // The two headings are the ones المزيد already carries, in the page's own
    // language: they were hardcoded Arabic, so /en/ read المتاجر over English links.
    // The stores heading carries the count in a trailing parenthetical; the heading is
    // the name.
    var hs = list.querySelectorAll('.navmore-h');
    function headText(i, fallback) {
      var el = hs[i];
      if (!el) return fallback;
      var t = String(el.textContent || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
      return t || fallback;
    }
    var STORES_HEAD = headText(0, 'المتاجر');
    var PAGES_HEAD = headText(1, 'الصفحات');
    function group(name, extra) {
      var g = document.createElement('div');
      g.className = 'd-head' + (extra || '');
      g.textContent = name;
      return g;
    }

    // The page links behind المزيد, in their own order, keyed by path. The href on a
    // built page carries its language prefix (/en/stores/, /tr/compare/), so the key is
    // the path with that prefix removed: without it the lookup missed every link on the
    // three translated sites and الصفحات was a heading with nothing under it.
    function key(href) { return String(href || '').replace(/^\/(?:ar|en|tr|ru|fa|de|fr|es|ur)(?=\/)/, ''); }
    var pages = [];
    [].slice.call(list.querySelectorAll('a')).forEach(function (a) {
      var p = key(a.getAttribute('href'));
      if (ICON[p] && !/^\/store\//.test(p)) pages.push(a);
    });
    var allStores = null;
    pages = pages.filter(function (a) {
      if (key(a.getAttribute('href')) === '/stores/') { allStores = a; return false; }
      return true;
    });

    // المتاجر: the five chains, then كل المتاجر.
    var chains = [].slice.call(head.querySelectorAll(':scope > a'));
    head.insertBefore(group(STORES_HEAD), head.firstChild);
    chains.forEach(function (a) { mark(a, P.bag); });
    if (allStores) {
      allStores.parentNode.removeChild(allStores);
      mark(allStores, P.grid);
      allStores.classList.add('d-all');
      head.appendChild(allStores);
    }

    // الصفحات: the rest, inline, no second tap.
    var rest = group(PAGES_HEAD, ' d-head--rest');
    var host = document.createElement('div');
    host.className = 'd-group';
    host.appendChild(rest);
    pages.forEach(function (a) { mark(a, ICON[key(a.getAttribute('href'))]); host.appendChild(a); });
    nav.appendChild(host);
    nav.classList.add('d-ready');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
  else go();
})();

/* Rubi: the control and the line under the search. */

/* Rubi had no entry point anywhere on the site: the only route to /chat/ was typing it.
   Two things now lead there - a persistent control at the bottom right, and one line
   under the search field, because a control at the far edge of the screen is not enough
   on its own for a visitor whose attention starts at the search box.
   The chat pages are built for ar, en, tr and ru only, so the other five languages go to
   the English one rather than to a 404. */
(function () {
  var CHAT = { ar: '/chat/', en: '/en/chat/', tr: '/tr/chat/', ru: '/ru/chat/' };
  var L = {
    ar: { name: '\u0631\u0648\u0628\u064a', ask: '\u0631\u0648\u0628\u064a \u062a\u0642\u0627\u0631\u0646 \u0627\u0644\u0623\u0633\u0639\u0627\u0631 \u0648\u062a\u0642\u0648\u0644 \u0644\u0643 \u0623\u0631\u062e\u0635 \u0645\u062a\u062c\u0631' },
    en: { name: 'Rubi', ask: 'Rubi compares prices and tells you the cheapest store' },
    tr: { name: 'Rubi', ask: 'Rubi fiyatlar\u0131 kar\u015f\u0131la\u015ft\u0131r\u0131r, en ucuz ma\u011fazay\u0131 s\u00f6yler' },
    ru: { name: 'Rubi', ask: 'Rubi \u0441\u0440\u0430\u0432\u043d\u0438\u0432\u0430\u0435\u0442 \u0446\u0435\u043d\u044b \u0438 \u043f\u043e\u0434\u0441\u043a\u0430\u0436\u0435\u0442 \u0441\u0430\u043c\u044b\u0439 \u0434\u0435\u0448\u0451\u0432\u044b\u0439 \u043c\u0430\u0433\u0430\u0437\u0438\u043d' }
  };
  var MARK = '<svg class="rubi-mark" viewBox="0 0 24 24" aria-hidden="true" fill="none" ' +
    'stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">' +
    '<path d="M11.6 3.6 13.4 9l5.4 1.9-5.4 1.9-1.8 5.4-1.8-5.4L4.4 10.9 9.8 9z"/>' +
    '<circle cx="18.8" cy="5.6" r="1.5" fill="currentColor" stroke="none"/></svg>';

  function go() {
    var lang = (document.documentElement.lang || 'ar').slice(0, 2);
    var t = L[lang] || L.en;
    var href = CHAT[lang] || CHAT.en;

    if (!document.querySelector('.rubi-fab')) {
      var a = document.createElement('a');
      a.className = 'rubi-fab';
      a.href = href;
      a.innerHTML = MARK + '<span>' + t.name + '</span>';
      document.body.appendChild(a);
    }
    var form = document.querySelector('form.search');
    if (form && !document.querySelector('.rubi-ask')) {
      var p = document.createElement('p');
      p.className = 'rubi-ask';
      p.innerHTML = '<a href="' + href + '">' + MARK + '<span>' + t.ask + '</span></a>';
      form.parentNode.insertBefore(p, form.nextSibling);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
  else go();
})();
