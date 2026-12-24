/* The card price. CarrefourSA and Rossmann print a second price that only applies with
   their own loyalty card, and it is not a shelf price: Ahmed's instruction (24 Dec) was
   "publish them, just make it clear", and "show that it is a card price next to it".
   So it is shown beside the price, labelled, and never as a saving or a discount - and
   it never enters a sort, a comparison or a "cheapest" line, because a card price that
   wins a ranking is a price a shopper cannot pay.

   A plain script (window.AVCARD) and a CommonJS module, the same shape as
   site/lexicon.js, so the build and the tests run one table. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AVCARD = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  // The short label, on the card. The Arabic is the owner's own wording.
  var LABEL = {
    ar: 'سعر الكارت',
    en: 'Card price',
    tr: 'Kart fiyatı',
    ru: 'Цена по карте',
    fa: 'قیمت با کارت',
    ur: 'کارڈ قیمت',
    es: 'Precio con tarjeta',
    fr: 'Prix avec carte',
    de: 'Kartenpreis',
  };
  // The full sentence, on the offer page: that is the page someone checks before going
  // to the shop, and a badge alone does not say what the price needs to pay it.
  var SENTENCE = {
    ar: 'سعر الكارت: يُدفع هذا السعر ببطاقة المتجر، وهو ليس عرضاً ولا خصماً.',
    en: "Card price: you pay this with the store's loyalty card. It is not a discount.",
    tr: 'Kart fiyatı: bu fiyat mağaza kartıyla ödenir; indirim değildir.',
    ru: 'Цена по карте: эта цена действует с картой магазина, это не скидка.',
    fa: 'قیمت با کارت: این قیمت با کارت فروشگاه پرداخت می‌شود و تخفیف نیست.',
    ur: 'کارڈ قیمت: یہ قیمت اسٹور کارڈ سے ادا ہوتی ہے، یہ رعایت نہیں۔',
    es: 'Precio con tarjeta: se paga con la tarjeta del supermercado; no es un descuento.',
    fr: "Prix avec carte : ce prix s'obtient avec la carte du magasin, ce n'est pas une remise.",
    de: 'Kartenpreis: dieser Preis gilt mit der Kundenkarte des Marktes und ist kein Rabatt.',
  };

  var esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  // A card price is only worth showing when there is one and it is lower than the price
  // on the shelf. A card price above the price is not a card price.
  function applies(offer) {
    var card = offer && offer.card_price;
    return typeof card === 'number' && isFinite(card) && card > 0 && card < Number(offer.price || 0);
  }

  function label(lang) {
    return LABEL[lang] || LABEL.en;
  }

  function sentence(lang) {
    return SENTENCE[lang] || SENTENCE.en;
  }

  // The line under the price on a card. No saving, no percentage, no discount class:
  // the only classes it carries are its own.
  function cardLine(offer, lang, money) {
    if (!applies(offer)) return '';
    var fmt = typeof money === 'function' ? money : function (v) { return Number(v).toFixed(2); };
    return '<div class="cardprice"><span class="cardprice-label">' + esc(label(lang)) + '</span>'
      + '<span class="cardprice-num">' + esc(fmt(offer.card_price)) + ' \u20ba</span></div>';
  }

  // The sentence on the offer page, with the amount when there is one.
  function pageNote(offer, lang, money) {
    if (!applies(offer)) return '';
    var fmt = typeof money === 'function' ? money : function (v) { return Number(v).toFixed(2); };
    return '<p class="cardprice-note">' + esc(sentence(lang)) + ' <b>' + esc(fmt(offer.card_price)) + ' \u20ba</b></p>';
  }

  return { applies: applies, label: label, sentence: sentence, cardLine: cardLine, pageNote: pageNote, LABEL: LABEL, SENTENCE: SENTENCE };
});
