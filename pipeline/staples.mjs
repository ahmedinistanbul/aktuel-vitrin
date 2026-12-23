// The staple queries the search is judged on: the real product has to be in the top
// three for each, in all three languages. Shared by the test and the build, so the
// pages generated for people without JavaScript are the same queries we accept on.
const STAPLES = [
  { tr: 'süt', en: 'milk', ar: 'حليب', fa: 'شیر', ru: 'молоко' , es: 'leche' , ur: 'دودھ' },
  { tr: 'yumurta', en: 'eggs', ar: 'بيض', fa: 'تخم‌مرغ', ru: 'яйца' , es: 'huevos' , ur: 'انڈے' },
  { tr: 'yağ', en: 'oil', ar: 'زيت', fa: 'روغن', ru: 'масло' , es: 'aceite' , ur: 'تیل' },
  { tr: 'pirinç', en: 'rice', ar: 'أرز', fa: 'برنج', ru: 'рис' , es: 'arroz' , ur: 'چاول' },
  { tr: 'şeker', en: 'sugar', ar: 'سكر', fa: 'شکر', ru: 'сахар' , es: 'azúcar' , ur: 'چینی' },
  { tr: 'peynir', en: 'cheese', ar: 'جبن', fa: 'پنیر', ru: 'сыр' , es: 'queso' , ur: 'پنیر' },
  { tr: 'çay', en: 'tea', ar: 'شاي', fa: 'چای', ru: 'чай' , es: 'té' , ur: 'چائے' },
  { tr: 'tavuk', en: 'chicken', ar: 'دجاج', fa: 'مرغ', ru: 'курица' , es: 'pollo' , ur: 'مرغی' },
  { tr: 'tereyağı', en: 'butter', ar: 'زبدة', fa: 'کره', ru: 'сливочное масло' , es: 'mantequilla' , ur: 'مکھن' },
  { tr: 'makarna', en: 'pasta', ar: 'معكرونة', fa: 'ماکارونی', ru: 'макароны' , es: 'pasta' , ur: 'پاستا' },
];

export default STAPLES;
