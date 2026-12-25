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
};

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

const PLAN = {
  day: { protein: 1, dairy: 1, produce: 1, pantry: 1, drinks: 1, snacks: 0, household: 0 },
  week: { protein: 2, dairy: 2, produce: 2, pantry: 3, drinks: 1, snacks: 1, household: 1 },
  month: { protein: 4, dairy: 4, produce: 4, pantry: 5, drinks: 2, snacks: 2, household: 2 },
};

const SHARE = { day: 0.45, week: 0.28, month: 0.16 };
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
  const period = PLAN[opts.period] ? opts.period : 'week';
  const avoid = new Set((opts.avoid || []).filter(Boolean));
  const dropGroups = new Set((opts.drop_groups || []).filter((g) => GROUPS[g]));
  const addGroups = (opts.add_groups || []).filter((g) => GROUPS[g]);
  const onlyStore = opts.only_store && ['bim', 'sok', 'bizimtoptan', 'happy'].includes(opts.only_store) ? opts.only_store : '';
  const cheaper = !!opts.cheaper;
  const prevIds = Array.isArray(opts.prev_ids) ? opts.prev_ids.slice(0, 40) : [];

  const plan = { ...PLAN[period] };
  for (const g of addGroups) plan[g] = (plan[g] || 0) + (period === 'day' ? 1 : 2);
  for (const g of dropGroups) plan[g] = 0;

  const cap = budget * SHARE[period];
  const dropCats = new Set();
  for (const g of dropGroups) for (const c of GROUPS[g]) dropCats.add(c);

  const usable = offers.filter((o) => o && o.price > 0 && o.title && BASKET_CATS.has(o.category) && !avoid.has(o.category) && !dropCats.has(o.category) && !isCosmetic(o) && (!onlyStore || o.store === onlyStore));

  const byGroup = {};
  for (const [g, cats] of Object.entries(GROUPS)) {
    const list = usable.filter((o) => cats.includes(o.category));
    list.sort(cheaper ? (a, b) => a.price - b.price : (a, b) => (b.discount_pct || 0) - (a.discount_pct || 0) || a.price - b.price);
    byGroup[g] = list;
  }

  const picked = [];
  const used = new Set();
  let total = 0;

  // keep what the shopper already had, as long as it is still allowed
  for (const id of prevIds) {
    const o = usable.find((x) => x.id === id);
    if (!o || used.has(o.id)) continue;
    if (o.price > cap || total + o.price > budget) continue;
    const g = Object.keys(GROUPS).find((k) => GROUPS[k].includes(o.category)) || 'pantry';
    if (!plan[g]) continue;
    picked.push({ ...o, group: g });
    used.add(o.id);
    total += o.price;
  }

  const counts = {};
  for (const p of picked) counts[p.group] = (counts[p.group] || 0) + 1;

  const leftOut = [];
  for (const [g, want] of Object.entries(plan)) {
    let got = counts[g] || 0;
    for (const o of byGroup[g] || []) {
      if (got >= want) break;
      if (used.has(o.id)) continue;
      if (o.price > cap) continue;
      if (total + o.price > budget) continue;
      picked.push({ ...o, group: g });
      used.add(o.id);
      total += o.price;
      got++;
    }
    if (got < want) leftOut.push(g);
  }

  // spend what is left rather than leaving the budget idle
  if (budget > 0) {
    const rest = usable.filter((o) => !used.has(o.id) && o.price <= cap)
      .sort((a, b) => (FOOD_CATS.has(b.category) - FOOD_CATS.has(a.category)) || (b.discount_pct || 0) - (a.discount_pct || 0));
    const careCap = period === 'day' ? 1 : 2;
    for (const o of rest) {
      if (picked.length >= 26) break;
      // Personal care is part of a shop, not a quarter of it: past the plan's own
      // household slots, the leftover budget goes to food.
      if (o.category === 'personal-care' && picked.filter((x) => x.category === 'personal-care').length >= careCap) continue;
      if (total + o.price > budget * 0.98) continue;
      picked.push({ ...o, group: Object.keys(GROUPS).find((g) => GROUPS[g].includes(o.category)) || 'pantry' });
      used.add(o.id);
      total += o.price;
    }
  }

  const items = picked.map((o) => ({
    id: o.id, title: o.title, brand: o.brand || '', unit: o.unit || '',
    price: round(o.price), old_price: o.old_price ? round(o.old_price) : null,
    discount_pct: o.discount_pct || null, store: o.store, category: o.category,
    type: TYPE_OF[o.category] || 'other', image: o.image, url: o.url, group: o.group,
    group_label: GROUP_LABEL[o.group] || null,
  }));

  // what would fit instead, for the groups that could not be filled
  const suggestions = leftOut.map((g) => {
    const pool = (byGroup[g] || []).filter((o) => !used.has(o.id));
    const best = pool.sort((a, b) => a.price - b.price)[0];
    return best ? { group: g, label: GROUP_LABEL[g], id: best.id, title: best.title, store: best.store, price: round(best.price), url: best.url, fits: total + best.price <= budget } : { group: g, label: GROUP_LABEL[g], none: true };
  });

  return {
    period, budget: round(budget), total: round(total), left_budget: round(Math.max(0, budget - total)),
    items, left_out: leftOut.map((g) => GROUP_LABEL[g]), suggestions,
    applied: { cheaper, only_store: onlyStore || null, dropped: [...dropGroups], added: addGroups },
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
    '{"budget": number|null, "period": "day"|"week"|"month", "avoid": string[], "cheaper": boolean, "only_store": "bim"|"sok"|"bizimtoptan"|"happy"|null, "add_groups": string[], "drop_groups": string[]}',
    'Groups you may use in add_groups/drop_groups: protein, dairy, produce, pantry, snacks, drinks, household.',
    'avoid may only contain: meat-deli, dairy-breakfast, fruits-vegetables, pantry, snacks, drinks, cleaning, personal-care, frozen, bakery, baby-kids, pets, home-living, clothing, supplements, ready-food.',
    'budget is in Turkish lira. period defaults to "week". Set cheaper true when they ask for cheaper or lower cost.',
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
  return (t[lang] || t.en)(basket);
}

// Arabic and Persian digits, which is what an Arabic keyboard types by default:
// the chat's own placeholder ("٥٠٠ ليرة لأسبوع") used to fail on this.
const DIGIT = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };
export const asciiDigits = (s) => String(s == null ? '' : s).replace(/[٠-٩۰-۹]/g, (c) => DIGIT[c] || c);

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
  return { budget, period, avoid, cheaper, only_store, add_groups, drop_groups };
}

