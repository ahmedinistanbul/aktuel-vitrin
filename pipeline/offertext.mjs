// The words on an offer page, built only from what the catalogue holds.
//
// A page used to carry a title, a price and a store name: 20-40 words, and nothing on it
// answered "is this a good price", "who is this for" or "does another chain have it
// cheaper". Every sentence below comes from a field we actually read - price, card price,
// unit price, the size, the discount, the category, the chain's own catalogue date, the
// price we saw on earlier days, and the same product in another chain. Where a field is
// missing the sentence is missing: a page never invents a comparison, a price or a claim.
//
// The one thing that is written by hand is the audience line per category, because a
// category is a fact about the product and "who buys it" is a fact about the shopper that
// no catalogue holds. It is a sentence about the category, not about the product.
//
// ONE PACK PER LANGUAGE. Arabic was the first pack and is the shape every other one
// follows: the same eleven sentences, the same keys, the same fields feeding them. A
// language without a pack gets no text at all and keeps the short sentence its page
// already carries - never a half-translated paragraph, and never Arabic prose on a
// Turkish page.
//
// TURKISH TAKES NO SUFFIX AFTER A VALUE. Turkish marks the case on the noun, and vowel
// harmony decides which suffix a store name takes ("Rossmann'da" but "Migros'ta"), so a
// template that glues a suffix onto an inserted name is wrong for half the catalogue.
// Every Turkish sentence below keeps the inserted value in a position that takes no
// suffix - "Rossmann rafında", "Rossmann markasından" - so the grammar holds whatever
// the chain or the product is called.

const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

// Prices print with a comma decimal in every language here, because that is how the
// catalogue's own pages print them: 32,50 and not 32.50.
const num = (v) => {
  const x = n(v);
  if (x == null) return null;
  return x.toFixed(2).replace(/\.00$/, '').replace('.', ',');
};

const dayOf = (iso) => {
  const m = String(iso || '').slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return { d: Number(m[3]), m: Number(m[2]) - 1, y: m[1] };
};

const MONTHS = {
  ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
  tr: ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};

// The category as a noun the sentence can name: "the median for personal care", "kişisel
// bakım kategorisinin medyanı". Short, because it sits inside another sentence.
const CAT = {
  ar: {
    'fruits-vegetables': 'خضار وفاكهة', 'meat-deli': 'لحوم وأجبان', 'dairy-breakfast': 'ألبان وفطار',
    'bakery': 'مخبوزات', 'pantry': 'بقالة', 'beverages': 'مشروبات', 'snacks': 'سناكس',
    'frozen': 'مجمدات', 'cleaning': 'منظفات', 'personal-care': 'عناية شخصية', 'baby': 'مستلزمات أطفال',
    'pet': 'مستلزمات حيوانات', 'kitchenware': 'أدوات مطبخ', 'home': 'مستلزمات بيت',
    'electronics': 'إلكترونيات', 'textile': 'منسوجات', 'stationery': 'أدوات مكتبية', 'cosmetics': 'مستحضرات تجميل',
  },
  tr: {
    'fruits-vegetables': 'meyve sebze', 'meat-deli': 'et ve şarküteri', 'dairy-breakfast': 'süt ürünleri ve kahvaltı',
    'bakery': 'fırın', 'pantry': 'temel gıda', 'beverages': 'içecek', 'snacks': 'atıştırmalık',
    'frozen': 'dondurulmuş', 'cleaning': 'temizlik', 'personal-care': 'kişisel bakım', 'baby': 'bebek',
    'pet': 'evcil hayvan', 'kitchenware': 'mutfak gereçleri', 'home': 'ev',
    'electronics': 'elektronik', 'textile': 'tekstil', 'stationery': 'kırtasiye', 'cosmetics': 'kozmetik',
  },
  en: {
    'fruits-vegetables': 'fruit and veg', 'meat-deli': 'meat and deli', 'dairy-breakfast': 'dairy and breakfast',
    'bakery': 'bakery', 'pantry': 'pantry', 'beverages': 'drinks', 'snacks': 'snacks',
    'frozen': 'frozen', 'cleaning': 'cleaning', 'personal-care': 'personal care', 'baby': 'baby',
    'pet': 'pet', 'kitchenware': 'kitchenware', 'home': 'home',
    'electronics': 'electronics', 'textile': 'textiles', 'stationery': 'stationery', 'cosmetics': 'cosmetics',
  },
};

// Who buys this category. A sentence about the category, never about the shopper's own
// basket: no catalogue holds that, and guessing it would be the one invented fact on the
// page. Ends without a full stop; the generator adds one when the pack needs it.
const AUDIENCE = {
  ar: {
    'fruits-vegetables': 'البيت اللي بيطبخ كل يوم وبيشتري الطازة بالأسبوع، مش بالحبة',
    'meat-deli': 'اللي بيجهّز غدا العيلة في البيت وبيشتري اللحمة بالكيلو',
    'dairy-breakfast': 'فطار العيلة: اللبن والجبنة والزبدة اللي بتخلص أسرع من أي حاجة تانية',
    'bakery': 'اللي بيشتري العيش الطازة كل يوم أو يومين',
    'pantry': 'اللي بيجهّز مؤونة الشهر مرة واحدة ويوفّر في الأساسيات',
    'beverages': 'اللي بيشتري الشرب بالكرتونة عشان البيت ما يخلص منه',
    'snacks': 'اللي بيدوّر على حاجة للضيوف أو للمدرسة بسعر أقل من السوبرماركت',
    'frozen': 'اللي بيعتمد على الفريزر في وجبات سريعة وسط الأسبوع',
    'cleaning': 'اللي بيشتري منظفات البيت بالكمية، لأنها بتخلص بسرعة',
    'personal-care': 'اللي بيدوّر على روتين عناية يومي بأقل سعر للوحدة',
    'baby': 'الأمهات اللي بيحسبوا سعر الحفاضة أو الرضعة بالحبة',
    'pet': 'أصحاب الحيوانات اللي بيشتروا أكلهم بالشهر',
    'kitchenware': 'اللي بيجهّز مطبخه أو بيستبدل حاجة بايظة',
    'home': 'اللي بيجهّز البيت أو بينقل شقة جديدة',
    'electronics': 'اللي بيقارن المواصفات والسعر قبل ما يشتري',
    'textile': 'اللي بيشتري هدوم أو مفروشات في وقت التخفيضات',
    'stationery': 'اللي بيجهّز شنطة المدرسة أو مكتب البيت',
    'cosmetics': 'اللي بيدوّر على مستحضر عناية أو مكياج بسعر أقل من الصيدلية',
  },
  tr: {
    'fruits-vegetables': 'her gün yemek yapan ve tazeyi haftalık alan evler',
    'meat-deli': 'aile yemeğini evde hazırlayan ve eti kilosuyla alanlar',
    'dairy-breakfast': 'kahvaltıda süt, peynir ve tereyağı en hızlı biten aileler',
    'bakery': 'ekmeği her gün ya da gün aşırı taze alanlar',
    'pantry': 'aylık erzağı bir kerede alıp temel ürünlerde tasarruf edenler',
    'beverages': 'içeceği koliyle alıp evde eksik etmeyenler',
    'snacks': 'misafir ya da okul için marketten ucuza bir şey arayanlar',
    'frozen': 'hafta içi hızlı yemeklerde dondurucuya güvenenler',
    'cleaning': 'ev temizlik ürünlerini çoklu alanlar, çünkü çabuk bitiyorlar',
    'personal-care': 'günlük bakım rutinini birim fiyatı en düşük üründe arayanlar',
    'baby': 'bebek bezi ya da mamanın adet fiyatını hesaplayan anneler',
    'pet': 'evcil hayvanının mamasını aylık alanlar',
    'kitchenware': 'mutfağını kuran ya da bozulan bir şeyi değiştirenler',
    'home': 'evini kuran ya da yeni eve taşınanlar',
    'electronics': 'satın almadan önce özellikleri ve fiyatı karşılaştıranlar',
    'textile': 'indirim döneminde giysi ya da ev tekstili alanlar',
    'stationery': 'okul çantasını ya da ev ofisini hazırlayanlar',
    'cosmetics': 'bakım ürünü ya da makyajı eczaneden ucuza arayanlar',
  },
  en: {
    'fruits-vegetables': 'households that cook every day and buy fresh produce by the week',
    'meat-deli': 'people who make the family dinner at home and buy meat by the kilo',
    'dairy-breakfast': 'families at breakfast, where milk, cheese and butter run out faster than anything else',
    'bakery': 'people who buy fresh bread every day or every other day',
    'pantry': 'people who stock the month in one trip and save on the basics',
    'beverages': 'people who buy drinks by the case so the house never runs out',
    'snacks': 'people looking for something for guests or school lunches below supermarket price',
    'frozen': 'people who lean on the freezer for quick midweek meals',
    'cleaning': 'people who buy household cleaners in bulk, because they run out fast',
    'personal-care': 'people looking for a daily care routine at the lowest unit price',
    'baby': 'parents who count the price of a nappy or a feed by the unit',
    'pet': 'pet owners who buy their food by the month',
    'kitchenware': 'people setting up a kitchen or replacing something broken',
    'home': 'people furnishing a home or moving into a new flat',
    'electronics': 'people who compare specs and price before buying',
    'textile': 'people buying clothes or bedding in the sales',
    'stationery': 'people filling a school bag or a home desk',
    'cosmetics': 'people looking for a care or make-up product below pharmacy price',
  },
};

// The pack. Every sentence takes one normalised values object and returns text or null;
// null means the sentence is dropped, which is how a page stays honest when a field is
// missing.
const PACK = {
  ar: {
    // Arabic's audience line is already a full phrase in the language's own register, so
    // it needs no lead-in; the other two are noun phrases and name what they answer.
    audiencePrefix: '',
    money: (v) => (num(v) == null ? null : num(v) + ' ليرة'),
    day: (iso) => { const d = dayOf(iso); return d ? `${d.d} ${MONTHS.ar[d.m]} ${d.y}` : null; },
    sep: '، ',
    s: {
      price: (v) => `${v.title} بسعر ${v.money}${v.store ? ` في ${v.store}` : ''}${v.size ? `، عبوة ${v.size}` : ''}.`,
      old: (v) => `السعر قبل التخفيض كان ${v.oldMoney}، والفرق ${v.diffMoney}${v.disc ? ` (خصم ${v.disc}%)` : ''}.`,
      unit: (v) => `سعر الوحدة ${v.unitMoney} لكل ${v.unitName}، وهو الرقم اللي يخليك تقارن عبوة صغيرة بعبوة كبيرة.`,
      unitpos: (v) => (v.diffPct < 0
        ? `سعر الوحدة ده أقل من وسيط ${v.cat} بنحو ${Math.abs(v.diffPct)}%.`
        : `سعر الوحدة ده أعلى من وسيط ${v.cat} بنحو ${v.diffPct}%، فقارنه قبل ما تاخده بالكمية.`),
      others: (v) => `نفس المنتج موجود كمان عند ${v.others}${v.more ? `، وغيرها ${v.more}` : ''}.`,
      cheapest: (v) => (v.cheaper
        ? `أرخصهم ${v.cheapestStore} بـ${v.cheapestMoney}، أي أقل من السعر ده بـ${v.gapMoney}.`
        : 'السعر ده أرخص من كلهم في القراءة الأخيرة.'),
      hist: (v) => `شفناه ${v.reads} مرات من ${v.firstDay || 'أول قراءة'}: أقل سعر ${v.minMoney} وأعلى سعر ${v.maxMoney}.`,
      histnow: () => 'والسعر الحالي هو الأقل اللي شفناه.',
      brand: (v) => `في ${v.brandCount} عرض تاني من ${v.brand} في نفس المتجر، لو بتدور على بديل من نفس الماركة.`,
      source: (v) => `القراءة من كتالوج ${v.store} بتاريخ ${v.readDay}، والسعر بيتغير مع الكتالوج الجديد.`,
    },
  },
  tr: {
    audiencePrefix: 'Kimin için: ',
    money: (v) => (num(v) == null ? null : num(v) + ' TL'),
    day: (iso) => { const d = dayOf(iso); return d ? `${d.d} ${MONTHS.tr[d.m]} ${d.y}` : null; },
    sep: ', ',
    s: {
      price: (v) => `${v.title} — ${v.store ? `${v.store} rafında ` : ''}${v.money}${v.size ? `, paket ${v.size}` : ''}.`,
      old: (v) => `İndirimden önceki fiyat ${v.oldMoney}, fark ${v.diffMoney}${v.disc ? ` (indirim %${v.disc})` : ''}.`,
      unit: (v) => `Birim fiyat ${v.unitMoney}/${v.unitName}: küçük paketle büyük paketi karşılaştırmanın yolu bu.`,
      unitpos: (v) => (v.diffPct < 0
        ? `Birim fiyat ${v.cat} kategorisinin medyanına göre yaklaşık %${Math.abs(v.diffPct)} altında.`
        : `Birim fiyat ${v.cat} kategorisinin medyanına göre yaklaşık %${v.diffPct} üstünde, çoklu almadan önce karşılaştır.`),
      others: (v) => `Aynı ürün başka raflarda da var: ${v.others}${v.more ? ` ve ${v.more} mağaza daha` : ''}.`,
      cheapest: (v) => (v.cheaper
        ? `En ucuzu ${v.cheapestStore}: ${v.cheapestMoney}, yani bu fiyattan ${v.gapMoney} daha düşük.`
        : 'Son okumada bu fiyat hepsinden düşük.'),
      // "20 Aralık 2026'dan bu yana" would take a suffix whose vowel depends on how the
      // year is pronounced (2026'dan, 2027'den), so the date stands in its own clause.
      hist: (v) => (v.firstDay
        ? `İlk okuma ${v.firstDay}, o tarihten bu yana ${v.reads} kez gördük: en düşük ${v.minMoney}, en yüksek ${v.maxMoney}.`
        : `Bu ürünü ${v.reads} kez gördük: en düşük ${v.minMoney}, en yüksek ${v.maxMoney}.`),
      histnow: () => 'Şu anki fiyat, gördüğümüz en düşük fiyat.',
      brand: (v) => `Aynı mağazada ${v.brand} markasından ${v.brandCount} ürün daha var, aynı markadan bir alternatif arıyorsan.`,
      source: (v) => `Fiyat ${v.store} kataloğundan ${v.readDay} tarihinde okundu; yeni katalogla değişir.`,
    },
  },
  en: {
    audiencePrefix: 'Who it suits: ',
    money: (v) => (num(v) == null ? null : num(v) + ' TL'),
    day: (iso) => { const d = dayOf(iso); return d ? `${d.d} ${MONTHS.en[d.m]} ${d.y}` : null; },
    sep: ', ',
    s: {
      price: (v) => `${v.title} costs ${v.money}${v.store ? ` at ${v.store}` : ''}${v.size ? `, pack ${v.size}` : ''}.`,
      old: (v) => `It was ${v.oldMoney} before the reduction, a difference of ${v.diffMoney}${v.disc ? ` (${v.disc}% off)` : ''}.`,
      unit: (v) => `Unit price: ${v.unitMoney} per ${v.unitName}, the number to compare a small pack with a large one.`,
      unitpos: (v) => (v.diffPct < 0
        ? `That unit price is about ${Math.abs(v.diffPct)}% below the median for ${v.cat}.`
        : `That unit price is about ${v.diffPct}% above the median for ${v.cat}, so check it before buying in bulk.`),
      others: (v) => `The same product is also at ${v.others}${v.more ? ` and ${v.more} more stores` : ''}.`,
      cheapest: (v) => (v.cheaper
        ? `${v.cheapestStore} has it cheapest at ${v.cheapestMoney}, ${v.gapMoney} below this price.`
        : 'This is the lowest of them in the last read.'),
      hist: (v) => `We have seen it ${v.reads === 2 ? 'twice' : `${v.reads} times`} since ${v.firstDay || 'the first read'}: lowest ${v.minMoney}, highest ${v.maxMoney}.`,
      histnow: () => 'The current price is the lowest we have seen.',
      brand: (v) => `There are ${v.brandCount} more ${v.brand} offers in the same store, if you want an alternative from the same brand.`,
      source: (v) => `Read from the ${v.store} catalogue on ${v.readDay}; the price changes with the next catalogue.`,
    },
  },
};

export const TEXTLANGS = Object.keys(PACK);

// Every sentence is (text, key). The key lets the caller drop a sentence that another
// page already carries word for word: two pages may share a fact, never a paragraph.
export function offerSentences(o, ctx = {}) {
  const lang = PACK[ctx.lang] ? ctx.lang : 'ar';
  const P = PACK[lang];
  const out = [];
  const add = (key, text) => { if (text) out.push({ key, text }); };
  const store = ctx.storeName || o.store || '';
  const cat = ctx.catName || (CAT[lang] && CAT[lang][o.category]) || o.category || '';
  const price = n(o.price);
  const old = n(o.old_price);
  const disc = n(o.discount_pct);
  const up = o.unit_price && n(o.unit_price.value) ? o.unit_price : null;
  const size = o.unit || o.size_text || null;
  const brand = o.brand || null;
  const v = {
    title: o.title, store, cat, size, brand,
    money: P.money(price),
    oldMoney: P.money(old),
    diffMoney: price && old ? P.money(old - price) : null,
    unitMoney: up ? P.money(up.value) : null,
    unitName: up ? up.unit : null,
    disc: disc ? Math.round(disc) : null,
    readDay: P.day(ctx.readDate) || (ctx.readDate ? String(ctx.readDate) : null),
  };

  if (price) add('price', P.s.price(v));
  // The card price is not repeated here. It is shown by site/cardprice.js with the owner's
  // own label and a sentence that says it is not a discount; a second sentence calling the
  // difference a saving would be a discount claim the card price does not make.
  if (old && price && old > price) add('old', P.s.old(v));
  if (up) {
    add('unit', P.s.unit(v));
    const med = n(ctx.catMedianUnit);
    if (med && up.value > 0) {
      const diff = Math.round(((up.value - med) / med) * 100);
      if (Math.abs(diff) >= 5) add('unitpos', P.s.unitpos({ ...v, diffPct: diff }));
    }
  }
  if (ctx.otherChains && ctx.otherChains.length) {
    const parts = ctx.otherChains.slice(0, 3).map((x) => (lang === 'ar' ? `${x.store} بـ${P.money(x.price)}` : `${x.store} (${P.money(x.price)})`));
    const cheapest = ctx.otherChains.filter((x) => n(x.price)).sort((a, b) => a.price - b.price)[0];
    add('others', P.s.others({
      ...v,
      others: parts.join(P.sep),
      more: ctx.othersCount > 3 ? ctx.othersCount - 3 : 0,
    }));
    if (cheapest && price) {
      add('cheapest', P.s.cheapest({
        ...v,
        cheaper: cheapest.price < price,
        cheapestStore: cheapest.store,
        cheapestMoney: P.money(cheapest.price),
        gapMoney: P.money(price - cheapest.price),
      }));
    }
  }
  if (ctx.history && ctx.history.length >= 2) {
    const prices = ctx.history.map((h) => n(h.price)).filter((x) => x);
    if (prices.length >= 2) {
      const min = Math.min(...prices);
      const max = Math.max(...prices);
      const first = ctx.history[0];
      if (min < max) {
        add('hist', P.s.hist({
          ...v,
          reads: prices.length,
          firstDay: P.day(first.date),
          minMoney: P.money(min),
          maxMoney: P.money(max),
        }));
        if (price && price <= min) add('histnow', P.s.histnow(v));
      }
    }
  }
  if (ctx.brandCount && brand && ctx.brandCount > 1) add('brand', P.s.brand({ ...v, brandCount: ctx.brandCount }));
  if (ctx.audience) {
    const line = (P.audiencePrefix || '') + ctx.audience;
    add('audience', /[.!؟]$/.test(line) ? line : line + '.');
  }
  if (ctx.readDate && store) add('source', P.s.source(v));
  return out;
}

export function offerText(o, ctx = {}) {
  const lang = PACK[ctx.lang] ? ctx.lang : 'ar';
  const audience = ctx.audience || (AUDIENCE[lang] && AUDIENCE[lang][o.category]) || null;
  const sentences = offerSentences(o, { ...ctx, lang, audience });
  const paragraphs = sentences.map((s) => s.text);
  const words = paragraphs.join(' ').split(/\s+/).filter(Boolean).length;
  const missing = [];
  if (!n(o.price)) missing.push('price');
  if (!o.unit_price) missing.push('unit_price');
  if (!o.brand) missing.push('brand');
  if (!o.unit && !o.size_text) missing.push('size');
  if (!ctx.otherChains || !ctx.otherChains.length) missing.push('compare');
  if (!ctx.history || ctx.history.length < 2) missing.push('history');
  return { paragraphs, words, missing, keys: sentences.map((s) => s.key), lang };
}
