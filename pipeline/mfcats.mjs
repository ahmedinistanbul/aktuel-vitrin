// The Trade Ministry's Market Fiyatı platform names its categories in Turkish. This is
// the only table that turns those names into the site's own categories, and it lives in
// one file because two paths read the platform: build.mjs merges data/market.json when the
// site is built, and scripts/ingest/chains/hakmar.mjs brings the same rows into a run. Two
// copies would drift, and a row filed under "other" is a row search cannot find.
export const MF_CAT = {
  'Süt': 'dairy-breakfast', 'Yoğurt': 'dairy-breakfast', 'Peynir': 'dairy-breakfast', 'Ayran ve Kefir': 'dairy-breakfast',
  'Kahvaltılık': 'dairy-breakfast', 'Yumurta': 'dairy-breakfast', 'Tereyağı': 'dairy-breakfast', 'Krema': 'dairy-breakfast',
  'Ekmek ve Unlu Mamüller': 'bakery', 'Kek': 'snacks', 'Bisküvi ve Kraker': 'snacks', 'Çikolata': 'snacks',
  'Gofret': 'snacks', 'Cips': 'snacks', 'Kuruyemiş ve Kuru Meyve': 'snacks', 'Helva Tahin ve Pekmez': 'snacks',
  'Bakliyat': 'pantry', 'Mantı Makarna ve Erişte': 'pantry', 'Salça': 'pantry', 'Ketçap Mayonez Sos ve Sirkeler': 'pantry',
  'Şeker ve Tatlandırıcılar': 'pantry', 'Tuz Baharat ve Harçlar': 'pantry', 'Sıvı Yağlar': 'pantry', 'Un': 'pantry',
  'Konserve': 'pantry', 'Zeytin': 'pantry', 'Bal': 'pantry', 'Reçel': 'pantry',
  'Gazlı İçecekler': 'drinks', 'Meyve Suyu': 'drinks', 'Su': 'drinks', 'Çay ve Bitki Çayları': 'drinks',
  'Kahve': 'drinks', 'Enerji İçecekleri': 'drinks',
  'Şarküteri': 'meat-deli', 'Beyaz Et': 'meat-deli', 'Kırmızı Et': 'meat-deli', 'Deniz Ürünleri': 'meat-deli',
  'Sebze': 'fruits-vegetables', 'Meyve': 'fruits-vegetables',
  'Hazır Yemekler': 'ready-food', 'Dondurulmuş': 'frozen', 'Dondurma': 'frozen',
  'Saç Bakım': 'personal-care', 'Makyaj': 'personal-care', 'Ağız Bakım': 'personal-care',
  'Parfüm ve Deodorant': 'personal-care', 'Tıraş Ürünleri': 'personal-care', 'Duş Banyo ve Sabun': 'personal-care',
  'Cilt Bakım': 'personal-care',
  'Çamaşır Temizlik Ürünleri': 'cleaning', 'Genel Temizlik Ürünleri': 'cleaning', 'Bulaşık Temizlik Ürünleri': 'cleaning',
  'Kağıt Ürünler': 'paper', 'Bebek': 'baby-kids', 'Anne Bebek': 'baby-kids', 'Pet Shop': 'pets',
  'Takviye Edici Gıda': 'supplements', 'Vitamin': 'supplements',
  'Ev ve Yaşam': 'home-living', 'Züccaciye': 'home-living', 'Küçük Ev Aletleri': 'home-living', 'Giyim': 'clothing',
  // Names the platform uses in the plural or as a compound, which the singular table
  // above missed: 52 of Hakmar's 249 rows fell to "other" on the first read.
  'Dondurmalar': 'frozen', 'Bal ve Reçel': 'pantry', 'Un ve İrmik': 'pantry',
  'Hazır Gıda Karışımları': 'pantry', 'Diğer Süt Ürünleri': 'dairy-breakfast',
  'Mutfak Sarf Malzemeleri': 'home-living', 'Kağıt ve Hijyen': 'paper',
  // Sub-categories, used when the category name itself is unknown.
  'Dondurma': 'frozen', 'Kedi Mamaları': 'pets', 'Köpek Mamaları': 'pets',
  'Konserveler Ve Çorbalar': 'pantry', 'Kahvaltılık Ürünler': 'dairy-breakfast',
  'Sular': 'drinks', 'Gazsız Içecekler': 'drinks', 'Özel Kahveler': 'drinks',
  'Yeşillikler': 'fruits-vegetables', 'Meyve Ve Sebzeler': 'fruits-vegetables',
  'Şampuanlar': 'personal-care', 'Kozmetik Ve Kişisel Bakım': 'personal-care',
  'Yumuşatıcılar': 'cleaning', 'Çöp Torbaları': 'home-living',
  'Buğday Un': 'pantry', 'Lavaş': 'bakery', 'Krem Peynirler': 'dairy-breakfast',
  'Kaymaklar': 'dairy-breakfast', 'Donuk Seb': 'frozen',
};;
