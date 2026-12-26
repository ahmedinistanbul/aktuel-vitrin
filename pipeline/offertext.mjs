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

const CAT_AR = {
  'fruits-vegetables': 'خضار وفاكهة', 'meat-deli': 'لحوم وأجبان', 'dairy-breakfast': 'ألبان وفطار',
  'bakery': 'مخبوزات', 'pantry': 'بقالة', 'beverages': 'مشروبات', 'snacks': 'سناكس',
  'frozen': 'مجمدات', 'cleaning': 'منظفات', 'personal-care': 'عناية شخصية', 'baby': 'مستلزمات أطفال',
  'pet': 'مستلزمات حيوانات', 'kitchenware': 'أدوات مطبخ', 'home': 'مستلزمات بيت',
  'electronics': 'إلكترونيات', 'textile': 'منسوجات', 'stationery': 'أدوات مكتبية', 'cosmetics': 'مستحضرات تجميل',
};

const AUDIENCE = {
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
};

const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
const tl = (v) => {
  const x = n(v);
  if (x == null) return null;
  const s = x.toFixed(2).replace(/\.00$/, '').replace('.', ',');
  return s + ' ليرة';
};
const day = (iso) => {
  const m = String(iso || '').slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  return `${Number(m[3])} ${months[Number(m[2]) - 1]} ${m[1]}`;
};

// Every sentence is (text, key). The key lets the caller drop a sentence that another
// page already carries word for word: two pages may share a fact, never a paragraph.
export function offerSentences(o, ctx = {}) {
  const out = [];
  const add = (key, text) => { if (text) out.push({ key, text }); };
  const store = ctx.storeName || o.store || '';
  const cat = ctx.catName || CAT_AR[o.category] || o.category || '';
  const price = n(o.price);
  const old = n(o.old_price);
  const disc = n(o.discount_pct);
  const up = o.unit_price && n(o.unit_price.value) ? o.unit_price : null;
  const size = o.unit || o.size_text || null;
  const brand = o.brand || null;

  add('price', price ? `${o.title} بسعر ${tl(price)}${store ? ` في ${store}` : ''}${size ? `، عبوة ${size}` : ''}.` : null);
  // The card price is not repeated here. It is shown by site/cardprice.js with the owner's
  // own label and a sentence that says it is not a discount; a second sentence calling the
  // difference a saving would be a discount claim the card price does not make.
  if (old && price && old > price) {
    add('old', `السعر قبل التخفيض كان ${tl(old)}، والفرق ${tl(old - price)}${disc ? ` (خصم ${Math.round(disc)}%)` : ''}.`);
  }
  if (up) {
    add('unit', `سعر الوحدة ${tl(up.value)} لكل ${up.unit}، وهو الرقم اللي يخليك تقارن عبوة صغيرة بعبوة كبيرة.`);
    const med = n(ctx.catMedianUnit);
    if (med && up.value > 0) {
      const diff = Math.round(((up.value - med) / med) * 100);
      if (Math.abs(diff) >= 5) {
        add('unitpos', diff < 0
          ? `سعر الوحدة ده أقل من وسيط ${cat || 'القسم'} بنحو ${Math.abs(diff)}%.`
          : `سعر الوحدة ده أعلى من وسيط ${cat || 'القسم'} بنحو ${diff}%، فقارنه قبل ما تاخده بالكمية.`);
      }
    }
  }
  if (ctx.otherChains && ctx.otherChains.length) {
    const parts = ctx.otherChains.slice(0, 3).map((x) => `${x.store} بـ${tl(x.price)}`);
    add('others', `نفس المنتج موجود كمان عند ${parts.join('، ')}${ctx.othersCount > 3 ? `، وغيرها ${ctx.othersCount - 3}` : ''}.`);
    const cheapest = ctx.otherChains.filter((x) => n(x.price)).sort((a, b) => a.price - b.price)[0];
    if (cheapest && price) {
      add('cheapest', cheapest.price < price
        ? `أرخصهم ${cheapest.store} بـ${tl(cheapest.price)}، أي أقل من السعر ده بـ${tl(price - cheapest.price)}.`
        : `السعر ده أرخص من كلهم في القراءة الأخيرة.`);
    }
  }
  if (ctx.history && ctx.history.length >= 2) {
    const prices = ctx.history.map((h) => n(h.price)).filter((x) => x);
    if (prices.length >= 2) {
      const min = Math.min(...prices);
      const max = Math.max(...prices);
      const first = ctx.history[0];
      if (min < max) {
        add('hist', `شفناه ${prices.length} مرات من ${day(first.date) || 'أول قراءة'}: أقل سعر ${tl(min)} وأعلى سعر ${tl(max)}.`);
        if (price && price <= min) add('histnow', 'والسعر الحالي هو الأقل اللي شفناه.');
      }
    }
  }
  if (ctx.brandCount && brand && ctx.brandCount > 1) {
    add('brand', `في ${ctx.brandCount} عرض تاني من ${brand} في نفس المتجر، لو بتدور على بديل من نفس الماركة.`);
  }
  if (ctx.audience) add('audience', /[.!؟]$/.test(ctx.audience) ? ctx.audience : ctx.audience + '.');
  if (ctx.readDate && store) {
    add('source', `القراءة من كتالوج ${store} بتاريخ ${day(ctx.readDate) || ctx.readDate}، والسعر بيتغير مع الكتالوج الجديد.`);
  }
  return out;
}

export function offerText(o, ctx = {}) {
  const audience = ctx.audience || AUDIENCE[o.category] || null;
  const sentences = offerSentences(o, { ...ctx, audience });
  const paragraphs = sentences.map((s) => s.text);
  const words = paragraphs.join(' ').split(/\s+/).filter(Boolean).length;
  const missing = [];
  if (!n(o.price)) missing.push('price');
  if (!o.unit_price) missing.push('unit_price');
  if (!o.brand) missing.push('brand');
  if (!o.unit && !o.size_text) missing.push('size');
  if (!ctx.otherChains || !ctx.otherChains.length) missing.push('compare');
  if (!ctx.history || ctx.history.length < 2) missing.push('history');
  return { paragraphs, words, missing, keys: sentences.map((s) => s.key) };
}
