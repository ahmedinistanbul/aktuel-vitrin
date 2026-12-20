// The results on /search/?q=...
//
// The site is static, so the query is answered in the browser: the page itself is a
// real page at a real URL, the results are painted from the same offers feed the
// rest of the site reads, and the ranking is the same lexicon the server-rendered
// term pages use (lexicon.js). Sharing the URL shares the search; without JavaScript
// the page still shows the box and the popular terms.
(function () {
  var root = document.getElementById('search-root');
  if (!root) return;

  var API = document.body.getAttribute('data-api') || '';
  var LANG = document.documentElement.getAttribute('lang') || 'ar';
  var BADGE = { bim: 'BİM', sok: 'Şok', a101: 'A101', migros: 'Migros', carrefoursa: 'CarrefourSA', bizimtoptan: 'Bizim Toptan', hakmar: 'Hakmar', hakmarexpress: 'Hakmar Express', happy: 'Happy Center', gratis: 'Gratis', watsons: 'Watsons', rossmann: 'Rossmann', mopas: 'Mopaş', tarimkredi: 'Tarım Kredi', teknosa: 'Teknosa', vatan: 'Vatan Bilgisayar' };
  var LIMIT = 60;

  var head = document.getElementById('search-head');
  var grid = document.getElementById('search-grid');
  var input = document.getElementById('search-q');

  var strings = {};
  try { strings = JSON.parse(document.getElementById('ui-strings').textContent); } catch (e) { strings = {}; }

  var q = '';
  try { q = (new URLSearchParams(location.search).get('q') || '').trim(); } catch (e) { q = ''; }
  if (!q) { root.hidden = true; return; }
  if (input) input.value = q;

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(v) {
    try { return new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v); }
    catch (e) { return Number(v).toFixed(2); }
  }
  // The same rule the cards use: lira per kilo or per litre, and nothing at all when
  // the pack is unknown.
  function perUnit(o) {
    var s = o.size || {}, p = Number(o.price);
    if (!(p > 0)) return null;
    var g = Number(s.grams), l = Number(s.litres);
    if (g > 0) return { value: (p * 1000) / g, unit: 'kg' };
    if (l > 0) return { value: p / l, unit: 'L' };
    return null;
  }
  function card(o) {
    var u = perUnit(o);
    var href = '/offer/' + encodeURIComponent(o.id) + '/' + (LANG === 'ar' ? '' : '?lang=' + LANG);
    var img = o.image ? String(o.image).replace('width=216,height=216', 'width=400,height=400') : '';
    return '<a class="card" href="' + esc(href) + '">'
      + '<div class="thumb"><span class="store ' + esc(o.store) + '">' + esc(BADGE[o.store] || o.store) + '</span>'
      + (img ? '<img src="' + esc(img) + '" alt="' + esc((o.brand ? o.brand + ' ' : '') + o.title) + '" width="400" height="320" loading="lazy" decoding="async" onerror="this.style.visibility=\'hidden\'">' : '')
      + '</div><div class="body">'
      + (o.brand ? '<div class="brandline">' + esc(o.brand) + '</div>' : '')
      + '<h3 class="title">' + esc(o.title) + '</h3>'
      + '<div class="prices"><span class="price"><span class="num">' + esc(money(o.price)) + '</span><span class="cur"> ₺</span></span></div>'
      + (u ? '<div class="unitp">\u2066' + esc(money(u.value)) + ' ₺/' + u.unit + '\u2069</div>' : '')
      + '</div></a>';
  }

  function fill(offers) {
    var L = window.AVLEX;
    var scored = [];
    for (var i = 0; i < offers.length; i++) {
      var o = offers[i];
      var s = L && L.scoreOffer ? L.scoreOffer(q, o, '') : 0;
      if (!s) {
        var hay = String(o.title || '') + ' ' + String(o.brand || '');
        if (hay.toLowerCase().indexOf(q.toLowerCase()) === -1) continue;
        s = 1;
      }
      scored.push({ o: o, s: s });
    }
    // Pictureless offers rank below the rest at equal relevance (see app.js).
    var pic = function (o) { return o && o.image && String(o.image).trim() ? 1 : 0; };
    scored.sort(function (a, b) { return pic(b.o) - pic(a.o) || b.s - a.s || Number(a.o.price) - Number(b.o.price); });
    var top = scored.slice(0, LIMIT);
    var head_text = (strings.qTitle || '{q}').replace('{q}', q);
    var count_text = (strings.qCount || '{n}').replace('{n}', String(scored.length));
    head.textContent = scored.length ? head_text + ' — ' + count_text : head_text;
    grid.innerHTML = top.length ? top.map(function (x) { return card(x.o); }).join('') : '';
    if (!top.length) {
      head.textContent = (strings.qNone || '').replace('{q}', q);
    }
    root.hidden = false;
    document.title = head_text + ' · Aktüel Vitrin';
  }

  root.hidden = false;
  head.textContent = (strings.qTitle || '{q}').replace('{q}', q);
  fetch(API + '/api/offers.json', { credentials: 'omit' })
    .then(function (r) { return r.json(); })
    .then(function (d) { fill((d && d.offers) || (Array.isArray(d) ? d : [])); })
    .catch(function () { head.textContent = (strings.qNone || '').replace('{q}', q); });
})();
