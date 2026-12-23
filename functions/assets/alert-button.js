// /assets/alert-button.js — the way into a price alert from a product page.
//
// The alert page itself is /alerts/ (functions/alerts.js). This script is what puts a
// button on the product page that opens it with the product already filled in.
//
// It is served by a function rather than copied from site/ because build.mjs copies an
// explicit list of asset files, and that list is not mine to edit tonight. A Pages
// Function answers this one path, so the file is new and nothing that is being edited
// elsewhere is touched. functions/_middleware.js adds the <script> tag to product pages,
// which is the one line this needs outside itself.
//
// One button per language section, each carrying its own language and its own product
// text, so switching the page's language in place keeps a button that says the right
// thing and opens a page in the right language. The title, price and pack are read from
// the section's own markup - the numbers the visitor is looking at - so an alert can
// never be about a product the visitor was not shown. The button reuses .btn-compare,
// an existing secondary button, so no stylesheet had to change.
const JS = String.raw`(function () {
  var LANGS = { ar: 1, en: 1, tr: 1, ru: 1, fa: 1, de: 1, fr: 1, es: 1, ur: 1 };
  var ALERT_PAGE = { ar: 1, en: 1, tr: 1, ru: 1 };
  var LABEL = {
    ar: 'نبّهني لو السعر نزل',
    en: 'Tell me if it drops',
    tr: 'Fiyat düşerse haber ver',
    ru: 'Сообщить о снижении',
    fa: 'اگر ارزان شد خبر بده',
    de: 'Sag mir, wenn es billiger wird',
    fr: 'Prévenez-moi si ça baisse',
    es: 'Avísame si baja',
    ur: 'قیمت کم ہو تو بتائیں'
  };

  // "53.799,00" and "1,299.00" and "44,95" are all prices. The decimal separator is the
  // last one, and only when exactly two digits follow it.
  function parsePrice(txt) {
    var s = String(txt || '').replace(/[^\d.,]/g, '');
    if (!s) return 0;
    var dec = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
    var out;
    if (dec > -1 && s.length - dec - 1 === 2) out = s.slice(0, dec).replace(/[.,]/g, '') + '.' + s.slice(dec + 1);
    else out = s.replace(/[.,]/g, '');
    var n = parseFloat(out);
    return isFinite(n) ? n : 0;
  }

  function textOf(el) { return el ? String(el.textContent || '').replace(/[\u2066\u2069]/g, '').trim() : ''; }

  function storeOf(sec) {
    var el = sec.querySelector('.row1 .store') || sec.querySelector('.store');
    if (!el) return '';
    var cls = String(el.className || '').split(/\s+/);
    for (var i = 0; i < cls.length; i++) if (cls[i] && cls[i] !== 'store') return cls[i];
    return '';
  }

  // The pack as the page writes it ("500 Gr.", "1 Kg."). It is what tells a product from
  // the same product in another size, and the alert matching uses it; a section without
  // one falls back to the title alone.
  function unitOf(sec) {
    var dds = sec.querySelectorAll('.facts dd');
    for (var i = 0; i < dds.length; i++) {
      var t = textOf(dds[i]);
      if (/^[\d.,]+\s*(g|gr|kg|ml|cl|l|lt|adet|li|pk|paket)\b/i.test(t)) return t.slice(0, 40);
    }
    return '';
  }

  function addFor(sec) {
    if (!sec || sec.querySelector('[data-alert-link]')) return;
    var lang = sec.getAttribute('data-sec') || document.documentElement.getAttribute('data-lang') || 'ar';
    if (!LANGS[lang]) lang = 'ar';
    var id = document.body.getAttribute('data-offer') || '';
    var title = textOf(sec.querySelector('h1'));
    var price = parsePrice(textOf(sec.querySelector('.offer-price .price-big .num')) || textOf(sec.querySelector('.offer-price')));
    if (!id || !title || !(price > 0)) return;
    var q = '?offer=' + encodeURIComponent(id) + '&title=' + encodeURIComponent(title)
      + '&store=' + encodeURIComponent(storeOf(sec)) + '&unit=' + encodeURIComponent(unitOf(sec))
      + '&price=' + encodeURIComponent(price.toFixed(2));
    var href = (ALERT_PAGE[lang] && lang !== 'ar' ? '/' + lang : '') + '/alerts/' + q;
    var a = document.createElement('a');
    a.className = 'btn-compare';
    a.href = href;
    a.setAttribute('data-alert-link', '1');
    a.textContent = LABEL[lang] || LABEL.en;
    var share = sec.querySelector('.btn-share');
    if (share && share.parentNode) share.parentNode.insertBefore(a, share.nextSibling);
    else (sec.querySelector('.offer-body') || sec).appendChild(a);
  }

  function run() {
    var secs = document.querySelectorAll('.langsec[data-sec]');
    if (secs.length) { for (var i = 0; i < secs.length; i++) addFor(secs[i]); return; }
    var one = document.querySelector('.offer-body');
    if (one) addFor(one);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})();`;

export async function onRequestGet() {
  return new Response(JS, {
    status: 200,
    headers: {
      'content-type': 'application/javascript; charset=utf-8',
      'cache-control': 'public, max-age=300',
    },
  });
}
