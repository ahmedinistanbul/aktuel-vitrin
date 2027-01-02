// Shared taxonomy: one category set, named in Arabic / English / Turkish.
// Şok offers use Şok's own category pages; BİM offers are matched by keyword
// (documented on the site as our grouping, not BİM's).

export const CATEGORIES = [
  { slug: 'fruits-vegetables', ar: 'خضار وفواكه', en: 'Fruit & Veg', tr: 'Meyve ve Sebze' , fa: 'میوه و سبزیجات', ru: 'Овощи и фрукты' , es: 'Fruta y verdura' , ur: 'پھل اور سبزیاں' , de: 'Obst & Gemüse', fr: 'Fruits & légumes' },
  { slug: 'meat-deli', ar: 'لحوم ومصنّعات', en: 'Meat & Deli', tr: 'Et ve Şarküteri' , fa: 'گوشت و فرآورده‌ها', ru: 'Мясо и деликатесы' , es: 'Carne y charcutería' , ur: 'گوشت اور ڈیلی' , de: 'Fleisch & Feinkost', fr: 'Viande & charcuterie' },
  { slug: 'dairy-breakfast', ar: 'ألبان وإفطار', en: 'Dairy & Breakfast', tr: 'Süt ve Kahvaltılık' , fa: 'لبنیات و صبحانه', ru: 'Молочное и завтраки' , es: 'Lácteos y desayuno' , ur: 'ڈیری اور ناشتہ' , de: 'Milch & Frühstück', fr: 'Laitier & petit-déjeuner' },
  { slug: 'bakery', ar: 'مخبوزات', en: 'Bakery', tr: 'Fırın' , fa: 'نان و شیرینی', ru: 'Хлеб и выпечка' , es: 'Panadería' , ur: 'بیکری' , de: 'Backwaren', fr: 'Boulangerie' },
  { slug: 'frozen', ar: 'مجمّدات', en: 'Frozen', tr: 'Dondurulmuş' , fa: 'منجمد', ru: 'Замороженное' , es: 'Congelados' , ur: 'منجمد' , de: 'Tiefkühl', fr: 'Surgelés' },
  { slug: 'pantry', ar: 'مواد أساسية', en: 'Pantry & Cooking', tr: 'Yemeklik' , fa: 'خواروبار و پخت', ru: 'Бакалея' , es: 'Despensa y cocina' , ur: 'راشن اور پکائی' , de: 'Vorrat & Kochen', fr: 'Épicerie & cuisine' },
  { slug: 'snacks', ar: 'سناكس وحلويات', en: 'Snacks & Sweets', tr: 'Atıştırmalık' , fa: 'تنقلات و شیرینی', ru: 'Снеки и сладости' , es: 'Aperitivos y dulces' , ur: 'اسنیکس اور مٹھائی' , de: 'Snacks & Süßes', fr: 'Snacks & sucreries' },
  { slug: 'drinks', ar: 'مشروبات', en: 'Drinks', tr: 'İçecek' , fa: 'نوشیدنی', ru: 'Напитки' , es: 'Bebidas' , ur: 'مشروبات' , de: 'Getränke', fr: 'Boissons' },
  { slug: 'supplements', ar: 'مكمّلات غذائية', en: 'Supplements', tr: 'Takviye' , fa: 'مکمل غذایی', ru: 'Добавки' , es: 'Complementos' , ur: 'سپلیمنٹس' , de: 'Nahrungsergänzung', fr: 'Compléments' },
  { slug: 'personal-care', ar: 'عناية شخصية', en: 'Personal Care', tr: 'Kişisel Bakım' , fa: 'مراقبت شخصی', ru: 'Личная гигиена' , es: 'Cuidado personal' , ur: 'ذاتی نگہداشت' , de: 'Körperpflege', fr: 'Soin personnel' },
  { slug: 'baby-kids', ar: 'أطفال', en: 'Baby & Kids', tr: 'Anne & Bebek' , fa: 'نوزاد و کودک', ru: 'Дети' , es: 'Bebé y niños' , ur: 'بچے' , de: 'Baby & Kind', fr: 'Bébé & enfants' },
  { slug: 'cleaning', ar: 'تنظيف', en: 'Cleaning', tr: 'Temizlik' , fa: 'نظافت', ru: 'Уборка' , es: 'Limpieza' , ur: 'صفائی' , de: 'Reinigung', fr: 'Entretien' },
  { slug: 'paper', ar: 'ورقيات', en: 'Paper & Tissue', tr: 'Kağıt Ürünler' , fa: 'دستمال کاغذی', ru: 'Бумага и салфетки' , es: 'Papel y celulosa' , ur: 'کاغذ و ٹشو' , de: 'Papier & Taschentücher', fr: 'Papier & mouchoirs' },
  { slug: 'pets', ar: 'حيوانات أليفة', en: 'Pets', tr: 'Evcil Dostlar' , fa: 'حیوانات خانگی', ru: 'Питомцы' , es: 'Mascotas' , ur: 'پالتو جانور' , de: 'Haustiere', fr: 'Animaux' },
  { slug: 'clothing', ar: 'ملابس', en: 'Clothing', tr: 'Giyim' , fa: 'پوشاک', ru: 'Одежда' , es: 'Ropa' , ur: 'کپڑے' , de: 'Kleidung', fr: 'Vêtements' },
  { slug: 'home-living', ar: 'منزل ومعيشة', en: 'Home & Living', tr: 'Ev ve Yaşam' , fa: 'خانه و زندگی', ru: 'Дом и быт' , es: 'Hogar' , ur: 'گھر اور رہن سہن' , de: 'Haus & Wohnen', fr: 'Maison & déco' },
  { slug: 'ready-food', ar: 'وجبات جاهزة', en: 'Ready Food', tr: 'Hazır Yemek' , fa: 'غذای آماده', ru: 'Готовая еда' , es: 'Comida preparada' , ur: 'تیار کھانا' , de: 'Fertiggerichte', fr: 'Plats préparés' },
  { slug: 'electronics', ar: 'إلكترونيات', en: 'Electronics', tr: 'Elektronik' , fa: 'الکترونیک', ru: 'Электроника' , es: 'Electrónica' , ur: 'الیکٹرانکس' , de: 'Elektronik', fr: 'Électronique' },
  { slug: 'toys', ar: 'ألعاب', en: 'Toys', tr: 'Oyuncak' , fa: 'اسباب‌بازی', ru: 'Игрушки' , es: 'Juguetes' , ur: 'کھلونے' , de: 'Spielzeug', fr: 'Jouets' },
  { slug: 'stationery', ar: 'قرطاسية', en: 'Stationery', tr: 'Kırtasiye' , fa: 'نوشت‌افزار', ru: 'Канцтовары' , es: 'Papelería' , ur: 'اسٹیشنری' , de: 'Schreibwaren', fr: 'Papeterie' },
  { slug: 'other', ar: 'عروض أخرى', en: 'Other Offers', tr: 'Diğer' , fa: 'پیشنهادهای دیگر', ru: 'Другое' , es: 'Otras ofertas' , ur: 'دیگر آفرز' , de: 'Weitere Angebote', fr: 'Autres offres' },
];

export const CAT_BY_SLUG = Object.fromEntries(CATEGORIES.map((c) => [c.slug, c]));

// Şok's own category ids (from sokmarket.com.tr category filter) -> our slug
export const SOK_CATEGORY_IDS = {
  20: 'fruits-vegetables',
  160: 'meat-deli',
  460: 'dairy-breakfast',
  890: 'dairy-breakfast',
  1550: 'frozen',
  1770: 'pantry',
  20376: 'snacks',
  20505: 'drinks',
  20395: 'personal-care',
  20634: 'baby-kids',
  20647: 'cleaning',
  20875: 'paper',
  20880: 'pets',
  20886: 'clothing',
  20898: 'home-living',
  109602: 'ready-food',
};

// Ordered keyword rules for BİM product names (Turkish, upper-case compare).
const RULES = [
  ['pets', ['KEDI MAMASI', 'KÖPEK MAMASI', 'KEDİ', 'KÖPEK', 'KUŞ YEMİ', 'AKVARYUM', 'EVEL DOST']],
  ['baby-kids', ['BEBEK', 'ÇOCUK', 'MAMA', 'BEBEK BEZİ', 'EMZİK', 'BİBERON', 'ISLAK HAVLU']],
  ['personal-care', ['MASCARA', 'MASKARA', 'EYELINER', 'LIP BALM', 'LIP CARE', 'CONCEALER', 'ROLL ON', 'ROLL-ON', 'BODY MIST', 'DEO SPREY', 'PREZERVATİF', 'VAZELİN', 'BANYO LİFİ', 'YÜZ TAŞI', 'KAĞIT TÖRPÜ', 'TIRNAK MAKASI', 'CIMBIZ', 'SAÇ FIRÇA', 'SAÇ TARAĞI', 'KETEN TAÇ', 'YILBAŞI TACI', 'HİDROFİL PAMUK', 'AĞIZ BAKIM SUYU', 'MAKYAJ TEMİZLEME', 'MAKYAJ TEMİZLEYİCİ', 'MİSEL', 'ERİYEN MASKE', 'SAÇ KÖPÜĞÜ', 'SAÇ YAĞI', 'WAX', 'PUTTY', 'JÖLE',
    'ŞAMPUAN', 'DUŞ JELİ', 'DİŞ MACUNU', 'DİŞ FIRÇA', 'PARFÜM', 'DEODORANT', 'TRAŞ', 'JİLET', 'PED ', 'HİJYENİK PED', 'KREM', 'RUJ', 'MASKARA', 'SAÇ BOYASI', 'EL KREMİ', 'YÜZ TEMİZLE', 'GÜNEŞ KREMİ', 'TIRAŞ']],
  ['cleaning', ['ASPEROX', 'KİR VE YAĞ', 'LAVABO', 'FAYANS', 'DETERJAN', 'ÇAMAŞIR SUYU', 'BULAŞIK', 'YUMUŞATICI', 'TEMİZLİK', 'OVMA', 'CAM SİL', 'KİREÇ ÇÖZ', 'YAĞ ÇÖZ', 'ÇAMAŞIR SABUNU', 'BULAŞIK MAKİNESİ TABLET',
    // The bag, not what is printed on it: a lemon-scented rubbish bag is not fruit.
    'ÇÖP TORBA', 'ÇÖP POŞET', 'BUZDOLABI POŞET', 'BÜZGÜLÜ TORBA']],
  ['paper', ['PEÇETE', 'TUVALET KAĞIDI', 'KAĞIT HAVLU', 'HAVLU KAĞIT', 'RULO KAĞIT', 'KAĞIT HAVLU']],
  ['home-living', ['TENCERE', 'TAVA', 'SAHAN', 'RONDO', 'KASE', 'BARDAK', 'TABAK', 'ÇATAL', 'KAŞIK', 'BIÇAK', 'MUTFAK', 'HALI', 'YASTIK', 'YATAK', 'BATTANİYE', 'AMPUL', 'MUM', 'SÜPÜRGE', 'ÜTÜ', 'SAKLAMA KABI', 'NEVRESİM']],
  ['clothing', ['TİŞÖRT', 'PANTOLON', 'ÇORAP', 'ÇORABI', 'AYAKKABI', 'MONT', 'KAZAK', 'ELBİSE', 'PİJAMA', 'İÇ ÇAMAŞIR', 'EŞOFMAN', 'GÖMLEK', 'TERLİK', 'BERE', 'ATKI', 'ŞORT']],
  ['supplements', ['VİTAMİN', 'FLAVA', 'OMEGA', 'MAGNEZYUM', 'KREATİN', 'BCAA', 'GLUTAMİN', 'PROTEİN', 'ELEKTROLİT', 'BROMELAIN', 'THERMO', 'MULTİVİTAMİN', 'CİTRULLİNE', 'ARGİNİN', 'KOLLAJEN', 'PROBİYOTİK', 'AMİNO', 'ÇİNKO', 'B12', 'D3 ']],
  ['frozen', ['DONDURMA', 'DONMUŞ', 'MİLFÖY', 'Hazır PİZZA']],
  ['meat-deli', ['DANA', 'KUZU', 'TAVUK', 'HİNDİ', 'KAVURMA', 'SUCUK', 'SALAM', 'SOSİS', 'PASTIRMA', 'FÜME', 'KIYMA', 'BONFİLE', 'PİLİÇ', 'BALIK', 'JAMBON', 'ANTRIKOT', 'KANAT', 'BAGET', 'BUT ']],
  ['dairy-breakfast', ['SÜT', 'YOĞURT', 'PEYNİR', 'TEREYAĞ', 'MARGARİN', 'KAYMAK', 'AYRAN', 'LABNE', 'KAŞAR', 'YUMURTA', 'ZEYTİN', 'BALI', 'REÇEL', 'TAHİN', 'SÜRME PEYNİR', 'LOR ', 'KEFİR', 'KREMA PEYNİR', 'EKŞİ MAYALI', 'TAM BUĞDAY EKMEĞİ']],
  ['bakery', ['EKMEK', 'PİDE', 'LAVAŞ', 'BÖREK', 'BÖREĞİ', 'SİMİT', 'POĞAÇA', 'GRİSİNİ', 'GRİSSİNİ', 'BAGET EKMEK']],
  ['pantry', ['AYÇİÇEK YAĞI', 'ZEYTİNYAĞI', 'SIVI YAĞ', 'KIZARTMALIK YAĞ', 'BUĞDAY UNU', 'HİNDİSTAN CEVİZİ', 'KABARTMA TOZU', 'SOS ', 'RANCH', 'CHIPOTLE', 'ŞEKER', 'PİRİNÇ', 'MAKARNA', 'NOODLE', 'MANTI', 'BULGUR', 'SALÇA', 'BAHARAT', 'TUZ ', 'SİRKE', 'KONSERVE', 'NOHUT', 'MERCİMEK', 'KURU FASULYE', 'ÇAY ', 'KAHVE', 'KAKAO', 'KARBONAT', 'NUTELLA', 'FISTIK EZMESİ', 'PEKMEZ', 'SOS ', 'MAYONEZ', 'KETÇAP', 'HARDAL', 'TURŞU', 'GARNİTÜR', 'GALETA UNU', 'HİNDİSTAN CEVİZİ YAĞI']],
  ['snacks', ['CİPS', 'ÇİKOLATA', 'GOFRET', 'BİSKÜVİ', 'KRAKER', 'KURUYEMİŞ', 'FINDIK', 'FISTIĞI', 'CEVİZ', 'LOKUM', 'SAKIZ', 'ŞEKERLEME', 'KURABİYE', 'PATLAMIŞ MISIR', 'MISIR', 'ÇEREZ', 'TATLI', 'TRİLEÇE', 'HELVA', 'TOFİTA', 'DRAJE',
    'PASTİL', 'ÇEKİRDEK', 'ÇEKİRDEĞİ', 'DİDO', 'ÇİZİ', 'ALBENİ', 'OLALA', 'METRO BÜYÜK BOY', 'GUMMY', 'NAPOLİTEN', 'EKLER', 'PATLAK', 'ONE O', 'ONEO', 'COCOSTAR', 'CHOCOBITE', 'HALLEY', 'HANIMELLER', 'ÇOKONAT', 'SOUR PATCH', 'HARIBO', 'KITKAT', 'LOLLIPOP', 'SLIMY', 'SUPER SEEDS', 'SİYEZ PATLAĞI', 'KARAM ']],
  ['drinks', ['COLA', 'ICED TEA', 'ICE TEA', 'ÇAMLICA', 'SU ', 'MEYVE SUYU', 'KOLA', 'GAZOZ', 'SODA', 'MİNERALLİ', 'ENERJİ İÇECE', 'İÇECEK', 'LİMONATA', 'ŞALGAM', 'SOĞUK ÇAY', 'MADEN SUYU', 'LATTE', 'NESCAFE']],
  ['fruits-vegetables', ['KAYISI', 'BEZELYE', 'MEYVE', 'SEBZE', 'DOMATES', 'SALATALIK', 'MUZ', 'ELMA', 'PORTAKAL', 'PATATES', 'SOĞAN', 'LİMON', 'BİBER', 'KABAK', 'PATLICAN', 'HAVUÇ', 'ÇİLEK', 'ÜZÜM', 'AVOKADO', 'MANDALİNA', 'NAR ', 'KİVİ', 'ANANAS', 'SARIMSAK', 'MAYDANOZ']],
  ['ready-food', ['HAMBURGER', 'HAZIR YEMEK', 'PİZZA', 'DÖNER', 'LAHMACUN', 'SANDVİÇ', 'TOST', 'KÖFTE']],
];

// Unambiguous food words win over cosmetic words like KREM in "kremalı".
const STRONG_FOOD = [
  ['snacks', ['GOFRET', 'ÇİKOLATA', 'CIKOLATA', 'BİSKÜVİ', 'BISKUVI', 'CİPS', 'CIPS', 'KRAKER', 'KURABİYE', 'LOKUM', 'ŞEKERLEME', 'SAKIZ', 'DRAJE', 'KEK', 'TATLI', 'LOLİPOP', 'LOLIPOP', 'LOLLIPOP']],
  ['dairy-breakfast', ['SÜT', 'SUT', 'YOĞURT', 'YOGURT', 'PEYNİR', 'PEYNIR', 'AYRAN', 'KEFİR', 'KAYMAK', 'LABNE', 'KAŞAR', 'KASAR', 'ÇOKOKREM', 'COKOKREM', 'KREM ÇİKOLATA', 'FINDIK KREM', 'TAHİN', 'BAL ', 'REÇEL', 'RECEL']],
  ['drinks', ['MEYVE SUYU', 'GAZOZ', 'KOLA', 'SODA', 'MADEN SUYU', 'LİMONATA', 'ENERJİ İÇECE', 'SOĞUK ÇAY', 'ÇAYKUR', 'ÇAY ', 'CAY ', 'KAHVE', 'NESCAFE', 'SU 5 L', 'SU 1,5']],
  ['pantry', ['AYÇİÇEK YAĞI', 'ZEYTİNYAĞI', 'MAKARNA', 'PİRİNÇ', 'BULGUR', 'UN ', 'ŞEKER', 'SALÇA', 'TUZ ']],
];

// A cosmetic or household word wins over any food word in the same name. Without
// this, a hair dye called "Koyu Kahve" is a drink and a toothpaste named "Çay &
// Kahve" is a beverage, and the wrong category then feeds the related strip, the
// search ranking and the aisle comparison at once.
const NON_FOOD = [
  ['personal-care', ['ŞAMPUAN', 'DİŞ MACUNU', 'DİŞ FIRÇA', 'DİŞ İPİ', 'MASKARA', 'RUJ', 'OJE', 'EYELINER', 'PARFÜM', 'DEODORANT', 'ROLL-ON', 'TIRAŞ', 'JİLET', 'HİJYENİK PED', 'ISLAK HAVLU', 'SAÇ BOYASI', 'SAÇ SPREY', 'SAÇ MASKESİ', 'SAÇ KREMİ', 'SAÇ SERUMU', 'ŞEKİLLENDİRİCİ', 'FÖN SÜTÜ', 'YÜZ TEMİZLEME', 'MAKYAJ TEMİZLEYİCİ', 'MİSEL', 'YÜZ TONİK', 'YÜZ KREMİ', 'BB KREM', 'EL KREMİ', 'GÜNEŞ KREMİ', 'VÜCUT LOSYON', 'EL LOSYON', 'BODY MIST', 'VÜCUT MIST', 'DUŞ JELİ', 'SABUN', 'GÖZ ALICI', 'PALETTE GÖZ', 'TONİK', 'SERUM', 'MASKARA', 'KAPATICI', 'ALLIK', 'FONDÖTEN', 'KOLAJEN KREM']],
  ['cleaning', ['DETERJAN', 'ÇAMAŞIR SUYU', 'BULAŞIK TABLET', 'YUMUŞATICI', 'OVMA KREMİ', 'KİREÇ ÇÖZÜCÜ', 'YAĞ ÇÖZÜCÜ', 'CAM TEMİZLEYİCİ', 'YÜZEY TEMİZLEYİCİ']],
  ['paper', ['PİŞİRME KAĞIDI', 'KAĞIT MENDİL', 'TUVALET KAĞIDI', 'KAĞIT HAVLU', 'PEÇETE', 'RULO KAĞIT']],
  ['home-living', ['RAF DÜZENLEYİCİ', 'KESME TAHTASI', 'ÇAMAŞIR SEPETİ', 'KURUTMALIK', 'KUPA', 'SÜRAHİ', 'VAZO', 'ÇARŞAF', 'PASPAS', 'MEZURA', 'SIRT ÇANTASI', 'ŞEMSİYE', 'TENCERE', 'TAVA ', 'FİNCAN', 'BARDAK', 'TABAK', 'ÇATAL', 'KAŞIK', 'BIÇAK SETİ', 'SAKLAMA KABI', 'NEVRESİM', 'BATTANİYE', 'HALI', 'AMPUL', 'SÜPÜRGE', ' ÜTÜ ']],
  ['clothing', ['TİŞÖRT', 'PANTOLON', 'ÇORAP', 'MONT', 'KAZAK', 'PİJAMA', 'İÇ ÇAMAŞIR', 'EŞOFMAN', 'GÖMLEK', 'TERLİK', 'KAŞKORSE', 'TAYT', 'POLAR KADIN', ' ŞAL ', 'ŞAPKA', 'SIRT ÇANTASI', 'PELÜŞ ÇANTA', 'BERE', 'ATKI']],
];
const decodeEnt = (v) => String(v == null ? '' : v)
  .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(Number(d)))
  .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

// Turkish upper-casing turns "i" into "İ", so a keyword written with a plain I
// never matches a name that contains an i ("Eyeliner" becomes "EYELİNER"). Fold
// both sides the same way, or half the English-named cosmetics stay uncategorised.
const foldTr = (v) => String(v == null ? '' : v)
  .toLocaleUpperCase('tr-TR')
  .replace(/\u0130/g, 'I')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '');

// A keyword has to be a word, not a piece of one. Matching "KOLA" inside "ÇİKOLATA"
// filed 267 chocolate bars under drinks, and "SÜT" inside "SÜTLÜ ÇİKOLATA" kept them
// there: every keyword below is now matched on a letter boundary. Turkish letters
// count as letters, so "çikolata" can never answer to "kola" again.
const WORD_RE = new Map();
const wordRe = (w) => {
  let r = WORD_RE.get(w);
  if (!r) {
    const esc = foldTr(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').trim().replace(/\s+/g, '[^A-ZÇĞİÖŞÜ]+');
    r = new RegExp('(?<![A-ZÇĞİÖŞÜ])' + esc + '(?![A-ZÇĞİÖŞÜ])');
    WORD_RE.set(w, r);
  }
  return r;
};
const hasWord = (t, w) => wordRe(w).test(t);
// Turkish builds words by suffix: "maske" becomes "maskesi", "krem" becomes "kremi".
// A category word therefore has to match its own suffixes, but never a word that only
// ends with it: the letter before the word still has to be a boundary, which is what
// keeps "kola" out of "çikolata".
const hasWordStem = (t, w) => {
  const esc = foldTr(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').trim().replace(/\s+/g, '[^A-ZÇĞİÖŞÜ]+');
  return new RegExp('(?<![A-ZÇĞİÖŞÜ])' + esc + '[A-ZÇĞİÖŞÜ]{0,5}(?![A-ZÇĞİÖŞÜ])').test(t);
};

export function classifyBim(title, brand) {
  const t = ' ' + foldTr(decodeEnt(title)) + ' ' + foldTr(decodeEnt(brand)) + ' ';
  for (const [slug, words] of NON_FOOD) {
    for (const w of words) if (hasWord(t, w)) return slug;
  }
  for (const [slug, words] of STRONG_FOOD) {
    for (const w of words) if (hasWord(t, w)) return slug;
  }
  for (const [slug, words] of RULES) {
    for (const w of words) if (hasWord(t, w)) return slug;
  }
  return 'other';
}


// ---------- raw aisle values -> the site's own categories ----------------------
// 525 offers (5.7%) carried the chain's own untranslated aisle, and a category page
// that does not exist answers 404: /category/tablet/, /category/İçecekler/. These
// are the values the live snapshot actually contains, each mapped on purpose. A
// value that is not here and is not already one of our slugs is filed under 'other'
// rather than shipped as a broken page.
export const RAW_CATEGORY_MAP = {
  'İçecekler': 'drinks',
  'Meyve Sebze': 'fruits-vegetables',
  'Süt Ürünleri': 'dairy-breakfast',
  'Süt Kahvaltılık': 'dairy-breakfast',
  'Kırmızı Beyaz Et': 'meat-deli',
  'Temel Gıda': 'pantry',
  'Glütensiz Ürünler': 'pantry',
  'Atıştırmalık': 'snacks',
  'Dondurma': 'frozen',
  'Kağıt Kozmetik': 'personal-care',
  'Bebek Ürünleri': 'baby-kids',
  'Temizlik Ürünleri': 'cleaning',
  'Pet Shop': 'pets',
  'Ev, Yaşam': 'home-living',
  'Gıda Dışı': 'other',
  'Kitap, Kırtasiye, Oyuncak': 'stationery',
  // electronics: the whole point is that a fridge is not a kilo of tomatoes
  'Tablet': 'electronics',
  'Tablet Kalemi': 'electronics',
  'Monitör': 'electronics',
  'Notebook': 'electronics',
  'Ekran Kartı': 'electronics',
  'Mouse': 'electronics',
  'Çevre Birimleri': 'electronics',
  'Bilgisayar & Tablet': 'electronics',
  'Cep Telefonu': 'electronics',
  'iPhone 16e': 'electronics',
  'Televizyon': 'electronics',
  'Televizyon, Ses ve Görüntü Sistemleri': 'electronics',
  'Bluetooth Kulaklık': 'electronics',
  'Bluetooth Hoparlör': 'electronics',
  'Elektrikli Süpürge': 'electronics',
  'Kahve Makinesi': 'electronics',
  'Buzdolabı': 'electronics',
  'Derin Dondurucu': 'electronics',
  'Bulaşık Makinesi': 'electronics',
  'Çamaşır Makinesi': 'electronics',
  'Kurutma Makinesi': 'electronics',
  'Ankastre ve Set': 'electronics',
  'Ütü, Ütü Masası': 'electronics',
  'Hava Temizleyici & Nemlendirici ve Filtreleri': 'electronics',
};

const KNOWN = new Set(CATEGORIES.map((c) => c.slug));

// Words that never belong in a food aisle, whatever aisle the chain printed them in.
// "Patates Kızartması Kamyonu" is a toy filed under fruit and veg; "Lego" is a toy;
// a monitor is not a snack.
// Toys first: "LEGO City Patates Kızartması Kamyonu" is a toy that happens to be
// named after food, and it must not be read as an electronic either.
// Tableware and kitchenware: the words that end a food word and change what the object is.
const KITCHENWARE = ['TUZLUK', 'BİBERLİK', 'KARABİBERLİK', 'PEÇETELİK'];

const NEVER_FOOD = [
  ['stationery', ['LEGO', 'OYUNCAK', 'KIRTASİYE', 'KITAP', 'KİTAP', 'PUZZLE', 'BOYA KALEMİ', 'DEFTER', 'BEBEK OYUNCAĞI']],
  ['electronics', ['MONITOR', 'MONİTÖR', 'TELEFON', 'BILGISAYAR', 'BİLGİSAYAR', 'TELEVIZYON', 'TELEVİZYON',
    'KULAKLIK', 'HOPARLÖR', 'SÜPÜRGE', 'BUZDOLABI', 'ÇAMAŞIR MAKINESİ', 'ÇAMAŞIR MAKİNESİ', 'BULAŞIK MAKİNESİ',
    'KLAVYE', 'MOUSE', 'TABLET', 'NOTEBOOK', 'LAPTOP', 'ŞARJ', 'POWERBANK', 'OYUN KONSOLU']],
];

// A shelf label is not evidence about the thing on the shelf. These words, in the
// title, correct an aisle that is plainly wrong: a frozen mix filed under fruit and
// veg, a cologne filed under fruit and veg, a tea filed under fruit and veg.
const TITLE_FIX = [
  ['frozen', ['DONDURULMUŞ', 'DONDURULMUS', 'DONDURMA']],
  ['personal-care', ['KOLONYA', 'PARFÜM', 'ŞAMPUAN', 'DEODORANT', 'TRAŞ', 'RUJ', 'MASKARA', 'FONDÖTEN', 'OJE', 'ALLIK', 'LOSYON', 'DUŞ JELİ']],
  ['drinks', ['ÇAY', 'KAHVE', 'MEYVE SUYU', 'GAZOZ', 'KOLA', 'SU ']],
  ['baby-kids', ['BEBEK', 'BEBE ', 'BABY', 'PİSLİK', 'MAMA']],
  ['supplements', ['PROTEİN', 'PROTEIN', 'KOLAJEN', 'VİTAMİN', 'VITAMIN', 'TAKVİYE', 'OMEGA', 'MAGNEZYUM',
    'ÇİNKO', 'PROBİYOTİK', 'KAPSÜL', 'GIDA TAKVİYESİ']],
  // Last, so a cosmetic that smells of chocolate is still a cosmetic: "Eti Browni" was
  // filed under personal care by its chain and the only product word in its name is the
  // biscuit.
  ['toys', ['SANAT SETİ', 'BOYAMA SETİ', 'BOYAMA KİTABI', 'EL İŞİ', 'KİNETİK KUM', 'MAKET']],
  ['snacks', ['ÇİKOLATA', 'BİSKÜVİ', 'GOFRET', 'KEK', 'KRAKER', 'DRAJE', 'BROWNI', 'BROWNİ', 'WAFER', 'CİPS', 'BAR ']],
];


// Order matters: a hair cream that lists collagen is a cosmetic, not a supplement,
// and a protein powder that tastes of chocolate is a supplement, not a bar. The most
// specific word wins first, and cleaning beats a generic "sabun" on a floor wipe.
const STRICT_TITLE = [
  ['cleaning', ['YÜZEY TEMİZLİK', 'ÇAMAŞIR SUYU', 'SIVI DETERJAN', 'BULAŞIK', 'TEMİZLİK HAVLUSU']],
  ['supplements', ['PROTEİN', 'TAKVİYE', 'AMİNO', 'L-CARNITINE', 'CARNETIN', 'KAPSÜL']],
  ['snacks', ['ÇİKOLATA', 'BİSKÜVİ', 'GOFRET', 'KEK', 'CİPS', 'KRAKER', 'DRAJE', 'WAFER', 'PRALİN', 'HELVA', 'LOKUM']],
  ['personal-care', ['ŞAMPUAN', 'SAÇ KREMİ', 'KREM', 'RUJ', 'PARFÜM', 'MASKARA', 'FONDÖTEN', 'DEODORANT', 'DUŞ JELİ', 'LOSYON', 'SERUM', 'TONİK', 'MASKE', 'SAÇ BOYASI', 'OJE', 'ALLIK', 'KOLONYA', 'TÜY SARARTICI']],
];
const CLOTHING_WORDS = ['ÇORAP', 'SWEATSHIRT', 'TİŞÖRT', 'PANTOLON', 'KÜLOT', 'GÖMLEK', 'ELBİSE', 'MONT', 'KABAN', 'HIRKA', 'PİJAMA', 'EŞOFMAN'];

// A toy is named by what it is, not by the aisle the chain put it in.
const TOY_WORDS = ['HOT WHEELS', 'RAVENSBURGER', 'FISHER PRICE', 'PLAY-DOH', 'MY LITTLE PONY', 'NERF', 'MONOPOLY', 'JENGA', 'OYUNCAK', 'LEGO', 'PUZZLE', 'PELUŞ', 'PELUS', 'BOYAMA KITABI', 'SU HAMURU',
  'OYUN HAMURU', 'BARBIE', 'MATTEL', 'FIGÜR', 'FIGUR', 'OYUN SETI', 'ZEKA OYUNU', 'YAPI KARTI',
  'OYUNCAK ARABA', 'BEBEK OYUNCAK', 'EĞITICI OYUNCAK', 'PUZZLE SETI'];


// The rescue table for rows that reached "other". Whole words only, and the brands are
// here because a chain's own aisle says nothing and the brand is the only evidence:
// Maybelline and Koleston are cosmetics, Cappy and Fuse Tea are drinks, Domestos and
// Koroplast are cleaning.
const OTHER_RESCUE = [
  // 'other' is where a teknosa row landed when its own page stopped giving an aisle at
  // all: 98 of its 400 rows on 28 Dec, an iPad and a MacBook among them, because the
  // rule only ever read a title when the aisle had said something first. A name that
  // says IPAD is electronics wherever the row came from.
  // Only the words that name the device itself: "Ekran Bezi" is a screen cloth and
  // "Airfryer Kağıdı" is paper, so EKRAN and AIRFRYER would have taken 20 rows of
  // something else into electronics to rescue the ones that belong there.
  ['electronics', ['IPAD', 'MACBOOK', 'IPHONE', 'NOTEBOOK', 'LAPTOP', 'UHD', 'OLED', 'QLED', 'SMART TV',
    'TELEVIZYON', 'MONITOR', 'KULAKLIK', 'HOPARLOR', 'KLAVYE', 'MOUSE', 'YAZICI', 'MODEM', 'ROUTER', 'SUPURGE',
    'KLIMA', 'BUZDOLABI', 'CAMASIR MAKINESI', 'BULASIK MAKINESI', 'PLAYSTATION', 'XBOX', 'NINTENDO',
    'SMART WATCH', 'AKILLI SAAT']],
  ['personal-care', ['MAYBELLINE', 'LOREAL', "L'OREAL", 'KOLESTON', 'GARNIER', 'NYX', 'ESSENCE', 'GOLDEN ROSE',
    'FLORMAR', 'RIMMEL', 'MAX FACTOR', 'BOURJOIS', 'VICHY', 'LA ROCHE', 'NIVEA', 'PANTENE', 'ELSEVE', 'GLISS',
    'SYOSS', 'PALMOLIVE', 'REXONA', 'GILLETTE', 'ORAL-B', 'COLGATE', 'SENSODYNE', 'SIGNAL', 'DUDAK', 'NEMLENDIRICI',
    'MASKE', 'KALEMI', 'RUJ', 'OJE', 'PARFÜM', 'KOLONYA', 'ŞAMPUAN', 'KREM', 'LOSYON', 'SERUM', 'TONİK',
    'DEODORANT', 'ROLL-ON', 'TIRAŞ', 'AĞDA', 'HİJYENİK PED', 'ISLAK HAVLU', 'SAÇ BOYASI', 'SAÇ BAKIM', 'CİLT',
    'GÖZ KALEMİ', 'KAŞ KALEMİ', 'ALLIK', 'FONDÖTEN', 'MASKARA', 'ASETON', 'TIRNAK', 'DUŞ JELİ', 'SABUN',
    'KOTEX', 'TAMPON', 'WATSONS', 'COSRX', 'IUNIK', 'MAKYAJ', 'CLEANSING', 'PEELING', 'YARA BANDI', 'PAMUK',
    'GETWELL', 'DURU BEYAZ', 'DUŞ', 'BANYO', 'LİF', 'TÖRPÜ', 'REVOLUTION', 'ANUA', 'ALTHEA', 'UMBERTO',
    'FÖN SUYU', 'FÖN', 'CLEAR MEN', 'PALETTE', 'S.BOYA', 'KÖPÜĞÜ', 'FAR ', 'SHADOW', 'BROW ', 'TARAK', 'TAÇ', 'BARONESS',
    'GLOW', 'PYUNKANG', 'EQQUALBERRY', 'CLEANSER', 'ARGAN', 'TAFT', 'TOKA', 'KUMRAL', 'SİLİKON']],
  ['cleaning', ['DETERJAN', 'YUMUŞATICI', 'ÇAMAŞIR SUYU', 'TEMİZLİK', 'BULAŞIK', 'ODA SPREYİ', 'ÇÖP TORBASI',
    'SÜNGER', 'KİREÇ ÇÖZÜCÜ', 'YAĞ ÇÖZÜCÜ', 'PARLATICI', 'CAM TEMİZLEYİCİ', 'DOMESTOS', 'KOROPLAST', 'YUMOŞ', 'CALGON', 'ASPEROX', 'PERSİL', 'ARIEL', 'FAİRY', 'PORÇÖZ', 'TEMİZLEYİCİ', 'VANISH',
    'BINGO', 'BREF', 'MR OXY', 'FAST SIVI', 'ÇAMAŞIR KAPSÜLÜ']],
  // Devam sütü and the formula brands: gurmar files Aptamil under its personal-care
  // aisle, and the visitor gate was right that a follow-on milk is not a cosmetic
  // (2 Jan: "personal-care: Aptamil 2 Devam Sütü 800 Gr" failed the category check).
  ['baby-kids', ['KIFIDIS', 'PRIMA', 'SLEEPY', 'MOLFIX', 'BEBEK BEZİ', 'ISLAK MENDİL', 'EMZİK', 'BİBERON',
    'KİNETİK KUM', 'APTAMIL', 'DEVAM SÜTÜ', 'BEBEK SÜTÜ', 'ÇOCUK SÜTÜ', 'PROSYNEO', 'BEBELAC', 'SMA OPTIPRO']],
  ['toys', ['M TOYS', 'MTOYS', 'FISHER PRICE', 'HOT WHEELS', 'HOTWHEELS', 'POLLY POCKET', 'UNO', 'CA GAMES',
    'ZURU', 'SMASHERS', 'SIMBA', 'SMOOSHZEES', 'REDKA', 'RAVENSBURGER', 'PLAY-DOH', 'YAPI KARTI', 'KART OYUNU',
    'OYUN SETİ', 'OYUNU', 'SÜRPRİZ', 'PUZZLE', 'LEGO', 'OYUNCAK', 'BARBİE', 'NARUTO', 'MARVEL', 'MATCHBOX',
    'HASBRO', 'MB GAMES', 'TRUDI', 'DOSTOYS', 'TWISTER', 'GOLIATH', 'HELLO KITTY', 'GAMES', 'HAMUR']],
  ['home-living', ['HEMNES', 'MARKUS', 'STRÅLA', 'VINTERFINT', 'ÅGOTNES', 'VANNAREID', 'IKEA', 'PAŞABAHÇE',
    'BORCAM', 'KOOPMAN', 'BOROSİLİKAT', 'TEPSİ', 'TABAĞI', 'TABAK', 'BARDAK', 'SÜRAHİ',
    'ÇAYDANLIK', 'TENCERE', 'TAVA', 'SAHAN', 'KASE', 'SUNUM', 'SAKLAMA KABI', 'DİVAN', 'SANDALYE', 'MASA',
    'RAF', 'ABAJUR', 'AYDINLATMA', 'HALI', 'NEVRESİM', 'YASTIK', 'PERDE', 'SEPET', 'BOSCH',
    'MAC ALLISTER', 'MATKAP', 'TESTERE', 'TORNAVİDA', 'ÇEKİÇ', 'MERDİVEN', 'VİDA', 'MUM', 'AMPUL', 'PİL',
    'HOUSEWARE', 'KİLİM', 'ÇAMAŞIR SEPETİ', 'KESON', 'YILBAŞI AĞACI', 'ÇAM AĞACI', 'MANGAL', 'MOBİLYA']],
  ['drinks', ['MADEN SUYU', 'GAZOZ', 'KOLA', 'MEYVE SUYU', 'NESCAFE', 'AYRAN', 'ENERJİ İÇECE', 'LİMONATA',
    'ŞALGAM', 'SOĞUK ÇAY', 'ICE TEA', 'FUSE TEA', 'CAPPY', 'MEYSU', 'KEFIR', 'SODA', 'NEKTAR', 'LIPTON', 'DOĞADAN', 'ÇAYKUR',
    'İÇECEĞİ', 'FANTA', 'PEPSI', 'COCA', 'SPRITE', 'MONSTER', 'RED BULL', 'DIMES', 'ULUDAĞ', 'BİTKİ ÇAYI',
    'KIŞ ÇAYI', 'ÇAYI']],
  ['snacks', ['RUFFLES', 'MCVITIES', 'CİPS', 'BİSKÜVİ', 'KRAKER', 'GOFRET', 'ÇİKOLATA', 'CİKOLATA', 'BROWNİ',
    'LOKUM', 'HELVA', 'BONBON', 'ŞEKERLEME', 'LAYS', 'DORİTOS', 'DORITOS', 'PEYMAN', 'BADEM',
    'FINDIK', 'KESTANE', 'LEBLEBİ']],
  ['pantry', ['FASULYE', 'BÖRÜLCE', 'MAYA', 'TOHUM', 'SALÇA', 'MAKARNA', 'PİRİNÇ', 'BULGUR', 'UN ', 'ŞEKER',
    'BAL ', 'YAĞ', 'BAHARAT', 'ÇEŞNİ', 'KONSERVE', 'TURŞU', 'ZEYTİN', 'SİRKE', 'ŞEHRİYE', 'PİLAV', 'BUĞDAY UNU', 'MISIR UNU', 'AYÇİÇEK']],
  ['fruits-vegetables', ['KARNABAHAR', 'DOMATES', 'SALATALIK', 'BİBER', 'PATLICAN', 'ELMA', 'MUZ', 'PORTAKAL',
    'LİMON', 'PATATES', 'SOĞAN', 'SARIMSAK', 'HAVUÇ', 'KABAK', 'ISPANAK', 'MARUL', 'MAYDANOZ']],
  ['dairy-breakfast', ['MOZZARELLA', 'MOZERELLA', 'TULUM', 'BRIE', 'KAŞAR', 'RENDE PEYNİR', 'LOR ']],
  ['meat-deli', ['FİLETO', 'KAVURMA', 'SUCUK', 'PAÇA']],
  ['electronics', ['GRUNDIG', 'PHILIPS', 'VEİTO', 'KLİMA', 'ISITICI', 'ŞARJ', 'KABLO', 'KULAKLIK']],
  ['frozen', ['DONUK', 'DONDURMA', 'SUPERFRESH']],
  ['ready-food', ['ÇORBA', 'HAŞLANMIŞ', 'HAZIR']],
  ['bakery', ['EKMEK', 'PASTA', 'PAKMAYA']],
  ['paper', ['PEÇETE', 'KAĞIT HAVLU', 'TUVALET KAĞIDI', 'RULO KAĞIT', 'SELPAK']],
];

const META_OVERRIDE = [
  // A toothbrush is personal care, and Mopaş spells one "Diş Fırçaso": the full word did
  // not match it, so the row fell through to the aisle - cleaning, because the name also
  // says "Derinlemesine Temizlik". The typo form is listed rather than the bare stem
  // "DİŞ FIRÇA", which would also claim a "diş fırçalık" (a holder, home) and a baby
  // brushing set (baby-kids): measured 25 Dec, those three rows were the over-fire.
  ['personal-care', ['SAÇ BOYASI', 'S.BOYA', 'KOLESTON', 'EXCELLENCE CREME', 'PALETTE DELUXE', 'DİŞ FIRÇASI', 'DİŞ FIRÇASO',
    'DİŞ MACUNU', 'ŞARJLI DİŞ', 'GÖZ KALEMİ', 'LIP OIL', 'EDP', 'EDT', 'PARFÜM', 'TOKA', 'GILLETTE',
    // "TAÇ" was a hairband, and the suffix allowance that lets "taç" answer to "tacı"
    // also let it answer to "TACO": four bags of crisps were filed under personal care
    // because their name said "Taco". The hairband is named in full instead.
    'SAÇ TACI',
    'MASKESİ', 'MEDICUBE', 'KOZMETİK']],
  // A bag is not what is printed on it. "Sera Çöp Torbası Büzgülü Büyük Limon" is a lemon-
  // scented rubbish bag and it sat in fruit and veg because of "Limon", and a fridge bag
  // ("Buzdolabı Poşeti") sat in electronics. The object in the title decides, whatever
  // scent or benefit the name also carries.
  ['cleaning', ['ÇÖP TORBA', 'ÇÖP POŞET', 'BUZDOLABI POŞET', 'BÜZGÜLÜ TORBA', 'PİŞİRME TORBA']],
  ['home-living', ['ÇÖP KOVA']],
  // A lollipop is candy wherever the chain files it: Şok had it under fruit and veg.
  ['snacks', ['ÇİKOLATA', 'CİKOLATA', 'GODIVA', 'ÇOKOKREM', 'FISTIK', 'LOLİPOP', 'LOLIPOP', 'LOLLIPOP']],
  ['paper', ['RULO HAVLU', 'KAĞIT HAVLU', 'TUVALET KAĞIDI']],
  ['supplements', ['ESTER-C', 'CREATINE', 'KREATİN', 'PROTEİN TOZU', 'VİTAMİN']],
  ['home-living', ['RAID', 'DETAN', 'ELEKTROLİT', 'HAŞERE', 'TABAĞI']],
  ['toys', ['OYUN HAMURU', 'PLAY-DOH', 'OYUNCAK']],
];

// Read before the aisle, after the chains' own override table. A row whose name says what
// it is does not need the aisle to agree. "Cips kesim patates" is a bag of frozen fries,
// not a bag of crisps, so the frozen forms are named and left where they are.
const OBJECT_OVERRIDE = [
  ['personal-care', ['KOLONYA', 'VÜCUT LOSYON', 'AYAK BAKIM LOSYON']],
  ['cleaning', ['DETERJAN', 'ÇAMAŞIR SUYU']],
  ['snacks', ['CİPS', 'CIPS', 'CHIPS']],
];
const FROZEN_FORM = /KESIM|DONUK|DONDURULMUS|TENCERE|TAVA|KASE/;

export function normalizeCategory(raw, title, store) {
  const r = String(raw == null ? '' : raw).trim();
  const t = ' ' + foldTr(decodeEnt(title)) + ' ';
  // An oven in an electronics chain is an oven; the same word in a bakery is bread.
  if (r === 'Fırın') return /teknosa|vatan/.test(String(store || '')) ? 'electronics' : 'bakery';
  // The container a thing comes in, or the thing itself? "Biberlik" is a pepper shaker and
  // the title rule read it as pepper: Karaca's "Peçetelikli Tuzluk & Biberlik" was filed
  // under fruit and veg and the visitor gate refused the build on 26 Dec, because the name
  // also says "Peçetelikli" - a napkin holder is not food. The suffix is what collides
  // (BİBER -> BİBERLİK, TUZ -> TUZLUK), so the ware word is read before any aisle rule.
  // Whole words only: "Tuzluk" is a shaker, "Tuzluklu" is salt sold with one, and
  // "Kaşık Maması" is a baby food that names the spoon it is eaten with. A stem match
  // moved 579 rows, most of them wrongly; these four words move only the ware itself.
  for (const w of KITCHENWARE) if (hasWord(t, w)) return 'home-living';
  // A follow-on milk is baby food whatever aisle it was filed in. gurmar files Aptamil in
  // its personal-care aisle, and the visitor gate refused the build on 2 Jan with
  // "personal-care: Aptamil 2 Devam Sütü 800 Gr". The words are the folded ones the title
  // arrives as (DEVAM SUTU, not DEVAM SÜTÜ), and they name the product, not a scent or an
  // ingredient, so this reads before any aisle rule - the same place the kitchenware words
  // are read. "Süt" alone stays dairy.
  if (/\b(APTAMIL|BEBELAC|PROSYNEO|SMA OPTIPRO)\b/.test(t) || /\b(DEVAM|BEBEK|COCUK) SUT(U)?\b/.test(t)) return 'baby-kids';
  const mapped = KNOWN.has(r) ? r : (RAW_CATEGORY_MAP[r] || 'other');
  const DRINK_WORD = /(?<![A-ZÇĞİÖŞÜ])(SUT|KAHVE|CAY|CAYI|SU|SUYU|SULARI|KOLA|GAZOZ|ICECEK|AYRAN|LIMONATA|SODA|SALGAM|MEYVE SUYU)(?![A-ZÇĞİÖŞÜ])/;
  // "Su" is a drink and also the first word of "Su Bazlı" (water-based) and "Su Geçirmez"
  // (waterproof), which is how a Flormar lip stain and a Rossmann mascara sat in drinks
  // and answered a water question. When the only drink word in a title is "su" used as a
  // modifier, that is not evidence of a drink, and the cosmetic rescue below may fire.
  const SU_AS_MODIFIER = /SU\s+(BAZLI|GECIRMEZ|ISI|ITICI|PUANI|KAYNAGI|SEVER)/;
  const OTHER_DRINK = /(SUT|KAHVE|CAY|CAYI|KOLA|GAZOZ|ICECEK|AYRAN|LIMONATA|SODA|SALGAM|MEYVE SUYU|MADEN SUYU)/;
  // The folded title is ASCII (foldTr upper-cases, maps İ to I, strips the marks), so
  // every keyword below is written the way it comes out: SUT, CAY, ICECEK, MISEL,
  // GECIRMEZ. Written with Turkish letters they never matched, the drink evidence was
  // mostly dead, and the aisle rescue fired on rows it should have left alone - which is
  // how 348 rows changed category on every build.
  // Micellar water is a make-up remover, not water. "Misel Su" and "Makyaj Temizleyici"
  // carry the drink word "su", so they counted as drinks and a 879 ₺ make-up remover
  // became the cheapest answer to a question about the price of water: it is on the
  // water shelf because the shelf is built from this category. The cosmetic words
  // cancel the drink evidence here, and the rescue below files the row.
  const MICELLAR = /(MISEL|MAKYAJ|TEMIZLEYICI)/;
  // A name that carries one of these is not a drink, whatever drink word it also carries:
  // a scent ("Yeşil Çay Kokulu"), a ware ("Çay Fincanı"), a solid ("Çay Saati Kek"). The
  // drink word was moving them into drinks and the object word was moving them back.
  const NOT_A_DRINK = /(SABUN|SPREY|SAMPUAN|KREM|LOSYON|SERUM|PARFUM|KOLONYA|TEMIZLEYICI|MISEL|MAKYAJ|DETERJAN|CAMASIR|FINCAN|BARDAK|TABAK|KASE|KEK|BISKUVI|CIKOLATA|GOFRET|KURABIYE|PARCA)/;
  const hasAnyStem = (text, words) => { for (const w of words) if (hasWordStem(text, w)) return true; return false; };
  const drinkEvidence = DRINK_WORD.test(t) && !(SU_AS_MODIFIER.test(t) && !OTHER_DRINK.test(t)) && !MICELLAR.test(t);
  // Some chains file by a rule of their own: Macrocenter puts hair dye in "drinks"
  // because of the shade name "kahve", and toothbrushes in "electronics" because they
  // charge. A title that names the product decides those, whatever the aisle says.
  for (const [slug, words] of META_OVERRIDE) {
    // Same reason as the object override below: a soft drink that names a fruit is the
    // drink. "Limonlu Gazlı İçecek" went to fruit and veg from this table and the juice
    // rule brought it back to drinks, so the row changed aisle every build.
    if (slug === 'fruits-vegetables' && drinkEvidence) continue;
    for (const w of words) if (hasWordStem(t, w)) return slug;
  }
  // The object in the name decides a row the aisle filed by its scent or its ingredient:
  // "Limon Kolonyası" is a cologne, not a lemon; "Kakao Vücut Losyonu" is a lotion, not
  // the pantry; a laundry detergent named after vinegar is still a detergent. The words
  // are the object, never the flavour, so they are read before the aisle is trusted.
  // Measured 25 Dec against the 19,910 live rows: 25 rows move, each one to where a
  // shopper would look for it.
  if (mapped !== 'baby-kids') {
    // A parent looks for a baby's cologne and lotion in the baby aisle, so a name that
    // says "Bebek" keeps the aisle it came from: 23 rows stay in baby-kids.
    for (const [slug, words] of OBJECT_OVERRIDE) {
      if (slug === 'snacks' && FROZEN_FORM.test(t)) continue;
      // A drink named after a fruit is the drink: "Limonlu Gazlı İçecek" was being read
      // as a lemon and moved to fruit and veg, and the juice rule then moved it back to
      // drinks - the row changed aisle every build.
      if (slug === 'fruits-vegetables' && drinkEvidence) continue;
      for (const w of words) if (hasWordStem(t, w)) return slug;
    }
  }
  if (mapped === 'electronics') return mapped;
  // Toys are their own aisle, and the chains file them under stationery, baby and home.
  // It runs after electronics has answered, so a figure-print headset stays electronics
  // while a tub of play dough becomes a toy.
  if (mapped === 'stationery' || mapped === 'baby-kids' || mapped === 'home-living' || mapped === 'other') {
    for (const w of TOY_WORDS) if (hasWordStem(t, w)) return 'toys';
    if (mapped === 'stationery') return mapped;
  }
  // A toy is a toy whatever the chain's aisle said: this table has no aisle gate, so it
  // took a Lego set that had already been read as toys and filed it under stationery,
  // and the toy rule then read it back - the row moved every build.
  if (mapped !== 'toys') {
    for (const [slug, words] of NEVER_FOOD) {
      for (const w of words) if (hasWord(t, w)) return slug;
    }
  }
  // The title only overrides an aisle that would otherwise claim food.
  // A protein bar filed under personal care is a misfile too, so the title can also
  // correct that aisle: 123 supplements were sitting outside 'supplements'.
  const FOODISH = new Set(['fruits-vegetables', 'meat-deli', 'dairy-breakfast', 'bakery', 'pantry', 'snacks', 'drinks', 'other', 'personal-care']);
  // Three aisles keep collecting things that are not theirs, measured on the live
  // catalogue: nuts and seeds filed under fruit and veg, cosmetics filed under
  // supplements, cosmetics dumped in "other". Each correction needs a strong word of
  // the right aisle, so an apple stays an apple and a protein bar stays a supplement.
  const NUT_WORD = ['FINDIK', 'BADEM', 'CEVİZ', 'AYÇEKİRDEĞİ', 'KABAK ÇEKİRDEĞİ', 'LEBLEBİ', 'KURUYEMİŞ', 'ANTEP FISTIĞI', 'YER FISTIĞI', 'KARIŞIK ÇEREZ'];
  const COSMETIC_WORD = ['ŞAMPUAN', 'SAÇ KREMİ', 'SAÇ MASKESİ', 'RUJ', 'MASKARA', 'FONDÖTEN', 'PARFÜM', 'DEODORANT', 'DUŞ JELİ', 'GÜNEŞ KREMİ', 'YÜZ KREMİ', 'EL KREMİ', 'LOSYON', 'SERUM', 'KOLONYA', 'TIRAŞ KÖPÜĞÜ', 'MASKESİ'];
  if (mapped === 'fruits-vegetables') {
    for (const w of NUT_WORD) if (hasWordStem(t, w)) return 'snacks';
  }
  // A bottle of grape juice is filed under fruit and veg because it says "üzüm";
  // the word that decides is the one that says it is a drink.
  if (mapped === 'fruits-vegetables') {
    for (const w of ['SUYU', 'İÇECEK', 'GAZOZ', 'LİMONATA', 'ŞALGAM']) if (hasWordStem(t, w)) return 'drinks';
  }
  if (mapped === 'supplements') {
    for (const w of ['PREZERVATİF', 'KONDOM', 'OKEY']) if (hasWordStem(t, w)) return 'personal-care';
  }
  if (mapped === 'meat-deli') {
    for (const w of ['BAHARAT', 'ÇEŞNİSİ', 'ÇEŞNİ']) if (hasWordStem(t, w)) return 'pantry';
  }
  if (mapped === 'supplements' || mapped === 'other') {
    for (const w of COSMETIC_WORD) if (hasWordStem(t, w)) return 'personal-care';
  }
  // "other" is where a row lands when no rule has an opinion, and 895 rows sat there:
  // cosmetics, drinks and cleaning products that the chain files under its own aisle.
  // Each group is matched on whole words only, in the order of how many rows it holds.
  if (mapped === 'other') {
    for (const [slug, words] of OTHER_RESCUE) {
      for (const w of words) if (hasWordStem(t, w)) return slug;
    }
  }
  if (mapped === 'supplements') {
    for (const w of ['PEYNİR', 'MAKARNA']) if (hasWordStem(t, w)) return w === 'PEYNİR' ? 'dairy-breakfast' : 'pantry';
  }
  // A word inside a name can still lie about the aisle: "ÇİKOLATA" answered to the
  // drink keyword "KOLA" and put 267 bars in drinks, and a hair cream filed under
  // drinks stayed there. These overrides only fire when the title carries a strong
  // word of one category and no word of the category the aisle claims, so a real
  // "çikolatalı süt" stays a drink.
  // "Suyu" is the drink: limon suyu, portakal suyu, meyve suyu. It was not read as one, so
  // a lemon juice that sat in drinks was taken back out to fruit and veg by the aisle
  // rescue, and the next build read it as a drink again - the row moved every build.
  if (mapped === 'drinks' && !drinkEvidence) {
    for (const [slug, words] of STRICT_TITLE) {
      for (const w of words) if (hasWordStem(t, w)) return slug;
    }
    // The same tables "other" is rescued with: a chain that files cosmetics under its
    // drinks aisle names them in words STRICT_TITLE does not carry (FLORMAR, DUDAK,
    // MAKYAJ), and those rows stayed drinks.
    for (const [slug, words] of OTHER_RESCUE) {
      for (const w of words) if (hasWordStem(t, w)) return slug;
    }
  }
  if (mapped === 'home-living') {
    for (const w of CLOTHING_WORDS) if (hasWordStem(t, w)) return 'clothing';
  }
  if (FOODISH.has(mapped)) {
    for (const [slug, words] of TITLE_FIX) {
      // A rule that reads one word of a name can carry a row back to the aisle it was
      // just taken out of, and then every build moves it again: "Yeşil Çay Kokulu Sıvı
      // Sabun" went personal care -> drinks -> personal care, "Sıvı Saç Kremi Kolajen"
      // went personal care -> supplements -> personal care. 348 rows of the 26,860 on
      // 28 Dec were doing this. The name says what the thing is, so an object word holds
      // the row where it already is.
      if (slug === 'drinks' && (!drinkEvidence || NOT_A_DRINK.test(t))) continue;
      // and the fruit a drink is named after is not the row either
      if (slug === 'fruits-vegetables' && drinkEvidence) continue;
      if (slug === 'supplements' && hasAnyStem(t, COSMETIC_WORD)) continue;
      for (const w of words) if (hasWord(t, w)) return slug;
    }
  }
  return mapped;
}

// Russian names for the same categories, added the same way as the others.
const CATEGORIES_RU = {
 "fruits-vegetables": "Овощи и фрукты",
 "meat-deli": "Мясо и деликатесы",
 "dairy-breakfast": "Молочное и завтраки",
 "bakery": "Хлеб и выпечка",
 "drinks": "Напитки",
 "snacks": "Снеки",
 "cleaning": "Уборка и бытовая химия",
 "personal-care": "Личная гигиена",
 "home-living": "Дом и уют",
 "baby-kids": "Детям",
 "clothing": "Одежда",
 "other": "Разное",
 "frozen": "Замороженное",
 "pet": "Товары для животных",
 "stationery": "Канцелярия",
 "electronics": "Электроника",
 "cosmetics": "Косметика",
 "garden": "Сад и дача"
};
for (const c of CATEGORIES) if (CATEGORIES_RU[c.slug]) c.ru = CATEGORIES_RU[c.slug];
