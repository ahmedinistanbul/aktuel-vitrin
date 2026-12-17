/* Shopping list: the visitor's items, and what the same list costs at each chain.
   Everything is computed in the browser from the offers payload already on the
   page. Nothing is stored on a server, and nothing is invented: a chain that does
   not carry an item is shown as missing it, never priced for it. */
(function () {
  var LANG = document.body.getAttribute('data-lang') || 'ar';
  var KEY = 'av:list:v1';
  var S = {
    ar: { empty: 'قائمتك فارغة. أضف منتجات من أي عرض بزر + .', item: 'المنتج', store: 'المتجر', price: 'السعر', remove: 'حذف',
          perChain: 'تكلفة القائمة في كل متجر', cheapest: 'الأرخص', missing: 'ينقصه {n}', complete: 'كل الأصناف متوفرة',
          total: 'المجموع', none: 'لا يوجد', clear: 'إفراغ القائمة', count: '{n} صنفاً', noComplete: 'لا يوجد متجر واحد فيه كل الأصناف - الأرقام أدناه لما يوفره كل متجر.' },
    en: { empty: 'Your list is empty. Add products from any offer with the + button.', item: 'Item', store: 'Store', price: 'Price', remove: 'Remove',
          perChain: 'What this list costs at each store', cheapest: 'Cheapest', missing: '{n} missing', complete: 'has everything',
          total: 'Total', none: 'none', clear: 'Empty the list', count: '{n} items', noComplete: 'No single store has everything on this list - the totals below cover what each one carries.' },
    tr: { empty: 'Listeniz boş. Herhangi bir fırsattan + düğmesiyle ürün ekleyin.', item: 'Ürün', store: 'Market', price: 'Fiyat', remove: 'Kaldır',
          perChain: 'Bu listenin her marketteki tutarı', cheapest: 'En ucuz', missing: '{n} eksik', complete: 'hepsi var',
          total: 'Toplam', none: 'yok', clear: 'Listeyi boşalt', count: '{n} ürün', noComplete: 'Bu listedeki her şeyi taşıyan tek bir market yok - aşağıdaki tutarlar her marketin taşıdığını kapsıyor.' },
  }[LANG];

  var NAMES = { bim: 'BİM', sok: 'Şok', bizimtoptan: 'Bizim Toptan', happy: 'Happy Center', a101: 'A101', migros: 'Migros', carrefoursa: 'CarrefourSA', tarimkredi: 'Tarım Kredi', hakmar: 'Hakmar' };
  var ORDER = ['bim', 'sok', 'bizimtoptan', 'happy', 'a101', 'migros', 'carrefoursa', 'tarimkredi', 'hakmar'];

  function ids() { try { var v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function save(a) { try { localStorage.setItem(KEY, JSON.stringify(a.slice(0, 200))); } catch (e) {} }
  function money(v) { return (Math.round(v * 100) / 100).toFixed(2).replace('.', LANG === 'en' ? '.' : ','); }

  window.avList = {
    ids: ids,
    add: function (id) { var a = ids(); if (a.indexOf(id) < 0) { a.push(id); save(a); } render(); syncBar(); },
    remove: function (id) { save(ids().filter(function (x) { return x !== id; })); render(); syncBar(); },
    count: function () { return ids().length; },
  };

  // A link can carry a list: /list/?ids=a,b,c. Merged into the saved list, so a
  // visitor who is sent a list sees it at the prices on the page today.
  (function seedFromLink() {
    var m = /[?&]ids=([^&]+)/.exec(location.search);
    if (!m) return;
    var incoming = decodeURIComponent(m[1]).split(',').filter(Boolean);
    var a = ids();
    incoming.forEach(function (id) { if (a.indexOf(id) < 0) a.push(id); });
    save(a);
  })();

  var ALL = [];
  try { ALL = JSON.parse(document.getElementById('page-data').textContent) || []; } catch (e) { ALL = []; }
  var byId = {};
  ALL.forEach(function (o) { byId[o.id] = o; });

  function syncBar() {
    var bar = document.getElementById('listbar');
    if (!bar) return;
    var n = ids().length;
    bar.hidden = n === 0;
    var c = bar.querySelector('.listbar-n');
    if (c) c.textContent = S.count.replace('{n}', String(n));
  }

  function render() {
    var root = document.getElementById('list-root');
    if (!root) return;
    var items = ids().map(function (id) { return byId[id]; }).filter(Boolean);
    if (!items.length) {
      root.innerHTML = '<p class="listempty">' + S.empty + '</p>';
      return;
    }
    var rows = items.map(function (o) {
      return '<li class="lrow"><a class="ltitle" href="' + (LANG === 'ar' ? '/offer/' : '/' + LANG + '/offer/') + o.id + '/">' + esc(o.title) + '</a>' +
        '<span class="lstore">' + esc(NAMES[o.store] || o.store) + '</span>' +
        '<span class="lprice">' + money(o.price) + ' ₺</span>' +
        '<button class="lrm" type="button" data-rm="' + esc(o.id) + '" aria-label="' + S.remove + '">×</button></li>';
    }).join('');

    var stores = ORDER.filter(function (s) { return items.some(function (o) { return o.store === s; }); });
    var totals = stores.map(function (s) {
      var have = items.filter(function (o) { return o.store === s; });
      var sum = have.reduce(function (a, o) { return a + o.price; }, 0);
      return { store: s, total: sum, have: have.length, missing: items.length - have.length };
    }).sort(function (a, b) {
      if (a.missing !== b.missing) return a.missing - b.missing;
      return a.total - b.total;
    });
    var best = totals.length ? totals[0] : null;
    var trows = totals.map(function (t) {
      var pill = (best && t.store === best.store && t.missing === 0) ? '<span class="lpill">' + S.cheapest + '</span>' : '';
      var miss = t.missing ? S.missing.replace('{n}', String(t.missing)) : S.complete;
      return '<li class="lchain' + (best && t.store === best.store && t.missing === 0 ? ' best' : '') + '">' +
        '<span class="lname">' + esc(NAMES[t.store] || t.store) + pill + '</span>' +
        '<span class="lmiss">' + esc(miss) + '</span>' +
        '<span class="ltotal">' + money(t.total) + ' ₺</span></li>';
    }).join('');

    var note = totals.some(function (t) { return t.missing === 0; }) ? '' : '<p class="lnote">' + S.noComplete + '</p>';
    root.innerHTML = '<ul class="llist">' + rows + '</ul>' +
      '<h2 class="lh2">' + S.perChain + '</h2>' + note + '<ul class="lchains">' + trows + '</ul>' +
      '<button class="chip" type="button" id="lclear">' + S.clear + '</button>';
  }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  document.addEventListener('click', function (e) {
    var add = e.target.closest ? e.target.closest('[data-add]') : null;
    if (add) { e.preventDefault(); e.stopPropagation(); window.avList.add(add.getAttribute('data-add')); return; }
    var rm = e.target.closest ? e.target.closest('[data-rm]') : null;
    if (rm) { e.preventDefault(); window.avList.remove(rm.getAttribute('data-rm')); return; }
    if (e.target.id === 'lclear') { save([]); render(); syncBar(); }
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { render(); syncBar(); });
  else { render(); syncBar(); }
})();
