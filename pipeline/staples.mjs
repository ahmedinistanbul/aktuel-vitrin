// The staple queries the search is judged on: the real product has to be in the top
// three for each, in all three languages. Shared by the test and the build, so the
// pages generated for people without JavaScript are the same queries we accept on.
const STAPLES = [
  { tr: 'süt', en: 'milk', ar: 'حليب', fa: 'شیر', ru: 'молоко' },
  { tr: 'yumurta', en: 'eggs', ar: 'بيض', fa: 'تخم‌مرغ', ru: 'яйца' },
  { tr: 'yağ', en: 'oil', ar: 'زيت', fa: 'روغن', ru: 'масло' },
  { tr: 'pirinç', en: 'rice', ar: 'أرز', fa: 'برنج', ru: 'рис' },
  { tr: 'şeker', en: 'sugar', ar: 'سكر', fa: 'شکر', ru: 'сахар' },
  { tr: 'peynir', en: 'cheese', ar: 'جبن', fa: 'پنیر', ru: 'сыр' },
  { tr: 'çay', en: 'tea', ar: 'شاي', fa: 'چای', ru: 'чай' },
  { tr: 'tavuk', en: 'chicken', ar: 'دجاج', fa: 'مرغ', ru: 'курица' },
  { tr: 'tereyağı', en: 'butter', ar: 'زبدة', fa: 'کره', ru: 'сливочное масло' },
  { tr: 'makarna', en: 'pasta', ar: 'معكرونة', fa: 'ماکارونی', ru: 'макароны' },
];

export default STAPLES;
