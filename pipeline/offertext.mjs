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

// The unit a price is quoted against, in the reader's language. The catalogue writes kg, L,
// 100g, 100ml and adet; "45,00 ₺/100g" inside an Arabic sentence is half a translation, and
// the unit is the one word a shopper needs in order to compare a small pack with a large one.
// A unit this table does not know is printed exactly as the catalogue wrote it, never dropped.
export const UNIT_NAME = {
  ar: { 'kg': 'كيلو', 'L': 'لتر', '100g': '100 جرام', '100ml': '100 مل', 'adet': 'قطعة' },
  en: { 'kg': 'kg', 'L': 'L', '100g': '100 g', '100ml': '100 ml', 'adet': 'piece' },
  tr: { 'kg': 'kg', 'L': 'lt', '100g': '100 g', '100ml': '100 ml', 'adet': 'adet' },
  ru: { 'kg': 'кг', 'L': 'л', '100g': '100 г', '100ml': '100 мл', 'adet': 'шт.' },
  de: { 'kg': 'kg', 'L': 'l', '100g': '100 g', '100ml': '100 ml', 'adet': 'Stück' },
  fr: { 'kg': 'kg', 'L': 'l', '100g': '100 g', '100ml': '100 ml', 'adet': 'pièce' },
  es: { 'kg': 'kg', 'L': 'l', '100g': '100 g', '100ml': '100 ml', 'adet': 'unidad' },
  fa: { 'kg': 'کیلوگرم', 'L': 'لیتر', '100g': '100 گرم', '100ml': '100 میلی‌لیتر', 'adet': 'عدد' },
  ur: { 'kg': 'کلوگرام', 'L': 'لیٹر', '100g': '100 گرام', '100ml': '100 ملی لیٹر', 'adet': 'عدد' },
};
// The pack size as the chain prints it ("40 Adet"), in the reader's language: the number
// stays exactly as published and only the word changes. A copy in the edge function for the
// same reason as the unit table above - the Functions bundle carries only functions/ - and
// scripts/tests/offertext.test.mjs fails when the two copies drift apart.
export const SIZE_WORD = {
  ar: { adet: 'قطعة', paket: 'باكو', kutu: 'علبة', kg: 'كيلو', gr: 'جرام', lt: 'لتر', ml: 'مل', l: 'لتر' },
  en: { adet: 'pcs', paket: 'pack', kutu: 'box', kg: 'kg', gr: 'g', lt: 'L', ml: 'ml', l: 'L' },
  tr: { adet: 'Adet', paket: 'Paket', kutu: 'Kutu', kg: 'Kg', gr: 'Gr', lt: 'Lt', ml: 'ml', l: 'Lt' },
  ru: { adet: 'шт.', paket: 'уп.', kutu: 'кор.', kg: 'кг', gr: 'г', lt: 'л', ml: 'мл', l: 'л' },
  de: { adet: 'St.', paket: 'Pck.', kutu: 'Karton', kg: 'kg', gr: 'g', lt: 'l', ml: 'ml', l: 'l' },
  fr: { adet: 'pcs', paket: 'pack', kutu: 'boîte', kg: 'kg', gr: 'g', lt: 'l', ml: 'ml', l: 'l' },
  es: { adet: 'uds', paket: 'pack', kutu: 'caja', kg: 'kg', gr: 'g', lt: 'l', ml: 'ml', l: 'l' },
  fa: { adet: 'عدد', paket: 'بسته', kutu: 'جعبه', kg: 'کیلوگرم', gr: 'گرم', lt: 'لیتر', ml: 'میلی‌لیتر', l: 'لیتر' },
  ur: { adet: 'عدد', paket: 'پیک', kutu: 'ڈبہ', kg: 'کلوگرام', gr: 'گرام', lt: 'لیٹر', ml: 'ملی لیٹر', l: 'لیٹر' },
};
export const sizeLabel = (lang, text) => {
  const t = String(text == null ? '' : text).trim();
  if (!t) return '';
  const table = SIZE_WORD[lang] || SIZE_WORD.en;
  return t.replace(/[A-Za-zÇĞİÖŞÜçğıöşü]+/g, (w) => table[w.toLowerCase()] || w);
};

export const unitLabel = (lang, unit) => {
  const u = String(unit == null ? '' : unit).trim();
  if (!u) return '';
  const table = UNIT_NAME[lang] || UNIT_NAME.en;
  return table[u] || table[u.toLowerCase()] || u;
};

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
  // Russian dates read "26 декабря", so these are the genitive forms a date takes.
  ru: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
  de: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'],
  fr: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
  es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
  fa: ['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن', 'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر'],
  ur: ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'],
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
  ru: {
    'fruits-vegetables': 'овощи и фрукты', 'meat-deli': 'мясо и деликатесы', 'dairy-breakfast': 'молочное и завтрак',
    'bakery': 'хлеб и выпечка', 'pantry': 'бакалея', 'beverages': 'напитки', 'snacks': 'снеки',
    'frozen': 'заморозка', 'cleaning': 'бытовая химия', 'personal-care': 'личный уход', 'baby': 'детские товары',
    'pet': 'товары для животных', 'kitchenware': 'кухонная посуда', 'home': 'для дома',
    'electronics': 'электроника', 'textile': 'текстиль', 'stationery': 'канцелярия', 'cosmetics': 'косметика',
  },
  de: {
    'fruits-vegetables': 'Obst und Gemüse', 'meat-deli': 'Fleisch und Feinkost', 'dairy-breakfast': 'Milchprodukte und Frühstück',
    'bakery': 'Backwaren', 'pantry': 'Grundnahrung', 'beverages': 'Getränke', 'snacks': 'Snacks',
    'frozen': 'Tiefkühl', 'cleaning': 'Reinigung', 'personal-care': 'Körperpflege', 'baby': 'Baby',
    'pet': 'Tierbedarf', 'kitchenware': 'Küchenhelfer', 'home': 'Haushalt',
    'electronics': 'Elektronik', 'textile': 'Textilien', 'stationery': 'Schreibwaren', 'cosmetics': 'Kosmetik',
  },
  fr: {
    'fruits-vegetables': 'fruits et légumes', 'meat-deli': 'viande et traiteur', 'dairy-breakfast': 'produits laitiers et petit-déjeuner',
    'bakery': 'boulangerie', 'pantry': 'épicerie', 'beverages': 'boissons', 'snacks': 'snacks',
    'frozen': 'surgelés', 'cleaning': 'entretien', 'personal-care': 'soin personnel', 'baby': 'bébé',
    'pet': 'animalerie', 'kitchenware': 'ustensiles de cuisine', 'home': 'maison',
    'electronics': 'électronique', 'textile': 'textile', 'stationery': 'papeterie', 'cosmetics': 'cosmétiques',
  },
  es: {
    'fruits-vegetables': 'fruta y verdura', 'meat-deli': 'carne y charcutería', 'dairy-breakfast': 'lácteos y desayuno',
    'bakery': 'panadería', 'pantry': 'despensa', 'beverages': 'bebidas', 'snacks': 'aperitivos',
    'frozen': 'congelados', 'cleaning': 'limpieza', 'personal-care': 'cuidado personal', 'baby': 'bebé',
    'pet': 'mascotas', 'kitchenware': 'menaje de cocina', 'home': 'hogar',
    'electronics': 'electrónica', 'textile': 'textil', 'stationery': 'papelería', 'cosmetics': 'cosmética',
  },
  fa: {
    'fruits-vegetables': 'میوه و سبزیجات', 'meat-deli': 'گوشت و پروتئین', 'dairy-breakfast': 'لبنیات و صبحانه',
    'bakery': 'نان و شیرینی', 'pantry': 'خواروبار', 'beverages': 'نوشیدنی', 'snacks': 'تنقلات',
    'frozen': 'منجمد', 'cleaning': 'نظافت', 'personal-care': 'مراقبت شخصی', 'baby': 'نوزاد',
    'pet': 'حیوانات خانگی', 'kitchenware': 'ظروف آشپزخانه', 'home': 'خانه',
    'electronics': 'الکترونیک', 'textile': 'منسوجات', 'stationery': 'لوازم تحریر', 'cosmetics': 'آرایشی',
  },
  ur: {
    'fruits-vegetables': 'پھل اور سبزی', 'meat-deli': 'گوشت اور ڈیلی', 'dairy-breakfast': 'ڈیری اور ناشتہ',
    'bakery': 'بیکری', 'pantry': 'راشن', 'beverages': 'مشروبات', 'snacks': 'اسنیکس',
    'frozen': 'فروزن', 'cleaning': 'صفائی', 'personal-care': 'ذاتی نگہداشت', 'baby': 'بچے',
    'pet': 'پالتو جانور', 'kitchenware': 'باورچی خانے کا سامان', 'home': 'گھریلو سامان',
    'electronics': 'الیکٹرانکس', 'textile': 'ٹیکسٹائل', 'stationery': 'اسٹیشنری', 'cosmetics': 'کاسمیٹکس',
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
  ru: {
    'fruits-vegetables': 'тем, кто готовит каждый день и берёт свежее на неделю',
    'meat-deli': 'тем, кто готовит семейный обед дома и берёт мясо на килограммы',
    'dairy-breakfast': 'семейному завтраку: молоко, сыр и масло заканчиваются быстрее всего',
    'bakery': 'тем, кто берёт свежий хлеб каждый день или через день',
    'pantry': 'тем, кто закупается на месяц сразу и экономит на базовых продуктах',
    'beverages': 'тем, кто берёт напитки упаковками, чтобы дома не заканчивались',
    'snacks': 'тем, кто ищет что-то к приходу гостей или в школу дешевле супермаркета',
    'frozen': 'тем, кто полагается на морозилку для быстрых ужинов среди недели',
    'cleaning': 'тем, кто берёт бытовую химию с запасом, потому что она быстро расходуется',
    'personal-care': 'тем, кто ищет ежедневный уход по самой низкой цене за единицу',
    'baby': 'родителям, которые считают цену подгузника или смеси за штуку',
    'pet': 'владельцам животных, которые берут корм на месяц',
    'kitchenware': 'тем, кто обставляет кухню или меняет сломавшееся',
    'home': 'тем, кто обставляет дом или переезжает в новую квартиру',
    'electronics': 'тем, кто сравнивает характеристики и цену до покупки',
    'textile': 'тем, кто берёт одежду или домашний текстиль на распродаже',
    'stationery': 'тем, кто собирает школьный рюкзак или рабочее место дома',
    'cosmetics': 'тем, кто ищет уход или косметику дешевле аптеки',
  },
  de: {
    'fruits-vegetables': 'Haushalte, die jeden Tag kochen und Frisches für die Woche kaufen',
    'meat-deli': 'Leute, die das Familienessen zu Hause machen und Fleisch nach Kilo kaufen',
    'dairy-breakfast': 'das Familienfrühstück, bei dem Milch, Käse und Butter am schnellsten leer werden',
    'bakery': 'Leute, die Brot jeden Tag oder jeden zweiten Tag frisch holen',
    'pantry': 'Leute, die den Monat in einem Einkauf decken und an den Grundlagen sparen',
    'beverages': 'Leute, die Getränke kistenweise kaufen, damit zu Hause nichts ausgeht',
    'snacks': 'Leute, die für Gäste oder die Schule etwas unter Supermarktpreis suchen',
    'frozen': 'Leute, die sich für schnelle Abendessen unter der Woche auf den Gefrierschrank verlassen',
    'cleaning': 'Leute, die Haushaltsreiniger im Vorrat kaufen, weil sie schnell leer werden',
    'personal-care': 'Leute, die eine tägliche Pflegeroutine zum niedrigsten Grundpreis suchen',
    'baby': 'Eltern, die den Preis einer Windel oder einer Mahlzeit pro Stück rechnen',
    'pet': 'Tierhalter, die das Futter monatlich kaufen',
    'kitchenware': 'Leute, die eine Küche einrichten oder etwas Kaputtes ersetzen',
    'home': 'Leute, die ein Zuhause einrichten oder in eine neue Wohnung ziehen',
    'electronics': 'Leute, die Ausstattung und Preis vor dem Kauf vergleichen',
    'textile': 'Leute, die Kleidung oder Heimtextilien im Sale kaufen',
    'stationery': 'Leute, die einen Schulranzen oder einen Schreibtisch zu Hause füllen',
    'cosmetics': 'Leute, die Pflege oder Make-up unter Apothekenpreis suchen',
  },
  fr: {
    'fruits-vegetables': 'les foyers qui cuisinent tous les jours et achètent le frais à la semaine',
    'meat-deli': 'ceux qui préparent le repas de famille à la maison et achètent la viande au kilo',
    'dairy-breakfast': 'le petit-déjeuner familial, où le lait, le fromage et le beurre s\'épuisent le plus vite',
    'bakery': 'ceux qui achètent le pain frais tous les jours ou tous les deux jours',
    'pantry': 'ceux qui font les courses du mois en une fois et économisent sur les basiques',
    'beverages': 'ceux qui achètent les boissons par pack pour que la maison n\'en manque jamais',
    'snacks': 'ceux qui cherchent de quoi recevoir ou garnir le cartable sous le prix du supermarché',
    'frozen': 'ceux qui comptent sur le congélateur pour les dîners rapides en semaine',
    'cleaning': 'ceux qui achètent les produits ménagers en quantité, parce qu\'ils partent vite',
    'personal-care': 'ceux qui cherchent une routine de soin quotidienne au prix unitaire le plus bas',
    'baby': 'les parents qui calculent le prix d\'une couche ou d\'un biberon à l\'unité',
    'pet': 'les propriétaires d\'animaux qui achètent la nourriture au mois',
    'kitchenware': 'ceux qui équipent une cuisine ou remplacent quelque chose de cassé',
    'home': 'ceux qui meublent un logement ou emménagent dans un nouvel appartement',
    'electronics': 'ceux qui comparent les caractéristiques et le prix avant d\'acheter',
    'textile': 'ceux qui achètent vêtements ou linge de maison pendant les soldes',
    'stationery': 'ceux qui remplissent un cartable ou un bureau à la maison',
    'cosmetics': 'ceux qui cherchent un soin ou du maquillage sous le prix de la pharmacie',
  },
  es: {
    'fruits-vegetables': 'hogares que cocinan a diario y compran lo fresco por semanas',
    'meat-deli': 'quienes preparan la comida familiar en casa y compran la carne al kilo',
    'dairy-breakfast': 'el desayuno familiar, donde la leche, el queso y la mantequilla se acaban antes que nada',
    'bakery': 'quienes compran pan fresco todos los días o cada dos días',
    'pantry': 'quienes hacen la compra del mes de una vez y ahorran en lo básico',
    'beverages': 'quienes compran bebidas por cajas para que en casa nunca falten',
    'snacks': 'quienes buscan algo para las visitas o el colegio por debajo del precio del supermercado',
    'frozen': 'quienes se apoyan en el congelador para cenas rápidas entre semana',
    'cleaning': 'quienes compran limpieza en cantidad, porque se gasta rápido',
    'personal-care': 'quienes buscan una rutina diaria al precio por unidad más bajo',
    'baby': 'madres y padres que calculan el precio del pañal o del biberón por unidad',
    'pet': 'quienes tienen mascota y compran su comida por meses',
    'kitchenware': 'quienes montan una cocina o cambian algo roto',
    'home': 'quienes amueblan una casa o se mudan a un piso nuevo',
    'electronics': 'quienes comparan prestaciones y precio antes de comprar',
    'textile': 'quienes compran ropa o textil de hogar en rebajas',
    'stationery': 'quienes preparan una mochila escolar o un escritorio en casa',
    'cosmetics': 'quienes buscan un producto de cuidado o maquillaje por debajo del precio de farmacia',
  },
  fa: {
    'fruits-vegetables': 'خانه‌هایی که هر روز آشپزی می‌کنند و تازه را هفتگی می‌خرند',
    'meat-deli': 'کسانی که ناهار خانواده را در خانه درست می‌کنند و گوشت را کیلویی می‌خرند',
    'dairy-breakfast': 'صبحانه خانواده، جایی که شیر و پنیر و کره زودتر از همه تمام می‌شوند',
    'bakery': 'کسانی که نان تازه را هر روز یا یک روز در میان می‌خرند',
    'pantry': 'کسانی که خواروبار ماه را یک‌جا می‌خرند و روی اقلام پایه صرفه‌جویی می‌کنند',
    'beverages': 'کسانی که نوشیدنی را کارتنی می‌خرند تا در خانه تمام نشود',
    'snacks': 'کسانی که برای مهمان یا مدرسه چیزی ارزان‌تر از سوپرمارکت می‌خواهند',
    'frozen': 'کسانی که برای شام سریع وسط هفته به فریزر تکیه می‌کنند',
    'cleaning': 'کسانی که مواد شوینده را عمده می‌خرند، چون زود تمام می‌شود',
    'personal-care': 'کسانی که روتین مراقبت روزانه را با کمترین قیمت واحد می‌خواهند',
    'baby': 'مادرانی که قیمت پوشک یا شیرخشک را دانه‌ای حساب می‌کنند',
    'pet': 'کسانی که غذای حیوان خانگی را ماهانه می‌خرند',
    'kitchenware': 'کسانی که آشپزخانه را می‌چینند یا چیزی خراب را عوض می‌کنند',
    'home': 'کسانی که خانه را می‌چینند یا به خانه تازه اسباب‌کشی می‌کنند',
    'electronics': 'کسانی که پیش از خرید مشخصات و قیمت را مقایسه می‌کنند',
    'textile': 'کسانی که در فصل تخفیف لباس یا منسوجات خانه می‌خرند',
    'stationery': 'کسانی که کیف مدرسه یا میز کار خانه را آماده می‌کنند',
    'cosmetics': 'کسانی که محصول مراقبتی یا آرایشی ارزان‌تر از داروخانه می‌خواهند',
  },
  ur: {
    'fruits-vegetables': 'وہ گھر جو روز پکاتے ہیں اور تازہ سبزی پھل ہفتے بھر کا لیتے ہیں',
    'meat-deli': 'وہ لوگ جو گھر پر فیملی کا کھانا بناتے ہیں اور گوشت کلو کے حساب سے لیتے ہیں',
    'dairy-breakfast': 'فیملی ناشتہ، جہاں دودھ، پنیر اور مکھن سب سے پہلے ختم ہوتے ہیں',
    'bakery': 'وہ لوگ جو تازہ روٹی روز یا ایک دن چھوڑ کر لیتے ہیں',
    'pantry': 'وہ لوگ جو مہینے کا راشن ایک بار لے کر بنیادی چیزوں پر بچت کرتے ہیں',
    'beverages': 'وہ لوگ جو مشروبات کارٹن میں لیتے ہیں تاکہ گھر میں ختم نہ ہوں',
    'snacks': 'وہ لوگ جو مہمان یا اسکول کے لیے بازار سے سستا کچھ ڈھونڈتے ہیں',
    'frozen': 'وہ لوگ جو ہفتے کے درمیان جلدی کھانے کے لیے فریزر پر بھروسا کرتے ہیں',
    'cleaning': 'وہ لوگ جو صفائی کا سامان زیادہ مقدار میں لیتے ہیں، کیونکہ جلدی ختم ہوتا ہے',
    'personal-care': 'وہ لوگ جو روزمرہ نگہداشت سب سے کم فی یونٹ قیمت پر چاہتے ہیں',
    'baby': 'وہ مائیں جو ڈائپر یا دودھ کی فی عدد قیمت حساب کرتی ہیں',
    'pet': 'وہ لوگ جو پالتو جانور کا کھانا مہینے کے حساب سے لیتے ہیں',
    'kitchenware': 'وہ لوگ جو باورچی خانہ سجاتے ہیں یا کوئی ٹوٹی چیز بدلتے ہیں',
    'home': 'وہ لوگ جو گھر سجاتے ہیں یا نئے فلیٹ میں شفٹ ہوتے ہیں',
    'electronics': 'وہ لوگ جو خریدنے سے پہلے خصوصیات اور قیمت کا موازنہ کرتے ہیں',
    'textile': 'وہ لوگ جو سیل کے موسم میں کپڑے یا گھر کا ٹیکسٹائل لیتے ہیں',
    'stationery': 'وہ لوگ جو اسکول کا بیگ یا گھر کا ڈیسک تیار کرتے ہیں',
    'cosmetics': 'وہ لوگ جو نگہداشت یا میک اپ دواخانے سے سستا ڈھونڈتے ہیں',
  },
};


// Russian counts a thing: 1 раз, 2 раза, 5 раз, and 11-14 take the 5 form again. Same
// rule for every noun, so the three forms are passed in.
const ruPlural = (k, one, few, many) => {
  const t = k % 100;
  const d = k % 10;
  if (t >= 11 && t <= 14) return many;
  if (d === 1) return one;
  if (d >= 2 && d <= 4) return few;
  return many;
};
const ruRaz = (k) => ruPlural(k, 'раз', 'раза', 'раз');

// The nine slugs the first tables missed. On 27 Dec the catalogue had 21 category slugs
// and the tables named 12, so 10,480 offers (43%) printed the raw slug inside prose that
// was otherwise Arabic or Turkish - "Aynı mağazada other kategorisinde" - and had no
// audience line at all. A slug with no name is not printed anywhere: the sentence that
// would name it is dropped instead (see catKnown below).
const CAT_EXTRA = {
  ar: {
    other: 'منتجات متنوعة', 'home-living': 'مستلزمات بيت', drinks: 'مشروبات', toys: 'ألعاب',
    'baby-kids': 'مستلزمات أطفال', supplements: 'مكملات غذائية', pets: 'مستلزمات حيوانات',
    'ready-food': 'أكل جاهز', paper: 'مناديل وورق', clothing: 'ملابس',
  },
  tr: {
    other: 'çeşitli ürünler', 'home-living': 'ev ve yaşam', drinks: 'içecek', toys: 'oyuncak',
    'baby-kids': 'bebek ve çocuk', supplements: 'takviye', pets: 'evcil hayvan',
    'ready-food': 'hazır yemek', paper: 'kağıt ürünleri', clothing: 'giyim',
  },
  en: {
    other: 'miscellaneous', 'home-living': 'home and living', drinks: 'drinks', toys: 'toys',
    'baby-kids': 'baby and kids', supplements: 'supplements', pets: 'pet',
    'ready-food': 'ready meals', paper: 'paper goods', clothing: 'clothing',
  },
  ru: {
    other: 'разное', 'home-living': 'дом и быт', drinks: 'напитки', toys: 'игрушки',
    'baby-kids': 'детское', supplements: 'витамины и добавки', pets: 'товары для животных',
    'ready-food': 'готовая еда', paper: 'бумажные товары', clothing: 'одежда',
  },
  de: {
    other: 'Sonstiges', 'home-living': 'Wohnen und Haushalt', drinks: 'Getränke', toys: 'Spielzeug',
    'baby-kids': 'Baby und Kind', supplements: 'Nahrungsergänzung', pets: 'Tierbedarf',
    'ready-food': 'Fertiggerichte', paper: 'Papierwaren', clothing: 'Kleidung',
  },
  fr: {
    other: 'divers', 'home-living': 'maison et décoration', drinks: 'boissons', toys: 'jouets',
    'baby-kids': 'bébé et enfant', supplements: 'compléments', pets: 'animalerie',
    'ready-food': 'plats préparés', paper: 'papeterie et papier', clothing: 'vêtements',
  },
  es: {
    other: 'varios', 'home-living': 'hogar y decoración', drinks: 'bebidas', toys: 'juguetes',
    'baby-kids': 'bebé y niño', supplements: 'complementos', pets: 'mascotas',
    'ready-food': 'comida preparada', paper: 'papel y celulosa', clothing: 'ropa',
  },
  fa: {
    other: 'متفرقه', 'home-living': 'خانه و زندگی', drinks: 'نوشیدنی', toys: 'اسباب‌بازی',
    'baby-kids': 'نوزاد و کودک', supplements: 'مکمل', pets: 'حیوانات خانگی',
    'ready-food': 'غذای آماده', paper: 'محصولات کاغذی', clothing: 'پوشاک',
  },
  ur: {
    other: 'متفرق', 'home-living': 'گھر اور رہائش', drinks: 'مشروبات', toys: 'کھلونے',
    'baby-kids': 'بچے اور بچوں کا سامان', supplements: 'سپلیمنٹ', pets: 'پالتو جانور',
    'ready-food': 'تیار کھانا', paper: 'کاغذی مصنوعات', clothing: 'کپڑے',
  },
};

const AUDIENCE_EXTRA = {
  ar: {
    other: 'اللي بيدوّر على حاجة بره الأقسام الأساسية',
    'home-living': 'اللي بيجهّز بيته أو بيستبدل حاجة فيه',
    drinks: 'اللي بيشتري الشرب بالكرتونة عشان البيت ما يخلص منه',
    toys: 'اللي بيشتري لعبة لعيد ميلاد أو لمدرسة أو لمزاج حد صغير',
    'baby-kids': 'الأمهات والآباء اللي بيشتروا للصغار أسبوعيًا',
    supplements: 'اللي بياخد فيتامينات أو مكملات بشكل منتظم',
    pets: 'أصحاب الحيوانات اللي بيشتروا أكلهم بالشهر',
    'ready-food': 'اللي بيحتاج أكل جاهز بسرعة من غير طبخ',
    paper: 'اللي بيشتري مناديل وورقيات البيت بالكمية',
    clothing: 'اللي بيشتري هدوم في وقت التخفيضات',
  },
  tr: {
    other: 'ana reyonların dışında bir şey arayanlar',
    'home-living': 'evini kuran ya da evde bir şeyi değiştirenler',
    drinks: 'içeceği koliyle alıp evde eksik etmeyenler',
    toys: 'doğum günü, okul ya da küçük biri için oyuncak alanlar',
    'baby-kids': 'küçük çocuğu için haftalık alışveriş yapan anne babalar',
    supplements: 'vitamin ya da takviyeyi düzenli kullananlar',
    pets: 'evcil hayvanının mamasını aylık alanlar',
    'ready-food': 'yemek yapmadan hızlı bir şey isteyenler',
    paper: 'evde kağıt ve peçete ihtiyacını çoklu alanlar',
    clothing: 'indirim döneminde giysi alanlar',
  },
  en: {
    other: 'people looking for something outside the main aisles',
    'home-living': 'people furnishing a home or replacing something in it',
    drinks: 'people who buy drinks by the case so the house never runs out',
    toys: 'people buying a toy for a birthday, a school or a small someone',
    'baby-kids': 'parents doing the weekly shop for a small child',
    supplements: 'people who take vitamins or supplements regularly',
    pets: 'pet owners who buy their food by the month',
    'ready-food': 'people who want something quick without cooking',
    paper: 'people who buy the household paper and tissues in bulk',
    clothing: 'people buying clothes in the sales',
  },
  ru: {
    other: 'тем, кто ищет что-то вне основных отделов',
    'home-living': 'тем, кто обставляет дом или меняет в нём вещи',
    drinks: 'тем, кто берёт напитки упаковками, чтобы дома не заканчивались',
    toys: 'тем, кто берёт игрушку на день рождения, в школу или для малыша',
    'baby-kids': 'родителям, которые закупаются на неделю для маленького ребёнка',
    supplements: 'тем, кто регулярно принимает витамины или добавки',
    pets: 'владельцам животных, которые берут корм на месяц',
    'ready-food': 'тем, кто хочет быстро поесть без готовки',
    paper: 'тем, кто берёт бумагу и салфетки для дома с запасом',
    clothing: 'тем, кто берёт одежду на распродаже',
  },
  de: {
    other: 'Leute, die etwas außerhalb der Hauptabteilungen suchen',
    'home-living': 'Leute, die ein Zuhause einrichten oder etwas darin ersetzen',
    drinks: 'Leute, die Getränke kistenweise kaufen, damit zu Hause nichts ausgeht',
    toys: 'Leute, die ein Spielzeug zum Geburtstag, für die Schule oder für ein Kind kaufen',
    'baby-kids': 'Eltern, die für ein kleines Kind wöchentlich einkaufen',
    supplements: 'Leute, die Vitamine oder Nahrungsergänzung regelmäßig nehmen',
    pets: 'Tierhalter, die das Futter monatlich kaufen',
    'ready-food': 'Leute, die schnell etwas essen wollen, ohne zu kochen',
    paper: 'Leute, die Papier und Taschentücher für den Haushalt im Vorrat kaufen',
    clothing: 'Leute, die Kleidung im Sale kaufen',
  },
  fr: {
    other: 'ceux qui cherchent quelque chose hors des rayons principaux',
    'home-living': 'ceux qui équipent un logement ou y remplacent quelque chose',
    drinks: 'ceux qui achètent les boissons par pack pour que la maison n\'en manque jamais',
    toys: 'ceux qui achètent un jouet pour un anniversaire, l\'école ou un enfant',
    'baby-kids': 'les parents qui font les courses de la semaine pour un jeune enfant',
    supplements: 'ceux qui prennent des vitamines ou des compléments régulièrement',
    pets: 'les propriétaires d\'animaux qui achètent la nourriture au mois',
    'ready-food': 'ceux qui veulent manger vite sans cuisiner',
    paper: 'ceux qui achètent le papier et les mouchoirs de la maison en quantité',
    clothing: 'ceux qui achètent des vêtements pendant les soldes',
  },
  es: {
    other: 'quienes buscan algo fuera de los pasillos principales',
    'home-living': 'quienes amueblan una casa o cambian algo en ella',
    drinks: 'quienes compran bebidas por cajas para que en casa nunca falten',
    toys: 'quienes compran un juguete para un cumpleaños, el colegio o un pequeño',
    'baby-kids': 'madres y padres que hacen la compra semanal para un niño pequeño',
    supplements: 'quienes toman vitaminas o complementos con regularidad',
    pets: 'quienes tienen mascota y compran su comida por meses',
    'ready-food': 'quienes quieren comer algo rápido sin cocinar',
    paper: 'quienes compran papel y pañuelos para casa en cantidad',
    clothing: 'quienes compran ropa en rebajas',
  },
  fa: {
    other: 'کسانی که چیزی بیرون از بخش‌های اصلی می‌خواهند',
    'home-living': 'کسانی که خانه را می‌چینند یا چیزی در آن را عوض می‌کنند',
    drinks: 'کسانی که نوشیدنی را کارتنی می‌خرند تا در خانه تمام نشود',
    toys: 'کسانی که برای تولد، مدرسه یا یک بچه کوچک اسباب‌بازی می‌خرند',
    'baby-kids': 'پدر و مادرهایی که خرید هفتگی کودک خردسال را انجام می‌دهند',
    supplements: 'کسانی که ویتامین یا مکمل را مرتب مصرف می‌کنند',
    pets: 'کسانی که غذای حیوان خانگی را ماهانه می‌خرند',
    'ready-food': 'کسانی که بدون آشپزی چیزی سریع می‌خواهند',
    paper: 'کسانی که کاغذ و دستمال خانه را عمده می‌خرند',
    clothing: 'کسانی که در فصل تخفیف لباس می‌خرند',
  },
  ur: {
    other: 'وہ لوگ جو مرکزی شعبوں سے ہٹ کر کچھ ڈھونڈتے ہیں',
    'home-living': 'وہ لوگ جو گھر سجاتے ہیں یا گھر میں کوئی چیز بدلتے ہیں',
    drinks: 'وہ لوگ جو مشروبات کارٹن میں لیتے ہیں تاکہ گھر میں ختم نہ ہوں',
    toys: 'وہ لوگ جو سالگرہ، اسکول یا کسی چھوٹے کے لیے کھلونا لیتے ہیں',
    'baby-kids': 'وہ والدین جو چھوٹے بچے کا ہفتے کا راشن لیتے ہیں',
    supplements: 'وہ لوگ جو وٹامن یا سپلیمنٹ باقاعدگی سے لیتے ہیں',
    pets: 'وہ لوگ جو پالتو جانور کا کھانا مہینے کے حساب سے لیتے ہیں',
    'ready-food': 'وہ لوگ جو پکائے بغیر جلدی کچھ کھانا چاہتے ہیں',
    paper: 'وہ لوگ جو گھر کا کاغذ اور ٹشو زیادہ مقدار میں لیتے ہیں',
    clothing: 'وہ لوگ جو سیل کے موسم میں کپڑے لیتے ہیں',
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
      // The card price is a price, not a saving: it is stated with its own label and
      // never as a discount. site/cardprice.js still owns the note beside the price; this
      // sentence exists so the offer's own text says what the card costs too.
      card: (v) => `سعر الكارت ${v.cardMoney}، وهو للحاملين الكارت بس.`,
      valid: (v) => `السعر ساري في كتالوج ${v.store} لحد ${v.validDay}.`,
      // Both of these are counted, not estimated: an exact number of cheaper products in
      // the same store and category, and the store's own median discount written to one
      // decimal. The sentence is dropped when the group it counts is too small to mean
      // anything, so no page claims a position built on four products.
      rank: (v) => `في نفس المتجر، قسم ${v.cat}، فيه ${v.cheaper} منتج أرخص من السعر ده من إجمالي ${v.inCat}.`,
      disc: (v) => `الخصم ده ${v.discAbove ? 'أعلى' : 'أقل'} من وسيط خصومات نفس المتجر، ${v.discMedian}%.`,
      // A cheaper pack of the same product line in the same store. The match is the
      // shared sameLineKey() from scripts/unitprice.mjs - same brand, same title with the
      // size words stripped - and the price must be actually lower, so a near-name is not
      // an alternative and a higher price is not a saving.
      altsame: (v) => `نفس المنتج موجود في نفس المتجر بعبوة أرخص: ${v.altMoney}، أي أقل بـ${v.altGap}.`,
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
      card: (v) => `Kart fiyatı ${v.cardMoney}, karta özel.`,
      valid: (v) => `Fiyat ${v.store} kataloğunda ${v.validDay} tarihine kadar geçerli.`,
      rank: (v) => `Aynı mağazada ${v.cat} kategorisinde bu fiyattan daha ucuz ${v.cheaper} ürün var, toplam ${v.inCat} ürün içinde.`,
      disc: (v) => `Bu indirim, aynı mağazadaki indirimlerin medyanı olan %${v.discMedian} ${v.discAbove ? 'üzerinde' : 'altında'}.`,
      altsame: (v) => `Aynı mağazada aynı üründen daha ucuz bir paket var: ${v.altMoney}, ${v.altGap} daha az.`,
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
      card: (v) => `Card price ${v.cardMoney}, for card holders.`,
      valid: (v) => `The price holds in the ${v.store} catalogue until ${v.validDay}.`,
      rank: (v) => `In the same store's ${v.cat} there are ${v.cheaper} products cheaper than this, out of ${v.inCat}.`,
      disc: (v) => `That discount is ${v.discAbove ? 'above' : 'below'} the median discount in the same store, ${v.discMedian}%.`,
      altsame: (v) => `The same product comes in a cheaper pack in this store: ${v.altMoney}, ${v.altGap} less.`,
    },
  },
  ru: {
    audiencePrefix: 'Кому подходит: ',
    money: (v) => (num(v) == null ? null : num(v) + ' TL'),
    day: (iso) => { const d = dayOf(iso); return d ? `${d.d} ${MONTHS.ru[d.m]} ${d.y}` : null; },
    sep: ', ',
    s: {
      // The store stays in apposition ("в магазине Rossmann"): a brand name does not
      // decline, so the sentence holds whatever the chain is called.
      price: (v) => `${v.title} стоит ${v.money}${v.store ? ` в магазине ${v.store}` : ''}${v.size ? `, упаковка ${v.size}` : ''}.`,
      old: (v) => `До скидки было ${v.oldMoney}, разница ${v.diffMoney}${v.disc ? ` (скидка ${v.disc}%)` : ''}.`,
      unit: (v) => `Цена за единицу: ${v.unitMoney} за ${v.unitName} — по ней и сравнивают маленькую упаковку с большой.`,
      unitpos: (v) => (v.diffPct < 0
        ? `Это примерно на ${Math.abs(v.diffPct)}% ниже медианы категории «${v.cat}».`
        : `Это примерно на ${v.diffPct}% выше медианы категории «${v.cat}», так что сравнивайте, прежде чем брать с запасом.`),
      others: (v) => `Тот же товар есть ещё в магазинах: ${v.others}${v.more ? ` и ещё ${v.more}` : ''}.`,
      cheapest: (v) => (v.cheaper
        ? `Дешевле всего — ${v.cheapestStore}: ${v.cheapestMoney}, это на ${v.gapMoney} меньше.`
        : 'В последнем чтении эта цена ниже всех остальных.'),
      hist: (v) => (v.firstDay
        ? `С ${v.firstDay} мы видели его ${v.reads} ${ruRaz(v.reads)}: минимум ${v.minMoney}, максимум ${v.maxMoney}.`
        : `Мы видели его ${v.reads} ${ruRaz(v.reads)}: минимум ${v.minMoney}, максимум ${v.maxMoney}.`),
      histnow: () => 'Текущая цена — самая низкая из тех, что мы видели.',
      brand: (v) => `В этом же магазине есть ещё ${v.brandCount} ${ruPlural(v.brandCount, 'предложение', 'предложения', 'предложений')} ${v.brand}, если ищете замену у того же бренда.`,
      source: (v) => `Цена прочитана из каталога ${v.store} ${v.readDay}; с новым каталогом она меняется.`,
      card: (v) => `Цена по карте — ${v.cardMoney}, только для держателей карты.`,
      valid: (v) => `Цена действует в каталоге ${v.store} до ${v.validDay}.`,
      rank: (v) => `В том же магазине, категория «${v.cat}»: ${v.cheaper} товаров дешевле этого, всего ${v.inCat}.`,
      disc: (v) => `Скидка ${v.discAbove ? 'выше' : 'ниже'} медианы скидок этого магазина (${v.discMedian}%).`,
      altsame: (v) => `Тот же товар в этом магазине есть в более дешёвой упаковке: ${v.altMoney}, на ${v.altGap} меньше.`,
    },
  },
  de: {
    audiencePrefix: 'Für wen: ',
    money: (v) => (num(v) == null ? null : num(v) + ' TL'),
    day: (iso) => { const d = dayOf(iso); return d ? `${d.d}. ${MONTHS.de[d.m]} ${d.y}` : null; },
    sep: ', ',
    s: {
      price: (v) => `${v.title} kostet ${v.money}${v.store ? ` bei ${v.store}` : ''}${v.size ? `, Packung ${v.size}` : ''}.`,
      old: (v) => `Vor der Reduzierung ${v.oldMoney}, die Differenz ${v.diffMoney}${v.disc ? ` (${v.disc}% Rabatt)` : ''}.`,
      unit: (v) => `Grundpreis: ${v.unitMoney} pro ${v.unitName} — damit lässt sich eine kleine Packung mit einer großen vergleichen.`,
      unitpos: (v) => (v.diffPct < 0
        ? `Das liegt rund ${Math.abs(v.diffPct)}% unter dem Median der Kategorie „${v.cat}“.`
        : `Das liegt rund ${v.diffPct}% über dem Median der Kategorie „${v.cat}“ — vor dem Kauf im Vorrat vergleichen.`),
      others: (v) => `Dasselbe Produkt gibt es auch bei: ${v.others}${v.more ? ` und ${v.more} weiteren Märkten` : ''}.`,
      cheapest: (v) => (v.cheaper
        ? `Am günstigsten ist ${v.cheapestStore} mit ${v.cheapestMoney}, also ${v.gapMoney} weniger.`
        : 'In der letzten Lesung ist dieser Preis der niedrigste von allen.'),
      hist: (v) => `Wir haben es ${v.firstDay ? `seit ${v.firstDay} ` : ''}${v.reads === 2 ? 'zweimal' : `${v.reads} Mal`} gesehen: niedrigster Preis ${v.minMoney}, höchster ${v.maxMoney}.`,
      histnow: () => 'Der aktuelle Preis ist der niedrigste, den wir gesehen haben.',
      brand: (v) => `Im selben Markt gibt es ${v.brandCount} weitere Angebote von ${v.brand}, falls Sie eine Alternative derselben Marke suchen.`,
      source: (v) => `Preis gelesen aus dem Katalog von ${v.store} am ${v.readDay}; mit dem nächsten Katalog ändert er sich.`,
      card: (v) => `Kartenpreis ${v.cardMoney}, nur mit Kundenkarte.`,
      valid: (v) => `Der Preis gilt im Katalog von ${v.store} bis ${v.validDay}.`,
      rank: (v) => `Im selben Markt, Kategorie „${v.cat}“: ${v.cheaper} Produkte günstiger als dieses, insgesamt ${v.inCat}.`,
      disc: (v) => `Der Rabatt liegt ${v.discAbove ? 'über' : 'unter'} dem Median der Rabatte im selben Markt (${v.discMedian}%).`,
      altsame: (v) => `Dasselbe Produkt gibt es im selben Markt in einer günstigeren Packung: ${v.altMoney}, ${v.altGap} weniger.`,
    },
  },
  fr: {
    audiencePrefix: 'Pour qui : ',
    money: (v) => (num(v) == null ? null : num(v) + ' TL'),
    day: (iso) => { const d = dayOf(iso); return d ? `${d.d} ${MONTHS.fr[d.m]} ${d.y}` : null; },
    sep: ', ',
    s: {
      price: (v) => `${v.title} coûte ${v.money}${v.store ? ` chez ${v.store}` : ''}${v.size ? `, paquet ${v.size}` : ''}.`,
      old: (v) => `Avant la réduction : ${v.oldMoney}, soit ${v.diffMoney} d'écart${v.disc ? ` (${v.disc}% de remise)` : ''}.`,
      unit: (v) => `Prix unitaire : ${v.unitMoney} pour ${v.unitName}, le chiffre qui permet de comparer un petit paquet avec un grand.`,
      unitpos: (v) => (v.diffPct < 0
        ? `C'est environ ${Math.abs(v.diffPct)}% en dessous de la médiane de la catégorie « ${v.cat} ».`
        : `C'est environ ${v.diffPct}% au-dessus de la médiane de la catégorie « ${v.cat} », à vérifier avant d'acheter en quantité.`),
      others: (v) => `Le même produit existe aussi chez : ${v.others}${v.more ? ` et ${v.more} autres magasins` : ''}.`,
      cheapest: (v) => (v.cheaper
        ? `Le moins cher est ${v.cheapestStore} à ${v.cheapestMoney}, soit ${v.gapMoney} de moins.`
        : 'Lors de la dernière lecture, ce prix est le plus bas de tous.'),
      hist: (v) => `Nous l'avons vu ${v.reads} fois${v.firstDay ? ` depuis le ${v.firstDay}` : ''} : au plus bas ${v.minMoney}, au plus haut ${v.maxMoney}.`,
      histnow: () => 'Le prix actuel est le plus bas que nous ayons vu.',
      brand: (v) => `Il y a ${v.brandCount} autres offres ${v.brand} dans le même magasin, si vous cherchez une alternative de la même marque.`,
      source: (v) => `Prix lu dans le catalogue ${v.store} le ${v.readDay} ; il change avec le prochain catalogue.`,
      card: (v) => `Prix avec carte ${v.cardMoney}, réservé aux porteurs de la carte.`,
      valid: (v) => `Le prix est valable dans le catalogue ${v.store} jusqu'au ${v.validDay}.`,
      rank: (v) => `Dans le même magasin, catégorie « ${v.cat} » : ${v.cheaper} produits moins chers que celui-ci, sur ${v.inCat}.`,
      disc: (v) => `Cette remise est ${v.discAbove ? 'au-dessus' : 'en dessous'} de la remise médiane du même magasin (${v.discMedian}%).`,
      altsame: (v) => `Le même produit existe dans ce magasin en paquet moins cher : ${v.altMoney}, ${v.altGap} de moins.`,
    },
  },
  es: {
    audiencePrefix: 'Para quién: ',
    money: (v) => (num(v) == null ? null : num(v) + ' TL'),
    day: (iso) => { const d = dayOf(iso); return d ? `${d.d} de ${MONTHS.es[d.m]} de ${d.y}` : null; },
    sep: ', ',
    s: {
      price: (v) => `${v.title} cuesta ${v.money}${v.store ? ` en ${v.store}` : ''}${v.size ? `, paquete de ${v.size}` : ''}.`,
      old: (v) => `Antes de la rebaja costaba ${v.oldMoney}, una diferencia de ${v.diffMoney}${v.disc ? ` (${v.disc}% de descuento)` : ''}.`,
      unit: (v) => `Precio por unidad: ${v.unitMoney} por ${v.unitName}, la cifra que permite comparar un paquete pequeño con uno grande.`,
      unitpos: (v) => (v.diffPct < 0
        ? `Ese precio por unidad está un ${Math.abs(v.diffPct)}% por debajo de la mediana de ${v.cat}.`
        : `Ese precio por unidad está un ${v.diffPct}% por encima de la mediana de ${v.cat}, así que conviene compararlo antes de comprar en cantidad.`),
      others: (v) => `El mismo producto también está en: ${v.others}${v.more ? ` y ${v.more} tiendas más` : ''}.`,
      cheapest: (v) => (v.cheaper
        ? `El más barato es ${v.cheapestStore} a ${v.cheapestMoney}, ${v.gapMoney} menos.`
        : 'En la última lectura este precio es el más bajo de todos.'),
      hist: (v) => `Lo hemos visto ${v.reads} veces${v.firstDay ? ` desde el ${v.firstDay}` : ''}: mínimo ${v.minMoney}, máximo ${v.maxMoney}.`,
      histnow: () => 'El precio actual es el más bajo que hemos visto.',
      brand: (v) => `Hay ${v.brandCount} ofertas más de ${v.brand} en la misma tienda, si buscas una alternativa de la misma marca.`,
      source: (v) => `Precio leído del catálogo de ${v.store} el ${v.readDay}; cambia con el próximo catálogo.`,
      card: (v) => `Precio con tarjeta ${v.cardMoney}, solo con la tarjeta de la tienda.`,
      valid: (v) => `El precio es válido en el catálogo de ${v.store} hasta el ${v.validDay}.`,
      rank: (v) => `En la misma tienda, ${v.cat}: ${v.cheaper} productos más baratos que este, de ${v.inCat}.`,
      disc: (v) => `Ese descuento está ${v.discAbove ? 'por encima' : 'por debajo'} de la mediana de descuentos de la misma tienda (${v.discMedian}%).`,
      altsame: (v) => `El mismo producto tiene un paquete más barato en esta tienda: ${v.altMoney}, ${v.altGap} menos.`,
    },
  },
  fa: {
    audiencePrefix: 'برای چه کسانی: ',
    money: (v) => (num(v) == null ? null : num(v) + ' لیر'),
    day: (iso) => { const d = dayOf(iso); return d ? `${d.d} ${MONTHS.fa[d.m]} ${d.y}` : null; },
    sep: '، ',
    s: {
      price: (v) => `${v.title} در ${v.store || 'فروشگاه'} با قیمت ${v.money}${v.size ? `، بسته ${v.size}` : ''}.`,
      old: (v) => `قیمت پیش از تخفیف ${v.oldMoney} بود، اختلاف ${v.diffMoney}${v.disc ? ` (${v.disc}% تخفیف)` : ''}.`,
      unit: (v) => `قیمت واحد ${v.unitMoney} برای هر ${v.unitName} است؛ همان عددی که بسته کوچک را با بسته بزرگ مقایسه می‌کند.`,
      unitpos: (v) => (v.diffPct < 0
        ? `این قیمت واحد حدود ${Math.abs(v.diffPct)}% پایین‌تر از میانه دسته «${v.cat}» است.`
        : `این قیمت واحد حدود ${v.diffPct}% بالاتر از میانه دسته «${v.cat}» است، پس پیش از خرید عمده مقایسه کنید.`),
      others: (v) => `همین محصول در این فروشگاه‌ها هم هست: ${v.others}${v.more ? ` و ${v.more} فروشگاه دیگر` : ''}.`,
      cheapest: (v) => (v.cheaper
        ? `ارزان‌ترین ${v.cheapestStore} با ${v.cheapestMoney} است، یعنی ${v.gapMoney} کمتر.`
        : 'در آخرین خوانش این قیمت از همه کمتر است.'),
      hist: (v) => `این محصول را ${v.firstDay ? `از ${v.firstDay} ` : ''}${v.reads} بار دیده‌ایم: کمترین ${v.minMoney} و بیشترین ${v.maxMoney}.`,
      histnow: () => 'قیمت فعلی کمترین قیمتی است که دیده‌ایم.',
      brand: (v) => `در همین فروشگاه ${v.brandCount} پیشنهاد دیگر از ${v.brand} هست، اگر جایگزینی از همان برند می‌خواهید.`,
      source: (v) => `قیمت از کاتالوگ ${v.store} در ${v.readDay} خوانده شده و با کاتالوگ بعدی تغییر می‌کند.`,
      card: (v) => `قیمت با کارت ${v.cardMoney}، مخصوص دارندگان کارت.`,
      valid: (v) => `قیمت در کاتالوگ ${v.store} تا ${v.validDay} معتبر است.`,
      rank: (v) => `در همان فروشگاه، دسته «${v.cat}»: ${v.cheaper} محصول ارزان‌تر از این، از مجموع ${v.inCat}.`,
      disc: (v) => `این تخفیف ${v.discAbove ? 'بالاتر' : 'پایین‌تر'} از میانه تخفیف‌های همین فروشگاه (${v.discMedian}%) است.`,
      altsame: (v) => `همین محصول در همین فروشگاه بسته ارزان‌تری دارد: ${v.altMoney}، ${v.altGap} کمتر.`,
    },
  },
  ur: {
    audiencePrefix: 'کس کے لیے: ',
    money: (v) => (num(v) == null ? null : num(v) + ' لیر'),
    day: (iso) => { const d = dayOf(iso); return d ? `${d.d} ${MONTHS.ur[d.m]} ${d.y}` : null; },
    sep: '، ',
    s: {
      price: (v) => `${v.title} — ${v.store ? `${v.store} میں ` : ''}${v.money}${v.size ? `، پیک ${v.size}` : ''}۔`,
      old: (v) => `کٹوتی سے پہلے قیمت ${v.oldMoney} تھی، فرق ${v.diffMoney}${v.disc ? ` (${v.disc}% کٹوتی)` : ''}۔`,
      unit: (v) => `فی یونٹ قیمت ${v.unitMoney} فی ${v.unitName} ہے، اسی سے چھوٹے اور بڑے پیک کا موازنہ ہوتا ہے۔`,
      unitpos: (v) => (v.diffPct < 0
        ? `یہ فی یونٹ قیمت «${v.cat}» کے وسط سے تقریباً ${Math.abs(v.diffPct)}% کم ہے۔`
        : `یہ فی یونٹ قیمت «${v.cat}» کے وسط سے تقریباً ${v.diffPct}% زیادہ ہے، اس لیے زیادہ مقدار لینے سے پہلے موازنہ کریں۔`),
      others: (v) => `یہی پروڈکٹ ان اسٹورز پر بھی ہے: ${v.others}${v.more ? ` اور ${v.more} اسٹورز` : ''}۔`,
      cheapest: (v) => (v.cheaper
        ? `سب سے سستا ${v.cheapestStore} ہے: ${v.cheapestMoney}، یعنی اس قیمت سے ${v.gapMoney} کم۔`
        : 'آخری بار پڑھنے پر یہ قیمت سب سے کم تھی۔'),
      hist: (v) => `ہم نے یہ ${v.firstDay ? `${v.firstDay} سے ` : ''}${v.reads} بار دیکھا ہے: کم سے کم ${v.minMoney}، زیادہ سے زیادہ ${v.maxMoney}۔`,
      histnow: () => 'موجودہ قیمت وہ کم ترین ہے جو ہم نے دیکھی۔',
      brand: (v) => `اسی اسٹور پر ${v.brand} کی ${v.brandCount} مزید پیشکشیں ہیں، اگر اسی برانڈ کا متبادل چاہیے۔`,
      source: (v) => `قیمت ${v.store} کے کیٹلاگ سے ${v.readDay} کو پڑھی گئی؛ اگلے کیٹلاگ کے ساتھ بدل جاتی ہے۔`,
      card: (v) => `کارٹ کی قیمت ${v.cardMoney}، صرف کارٹ رکھنے والوں کے لیے۔`,
      valid: (v) => `قیمت ${v.store} کے کیٹلاگ میں ${v.validDay} تک لاگو ہے۔`,
      rank: (v) => `اسی اسٹور میں «${v.cat}»: اس قیمت سے ${v.cheaper} مصنوعات سستے، کل ${v.inCat} میں۔`,
      disc: (v) => `یہ کٹوتی اسی اسٹور کی کٹوتیوں کے وسط (${v.discMedian}%) سے ${v.discAbove ? 'زیادہ' : 'کم'} ہے۔`,
      altsame: (v) => `یہی پروڈکٹ اسی اسٹور میں سستے پیک میں بھی ہے: ${v.altMoney}، ${v.altGap} کم۔`,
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
  // A category with no name in this language is not printed: the sentences that would
  // name it are dropped below, rather than showing the raw slug inside prose.
  const cat = ctx.catName || (CAT[lang] && CAT[lang][o.category]) || (CAT_EXTRA[lang] && CAT_EXTRA[lang][o.category]) || '';
  const price = n(o.price);
  const old = n(o.old_price);
  const disc = n(o.discount_pct);
  const up = o.unit_price && n(o.unit_price.value) ? o.unit_price : null;
  const size = o.unit || o.size_text || null;
  const brand = o.brand || null;
  const cardP = n(o.card_price != null ? o.card_price : ctx.cardPrice);
  const validIso = (o.valid && o.valid.end) || ctx.validEnd || null;
  const v = {
    title: o.title, store, cat, size, brand,
    money: P.money(price),
    oldMoney: P.money(old),
    diffMoney: price && old ? P.money(old - price) : null,
    unitMoney: up ? P.money(up.value) : null,
    unitName: up ? unitLabel(lang, up.unit) : null,
    disc: disc ? Math.round(disc) : null,
    readDay: P.day(ctx.readDate) || (ctx.readDate ? String(ctx.readDate) : null),
    // Both come off the offer row, with the caller's context as a fallback, so a pack
    // works whether the row or the caller carries them.
    cardMoney: cardP == null ? null : P.money(cardP),
    validDay: P.day(validIso),
    // Counted facts: how many products in the same store and category are cheaper, and
    // where this discount sits against the store's own median discount.
    cheaper: n(ctx.cheaperInCat),
    inCat: n(ctx.catSize),
    discMedian: ctx.storeDiscMedian == null ? null : num(ctx.storeDiscMedian),
    discAbove: ctx.storeDiscMedian != null && disc != null ? disc > ctx.storeDiscMedian : null,
    // The cheaper pack of the same line, only when it is really cheaper.
    altMoney: n(ctx.altSamePrice) ? P.money(ctx.altSamePrice) : null,
    altGap: n(ctx.altSamePrice) && price ? P.money(price - Number(ctx.altSamePrice)) : null,
  };

  if (price) add('price', P.s.price(v));
  // The card price is not repeated here. It is shown by site/cardprice.js with the owner's
  // own label and a sentence that says it is not a discount; a second sentence calling the
  // difference a saving would be a discount claim the card price does not make.
  if (old && price && old > price) add('old', P.s.old(v));
  // Only a card price that is actually below the shelf price is a card price: an equal or
  // higher one is the store's own number and says nothing about this offer.
  if (v.cardMoney && price && cardP < price) add('card', P.s.card(v));
  if (up) {
    add('unit', P.s.unit(v));
    const med = n(ctx.catMedianUnit);
    if (med && up.value > 0) {
      const diff = Math.round(((up.value - med) / med) * 100);
      if (Math.abs(diff) >= 5 && cat) add('unitpos', P.s.unitpos({ ...v, diffPct: diff }));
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
  // A group of 30 is the floor: below it a rank is noise dressed as a fact, so the
  // sentence is dropped rather than qualified.
  if (v.cheaper != null && v.inCat != null && v.inCat >= 30 && cat) add('rank', P.s.rank(v));
  // The comparison uses the unrounded median and only speaks when the gap is at least a
  // point, so the one-decimal number written on the page cannot make the claim false.
  if (v.discMedian && v.discAbove !== null && disc != null && Math.abs(disc - ctx.storeDiscMedian) >= 1) add('disc', P.s.disc(v));
  // Only a pack that costs less is an alternative worth naming, and only when the shared
  // line key matched: no key means no sentence, never a guess at a similar name.
  if (v.altMoney && v.altGap && n(ctx.altSamePrice) < price) add('altsame', P.s.altsame(v));
  if (ctx.brandCount && brand && ctx.brandCount > 1) add('brand', P.s.brand({ ...v, brandCount: ctx.brandCount }));
  if (ctx.audience) {
    const line = (P.audiencePrefix || '') + ctx.audience;
    add('audience', /[.!؟]$/.test(line) ? line : line + '.');
  }
  if (ctx.readDate && store) add('source', P.s.source(v));
  if (v.validDay && store) add('valid', P.s.valid(v));
  return out;
}

export function offerText(o, ctx = {}) {
  const lang = PACK[ctx.lang] ? ctx.lang : 'ar';
  const audience = ctx.audience || (AUDIENCE[lang] && AUDIENCE[lang][o.category])
    || (AUDIENCE_EXTRA[lang] && AUDIENCE_EXTRA[lang][o.category]) || null;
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
