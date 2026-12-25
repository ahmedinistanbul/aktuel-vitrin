// Basket builder: the model reads the shopper's words, the code picks the items.
// Every item and price comes from the current snapshot; nothing is invented.

export const MODEL = '@cf/mistralai/mistral-small-3.1-24b-instruct';

const GROUPS = {
  protein: ['meat-deli'],
  dairy: ['dairy-breakfast'],
  produce: ['fruits-vegetables'],
  pantry: ['pantry', 'bakery', 'frozen'],
  snacks: ['snacks', 'supplements'],
  drinks: ['drinks'],
  household: ['cleaning', 'paper', 'personal-care'],
};

const GROUP_LABEL = {
  protein: { ar: 'اللحوم', en: 'meat', tr: 'et', de: 'Fleisch', fr: 'viande', es: 'carne', fa: 'گوشت', ur: 'گوشت' },
  dairy: { ar: 'الألبان', en: 'dairy', tr: 'süt ürünleri', de: 'Milchprodukte', fr: 'produits laitiers', es: 'lácteos', fa: 'لبنیات', ur: 'ڈیری' },
  produce: { ar: 'الخضار والفواكه', en: 'fruit and veg', tr: 'meyve sebze', de: 'Obst und Gemüse', fr: 'fruits et légumes', es: 'frutas y verduras', fa: 'میوه و سبزی', ur: 'پھل اور سبزی' },
  pantry: { ar: 'المواد الأساسية', en: 'pantry staples', tr: 'temel gıda', de: 'Vorräte', fr: 'épicerie', es: 'despensa', fa: 'خواروبار', ur: 'بنیادی اشیاء' },
  snacks: { ar: 'السناكس', en: 'snacks', tr: 'atıştırmalık', de: 'Snacks', fr: 'snacks', es: 'aperitivos', fa: 'تنقلات', ur: 'اسنیکس' },
  drinks: { ar: 'المشروبات', en: 'drinks', tr: 'içecek', de: 'Getränke', fr: 'boissons', es: 'bebidas', fa: 'نوشیدنی', ur: 'مشروبات' },
  household: { ar: 'التنظيف', en: 'cleaning', tr: 'temizlik', de: 'Reinigung', fr: 'entretien', es: 'limpieza', fa: 'نظافت', ur: 'صفائی' },
  bakery: { ar: 'المخبوزات', en: 'bakery', tr: 'fırın', de: 'Backwaren', fr: 'boulangerie', es: 'panadería', fa: 'نان', ur: 'بیکری' },
  cleaning: { ar: 'التنظيف', en: 'cleaning', tr: 'temizlik', de: 'Reinigung', fr: 'entretien', es: 'limpieza', fa: 'نظافت', ur: 'صفائی' },
  paper: { ar: 'الورقيات', en: 'paper', tr: 'kağıt', de: 'Papier', fr: 'papier', es: 'papel', fa: 'کاغذ', ur: 'کاغذ' },
  personal: { ar: 'العناية الشخصية', en: 'personal care', tr: 'kişisel bakım', de: 'Körperpflege', fr: 'soins', es: 'cuidado personal', fa: 'مراقبت شخصی', ur: 'ذاتی دیکھ بھال' },
  treats: { ar: 'الحلويات', en: 'treats', tr: 'atıştırmalık', de: 'Süßes', fr: 'plaisirs', es: 'dulces', fa: 'تنقلات', ur: 'اسنیکس' },
};

// The basket is a grocery plan, not a knapsack. It used to take the biggest
// discounts that fit, so a 2000 TL month for one person came back as two Lindt
// bars, peanut butter and smoked mussels: it spent the budget on treats and never
// bought bread, eggs, rice or oil. What a household actually buys, in the order a
// shopper fills the trolley, decides the basket now, and treats get what is left.
// The snapshot does not always carry a parsed size, so the unit text is read as a
// fallback: a shelf of "500 gr" and "1 L" products is a shelf of sizes either way.
const UNIT_RE = /(\d+(?:[.,]\d+)?)\s*(kg|gr|g|lt|l|ml|cl|adet|li)\b/i;
function sizeOf(o) {
  const s = o.size || {};
  if (s.grams || s.litres || s.pieces) return s;
  const m = UNIT_RE.exec(String(o.unit || '') + ' ' + String(o.title || ''));
  if (!m) return {};
  const v = Number(String(m[1]).replace(',', '.'));
  const u = m[2].toLowerCase();
  if (u === 'kg') return { grams: v * 1000 };
  if (u === 'gr' || u === 'g') return { grams: v };
  if (u === 'lt' || u === 'l') return { litres: v };
  if (u === 'ml') return { litres: v / 1000 };
  if (u === 'cl') return { litres: v / 100 };
  return { pieces: v };
}
const grams = (o) => Number(sizeOf(o).grams || 0);
const litres = (o) => Number(sizeOf(o).litres || 0);
const pieces = (o) => Number(sizeOf(o).pieces || 0);
// Turkish letters fold to ASCII before a product name is matched: the catalogue
// writes "ÇİPSİ" and "Çıtır" in the same shelf, and a plain /cips/ missed both.
const FOLD = { 'İ': 'i', 'I': 'i', 'ı': 'i', 'Ş': 's', 'ş': 's', 'Ğ': 'g', 'ğ': 'g', 'Ü': 'u', 'ü': 'u', 'Ö': 'o', 'ö': 'o', 'Ç': 'c', 'ç': 'c' };
const fold = (t) => String(t || '').replace(/[İIıŞşĞğÜüÖöÇç]/g, (c) => FOLD[c] || c).toLowerCase();

// A word in a product name is not a product. "Süpriz Yumurta" is a chocolate egg,
// "Tavuk Göğsü" is a pudding, "Pirinç Patlağı" is a snack and "Çizi Peynir" is a
// cracker: matching the word alone filled a grocery basket with all four. Each line
// says what it is and what it is not, and the size has to be a size a household buys.
const PLAN_LINES = [
  { key: 'bread', group: 'bakery', cats: ['bakery'], qty: 8, min: 'day',
    test: (o) => /ekmek|pide|simit|lavas/.test(fold(o.title)) && !/bruschette|kizartilmis|cubuk|kraker|galeta|burger/.test(fold(o.title)) && (grams(o) >= 200 || pieces(o) >= 2 || (!grams(o) && !pieces(o))) },
  { key: 'egg', group: 'dairy', cats: ['dairy-breakfast'], qty: 4, min: 'day',
    // A holder is not the eggs: "Gondol System Yumurta Kutusu 30lu" was picked as the
    // eggs of a four-person basket. The words that name a container take it out.
    test: (o) => /yumurta/.test(fold(o.title)) && !/cikolata|supriz|surpriz|kafalar|toybox|jelly|schok|ozmo|draje|oyuncak|kutusu|kabi|tutucu|viyol|saklama/.test(fold(o.title)) && (pieces(o) >= 6 || grams(o) >= 200) },
  { key: 'milk', group: 'dairy', cats: ['dairy-breakfast'], qty: 8, min: 'day',
    test: (o) => /sut/.test(fold(o.title)) && !/ayran|yogurt|burger|cikolata|kek|biskuvi|dondurma|puding|krem|sabun/.test(fold(o.title)) && litres(o) >= 0.5 },
  { key: 'cheese', group: 'dairy', cats: ['dairy-breakfast'], qty: 4, min: 'day',
    test: (o) => /labne|beyaz peynir|kasar|tulum peynir|lor peynir|ezine|cokelek|suzme peynir|hellim|gravyer|mozzarella|cheddar|dil peyniri|ucgen peynir/.test(fold(o.title)) && !/cizi|citir|doritos|ruffles|parti|cips|cerez|aromali|sos/.test(fold(o.title)) && grams(o) >= 150 },
  { key: 'yogurt', group: 'dairy', cats: ['dairy-breakfast'], qty: 4, min: 'week',
    test: (o) => /yogurt/.test(fold(o.title)) && !/cips|aromas|misir patlagi|cerez/.test(fold(o.title)) && grams(o) >= 400 },
  { key: 'produce', group: 'produce', cats: ['fruits-vegetables'], qty: 4, min: 'day',
    test: (o) => /kuru sogan|patates|domates salca|salca|konserve|bezelye/.test(fold(o.title)) && !/corba|cerez|cips|aromali|ketcap/.test(fold(o.title)) },
  { key: 'chicken', group: 'protein', cats: ['meat-deli', 'frozen'], qty: 4, min: 'day',
    test: (o) => /tavuk|pilic|hindi/.test(fold(o.title)) && !/corba|suyu|gogsu|salam|sosis|sucuk|kofte|nugget|dondurma|puding|krem|bulyon/.test(fold(o.title)) && grams(o) >= 400 },
  { key: 'deli', group: 'protein', cats: ['meat-deli'], qty: 2, min: 'week',
    test: (o) => /salam|sosis|sucuk|pastirma|kiyma/.test(fold(o.title)) && !/corba|pizza|borek/.test(fold(o.title)) && grams(o) >= 50 },
  { key: 'pasta', group: 'pantry', cats: ['pantry'], qty: 4, min: 'week',
    test: (o) => /makarna|sehriye|eriste/.test(fold(o.title)) && grams(o) >= 400 },
  { key: 'rice', group: 'pantry', cats: ['pantry'], qty: 2, min: 'week',
    test: (o) => /pirinc/.test(fold(o.title)) && !/patlagi|unu|fusilli|risoni|elbow|cips|cerez/.test(fold(o.title)) && grams(o) >= 500 },
  { key: 'legume', group: 'pantry', cats: ['pantry'], qty: 2, min: 'week',
    test: (o) => /mercimek|nohut|kuru fasulye|barbunya|bulgur/.test(fold(o.title)) && !/corba|cabuk|anali/.test(fold(o.title)) && grams(o) >= 400 },
  { key: 'oil', group: 'pantry', cats: ['pantry'], qty: 2, min: 'week',
    test: (o) => /aycicek yag|zeytinyag/.test(fold(o.title)) && !/sardalya|zeytinyagli|salata/.test(fold(o.title)) && litres(o) >= 0.7 },
  { key: 'water', group: 'drinks', cats: ['drinks'], qty: 8, min: 'day',
    test: (o) => /(^|\s)su(\s|$)/.test(fold(o.title)) && !/maden|aromali|cay|icecek|sabun|krem|kolonya|sampuan|sut/.test(fold(o.title)) && litres(o) >= 1 },
  { key: 'sugar', group: 'pantry', cats: ['pantry'], qty: 1, min: 'month',
    test: (o) => /toz seker|kup seker|pudra seker/.test(fold(o.title)) && !/vanilin|vanilya|sert seker|polo|susu|draje|cikolata/.test(fold(o.title)) && grams(o) >= 400 },
  { key: 'flour', group: 'pantry', cats: ['pantry'], qty: 1, min: 'month',
    test: (o) => /(^|\s)un(\s|$)/.test(fold(o.title)) && !/makarna|sirke|corba|unu|sut|krem/.test(fold(o.title)) && grams(o) >= 500 },
  { key: 'paste', group: 'pantry', cats: ['pantry', 'fruits-vegetables'], qty: 1, min: 'month',
    test: (o) => /salca/.test(fold(o.title)) && grams(o) >= 300 },
  { key: 'clean', group: 'cleaning', cats: ['cleaning'], qty: 1, min: 'month',
    test: (o) => /deterjan|camasir suyu|bulasik|yumusatici|cop torbasi|yuzey temiz/.test(fold(o.title)) && !/sunger|ipi|firca|masrapa|kova|eldiven|tutucu/.test(fold(o.title)) },
  { key: 'paper', group: 'paper', cats: ['paper'], qty: 1, min: 'month',
    test: (o) => /tuvalet kagidi|kagit havlu|pecete/.test(fold(o.title)) && (pieces(o) >= 6 || grams(o) >= 200) },
  { key: 'care', group: 'personal', cats: ['personal-care'], qty: 1, min: 'month',
    test: (o) => /dis macunu|sampuan|dus jeli|sabun|deodorant/.test(fold(o.title)) && (litres(o) >= 0.25 || grams(o) >= 100) },
];

// Treats never take a slot of their own: they are bought from what is left after
// the food and the household part are in the trolley.
const TREATS = { group: 'treats', cats: ['snacks'], test: (o) => /cikolata|biskuvi|cips|gofret|kraker|kek|dondurma/.test(fold(o.title)) };

const PERIOD_ORDER = { day: 0, week: 1, month: 2 };
// qty is per person per month; a week is a quarter of it, a day a thirtieth.
const PERIOD_SCALE = { day: 1 / 30, week: 1 / 4, month: 1 };
const MAX_ITEMS = 36;

// A scent is not an ingredient. "Sera Çöp Torbası Büzgülü Büyük Limon" was filed
// under fruit and vegetables because the name carries "Limon", and it turned up in
// the vegetable group of the basket. The word that names the product decides, and
// these are the words that name a household product.
const NONFOOD_TITLE = /(çöp torbası|buzdolabı poşeti|poşet|deterjan|çamaşır suyu|bulaşık|yumuşatıcı|şampuan|duş jeli|diş macunu|diş fırçası|deodorant|parfüm|kolonya|krem|losyon|hijyenik ped|ıslak mendil|tuvalet kağıdı|kağıt havlu|peçete)/i;
function categoryOf(o) {
  const cat = String(o.category || '');
  if (FOOD_CATS.has(cat) && NONFOOD_TITLE.test(String(o.title || ''))) {
    const t = String(o.title || '');
    if (/tuvalet kağıdı|kağıt havlu|peçete/i.test(t)) return 'paper';
    if (/şampuan|duş jeli|diş macunu|diş fırçası|deodorant|parfüm|kolonya|krem|losyon|hijyenik ped|ıslak mendil/i.test(t)) return 'personal-care';
    return 'cleaning';
  }
  return cat;
}

// A grocery basket is not a beauty counter. A 2000 TL monthly basket spent 1,100 TL of
// it on mascara, two lipsticks and a tinted moisturiser, because the fill loop takes the
// biggest discount in the catalogue and make-up carries the biggest ones. The shelf word
// list is the catalogue's own, so nothing here has to guess a category.
const COSMETIC = /(maskara|mascara|rimel|\bruj\b|lip ?gloss|allık|allik|fondoten|fondöten|kapatıcı|oje|parfüm|parfum|makyaj|bronzlaştırıcı|bronzlastirici|pudra|eyeliner|kajal|göz kalemi|kalem far|highlighter|kontür|tinted moistur|bb krem|cc krem)/i;
const isCosmetic = (o) => o.category === 'personal-care' && COSMETIC.test(String(o.title || ''));
// Food fills a food budget first; cleaning and paper come after it, not before.
const FOOD_CATS = new Set(['fruits-vegetables', 'meat-deli', 'dairy-breakfast', 'bakery', 'frozen', 'pantry', 'snacks', 'drinks', 'ready-food']);

// Only food and household categories can go in a basket. Clothing, toys, pets,
// home goods, supplements and uncategorised items are browse-only.
const BASKET_CATS = new Set(['fruits-vegetables', 'meat-deli', 'dairy-breakfast', 'bakery', 'frozen', 'pantry', 'snacks', 'drinks', 'cleaning', 'paper', 'personal-care', 'ready-food']);

// Product type, separate from the browse category, used for basket grouping.
const TYPE_OF = {
  'fruits-vegetables': 'produce', 'meat-deli': 'protein', 'dairy-breakfast': 'dairy', bakery: 'bakery',
  frozen: 'frozen', pantry: 'pantry', snacks: 'snack', drinks: 'drink', cleaning: 'household',
  paper: 'household', 'personal-care': 'personal-care', 'ready-food': 'ready-food',
};


const round = (n) => Math.round(n * 100) / 100;

const STOP = new Set(['g', 'gr', 'kg', 'ml', 'lt', 'l', 'adet', 'li', 'lu', 'lü', 'x', 've', 'ile', 'of', 'the', 'pk', 'paket', 'kutu', 'şişe', 'sise']);

function tokens(title) {
  return new Set(
    String(title || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w))
  );
}
function similarity(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  A.forEach((w) => { if (B.has(w)) inter++; });
  return inter / Math.min(A.size, B.size);
}

export function buildBasket(offers, opts) {
  const budget = Number(opts.budget) > 0 ? Number(opts.budget) : 0;
  const period = PERIOD_ORDER[opts.period] != null ? opts.period : 'week';
  const people = Math.min(12, Math.max(1, Math.round(Number(opts.people) || 1)));
  const avoid = new Set((opts.avoid || []).filter(Boolean));
  const dropGroups = new Set((opts.drop_groups || []).filter((g) => GROUPS[g]));
  const addGroups = (opts.add_groups || []).filter((g) => GROUPS[g]);
  const onlyStore = opts.only_store && ['bim', 'sok', 'bizimtoptan', 'happy'].includes(opts.only_store) ? opts.only_store : '';
  const cheaper = !!opts.cheaper;
  const prevIds = Array.isArray(opts.prev_ids) ? opts.prev_ids.slice(0, 40) : [];

  // No single item may take more than a sixth of the budget: one 450 TL oil pack
  // used to decide the whole basket.
  const itemCap = Math.max(40, budget * 0.15);
  const maxItems = MAX_ITEMS + people * 2;

  const dropCats = new Set();
  for (const g of dropGroups) for (const c of GROUPS[g]) dropCats.add(c);

  const usable = [];
  for (const o of offers) {
    if (!o || !(o.price > 0) || !o.title) continue;
    const cat = categoryOf(o);
    if (!BASKET_CATS.has(cat)) continue;
    if (avoid.has(cat) || dropCats.has(cat)) continue;
    if (isCosmetic(o)) continue;
    if (onlyStore && o.store !== onlyStore) continue;
    usable.push(cat === o.category ? o : { ...o, category: cat });
  }

  const picked = [];
  const used = new Set();
  const filled = {};
  let total = 0;

  const push = (o, line) => {
    picked.push({ ...o, group: line.group });
    used.add(o.id);
    total = round(total + o.price);
    filled[line.key] = (filled[line.key] || 0) + 1;
  };

  const allowed = (line) => PERIOD_ORDER[period] >= PERIOD_ORDER[line.min];
  const want = (line) => {
    let n = Math.round(line.qty * people * (PERIOD_SCALE[period] || 0.25));
    if (addGroups.some((g) => (GROUPS[g] || []).includes(line.cats[0]))) n += 1;
    // One product per unit would print eight different breads. A line shows a few
    // products, and a bigger household buys bigger packs of them.
    return Math.max(1, Math.min(n, 2 * people));
  };
  // What a lira buys, not what one pack costs: four people need the 5 kg rice, not
  // four 1 kg bags.
  // What a lira buys, not what one pack costs: four people need the 5 kg bag of
  // rice, not four 1 kg bags of it.
  const perUnit = (o) => {
    if (grams(o)) return o.price / grams(o);
    if (litres(o)) return o.price / litres(o);
    if (pieces(o)) return o.price / pieces(o);
    return o.price;
  };
  const candidates = (line) => usable
    .filter((o) => line.cats.includes(o.category) && line.test(o) && !used.has(o.id) && o.price <= itemCap)
    .sort((a, b) => (people >= 3 && !cheaper ? perUnit(a) - perUnit(b) : a.price - b.price) || a.price - b.price);

  // keep what the shopper already had, as long as it is still allowed
  for (const id of prevIds) {
    const o = usable.find((x) => x.id === id);
    if (!o || used.has(o.id) || o.price > itemCap) continue;
    const line = PLAN_LINES.find((l) => l.cats.includes(o.category) && l.test(o));
    if (!line || !allowed(line) || (filled[line.key] || 0) >= want(line)) continue;
    if (budget && total + o.price > budget) continue;
    push(o, line);
  }

  // Stage 1: the food a household needs, in the order it is needed. One product
  // per line first, then a second, and so on: a household with 2000 TL gets bread
  // and eggs before it gets a fourth brand of yoghurt.
  const foodCap = budget ? budget * 0.9 : 0;
  for (let round = 0; round < 8; round += 1) {
    let added = false;
    for (const line of PLAN_LINES) {
      if (line.group === 'cleaning' || line.group === 'paper' || line.group === 'personal') continue;
      if (!allowed(line)) continue;
      if ((filled[line.key] || 0) >= want(line)) continue;
      const o = candidates(line)[0];
      if (!o) continue;
      if (budget && total + o.price > foodCap) continue;
      push(o, line);
      added = true;
    }
    if (!added) break;
  }

  // Stage 2: cleaning, paper and personal care once the food is in the trolley.
  for (const line of PLAN_LINES) {
    if (line.group !== 'cleaning' && line.group !== 'paper' && line.group !== 'personal') continue;
    if (!allowed(line)) continue;
    const need = want(line);
    for (const o of candidates(line)) {
      if ((filled[line.key] || 0) >= need) break;
      if (budget && total + o.price > budget * 0.97) break;
      push(o, line);
    }
  }

  // Stage 3: more of what is already in the trolley before anything new.
  const topup = PLAN_LINES.filter((l) => allowed(l) && l.group !== 'personal' && l.group !== 'cleaning' && l.group !== 'paper');
  const topupRounds = period === 'day' ? 1 : period === 'week' ? 2 : 4;
  for (let round = 0; round < topupRounds && picked.length < maxItems; round += 1) {
    // The thinnest line grows first, and no line grows more than one past its share:
    // the top-up used to stack four brands of the same eggs into a one-person basket.
    const order = topup.slice().sort((a, b) => (filled[a.key] || 0) - (filled[b.key] || 0));
    for (const line of order) {
      if (picked.length >= maxItems) break;
      if ((filled[line.key] || 0) >= want(line) + 1) continue;
      const o = candidates(line)[0];
      if (!o) continue;
      if (budget && total + o.price > budget * 0.94) continue;
      push(o, line);
    }
  }

  // Stage 4: treats with what is left, and never the whole remainder.
  const treatCap = budget ? budget * 0.08 : 0;
  let treatSpend = 0;
  const unfilledFood = PLAN_LINES.filter((l) => allowed(l) && l.group !== 'cleaning' && l.group !== 'paper' && l.group !== 'personal' && !filled[l.key]);
  const unfilledHouse = PLAN_LINES.filter((l) => allowed(l) && (l.group === 'cleaning' || l.group === 'paper' || l.group === 'personal') && !filled[l.key]);
  if (budget && !unfilledFood.length && !unfilledHouse.length) {
    const treats = usable
      .filter((o) => TREATS.cats.includes(o.category) && TREATS.test(o) && !used.has(o.id) && o.price <= Math.max(30, itemCap * 0.5))
      .sort((a, b) => a.price - b.price);
    for (const o of treats) {
      if (picked.length >= maxItems) break;
      if (treatSpend >= treatCap || total + o.price > budget) break;
      push(o, { key: 'treat', group: 'treats' });
      treatSpend = round(treatSpend + o.price);
    }
  }

  const items = picked.map((o) => ({
    id: o.id, title: o.title, brand: o.brand || '', unit: o.unit || '',
    price: round(o.price), old_price: o.old_price ? round(o.old_price) : null,
    discount_pct: o.discount_pct || null, store: o.store, category: o.category,
    type: TYPE_OF[o.category] || 'other', image: o.image, url: o.url, group: o.group,
    group_label: GROUP_LABEL[o.group] || null,
  }));

  // What the basket saves against the price the catalogue lists before the
  // discount. Only the items that carry that price are counted, and the sentence
  // says so, so the number is never a claim about the whole basket.
  const savings = round(items.reduce((s, i) => s + (i.old_price && i.old_price > i.price ? i.old_price - i.price : 0), 0));
  const savingsItems = items.filter((i) => i.old_price && i.old_price > i.price).length;

  // A group is left out only when nothing from it is in the trolley: reporting
  // "dairy" while the milk is in the basket reads as if the milk were missing.
  const filledGroups = new Set(picked.map((o) => o.group));
  const leftGroups = [];
  for (const line of PLAN_LINES) {
    if (!allowed(line) || filledGroups.has(line.group) || leftGroups.includes(line.group)) continue;
    leftGroups.push(line.group);
  }

  const suggestions = leftGroups.map((g) => {
    const line = PLAN_LINES.find((l) => l.group === g);
    const pool = usable.filter((o) => line && line.cats.includes(o.category) && !used.has(o.id) && line.test(o));
    const best = pool.sort((a, b) => a.price - b.price)[0];
    return best
      ? { group: g, label: GROUP_LABEL[g], id: best.id, title: best.title, store: best.store, price: round(best.price), url: best.url, fits: total + best.price <= budget }
      : { group: g, label: GROUP_LABEL[g], none: true };
  });

  return {
    period, people, budget: round(budget), total: round(total), left_budget: round(Math.max(0, budget - total)),
    items, left_out: leftGroups.map((g) => GROUP_LABEL[g]), suggestions,
    savings, savings_items: savingsItems,
    applied: { cheaper, only_store: onlyStore || null, dropped: [...dropGroups], added: addGroups, people },
    item_ids: items.map((i) => i.id),
  };
}

// Workers AI returns either {response: "text"} or an OpenAI-shaped object.
export function textOf(r) {
  if (!r) return '';
  if (typeof r === 'string') return r;
  if (typeof r.response === 'string') return r.response;
  const c = (r.response && r.response.choices && r.response.choices[0] && r.response.choices[0].message && r.response.choices[0].message.content)
    || (r.choices && r.choices[0] && r.choices[0].message && r.choices[0].message.content);
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((x) => (x && x.text) || '').join(' ');
  return '';
}

function extractJson(text) {
  if (!text) return null;
  const s = String(text).replace(/```json|```/g, '');
  const i = s.indexOf('{');
  const j = s.lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  try { return JSON.parse(s.slice(i, j + 1)); } catch { return null; }
}

export async function readIntent(env, message, lang, history) {
  const sys = [
    'You convert a shopper message into JSON for a Turkish supermarket basket builder.',
    'Reply with JSON only, no prose:',
    '{"budget": number|null, "period": "day"|"week"|"month", "people": number, "avoid": string[], "cheaper": boolean, "only_store": "bim"|"sok"|"bizimtoptan"|"happy"|null, "add_groups": string[], "drop_groups": string[]}',
    'Groups you may use in add_groups/drop_groups: protein, dairy, produce, pantry, snacks, drinks, household.',
    'avoid may only contain: meat-deli, dairy-breakfast, fruits-vegetables, pantry, snacks, drinks, cleaning, personal-care, frozen, bakery, baby-kids, pets, home-living, clothing, supplements, ready-food.',
    'budget is in Turkish lira. period defaults to "week". Set cheaper true when they ask for cheaper or lower cost.',
    'people is how many people the basket is for: "شخص واحد" and "one person" are 1, "أربعة أفراد" and "for four" are 4, "aile" is 4. Default 1.',
    'A follow-up like "add breakfast" is add_groups:["dairy"], "drop the drinks" is drop_groups:["drinks"], "only Şok" is only_store:"sok".',
  ].join(' ');
  const msgs = [{ role: 'system', content: sys }];
  for (const h of (history || []).slice(-4)) if (h && h.role && h.content) msgs.push({ role: h.role, content: String(h.content).slice(0, 300) });
  msgs.push({ role: 'user', content: `${message}\n(language: ${lang})` });
  const r = await env.AI.run(MODEL, { messages: msgs, max_tokens: 200, temperature: 0.1 });
  return extractJson(r && r.response);
}

export async function writeSummary(env, basket, lang, message) {
  const names = { ar: 'Arabic', en: 'English', tr: 'Turkish', de: 'German', fr: 'French', es: 'Spanish', fa: 'Persian', ur: 'Urdu' };
  const facts = {
    budget: basket.budget,
    total: basket.total,
    items: basket.items.length,
    people: basket.people,
    savings: basket.savings,
    savings_items: basket.savings_items,
    left_out: basket.left_out.map((x) => x[lang] || x.en),
    cheaper_elsewhere: basket.items.filter((i) => i.alt && i.alt.cheaper).map((i) => ({ title: i.title, ours: i.price, other: i.alt.price, store: i.alt.store })),
    alternatives: basket.suggestions.map((s) => ({ group: s.label && (s.label[lang] || s.label.en), title: s.title, price: s.price })),
  };
  const sys = `You write one short sentence (max 30 words) in ${names[lang] || 'English'} about a supermarket basket. Use only the facts given. Never invent products or prices. If left_out is not empty, say plainly what did not fit. If cheaper_elsewhere has entries, mention that one item is cheaper at the other store.`;
  const r = await env.AI.run(MODEL, {
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: JSON.stringify(facts) + '\nshopper said: ' + String(message).slice(0, 160) },
    ],
    max_tokens: 120,
    temperature: 0.3,
  });
  const out = textOf(r).trim();
  return out.replace(/^["'\s]+|["'\s]+$/g, '').slice(0, 400);
}

const arCount = (n) => (n === 1 ? 'منتج واحد' : n === 2 ? 'منتجين' : n >= 3 && n <= 10 ? `${n} منتجات` : `${n} منتج`);

export function fallbackSummary(basket, lang) {
  const t = {
    ar: (b) => `سلتك فيها ${arCount(b.items.length)} بإجمالي ${b.total.toFixed(2)} ₺ داخل ميزانية ${b.budget.toFixed(2)} ₺.` + (b.left_out.length ? ` ما لم يتسع له: ${b.left_out.map((x) => x.ar).join('، ')}.` : ''),
    en: (b) => `Your basket has ${b.items.length} items totalling ${b.total.toFixed(2)} ₺ inside a ${b.budget.toFixed(2)} ₺ budget.` + (b.left_out.length ? ` Left out: ${b.left_out.map((x) => x.en).join(', ')}.` : ''),
    tr: (b) => `Sepetinizde ${b.items.length} ürün var, toplam ${b.total.toFixed(2)} ₺ ve ${b.budget.toFixed(2)} ₺ bütçe içinde.` + (b.left_out.length ? ` Sığmayanlar: ${b.left_out.map((x) => x.tr).join(', ')}.` : ''),
    de: (b) => `Ihr Korb hat ${b.items.length} Artikel für insgesamt ${b.total.toFixed(2)} ₺ innerhalb eines Budgets von ${b.budget.toFixed(2)} ₺.` + (b.left_out.length ? ` Nicht enthalten: ${b.left_out.map((x) => x.de || x.en).join(', ')}.` : ''),
    fr: (b) => `Votre panier contient ${b.items.length} articles pour ${b.total.toFixed(2)} ₺ dans un budget de ${b.budget.toFixed(2)} ₺.` + (b.left_out.length ? ` Non retenus : ${b.left_out.map((x) => x.fr || x.en).join(', ')}.` : ''),
    es: (b) => `Tu cesta tiene ${b.items.length} artículos por ${b.total.toFixed(2)} ₺ dentro de un presupuesto de ${b.budget.toFixed(2)} ₺.` + (b.left_out.length ? ` Fuera: ${b.left_out.map((x) => x.es || x.en).join(', ')}.` : ''),
    fa: (b) => `سبد شما ${b.items.length} قلم دارد، در مجموع ${b.total.toFixed(2)} ₺ در بودجه ${b.budget.toFixed(2)} ₺.` + (b.left_out.length ? ` جا نشد: ${b.left_out.map((x) => x.fa || x.en).join('، ')}.` : ''),
    ur: (b) => `آپ کی ٹوکری میں ${b.items.length} اشیاء ہیں، کل ${b.total.toFixed(2)} ₺، بجٹ ${b.budget.toFixed(2)} ₺ کے اندر۔` + (b.left_out.length ? ` شامل نہیں: ${b.left_out.map((x) => x.ur || x.en).join('، ')}۔` : ''),
  };
  // The saving is real only where the catalogue lists a price before the discount,
  // and the sentence says how many items that is, so it is never read as a claim
  // about the whole basket.
  const save = {
    ar: (b) => ` وتوفر ${b.savings.toFixed(2)} ₺ عن سعر الكتالوج قبل الخصم في ${b.savings_items} من المنتجات.`,
    en: (b) => ` It saves ${b.savings.toFixed(2)} ₺ against the catalogue price before the discount, on ${b.savings_items} of the items.`,
    tr: (b) => ` Katalogun indirim öncesi fiyatına göre ${b.savings_items} üründe ${b.savings.toFixed(2)} ₺ tasarruf.`,
    de: (b) => ` Das spart ${b.savings.toFixed(2)} ₺ gegenüber dem Katalogpreis vor dem Rabatt, bei ${b.savings_items} Artikeln.`,
    fr: (b) => ` Cela économise ${b.savings.toFixed(2)} ₺ par rapport au prix catalogue avant remise, sur ${b.savings_items} articles.`,
    es: (b) => ` Ahorra ${b.savings.toFixed(2)} ₺ frente al precio de catálogo antes del descuento, en ${b.savings_items} artículos.`,
    fa: (b) => ` در ${b.savings_items} قلم، ${b.savings.toFixed(2)} ₺ نسبت به قیمت کاتالوگ پیش از تخفیف صرفه‌جویی می‌شود.`,
    ur: (b) => ` ${b.savings_items} اشیاء پر ${b.savings.toFixed(2)} ₺ کی بچت، کیٹلاگ کی رعایت سے پہلے کی قیمت کے مقابلے میں۔`,
  };
  const body = (t[lang] || t.en)(basket);
  return basket.savings > 0 ? body + (save[lang] || save.en)(basket) : body;
}

// Arabic and Persian digits, which is what an Arabic keyboard types by default:
// the chat's own placeholder ("٥٠٠ ليرة لأسبوع") used to fail on this.
const DIGIT = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };
export const asciiDigits = (s) => String(s == null ? '' : s).replace(/[٠-٩۰-۹]/g, (c) => DIGIT[c] || c);

// How many people the basket is for. The form's own note ("شخص واحد", "one
// person", "tek kişi") was echoed back and ignored, so every basket was built for
// one person whatever the shopper wrote.
const PEOPLE_AR = { 'واحد': 1, 'واحدة': 1, 'شخصين': 2, 'شخصان': 2, 'اتنين': 2, 'اثنين': 2, 'ثلاثة': 3, 'تلاتة': 3, 'أربعة': 4, 'اربعة': 4, 'خمسة': 5, 'ستة': 6 };
const PEOPLE_WORDS = { one: 1, single: 1, two: 2, couple: 2, three: 3, four: 4, five: 5, six: 6, tek: 1, bir: 1, iki: 2, uc: 3, dort: 4, bes: 5 };
export function parsePeople(message) {
  const t = asciiDigits(message).toLowerCase();
  const digit = t.match(/(\d{1,2})\s*(kişi|kisi|kişilik|kisilik|people|persons?|personnes?|personas?|أشخاص|اشخاص|أفراد|افراد|نفر|افراد|لوگ|افراد)/);
  if (digit) return Math.min(12, Math.max(1, Number(digit[1])));
  const arWord = t.match(/(واحد|واحدة|شخصين|شخصان|اتنين|اثنين|ثلاثة|تلاتة|أربعة|اربعة|خمسة|ستة)\s*(أشخاص|اشخاص|أفراد|افراد|شخص)?/);
  if (arWord && PEOPLE_AR[arWord[1]]) return PEOPLE_AR[arWord[1]];
  const en = t.match(/(?:for|ل|لـ|for a)?\s*(one|single|two|couple|three|four|five|six|tek|bir|iki|uc|dort|bes)\s*(?:kişi|kisi|kişilik|kisilik|people|person|persons|adults?|personnes?|personas?|أشخاص|اشخاص|أفراد|افراد)/);
  if (en && PEOPLE_WORDS[en[1]]) return PEOPLE_WORDS[en[1]];
  const fam = t.match(/(?:عيلة|عائلة|أسرة|اسرة|family|aile)\D{0,6}(\d{1,2})/);
  if (fam) return Math.min(12, Math.max(1, Number(fam[1])));
  if (/(عيلة|عائلة|أسرة|اسرة|family|aile)/.test(t)) return 4;
  return 1;
}

export function parseIntentLocal(message) {
  const t = asciiDigits(message).toLowerCase();
  const m1 = t.match(/(\d{2,6})(?:[.,]\d{1,2})?\s*(?:tl|lira|₺|ليرة|ليره)/);
  const m2 = t.match(/(?:bütçe|butce|budget|ميزانية)\D{0,8}(\d{2,6})/);
  const m3 = t.match(/(\d{2,6})/);
  const budget = Number((m1 && m1[1]) || (m2 && m2[1]) || (m3 && m3[1])) || null;
  let period = 'week';
  if (/(gün|günlük|day|يوم)/.test(t)) period = 'day';
  if (/(ay|aylık|month|شهر)/.test(t)) period = 'month';
  if (/(hafta|haftalık|week|أسبوع|اسبوع)/.test(t)) period = 'week';
  const avoid = [];
  if (/(etsiz|et yok|no meat|بدون لحوم|بدون لحم|vejetaryen)/.test(t)) avoid.push('meat-deli');
  if (/(sütsüz|no dairy|بدون ألبان|بدون حليب)/.test(t)) avoid.push('dairy-breakfast');
  if (/(tatlı yok|no sweets|بدون حلويات)/.test(t)) avoid.push('snacks');
  const cheaper = /(daha ucuz|ucuz|cheaper|cheap|أرخص|ارخص)/.test(t);
  const drop_groups = [];
  if (/(içecek|drink|مشروب)/.test(t)) drop_groups.push('drinks');
  if (/(atıştırma|snack|سناك)/.test(t)) drop_groups.push('snacks');
  const add_groups = [];
  if (/(kahvaltı|breakfast|فطار|إفطار)/.test(t)) add_groups.push('dairy');
  // "شوكولاتة" (chocolate) carries the chain's Arabic name inside it, and a chocolate
  // basket was built from Şok alone. The name has to be a word of its own.
  const only_store = /(^|[^\p{L}])(şok|sok)([^\p{L}]|$)|(^|\s)شوك(\s|$)/u.test(t) ? 'sok'
    : /\bbim\b|bİm|بيم/.test(t) ? 'bim'
    : /bizim\s?toptan|بيزيم/.test(t) ? 'bizimtoptan'
    : /happy\s?center|\bhappy\b|هابي/.test(t) ? 'happy' : null;
  return { budget, period, people: parsePeople(message), avoid, cheaper, only_store, add_groups, drop_groups };
}

