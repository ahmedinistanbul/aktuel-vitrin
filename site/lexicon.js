/* One dictionary for the whole product: site search, category names and Rubi all
   load this file, so "زيت" cannot mean one thing in search and another in the chat.
   It is a plain script (window.AVLEX) and a CommonJS module, so the Worker and the
   browser run the same source.

   Turkish normalisation, token matching and a small Arabic/English -> Turkish
   product vocabulary. The catalogues are Turkish, so a question in Arabic or
   English has to become Turkish tokens before it can be matched at all. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AVLEX = api;
})(typeof self !== 'undefined' ? self : this, function () {
  var TRMAP = { 'ı': 'i', 'ş': 's', 'ğ': 'g', 'ü': 'u', 'ö': 'o', 'ç': 'c', 'â': 'a', 'î': 'i', 'û': 'u' };

  // Memoised: sameToken normalises both sides on every comparison, and the chat
  // compares a whole catalogue against a question, so the same short strings are
  // folded thousands of times in one request.
  var NORM_CACHE = new Map();
  function norm(s) {
    var key = String(s == null ? '' : s);
    var hit = NORM_CACHE.get(key);
    if (hit !== undefined) return hit;
    var out = normUncached(key);
    if (NORM_CACHE.size < 20000) NORM_CACHE.set(key, out);
    return out;
  }
  function normUncached(s) {
    return String(s == null ? '' : s)
      .toLocaleLowerCase('tr')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[ؤئ]/g, 'ء')
      .split('')
      .map(function (c) { return TRMAP[c] || c; })
      .join('')
      .replace(/[\u060c\u061b\u061f\u0640\u066b\u066c]+/g, ' ')
      // Cyrillic was outside this class, so every Russian word normalised to nothing:
      // "вода" became "", no shelf key could match it, and a Russian question fell
      // through to the word index and answered with a different count from the same
      // question in Arabic. The class now covers Cyrillic as it covers Arabic.
      .replace(/[^0-9a-z\u0400-\u04ff\u0600-\u06ff]+/g, ' ')
      .trim();
  }

  function tokens(s) { return norm(s).split(' ').filter(Boolean); }

  var SUFFIX = ['ları', 'leri', 'lar', 'ler', 'nın', 'nin', 'nun', 'nün', 'sı', 'si', 'su', 'sü', 'ı', 'i', 'u', 'ü'];
  function stem(t) {
    if (t.length <= 3) return t;
    for (var i = 0; i < SUFFIX.length; i++) {
      var suf = SUFFIX[i];
      if (t.slice(-suf.length) === suf && t.length - suf.length >= 3) return t.slice(0, t.length - suf.length);
    }
    return t;
  }

  function commonPrefix(a, b) {
    var i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    return i;
  }

  var isLatin = function (t) { return /^[a-z0-9]+$/.test(t); };
  // Arabic attaches its article to the front: الأرز / ارز are the same word.
  var arStrip = function (t) { return t.length > 3 && t.slice(0, 2) === '\u0627\u0644' ? t.slice(2) : t; };

  // Same word when equal, equal after a suffix strip, a Turkish suffix away
  // (süt / sütlü), or identical but for the last letter of a longer word
  // (ayçiçek / ayçiçeği). Prefix and fuzzy rules are Latin-only: in Arabic "زيت"
  // (oil) sits inside "زيتون" (olive), so Arabic compares whole words plus article.
  function sameToken(a, b) {
    if (!a || !b) return false;
    a = norm(a);
    b = norm(b);
    if (a === b) return true;
    var aa = arStrip(a);
    var bb = arStrip(b);
    if (aa === bb) return true;
    var sa = stem(aa);
    var sb = stem(bb);
    if (sa === sb) return true;
    if (!isLatin(sa) || !isLatin(sb)) return false;
    var EXT = ['li', 'lı', 'lu', 'lü', 'siz', 'sız', 'suz', 'süz', 'lik', 'lık', 'ci', 'cı'];
    var longer = sa.length >= sb.length ? sa : sb;
    var shorter = sa.length >= sb.length ? sb : sa;
    for (var e = 0; e < EXT.length; e++) if (shorter.length >= 3 && longer === shorter + EXT[e]) return true;
    var min = Math.min(sa.length, sb.length);
    if (min < 5) return false;
    var cp = commonPrefix(sa, sb);
    return cp >= min - 1 && cp >= 5;
  }

  function hasToken(hayTokens, word) {
    for (var i = 0; i < hayTokens.length; i++) if (sameToken(hayTokens[i], word)) return true;
    return false;
  }

  // Words that carry no product meaning. "Do you have fresh lamb chops?" used to
  // return three deodorants because "fresh" is in "Blade Cool Fresh Deodorant".
  var STOP_LIST = [
    'the', 'and', 'for', 'with', 'you', 'your', 'have', 'has', 'does', 'did', 'are', 'was', 'were', 'what', 'which',
    'how', 'much', 'many', 'price', 'prices', 'cost', 'cheap', 'cheapest', 'cheaper', 'best', 'good', 'great', 'fresh',
    'new', 'big', 'small', 'large', 'pack', 'packs', 'this', 'that', 'week', 'weeks', 'offer', 'offers', 'deal', 'deals',
    'from', 'any', 'there', 'please', 'show', 'tell', 'about', 'buy', 'get', 'want', 'need', 'compare', 'between',
    'one', 'two', 'three', 'litre', 'liter', 'kilo', 'gram', 'lira', 'than', 'more', 'less', 'most', 'also', 'still',
    'في', 'من', 'على', 'هل', 'عند', 'عندكم', 'يوجد', 'كم', 'سعر', 'أسعار', 'اسعار', 'بكم', 'هذا', 'هذه', 'الاسبوع',
    'الأسبوع', 'عرض', 'عروض', 'رخيص', 'أرخص', 'ارخص', 'طازج', 'أفضل', 'افضل', 'أحسن', 'احسن', 'ما', 'ماذا', 'الذي',
    'مع', 'أو', 'او', 'الى', 'إلى', 'عايز', 'أريد', 'اريد', 'متوفر', 'متوفرة', 'نوع', 'منتج', 'منتجات', 'عندك',
    've', 'ile', 'var', 'yok', 'mi', 'mı', 'mu', 'mü', 'bu', 'şu', 'ne', 'kaç', 'kadar', 'fiyat', 'fiyatı', 'ucuz',
    'ucuzu', 'en', 'taze', 'iyi', 'güzel', 'bir', 'iki', 'hafta', 'haftanın', 'indirim', 'indirimli', 'fırsat',
    'fırsatları', 'almak', 'istiyorum', 'lütfen', 'göster', 'hangi', 'daha', 'olan', 'için', 'adet',
    // Where to look is not what to buy: "which store has the cheapest milk" answered
    // the brand "Has", and "cheapest olive oil on the site" lost its phrase to the
    // trailing "on the site".
    'store', 'stores', 'shop', 'shops', 'site', 'sites', 'online', 'مافي', 'عاوز',
    'الموقع', 'موقع', 'السوق', 'سوق', 'مافيش', 'عايزة',
  ];
  var STOP = {};
  STOP_LIST.forEach(function (w) { STOP[norm(w)] = 1; });
  function isStop(t) { return !!STOP[t]; }

  // Arabic and English product words -> the Turkish tokens that actually appear in
  // the titles. Small on purpose: these are the words a shopper asks with.
  var LEX = [
    { q: ['sunflower oil', 'sunflower', 'oil', 'زيت عباد الشمس', 'زيت دوار الشمس', 'زيت', 'روغن', 'aceite', 'تیل'], tr: ['ayçiçek', 'yağ'] },
    { q: ['olive oil', 'زيت زيتون'], tr: ['zeytinyağı', 'zeytin'] },
    // A television is a big-ticket item in every catalogue and the Arabic word for it
    // was missing, so "هل عندكم تلفزيون" answered "no match" while five TVs were on sale.
    { q: ['tv', 'television', 'televizyon', 'تلفزيون', 'تلفاز', 'شاشة'], tr: ['tv', 'televizyon'] },
    { q: ['rice', 'أرز', 'رز', 'برنج', 'arroz', 'چاول'], tr: ['pirinç'] },
    { q: ['tea', 'شاي', 'چای', 'té', 'te', 'چائے'], tr: ['çay'] },
    { q: ['coffee', 'قهوة', 'بن'], tr: ['kahve'] },
    { q: ['milk', 'حليب', 'لبن', 'شیر', 'leche', 'دودھ'], tr: ['süt'] },
    { q: ['cat food', 'cat', 'قطة', 'طعام القطط', 'أكل القطط'], tr: ['kedi'] },
    { q: ['dog food', 'dog', 'كلب', 'طعام الكلاب'], tr: ['köpek'] },
    { q: ['pet food', 'طعام الحيوانات'], tr: ['mama'] },
    { q: ['cheese', 'جبن', 'جبنة', 'پنیر', 'queso', 'پنیر'], tr: ['peynir'] },
    { q: ['yogurt', 'yoghurt', 'زبادي', 'روب'], tr: ['yoğurt'] },
    { q: ['butter', 'زبدة', 'کره', 'mantequilla', 'مکھن'], tr: ['tereyağı', 'tereyağ'] },
    { q: ['chicken', 'دجاج', 'فراخ', 'مرغ', 'pollo', 'مرغی'], tr: ['tavuk', 'piliç'] },
    { q: ['meat', 'beef', 'لحم', 'لحمة'], tr: ['et', 'dana', 'kıyma'] },
    { q: ['lamb', 'لحم خروف', 'ضاني', 'خروف'], tr: ['kuzu'] },
    { q: ['egg', 'eggs', 'بيض', 'تخم مرغ', 'تخم‌مرغ', 'huevos', 'huevo', 'انڈے'], tr: ['yumurta'] },
    { q: ['bread', 'خبز'], tr: ['ekmek'] },
    { q: ['sugar', 'سكر', 'شکر', 'azúcar', 'azucar', 'چینی'], tr: ['şeker'] },
    { q: ['salt', 'ملح'], tr: ['tuz'] },
    { q: ['flour', 'طحين', 'دقيق'], tr: ['un'] },
    { q: ['pasta', 'spaghetti', 'معكرونة', 'مكرونة'], tr: ['makarna', 'spagetti'] },
    { q: ['tomato', 'tomatoes', 'طماطم', 'بندورة'], tr: ['domates'] },
    { q: ['cucumber', 'خيار'], tr: ['salatalık', 'hıyar'] },
    { q: ['potato', 'potatoes', 'بطاطس', 'بطاطا'], tr: ['patates'] },
    { q: ['onion', 'بصل'], tr: ['soğan'] },
    { q: ['banana', 'موز'], tr: ['muz'] },
    { q: ['apple', 'تفاح'], tr: ['elma'] },
    { q: ['orange', 'برتقال'], tr: ['portakal'] },
    { q: ['lemon', 'ليمون'], tr: ['limon'] },
    { q: ['juice', 'عصير'], tr: ['meyve suyu', 'nektar'] },
    { q: ['cola', 'كولا'], tr: ['cola', 'kola'] },
    { q: ['chocolate', 'شوكولاتة', 'شكولاتة'], tr: ['çikolata'] },
    { q: ['biscuit', 'cookies', 'بسكويت'], tr: ['bisküvi', 'kraker', 'biskrem'] },
    { q: ['honey', 'عسل'], tr: ['bal'] },
    { q: ['olives', 'olive', 'زيتون'], tr: ['zeytin'] },
    { q: ['detergent', 'منظف', 'مسحوق غسيل'], tr: ['deterjan', 'çamaşır'] },
    { q: ['shampoo', 'شامبو'], tr: ['şampuan'] },
    { q: ['diapers', 'diaper', 'nappy', 'حفاضات', 'حفاض'], tr: ['bebek bezi', 'külot bez'] },
    { q: ['toilet paper', 'tissues', 'مناديل', 'مناديل ورقية'], tr: ['tuvalet kağıdı', 'kağıt havlu', 'peçete'] },
    { q: ['ice cream', 'آيس كريم', 'بوظة'], tr: ['dondurma'] },
    { q: ['frozen', 'مجمد', 'مجمدات'], tr: ['donuk', 'dondurulmuş'] },
    { q: ['sausage', 'sausages', 'سجق', 'نقانق'], tr: ['sosis', 'sucuk'] },
    { q: ['cereal', 'كورن فليكس'], tr: ['gevrek', 'müsli', 'granola'] },
    { q: ['bleach', 'كلور', 'مبيض'], tr: ['çamaşır suyu'] },
    { q: ['deodorant', 'مزيل عرق'], tr: ['deodorant', 'roll on'] },
    { q: ['water', 'ماء', 'مياه'], tr: ['su', 'içme suyu'] },
    { q: ['semolina', 'سميد'], tr: ['irmik'] },
    { q: ['lentils', 'عدس'], tr: ['mercimek'] },
    { q: ['chickpeas', 'حمص'], tr: ['nohut'] },
    { q: ['beans', 'فاصوليا', 'فول'], tr: ['fasulye', 'bakla'] },
    { q: ['nuts', 'almond', 'hazelnut', 'مكسرات', 'لوز', 'بندق'], tr: ['fındık', 'badem', 'antep'] },
    { q: ['jam', 'مربى'], tr: ['reçel'] },
    { q: ['mayonnaise', 'مايونيز'], tr: ['mayonez'] },
    { q: ['ketchup', 'كاتشب'], tr: ['ketçap'] },
    { q: ['tuna', 'تونة'], tr: ['ton'] },
    { q: ['baby', 'طفل', 'بيبي'], tr: ['bebek'] },
    { q: ['razor', 'شفرات', 'ماكينة حلاقة'], tr: ['jilet', 'tıraş'] },
    { q: ['toothpaste', 'معجون اسنان', 'معجون أسنان'], tr: ['diş macunu'] },
    { q: ['soap', 'صابون'], tr: ['sabun'] },
    { q: ['towel', 'منشفة', 'فوطة'], tr: ['havlu'] },
  ];

  function phraseIn(hayTokens, phraseTokens) {
    for (var i = 0; i + phraseTokens.length <= hayTokens.length; i++) {
      var all = true;
      for (var k = 0; k < phraseTokens.length; k++) if (!sameToken(phraseTokens[k], hayTokens[i + k])) { all = false; break; }
      if (all) return true;
    }
    return false;
  }

  // Turkish words to search for, from the question's own words.
  function lexiconKeywords(text) {
    var qt = tokens(text);
    var out = [];
    if (!qt.length) return out;
    for (var i = 0; i < LEX.length; i++) {
      for (var j = 0; j < LEX[i].q.length; j++) {
        var pt = tokens(LEX[i].q[j]);
        if (pt.length && phraseIn(qt, pt)) {
          for (var k = 0; k < LEX[i].tr.length; k++) if (out.indexOf(LEX[i].tr[k]) === -1) out.push(LEX[i].tr[k]);
          break;
        }
      }
    }
    return out;
  }

  // ---- search ranking ----------------------------------------------------
  // A shopper searching "süt" means milk, not a bra, and "حليب" means milk, not a
  // hair serum. The score is: whole-word match in the title first, dictionary word
  // next, food above clothing and cosmetics, known traps demoted, and the discount
  // as the last tiebreak rather than the first sort key.
  var FOOD = { 'fruits-vegetables': 1, 'meat-deli': 1, 'dairy-breakfast': 1, bakery: 1, frozen: 1, pantry: 1, snacks: 1, drinks: 1, 'ready-food': 1 };
  var TRAP = ['therapy', 'mask', 'serum', 'şampuan', 'sampuan', 'krem', 'losyon', 'saç', 'sac', 'fön', 'fon',
    'roll on', 'deodorant', 'parfüm', 'parfum', 'çamaşır', 'camasir', 'deterjan', 'yumuşatıcı', 'yumusatici',
    'temizleyici', 'sütyen', 'sutyen', 'çorap', 'corap', 'tayt', 'gömlek', 'gomlek', 'pantolon', 'elbise',
    'oyuncak', 'süpriz', 'supriz', 'kafalar', 'çikolata', 'cikolata', 'gofret', 'kraker', 'bisküvi', 'biskuvi',
    'şekerleme', 'sekerleme', 'candy', 'toy'];

  // Turkish writes its compounds with a space, so "süt" is a token inside "süt
  // mısır" (sweetcorn) exactly as it is in "süt" (milk). A search for milk must not
  // return canned corn: these are the compounds we know where a query word names
  // something else. The list is the honest limit of the rule.
  var COMPOUND = ['sut misir', 'sut tozu', 'sutlac', 'sutlu kahve', 'sutlu cikolata', 'sut receli', 'sut dilimi', 'sut muhallebi'];
  function inCompound(tok, j) {
    var pairs = [];
    if (j + 1 < tok.length) pairs.push(tok[j] + ' ' + tok[j + 1]);
    if (j > 0) pairs.push(tok[j - 1] + ' ' + tok[j]);
    for (var i = 0; i < pairs.length; i++) if (COMPOUND.indexOf(pairs[i]) !== -1) return true;
    return false;
  }

  // A hair product is not milk: "Morfose Milk Therapy" and "Elidor Fön Sütü" are
  // not a worse milk, they are not milk at all. Words that change what the product
  // is exclude the offer outright; food words only demote it.
  var HARD_TRAP = ['therapy', 'mask', 'serum', 'şampuan', 'sampuan', 'krem', 'losyon', 'saç', 'sac', 'fön', 'fon',
    'roll on', 'deodorant', 'parfüm', 'parfum', 'çamaşır', 'camasir', 'deterjan', 'yumuşatıcı', 'yumusatici',
    'temizleyici', 'sütyen', 'sutyen', 'çorap', 'corap', 'tayt', 'gömlek', 'gomlek', 'pantolon', 'elbise',
    'oyuncak', 'süpriz', 'supriz', 'diş macunu', 'dis macunu', 'diş fırçası', 'dis fircasi', 'sabun', 'duş jeli', 'dus jeli'];

  function scoreOffer(query, offer, catName) {
    var words = tokens(query).filter(function (w) { return w.length > 2 && !isStop(w); })
      .concat(lexiconKeywords(query).map(norm));
    if (!words.length) return 0;
    var title = String(offer.title || '');
    var titleTok = tokens(title);
    var hay = tokens(title + ' ' + (offer.brand || '') + ' ' + (catName || offer.category || ''));
    var qn = norm(query);
    var score = 0, hits = 0;
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      var isExact = false, vetoed = false;
      for (var j = 0; j < titleTok.length; j++) {
        if (titleTok[j] !== w) continue;
        if (inCompound(titleTok, j)) { vetoed = true; continue; }
        isExact = true; break;
      }
      if (vetoed && !isExact) continue;
      if (isExact) { score += 6; hits++; }
      else if (hasToken(hay, w)) { score += 2; hits++; }
    }
    if (!hits) return 0;
    score += FOOD[offer.category] ? 3 : -4;
    var hayText = ' ' + norm(title + ' ' + (offer.brand || '')) + ' ';
    for (var h = 0; h < HARD_TRAP.length; h++) {
      var ht = norm(HARD_TRAP[h]);
      if (ht && hayText.indexOf(' ' + ht) !== -1 && qn.indexOf(ht) === -1) return 0;
    }
    for (var t = 0; t < TRAP.length; t++) {
      var tr = norm(TRAP[t]);
      if (tr && hayText.indexOf(' ' + tr) !== -1 && qn.indexOf(tr) === -1) { score -= 8; break; }
    }
    return score + (offer.discount_pct || 0) / 100;
  }

  // Product words shorter than the three-letter floor the chat's word picker applies.
  // Turkish says water as "su" and meat as "et": under a bare floor, "su" produced no
  // content word at all and the chat answered "what should I find for you?" while
  // "water" answered 58 offers. The floor stays for everything else, so "ne", "de" and
  // "ya" are still dropped; a two-letter word earns its place only by being a product
  // name the lexicon already knows.
  var SHORT_PRODUCTS = {};
  LEX.forEach(function (e) {
    [].concat(e.q || [], e.tr || []).forEach(function (w) {
      var t = norm(w);
      if (t.length === 2 && t.indexOf(' ') < 0) SHORT_PRODUCTS[t] = 1;
    });
  });
  function isShortProduct(t) { return !!SHORT_PRODUCTS[norm(String(t || ''))]; }

  // Whether a single word the shopper typed can be what the question is about.
  // Folding is what makes this delicate: "şu" (this) folds onto "su" (water), so the
  // folded token is a stopword and a product name at the same time. The raw spelling
  // decides - a question that wrote "şu" is pointing at something, a question that
  // wrote "su" is asking for water. Everything else keeps the three-letter floor, which
  // is what drops "ne", "de" and "ya".
  function isContentToken(tok) {
    var raw = String(tok || '').toLowerCase();
    var f = norm(raw);
    if (!f) return false;
    if (f.length >= 3) return !STOP[f];
    if (isShortProduct(f)) return raw === f;
    return false;
  }

  return { norm: norm, tokens: tokens, sameToken: sameToken, hasToken: hasToken, isStop: isStop, isShortProduct: isShortProduct, isContentToken: isContentToken, lexiconKeywords: lexiconKeywords, expandQuery: lexiconKeywords, scoreOffer: scoreOffer, LEX: LEX };
});

