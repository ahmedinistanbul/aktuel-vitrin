/* Shopping list: the visitor's items with quantities, and what the same list costs
   at each chain. Everything is computed in the browser from the offers payload
   already on the page. Nothing is stored on a server, and nothing is invented: a
   chain that does not carry an item is shown as missing it, never priced for it. */
(function () {
  var LANG = document.body.getAttribute('data-lang') || 'ar';
  var KEY = 'av:list:v3';
  var V2 = 'av:list:v2';
  var OLD = 'av:list:v1';
  // Russian had no entry here, so S was undefined on /ru/list/ and the page threw
  // "Cannot read properties of undefined (reading 'count')" before painting anything:
  // the list page was a blank block with a heading (measured 22 Dec).
  var S_ALL = {
    ar: { unavailable: "مش قادرين نحمّل أسعار القائمة دلوقتي. جرّب تحديث الصفحة بعد لحظات.", loading: 'بنجهّز قائمتك… لحظة', empty: 'قائمتك فارغة. أضف منتجات من أي عرض بزر + .', browse: 'اتفرج على عروض النهاردة', remove: 'حذف', less: 'أنقص', more: 'أضف واحداً',
          perChain: 'تكلفة القائمة في كل متجر', cheapest: 'الأرخص', missing: 'ينقصه {n}', complete: 'كل الأصناف متوفرة',
          clear: 'إفراغ القائمة', share: 'شارك على واتساب', copy: 'انسخ رابط القائمة', copied: 'تم نسخ الرابط', soon: 'ينتهي قريباً', shareText: 'قائمتي من عروض هذا الأسبوع:', count: { one: 'صنف واحد', many: '{n} صنف' }, qty: { one: 'قطعة واحدة', many: '{n} قطعة' }, nudge: { one: 'صنف واحد في قائمتك ينتهي عرضه خلال يومين أو أقل.', many: '{n} صنفاً في قائمتك ينتهي عرضه خلال يومين أو أقل.' }, noComplete: 'لا يوجد متجر واحد فيه كل الأصناف - الأرقام أدناه لما يوفره كل متجر.', each: 'الحبة',
          addedAt: 'أضفته بـ{price} في {day}', sameSince: 'السعر زي ما هو', upSince: 'زاد {amt} ({pct}%)', downSince: 'قل {amt} ({pct}%)',
          cmpTitle: 'نفس المنتج في متاجر تانية', cmpNone: 'مفيش سلسلة تانية بتبيع نفس العبوة النهاردة', cmpHere: 'اللي في قائمتك' },
    en: { unavailable: "We can't load the list prices right now. Try refreshing in a moment.", loading: 'Getting your list ready…', empty: 'Your list is empty. Add products from any offer with the + button.', browse: 'Browse today\u2019s offers', remove: 'Remove', less: 'One less', more: 'One more',
          perChain: 'What this list costs at each store', cheapest: 'Cheapest', missing: '{n} missing', complete: 'has everything',
          clear: 'Empty the list', share: 'Share on WhatsApp', copy: 'Copy the list link', copied: 'Link copied', soon: 'Ends soon', shareText: 'My list from this week\u2019s offers:', count: { one: '1 item', many: '{n} items' }, qty: { one: '1 unit', many: '{n} units' }, nudge: { one: '1 item on your list ends within two days or less.', many: '{n} items on your list end within two days or less.' }, noComplete: 'No single store has everything on this list - the totals below cover what each one carries.', each: 'each',
          addedAt: 'Added at {price} on {day}', sameSince: 'price unchanged', upSince: 'up {amt} ({pct}%)', downSince: 'down {amt} ({pct}%)',
          cmpTitle: 'Same product at other chains', cmpNone: 'No other chain lists the same pack today', cmpHere: 'the one on your list' },
    tr: { unavailable: "Liste fiyatları şu anda yüklenemiyor. Birazdan sayfayı yenileyin.", loading: 'Listeniz hazırlanıyor…', empty: 'Listeniz boş. Herhangi bir fırsattan + düğmesiyle ürün ekleyin.', browse: 'Bugünün fırsatlarına bak', remove: 'Kaldır', less: 'Bir eksilt', more: 'Bir ekle',
          perChain: 'Bu listenin her marketteki tutarı', cheapest: 'En ucuz', missing: '{n} eksik', complete: 'hepsi var',
          clear: 'Listeyi boşalt', share: "WhatsApp'ta paylaş", copy: 'Liste bağlantısını kopyala', copied: 'Bağlantı kopyalandı', soon: 'Yakında bitiyor', shareText: 'Bu haftanın fırsatlarından listem:', count: { one: '1 ürün', many: '{n} ürün' }, qty: { one: '1 adet', many: '{n} adet' }, nudge: { one: 'Listenizdeki 1 ürünün fırsatı iki gün veya daha kısa sürede bitiyor.', many: 'Listenizdeki {n} ürünün fırsatı iki gün veya daha kısa sürede bitiyor.' }, noComplete: 'Bu listedeki her şeyi taşıyan tek bir market yok - aşağıdaki tutarlar her marketin taşıdığını kapsıyor.', each: 'adet',
          addedAt: '{day} tarihinde {price} ile eklendi', sameSince: 'fiyat aynı', upSince: '{amt} arttı (%{pct})', downSince: '{amt} düştü (%{pct})',
          cmpTitle: 'Aynı ürün diğer marketlerde', cmpNone: 'Bugün aynı paketi satan başka market yok', cmpHere: 'listenizdeki' },
    ru: { unavailable: "Не удалось загрузить цены списка. Обновите страницу через минуту.", loading: 'Готовим ваш список…', empty: 'Ваш список пуст. Добавляйте товары из любой акции кнопкой +.', browse: 'Смотреть сегодняшние акции', remove: 'Удалить', less: 'На один меньше', more: 'Добавить один',
          perChain: 'Стоимость этого списка в каждом магазине', cheapest: 'Дешевле всего', missing: 'не хватает {n}', complete: 'есть всё',
          clear: 'Очистить список', share: 'Поделиться в WhatsApp', copy: 'Скопировать ссылку', copied: 'Ссылка скопирована', soon: 'Скоро закончится', shareText: 'Мой список из акций этой недели:', count: { one: '1 товар', many: '{n} товаров' }, qty: { one: '1 шт.', many: '{n} шт.' }, nudge: { one: 'У одного товара в списке акция заканчивается в течение двух дней.', many: 'У {n} товаров в списке акция заканчивается в течение двух дней.' }, noComplete: 'Нет магазина, где есть всё из списка: суммы ниже покрывают то, что есть в каждом.', each: 'шт.',
          addedAt: 'Добавлено по {price} {day}', sameSince: 'цена не изменилась', upSince: 'выросла на {amt} ({pct}%)', downSince: 'упала на {amt} ({pct}%)',
          cmpTitle: 'Тот же товар в других сетях', cmpNone: 'Сегодня эту же упаковку не продаёт ни одна другая сеть', cmpHere: 'из вашего списка' },
    de: { unavailable: "Die Listenpreise lassen sich gerade nicht laden. Bitte gleich neu laden.", loading: 'Ihre Liste wird vorbereitet…', empty: 'Ihre Liste ist leer. Fügen Sie Produkte über die + Taste aus jedem Angebot hinzu.', browse: 'Heutige Angebote ansehen', remove: 'Entfernen', less: 'Eins weniger', more: 'Eins mehr',
          perChain: 'Was diese Liste bei jedem Markt kostet', cheapest: 'Am günstigsten', missing: '{n} fehlen', complete: 'hat alles',
          clear: 'Liste leeren', share: 'Auf WhatsApp teilen', copy: 'Link zur Liste kopieren', copied: 'Link kopiert', soon: 'Endet bald', shareText: 'Meine Liste aus den Angeboten dieser Woche:', count: { one: '1 Artikel', many: '{n} Artikel' }, qty: { one: '1 Stück', many: '{n} Stück' }, nudge: { one: '1 Artikel auf Ihrer Liste endet in zwei Tagen oder weniger.', many: '{n} Artikel auf Ihrer Liste enden in zwei Tagen oder weniger.' }, noComplete: 'Kein einzelner Markt hat alles auf dieser Liste - die Summen unten decken ab, was jeder führt.', each: 'Stück',
          addedAt: 'Hinzugefügt für {price} am {day}', sameSince: 'Preis unverändert', upSince: '{amt} teurer ({pct}%)', downSince: '{amt} günstiger ({pct}%)',
          cmpTitle: 'Dasselbe Produkt bei anderen Ketten', cmpNone: 'Keine andere Kette führt heute dieselbe Packung', cmpHere: 'das von Ihrer Liste' },
    fr: { unavailable: "Impossible de charger les prix de la liste. Réessayez dans un instant.", loading: 'Préparation de votre liste…', empty: "Votre liste est vide. Ajoutez des produits depuis n'importe quelle offre avec le bouton +.", browse: 'Voir les offres du jour', remove: 'Retirer', less: 'Un de moins', more: 'Un de plus',
          perChain: 'Ce que cette liste coûte dans chaque magasin', cheapest: 'Le moins cher', missing: '{n} manquants', complete: 'tout y est',
          clear: 'Vider la liste', share: 'Partager sur WhatsApp', copy: 'Copier le lien de la liste', copied: 'Lien copié', soon: 'Bientôt terminé', shareText: 'Ma liste des offres de cette semaine :', count: { one: '1 article', many: '{n} articles' }, qty: { one: '1 unité', many: '{n} unités' }, nudge: { one: '1 article de votre liste se termine dans deux jours ou moins.', many: '{n} articles de votre liste se terminent dans deux jours ou moins.' }, noComplete: "Aucun magasin n'a tout ce qui figure sur cette liste - les totaux ci-dessous couvrent ce que chacun propose.", each: 'unité',
          addedAt: 'Ajouté à {price} le {day}', sameSince: 'prix inchangé', upSince: 'en hausse de {amt} ({pct}%)', downSince: 'en baisse de {amt} ({pct}%)',
          cmpTitle: 'Le même produit dans d\u2019autres enseignes', cmpNone: "Aucune autre enseigne ne propose le même paquet aujourd'hui", cmpHere: 'celui de votre liste' },
    es: { unavailable: "No podemos cargar los precios de la lista. Recargue en un momento.", loading: 'Preparando su lista…', empty: 'Su lista está vacía. Añada productos desde cualquier oferta con el botón +.', browse: 'Ver las ofertas de hoy', remove: 'Quitar', less: 'Uno menos', more: 'Uno más',
          perChain: 'Lo que cuesta esta lista en cada tienda', cheapest: 'Más barato', missing: 'faltan {n}', complete: 'lo tiene todo',
          clear: 'Vaciar la lista', share: 'Compartir en WhatsApp', copy: 'Copiar el enlace de la lista', copied: 'Enlace copiado', soon: 'Termina pronto', shareText: 'Mi lista de las ofertas de esta semana:', count: { one: '1 artículo', many: '{n} artículos' }, qty: { one: '1 unidad', many: '{n} unidades' }, nudge: { one: '1 artículo de su lista termina en dos días o menos.', many: '{n} artículos de su lista terminan en dos días o menos.' }, noComplete: 'Ninguna tienda sola tiene todo lo de esta lista: los totales de abajo cubren lo que tiene cada una.', each: 'unidad',
          addedAt: 'Añadido a {price} el {day}', sameSince: 'precio sin cambios', upSince: 'sube {amt} ({pct}%)', downSince: 'baja {amt} ({pct}%)',
          cmpTitle: 'El mismo producto en otras cadenas', cmpNone: 'Hoy ninguna otra cadena tiene el mismo paquete', cmpHere: 'el de su lista' },
    fa: { unavailable: "قیمت‌های فهرست اکنون بارگذاری نمی‌شود. کمی بعد صفحه را تازه کنید.", loading: 'فهرست شما آماده می‌شود…', empty: 'فهرست شما خالی است. از هر پیشنهادی با دکمه + کالا اضافه کنید.', browse: 'پیشنهادهای امروز را ببینید', remove: 'حذف', less: 'یکی کمتر', more: 'یکی بیشتر',
          perChain: 'هزینه این فهرست در هر فروشگاه', cheapest: 'ارزان‌ترین', missing: '{n} کم است', complete: 'همه‌چیز هست',
          clear: 'خالی کردن فهرست', share: 'اشتراک در واتس‌اپ', copy: 'کپی پیوند فهرست', copied: 'پیوند کپی شد', soon: 'به‌زودی تمام می‌شود', shareText: 'فهرست من از پیشنهادهای این هفته:', count: { one: '۱ کالا', many: '{n} کالا' }, qty: { one: '۱ عدد', many: '{n} عدد' }, nudge: { one: '۱ کالای فهرست شما تا دو روز یا کمتر تمام می‌شود.', many: '{n} کالای فهرست شما تا دو روز یا کمتر تمام می‌شود.' }, noComplete: 'هیچ فروشگاهی همه فهرست را ندارد - جمع‌های زیر آنچه هر فروشگاه دارد را پوشش می‌دهند.', each: 'عدد',
          addedAt: 'با {price} در {day} اضافه شد', sameSince: 'قیمت تغییر نکرده', upSince: '{amt} گران‌تر ({pct}%)', downSince: '{amt} ارزان‌تر ({pct}%)',
          cmpTitle: 'همان کالا در زنجیره‌های دیگر', cmpNone: 'امروز هیچ زنجیره دیگری همین بسته را ندارد', cmpHere: 'همان که در فهرست شماست' },
    ur: { unavailable: "فہرست کی قیمتیں ابھی لوڈ نہیں ہو سکیں۔ کچھ دیر بعد صفحہ ریفریش کریں۔", loading: 'آپ کی فہرست تیار ہو رہی ہے…', empty: 'آپ کی فہرست خالی ہے۔ کسی بھی پیشکش سے + بٹن سے مصنوعات شامل کریں۔', browse: 'آج کی پیشکشیں دیکھیں', remove: 'ہٹائیں', less: 'ایک کم', more: 'ایک زیادہ',
          perChain: 'ہر دکان میں اس فہرست کی لاگت', cheapest: 'سب سے سستا', missing: '{n} کم ہیں', complete: 'سب کچھ موجود',
          clear: 'فہرست خالی کریں', share: 'واٹس ایپ پر شیئر کریں', copy: 'فہرست کا لنک کاپی کریں', copied: 'لنک کاپی ہو گیا', soon: 'جلد ختم ہو رہا ہے', shareText: 'اس ہفتے کی پیشکشوں سے میری فہرست:', count: { one: '1 چیز', many: '{n} چیزیں' }, qty: { one: '1 عدد', many: '{n} عدد' }, nudge: { one: 'آپ کی فہرست کی 1 چیز دو دن یا کم میں ختم ہو رہی ہے۔', many: 'آپ کی فہرست کی {n} چیزیں دو دن یا کم میں ختم ہو رہی ہیں۔' }, noComplete: 'کوئی ایک دکان یہ پوری فہرست نہیں رکھتی - نیچے کے اعداد و شمار ہر دکان کا سامان بتاتے ہیں۔', each: 'فی عدد',
          addedAt: '{day} کو {price} پر شامل کیا', sameSince: 'قیمت وہی ہے', upSince: '{amt} زیادہ ({pct}%)', downSince: '{amt} کم ({pct}%)',
          cmpTitle: 'یہی مصنوع دیگر چینز میں', cmpNone: 'آج کوئی اور چین یہی پیک نہیں رکھتی', cmpHere: 'جو آپ کی فہرست میں ہے' },
  };
  // A language with no entry here made S undefined and the first plural() call threw
  // "Cannot read properties of undefined": on de, es, fa, fr and ur the list page was a
  // skeleton that never filled, and syncBar() threw on every page of that language. All
  // nine languages have their own words now; the fallback is the belt to that braces.
  var S = S_ALL[LANG] || S_ALL.en;

  var NAMES = { bim: 'BİM', sok: 'Şok', bizimtoptan: 'Bizim Toptan', happy: 'Happy Center', mopas: 'Mopaş', migros: 'Migros', gratis: 'Gratis', a101: 'A101', carrefoursa: 'CarrefourSA', tarimkredi: 'Tarım Kredi', hakmar: 'Hakmar' };
  var ORDER = ['bim', 'sok', 'bizimtoptan', 'happy', 'mopas', 'migros', 'gratis', 'a101', 'carrefoursa', 'tarimkredi', 'hakmar'];

  // A saved item carries the price it had when it was saved and the day it was
  // saved, so the list can say what changed since. A list saved before this existed
  // has no such record, and the page says nothing rather than inventing one.
  function read() {
    var norm = function (x) {
      var at = x && x.at && Number(x.at.price) > 0 ? { price: Number(x.at.price), day: String(x.at.day || '') } : null;
      return { id: String(x.id), qty: Math.max(1, Math.min(99, Number(x.qty) || 1)), at: at };
    };
    try {
      var v = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (Array.isArray(v)) return v.filter(function (x) { return x && x.id; }).map(norm);
      var v2 = JSON.parse(localStorage.getItem(V2) || 'null');
      if (Array.isArray(v2)) return v2.filter(function (x) { return x && x.id; }).map(norm);
      var old = JSON.parse(localStorage.getItem(OLD) || '[]');
      if (Array.isArray(old)) return old.filter(function (id) { return typeof id === 'string'; }).map(function (id) { return norm({ id: id, qty: 1 }); });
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
      if (hit) hit.qty = Math.min(99, hit.qty + 1);
      else {
        var o = byId[id];
        a.push({ id: String(id), qty: 1, at: o && Number(o.price) > 0 ? { price: Number(o.price), day: today() } : null });
      }
      write(a); render(); syncBar(); loadCompare(); remember(id);
      // An item added before the catalogue arrived used to be stored with no price at
      // all, because byId was empty. Ask for the catalogue now and fill the record in
      // when it lands: the item is never held back, and it never keeps a blank price.
      if (!Object.keys(byId).length) {
        loadCatalogue().then(function () {
          var o2 = byId[id];
          if (!o2 || !(Number(o2.price) > 0)) return;
          var a2 = read();
          for (var k = 0; k < a2.length; k++) {
            if (a2[k].id === String(id) && !a2[k].at) { a2[k].at = { price: Number(o2.price), day: today() }; write(a2); render(); }
          }
        });
      }
    },
    setQty: function (id, qty) {
      var a = read().map(function (x) { return x.id === id ? { id: x.id, qty: Math.max(1, Math.min(99, qty)), at: x.at } : x; });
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
  // The catalogue is 3.1 MB (554 KB brotli) and only the list bar needs it, yet every
  // visitor downloaded and parsed it at 219 ms - inside the window where the first
  // picture is trying to paint. It is fetched when the browser is idle instead: the
  // data still arrives, just not ahead of the paint.
  var catPromise = null;
  var catState = 'idle'; // idle | loading | ready | failed
  function loadCatalogue() {
    if (catPromise) return catPromise;
    catState = 'loading';

    catPromise = fetch(SRC, { credentials: 'omit' }).then(function (r) { return r.ok ? r.json() : []; })
      .then(function (j) { if (!Object.keys(byId).length) index(j); catState = 'ready'; computeCompare(); render(); return byId; })
      .catch(function () { catState = 'failed'; render(); return byId; });
    return catPromise;
  }
  // The catalogue used to be fetched when the browser went idle, on every page, for a list
  // bar most visitors never open: 1.57 MB compressed (9.39 MB raw) measured on the live
  // site on 29 Dec 2026, on a search page that needed 124 KB of index for its results.
  // It is fetched when the visitor shows they want the list: the first add to the list
  // starts it in the background, and the list page itself starts it on arrival.
  function prefetchForList() { if (!catPromise) loadCatalogue(); }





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

  function today() { return new Date().toISOString().slice(0, 10); }
  function fmtDay(iso) {
    var t = Date.parse(iso + 'T12:00:00');
    if (isNaN(t)) return iso || '';
    try { return new Date(t).toLocaleDateString(LANG === 'ar' ? 'ar' : LANG === 'tr' ? 'tr-TR' : 'en-GB', { day: 'numeric', month: 'short' }); }
    catch (e) { return iso; }
  }
  // What changed since the product joined the list. The saved price is the one the
  // card showed that day, not a catalogue price, and nothing is said when the list
  // predates the record.
  function followLine(it) {
    var at = it.at;
    if (!at || !(at.price > 0)) return '';
    var now = Number(it.offer.price);
    if (!(now > 0)) return '';
    var diff = now - at.price;
    var pct = at.price > 0 ? (diff / at.price) * 100 : 0;
    var tail;
    if (Math.abs(diff) < 0.005) tail = S.sameSince;
    else {
      var amt = money(Math.abs(diff)) + ' ₺';
      var pc = String(Math.abs(pct).toFixed(1)).replace('.', ',');
      tail = (diff > 0 ? S.upSince : S.downSince).replace('{amt}', amt).replace('{pct}', pc);
    }
    var head = S.addedAt.replace('{price}', money(at.price) + ' ₺').replace('{day}', fmtDay(at.day));
    return '<span class="lsince ' + (Math.abs(diff) < 0.005 ? 'flat' : diff > 0 ? 'up' : 'down') + '">' + esc(head) + ' · ' + esc(tail) + '</span>';
  }

  // The same product at other chains, from the shared rule the build uses. The
  // catalogue is fetched once, only when the list has something on it.
  var ALL = null;
  var COMPARE = {};
  var compareAsked = false;
  function loadCompare() {
    if (compareAsked) { computeCompare(); return; }
    if (!read().length || !window.avUnit) return;
    compareAsked = true;
    var api = document.body.getAttribute('data-api') || '';
    fetch(api + '/api/offers.json', { credentials: 'omit' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { ALL = d ? (d.offers || d) : null; computeCompare(); render(); })
      .catch(function () {});
  }
  // Adding from an offer page is the normal path, and that page does not carry the
  // whole catalogue: the saved price is filled in from the feed a moment later. A
  // price is only written when the feed has one, so an item never gets an invented
  // starting price.
  function remember(id) {
    var pending = function () {
      var a = read();
      var hit = a.filter(function (x) { return x.id === id; })[0];
      if (!hit || hit.at) return;
      var o = (ALL || []).filter(function (y) { return y.id === id; })[0] || byId[id];
      if (!o || !(Number(o.price) > 0)) return;
      var b = a.map(function (x) { return x.id === id && !x.at ? { id: x.id, qty: x.qty, at: { price: Number(o.price), day: today() } } : x; });
      write(b); render();
    };
    if (ALL) { pending(); return; }
    var api = document.body.getAttribute('data-api') || '';
    fetch(api + '/api/offers.json', { credentials: 'omit' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d) { ALL = d.offers || d; } pending(); })
      .catch(function () {});
  }

  function computeCompare() {
    COMPARE = {};
    if (!ALL || !window.avUnit) return;
    read().forEach(function (x) {
      // The catalogue record, not the page record. /data/page.json carries only what a
      // card paints and leaves out the pack size, and the shared matcher keys on that
      // size: comparing against the page record matched nothing and the list told
      // every visitor that no other chain carries the item. The page record stays as
      // the fallback for a catalogue that has not arrived yet.
      var o = ALL.filter(function (y) { return y.id === x.id; })[0] || byId[x.id];
      if (!o) return;
      var others = window.avUnit.sameProductElsewhere(ALL, o) || [];
      COMPARE[x.id] = others.map(function (y) {
        var u = window.avUnit.perUnitOf(y);
        var diff = Number(y.price) - Number(o.price);
        return { store: y.store, id: y.id, price: Number(y.price), unit: u, diff: diff, pct: Number(o.price) > 0 ? (diff / Number(o.price)) * 100 : 0 };
      });
    });
  }

  function render() {
    var root = document.getElementById('list-root');
    if (!root) return;
    var items = read().map(function (x) {
      var o = byId[x.id];
      return o ? { offer: o, qty: x.qty, at: x.at } : null;
    }).filter(Boolean);
    // An empty list page had no button and no link on it at all: a visitor who arrived
    // here with nothing saved had exactly one option, the back button. The empty state
    // now carries the way out, to the page the list is filled from.
    if (!items.length && catState !== 'ready' && catState !== 'failed') {
      // An empty list and a list whose prices are still arriving look the same on the page
      // and are not the same thing. Saying "empty" while the catalogue is on its way is how
      // a visitor deletes their own list, and a total drawn before the prices arrive is
      // worse than no total.
      root.innerHTML = '<p class="listempty">' + esc(S.loading || S.empty) + '</p>';
      return;
    }
    if (!items.length && catState === 'failed' && read().length) {
      // The list is not empty, the prices just did not arrive: saying "empty" here would
      // invite a visitor to clear a list they still have.
      root.innerHTML = '<p class="listempty">' + esc(S.unavailable || S.empty) + '</p>';
      return;
    }
    if (!items.length) {
      root.innerHTML = '<p class="listempty">' + S.empty + '</p>'
        + '<p class="listempty-act"><a class="btn" href="' + (LANG === 'ar' ? '/' : '/' + LANG + '/') + '">' + esc(S.browse) + '</a></p>';
      return;
    }

    var rows = items.map(function (it) {
      var o = it.offer;
      var href = (LANG === 'ar' ? '/offer/' : '/' + LANG + '/offer/') + o.id + '/';
      return '<li class="lrow">' +
        '<a class="ltitle" href="' + href + '">' + esc(o.title) + '</a>' +
        '<span class="lstore">' + esc(NAMES[o.store] || o.store) + '</span>' +
        '<span class="lqty"><button class="lstep" type="button" data-dec="' + esc(o.id) + '" aria-label="' + S.less + '">−</button>' +
        '<b>' + it.qty + '</b><button class="lstep" type="button" data-inc="' + esc(o.id) + '" aria-label="' + S.more + '">+</button></span>' +
        '<span class="lprice">' + money(o.price * it.qty) + ' ₺</span>' +
        followLine(it) +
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
    var cmp = '';
    if (window.avUnit && Object.keys(COMPARE).length) {
      cmp = '<h2 class="lh2">' + S.cmpTitle + '</h2>' + items.map(function (it) {
        var list = COMPARE[it.offer.id] || [];
        var head = '<b class="lcmpname">' + esc(it.offer.title) + '</b>';
        if (!list.length) return '<div class="lcmp">' + head + '<p class="lnote">' + S.cmpNone + '</p></div>';
        var body = list.map(function (r) {
          var tail = Math.abs(r.diff) < 0.005 ? S.sameSince
            : (r.diff > 0 ? S.upSince : S.downSince).replace('{amt}', money(Math.abs(r.diff)) + ' ₺').replace('{pct}', String(Math.abs(r.pct).toFixed(1)).replace('.', ','));
          var href = (LANG === 'ar' ? '/offer/' : '/' + LANG + '/offer/') + r.id + '/';
          return '<li><a href="' + href + '">' + esc(NAMES[r.store] || r.store) + '</a>' +
            '<span class="ltotal">' + money(r.price) + ' ₺</span>' +
            (r.unit ? '<span class="lunit">' + money(r.unit.value) + ' ₺/' + r.unit.unit + '</span>' : '') +
            '<span class="lsince ' + (Math.abs(r.diff) < 0.005 ? 'flat' : r.diff > 0 ? 'up' : 'down') + '">' + esc(tail) + '</span></li>';
        }).join('');
        return '<div class="lcmp">' + head + '<ul>' + body + '</ul></div>';
      }).join('');
    }

    root.innerHTML = nudge + '<ul class="llist">' + rows + '</ul>' +
      '<h2 class="lh2">' + S.perChain + '</h2>' + note + '<ul class="lchains">' + trows + '</ul>' + cmp +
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
      prefetchForList();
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

  var onListPage = !!document.getElementById('list-root');
  if (onListPage) prefetchForList();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { render(); syncBar(); loadCompare(); });
  else { render(); syncBar(); loadCompare(); }
})();


