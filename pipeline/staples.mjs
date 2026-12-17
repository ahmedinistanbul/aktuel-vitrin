// The staple queries the search is judged on: the real product has to be in the top
// three for each, in all three languages. Shared by the test and the build, so the
// pages generated for people without JavaScript are the same queries we accept on.
const STAPLES = [
  { tr: 'süt', en: 'milk', ar: 'حليب' },
  { tr: 'yumurta', en: 'eggs', ar: 'بيض' },
  { tr: 'yağ', en: 'oil', ar: 'زيت' },
  { tr: 'pirinç', en: 'rice', ar: 'أرز' },
  { tr: 'şeker', en: 'sugar', ar: 'سكر' },
  { tr: 'peynir', en: 'cheese', ar: 'جبن' },
  { tr: 'çay', en: 'tea', ar: 'شاي' },
  { tr: 'tavuk', en: 'chicken', ar: 'دجاج' },
  { tr: 'tereyağı', en: 'butter', ar: 'زبدة' },
  { tr: 'makarna', en: 'pasta', ar: 'معكرونة' },
];

export default STAPLES;
