// /assets/drawer.js - the drawer's groups, for the pages that do not load app.js.
//
// Every built page carries this grouping in app.js: the five chains under a المتاجر
// heading, then كل المتاجر, then the pages inline under a الصفحات heading, and the
// المزيد popup hidden once the links are in the drawer. The offer pages are rendered at
// the edge by functions/_proto.js and never load app.js, so their drawer was the raw
// header: five store rows and the المزيد row, then 498px of white to the bottom of the
// screen at 390. This is the same code, served to those pages.
//
// It is a plain script, not a Function module, so the build's copy of functions/assets
// serves it exactly as written (the same trap that made alert-button.js throw: a file
// starting with `export` cannot run as a classic script).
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

    // The page links behind المزيد, in their own order, keyed by path.
    // The href on a translated page carries its language prefix (/en/stores/), so the
    // key is the path with that prefix removed: without it الصفحات was a heading with
    // nothing under it on every page that is not Arabic.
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
