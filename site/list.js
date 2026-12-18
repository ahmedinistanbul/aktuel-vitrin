/* Shopping list: the visitor's items with quantities, and what the same list costs
   at each chain. Everything is computed in the browser from the offers payload
   already on the page. Nothing is stored on a server, and nothing is invented: a
   chain that does not carry an item is shown as missing it, never priced for it. */
(function () {
  var LANG = document.body.getAttribute('data-lang') || 'ar';
  var KEY = 'av:list:v2';
  var OLD = 'av:list:v1';
  var S = {
    ar: { empty: 'قائمتك فارغة. أضف منتجات من أي عرض بزر + .', remove: 'حذف', less: 'أنقص', more: 'أضف واحداً',
          perChain: 'تكلفة القائمة في كل متجر', cheapest: 'الأرخص', missing: 'ينقصه {n}', complete: 'كل الأصناف متوفرة',
          clear: 'إفراغ القائمة', share: 'شارك على واتساب', copy: 'انسخ رابط القائمة', copied: 'تم نسخ الرابط', soon: 'ينتهي قريباً', shareText: 'قائمتي من عروض هذا الأسبوع:', count: { one: 'صنف واحد', many: '{n} صنف' }, qty: { one: 'قطعة واحدة', many: '{n} قطعة' }, nudge: { one: 'صنف واحد في قائمتك ينتهي عرضه خلال يومين أو أقل.', many: '{n} صنفاً في قائمتك ينتهي عرضه خلال يومين أو أقل.' }, noComplete: 'لا يوجد متجر واحد فيه كل الأصناف - الأرقام أدناه لما يوفره كل متجر.', each: 'الحبة' },
    en: { empty: 'Your list is empty. Add products from any offer with the + button.', remove: 'Remove', less: 'One less', more: 'One more',
          perChain: 'What this list costs at each store', cheapest: 'Cheapest', missing: '{n} missing', complete: 'has everything',
          clear: 'Empty the list', share: 'Share on WhatsApp', copy: 'Copy the list link', copied: 'Link copied', soon: 'Ends soon', shareText: 'My list from this week\u2019s offers:', count: { one: '1 item', many: '{n} items' }, qty: { one: '1 unit', many: '{n} units' }, nudge: { one: '1 item on your list ends within two days or less.', many: '{n} items on your list end within two days or less.' }, noComplete: 'No single store has everything on this list - the totals below cover what each one carries.', each: 'each' },
    tr: { empty: 'Listeniz boş. Herhangi bir fırsattan + düğmesiyle ürün ekleyin.', remove: 'Kaldır', less: 'Bir eksilt', more: 'Bir ekle',
          perChain: 'Bu listenin her marketteki tutarı', cheapest: 'En ucuz', missing: '{n} eksik', complete: 'hepsi var',
          clear: 'Listeyi boşalt', share: "WhatsApp'ta paylaş", copy: 'Liste bağlantısını kopyala', copied: 'Bağlantı kopyalandı', soon: 'Yakında bitiyor', shareText: 'Bu haftanın fırsatlarından listem:', count: { one: '1 ürün', many: '{n} ürün' }, qty: { one: '1 adet', many: '{n} adet' }, nudge: { one: 'Listenizdeki 1 ürünün fırsatı iki gün veya daha kısa sürede bitiyor.', many: 'Listenizdeki {n} ürünün fırsatı iki gün veya daha kısa sürede bitiyor.' }, noComplete: 'Bu listedeki her şeyi taşıyan tek bir market yok - aşağıdaki tutarlar her marketin taşıdığını kapsıyor.', each: 'adet' },
  }[LANG];

  var NAMES = { bim: 'BİM', sok: 'Şok', bizimtoptan: 'Bizim Toptan', happy: 'Happy Center', mopas: 'Mopaş', migros: 'Migros', gratis: 'Gratis', a101: 'A101', carrefoursa: 'CarrefourSA', tarimkredi: 'Tarım Kredi', hakmar: 'Hakmar' };
  var ORDER = ['bim', 'sok', 'bizimtoptan', 'happy', 'mopas', 'migros', 'gratis', 'a101', 'carrefoursa', 'tarimkredi', 'hakmar'];

  function read() {
    try {
      var v = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (Array.isArray(v)) return v.filter(function (x) { return x && x.id; }).map(function (x) { return { id: String(x.id), qty: Math.max(1, Math.min(99, Number(x.qty) || 1)) }; });
      var old = JSON.parse(localStorage.getItem(OLD) || '[]');
      if (Array.isArray(old)) return old.filter(function (id) { return typeof id === 'string'; }).map(function (id) { return { id: id, qty: 1 }; });
    } catch (e) {}
    return [];
  }
  function write(a) { try { localStorage.setItem(KEY, JSON.stringify(a.slice(0, 200))); } catch (e) {} }
  // One money format on the whole site, in every language: Turkish grouping, comma
  // decimals. The list used to print "65.00" in English while every card said
  // "65,00".
  function money(v) { return (Math.round(v * 100) / 100).toFixed(2).replace('.', ','); }
  // "1 items" is not English: a count of one gets its own wording in each language.
  function plural(n, key) {
    var forms = S[key];
    return (n === 1 ? forms.one : forms.many).replace('{n}', String(n));
  }

  window.avList = {
    items: read,
    add: function (id) {
      var a = read();
      var hit = null;
      a.forEach(function (x) { if (x.id === id) hit = x; });
      if (hit) hit.qty = Math.min(99, hit.qty + 1); else a.push({ id: String(id), qty: 1 });
      write(a); render(); syncBar();
    },
    setQty: function (id, qty) {
      var a = read().map(function (x) { return x.id === id ? { id: x.id, qty: Math.max(1, Math.min(99, qty)) } : x; });
      write(a); render(); syncBar();
    },
    remove: function (id) { write(read().filter(function (x) { return x.id !== id; })); render(); syncBar(); },
    // Distinct products, not units: one product with quantity 2 is one item, and
    // the pill used to call it "2 صنفاً".
    count: function () { return read().length; },
    units: function () { return read().reduce(function (n, x) { return n + x.qty; }, 0); },
  };

  // A link can carry a list: /list/?ids=a,b,c. Merged into the saved list, so a
  // visitor who is sent a list sees it at the prices on the page today.
  (function seedFromLink() {
    var m = /[?&]ids=([^&]+)/.exec(location.search);
    if (!m) return;
    var a = read();
    // "id" or "id:2" - a shared list carries quantities with it.
    decodeURIComponent(m[1]).split(',').filter(Boolean).forEach(function (part) {
      var bits = part.split(':');
      var id = bits[0];
      var qty = Math.max(1, Math.min(99, Number(bits[1]) || 1));
      if (!a.some(function (x) { return x.id === id; })) a.push({ id: id, qty: qty });
    });
    write(a);
  })();

  // The offers file the listing pages use. The list is drawn once it arrives; the
  // page has nothing to paint before that, so it shows the empty state meanwhile.
  var byId = {};
  function index(j) {
    var arr = Array.isArray(j) ? j : (j && j.offers) || [];
    byId = {};
    arr.forEach(function (o) { byId[o.id] = o; });
  }
  try { var inline = JSON.parse((document.getElementById('page-data') || {}).textContent || '[]'); if (inline && inline.length) index(inline); } catch (e) {}
  var SRC = document.documentElement.getAttribute('data-offers-src') || '/data/page.json';
  fetch(SRC, { credentials: 'omit' }).then(function (r) { return r.ok ? r.json() : []; })
    .then(function (j) { if (!Object.keys(byId).length) index(j); render(); })
    .catch(function () {});

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  // The list as a link: ids with quantities, the same syntax the page reads back.
  function shareLink(items) {
    var qs = items.map(function (x) { return x.qty > 1 ? x.id + ':' + x.qty : x.id; }).join(',');
    return location.origin + location.pathname + (qs ? '?ids=' + qs : '');
  }

  function syncBar() {
    var bar = document.getElementById('listbar');
    if (!bar) return;
    var n = window.avList.count();
    var u = window.avList.units();
    bar.hidden = n === 0;
    var c = bar.querySelector('.listbar-n');
    if (c) c.textContent = plural(n, 'count');
  }

  // Whole days until the offer's own end date, or null when the chain gave none.
  function daysLeft(o) {
    var end = o && o.valid && o.valid.end;
    if (!end) return null;
    var t = Date.parse(end + 'T23:59:59');
    if (isNaN(t)) return null;
    return Math.floor((t - Date.now()) / 86400000);
  }

  function render() {
    var root = document.getElementById('list-root');
    if (!root) return;
    var items = read().map(function (x) {
      var o = byId[x.id];
      return o ? { offer: o, qty: x.qty } : null;
    }).filter(Boolean);
    if (!items.length) { root.innerHTML = '<p class="listempty">' + S.empty + '</p>'; return; }

    var rows = items.map(function (it) {
      var o = it.offer;
      var href = (LANG === 'ar' ? '/offer/' : '/' + LANG + '/offer/') + o.id + '/';
      return '<li class="lrow">' +
        '<a class="ltitle" href="' + href + '">' + esc(o.title) + '</a>' +
        '<span class="lstore">' + esc(NAMES[o.store] || o.store) + '</span>' +
        '<span class="lqty"><button class="lstep" type="button" data-dec="' + esc(o.id) + '" aria-label="' + S.less + '">−</button>' +
        '<b>' + it.qty + '</b><button class="lstep" type="button" data-inc="' + esc(o.id) + '" aria-label="' + S.more + '">+</button></span>' +
        '<span class="lprice">' + money(o.price * it.qty) + ' ₺</span>' +
        (daysLeft(o) !== null && daysLeft(o) <= 2 ? '<span class="lsoon">' + S.soon + '</span>' : '') +
        (it.qty > 1 ? '<span class="leach">' + money(o.price) + ' ₺ ' + S.each + '</span>' : '') +
        '<button class="lrm" type="button" data-rm="' + esc(o.id) + '" aria-label="' + S.remove + '">×</button></li>';
    }).join('');

    var stores = ORDER.filter(function (s) { return items.some(function (it) { return it.offer.store === s; }); });
    var totals = stores.map(function (s) {
      var have = items.filter(function (it) { return it.offer.store === s; });
      var sum = have.reduce(function (a, it) { return a + it.offer.price * it.qty; }, 0);
      return { store: s, total: sum, missing: items.length - have.length };
    }).sort(function (a, b) {
      if (a.missing !== b.missing) return a.missing - b.missing;
      return a.total - b.total;
    });
    // One rule, one place: a chain is the cheapest only if it carries every item.
    var best = totals.filter(function (t) { return t.missing === 0; })[0] || null;
    var trows = totals.map(function (t) {
      var isBest = !!(best && t.store === best.store);
      var pill = isBest ? '<span class="lpill">' + S.cheapest + '</span>' : '';
      var miss = t.missing ? S.missing.replace('{n}', String(t.missing)) : S.complete;
      return '<li class="lchain' + (isBest ? ' best' : '') + '">' +
        '<span class="lname">' + esc(NAMES[t.store] || t.store) + pill + '</span>' +
        '<span class="lmiss">' + esc(miss) + '</span>' +
        '<span class="ltotal">' + money(t.total) + ' ₺</span></li>';
    }).join('');

    var note = best ? '' : '<p class="lnote">' + S.noComplete + '</p>';
    // An expiry nudge: the offer's own end date, counted in whole days from today.
    // Nothing is estimated and nothing is nudged without a date the chain published.
    var soon = items.filter(function (x) { return daysLeft(x.offer) !== null && daysLeft(x.offer) <= 2; });
    var nudge = soon.length ? '<p class="lnudge">' + plural(soon.length, 'nudge') + '</p>' : '';
    root.innerHTML = nudge + '<ul class="llist">' + rows + '</ul>' +
      '<h2 class="lh2">' + S.perChain + '</h2>' + note + '<ul class="lchains">' + trows + '</ul>' +
      '<div class="lbtns">' +
      '<button class="chip" type="button" id="lclear">' + S.clear + '</button>' +
      '<button class="chip" type="button" id="lcopy">' + S.copy + '</button>' +
      '<a class="chip lshare" id="lshare" href="#" target="_blank" rel="noopener nofollow">' + S.share + '</a>' +
      '</div>';
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target : null;
    if (!el) return;
    var add = el.closest('[data-add]');
    if (add) {
      e.preventDefault(); e.stopPropagation();
      window.avList.add(add.getAttribute('data-add'));
      if (add.classList && add.classList.contains('btn-add')) {
        add.classList.add('done');
        setTimeout(function () { add.classList.remove('done'); }, 1200);
      }
      return;
    }
    var inc = el.closest('[data-inc]');
    if (inc) { e.preventDefault(); var i1 = inc.getAttribute('data-inc'); var cur = read().filter(function (x) { return x.id === i1; })[0]; window.avList.setQty(i1, (cur ? cur.qty : 1) + 1); return; }
    var dec = el.closest('[data-dec]');
    if (dec) { e.preventDefault(); var i2 = dec.getAttribute('data-dec'); var c2 = read().filter(function (x) { return x.id === i2; })[0]; if (c2 && c2.qty > 1) window.avList.setQty(i2, c2.qty - 1); else window.avList.remove(i2); return; }
    var rm = el.closest('[data-rm]');
    if (rm) { e.preventDefault(); window.avList.remove(rm.getAttribute('data-rm')); return; }
    if (el.id === 'lclear') { write([]); render(); syncBar(); return; }
    if (el.id === 'lcopy') {
      e.preventDefault();
      var items3 = read();
      var link = shareLink(items3);
      var done = function () { el.textContent = S.copied; setTimeout(function () { el.textContent = S.copy; }, 2000); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(done, function () { window.prompt(S.copy, link); });
      else window.prompt(S.copy, link);
      return;
    }
    if (el.id === 'lshare') {
      e.preventDefault();
      var items2 = read();
      if (!items2.length) return;
      var href = shareLink(items2);
      var text = S.shareText + ' ' + plural(items2.length, 'count') + ' ' + href;
      window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
      el.setAttribute('href', 'https://wa.me/?text=' + encodeURIComponent(text));
      return;
    }
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { render(); syncBar(); });
  else { render(); syncBar(); }
})();

