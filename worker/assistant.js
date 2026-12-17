// Rubi: product descriptions and open questions, both grounded in the snapshot.
import { MODEL, textOf } from './basket.js';
import { tokens, sameToken, hasToken, isStop, lexiconKeywords } from './lexicon.js';

function extractJson(text) {
  if (!text) return null;
  const s = String(text).replace(/```json|```/g, '');
  const i = s.indexOf('{');
  const j = s.lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  try { return JSON.parse(s.slice(i, j + 1)); } catch { return null; }
}

// One plain line per product, in the three languages, generated once and cached.
export async function describeBatch(env, offers, size = 8) {
  const missing = offers.filter((o) => !o.desc || !o.desc.ar || !o.desc.en || !o.desc.tr);
  const todo = missing.slice(0, size);
  if (!todo.length) return { done: 0, remaining: 0 };
  const list = todo.map((o) => ({ id: o.id, name: o.title, brand: o.brand || '', size: o.unit || '' }));
  const sys = [
    'You describe Turkish supermarket products for a shopping site.',
    'For each item write one plain line in Arabic, English and Turkish saying what the product is and what it is for.',
    'Do not translate the brand, do not repeat the name, no prices. Max 12 words per language.',
    'Reply with JSON only: {"items":[{"id":"...","ar":"...","en":"...","tr":"..."}]}',
  ].join(' ');
  const r = await env.AI.run(MODEL, {
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: JSON.stringify(list) },
    ],
    max_tokens: 1400,
    temperature: 0.2,
  });
  const text = textOf(r);
  const out = extractJson(text);
  let done = 0;
  if (out && Array.isArray(out.items)) {
    for (const it of out.items) {
      const o = offers.find((x) => x.id === it.id);
      if (!o) continue;
      const ar = String(it.ar || '').trim().slice(0, 130);
      const en = String(it.en || '').trim().slice(0, 130);
      const tr = String(it.tr || '').trim().slice(0, 130);
      if (ar && en && tr) { o.desc = { ar, en, tr }; done++; }
    }
  }
  return { done, remaining: offers.filter((o) => !o.desc || !o.desc.ar || !o.desc.en || !o.desc.tr).length, text: text.slice(0, 600) };
}

const STORE_NAME = { bim: 'BİM', sok: 'Şok', bizimtoptan: 'Bizim Toptan', happy: 'Happy Center' };
const LANGS = { ar: 'Arabic', en: 'English', tr: 'Turkish' };

// The same product reaches us more than once (BİM lists one product on several
// catalogue pages under different ids), so the same row must never be shown twice.
const dedupe = (offers) => {
  const seen = new Map();
  for (const o of offers) {
    const key = o.store + '|' + tokens(o.title).join(' ');
    const had = seen.get(key);
    if (!had || (o.price || 0) < (had.price || 0)) seen.set(key, o);
  }
  return [...seen.values()];
};

const NOT_COVERED = {
  ar: 'عروض هذا الأسبوع لا تشمل هذا المنتج.',
  en: "This week's offers do not include that.",
  tr: 'Bu haftanın fırsatlarında bu ürün yok.',
};

// Open question: the model reads the question and the shortlist, the code supplies
// the facts. Retrieval is token-based (see lexicon.js) so a product that is in the
// snapshot is found whether it is asked for in Arabic, English or Turkish.
export async function ask(env, snapshot, question, lang, history) {
  const offers = dedupe(snapshot.offers || []);
  const turns = (history || [])
    .filter((m) => m && typeof m.content === 'string' && m.content.trim())
    .slice(-4)
    .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content).slice(0, 300) }));
  const recentUser = turns.filter((m) => m.role === 'user').map((m) => m.content).join(' ');
  const answered = (text) => ({ answer: text, items: [] });

  if (!offers.length) return answered(NOT_COVERED[lang] || NOT_COVERED.en);

  // 1) the question -> Turkish search words, a category hint, and for a comparison
  //    the two things being compared
  const hintSys = 'You convert a shopper question about Turkish supermarket offers into JSON: {"keywords":["turkish words to search product titles"],"categories":["one of: fruits-vegetables, meat-deli, dairy-breakfast, bakery, frozen, pantry, snacks, drinks, personal-care, baby-kids, cleaning, paper, pets, clothing, home-living, supplements, ready-food, other"],"kind":"list|compare|recipe|cheapest|other","subjects":["turkish words for the first thing","turkish words for the second thing"]}. subjects is empty unless kind is compare. Use the earlier turns to understand the latest question. Reply with JSON only.';
  let hint = null;
  try {
    const r = await env.AI.run(MODEL, {
      messages: [
        { role: 'system', content: hintSys },
        ...turns,
        { role: 'user', content: `${question}\n(asked in ${LANGS[lang] || 'English'})` },
      ],
      max_tokens: 160,
      temperature: 0.1,
    });
    hint = extractJson(textOf(r));
  } catch (e) { hint = null; }

  const kind = (hint && hint.kind) || 'list';
  const cats = new Set((hint && hint.categories) || []);
  const keywords = [...new Set([
    ...((hint && hint.keywords) || []).map((w) => String(w)),
    ...lexiconKeywords(question),
    ...lexiconKeywords(recentUser),
  ].filter(Boolean))];
  const qWords = tokens(question).filter((w) => w.length > 2 && !isStop(w));

  const scoreOf = (o, kws, words) => {
    const hay = tokens([o.title, o.brand, o.desc ? o.desc.tr : ''].filter(Boolean).join(' '));
    let s = 0;
    for (const k of kws) {
      const kt = tokens(k);
      if (kt.length && kt.every((t) => hasToken(hay, t))) s += 3;
    }
    for (const w of words) if (hasToken(hay, w)) s += 2;
    if (cats.has(o.category)) s += 2;
    return s > 0 ? s + (o.discount_pct || 0) / 100 : 0;
  };

  const ranked = (kws, words) => offers
    .map((o) => ({ o, score: scoreOf(o, kws, words) }))
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score);

  let shortlist = [];
  if (kind === 'compare' && Array.isArray(hint && hint.subjects) && hint.subjects.length >= 2) {
    // A comparison needs both sides on the table: six rows per side, whatever the
    // score of the other side would have been.
    for (const subject of hint.subjects.slice(0, 2)) {
      const side = ranked([String(subject), ...lexiconKeywords(String(subject))], tokens(String(subject)).filter((w) => !isStop(w)));
      shortlist.push(...side.slice(0, 6).map((x) => x.o));
    }
    shortlist = [...new Set(shortlist)];
  }
  if (!shortlist.length) shortlist = ranked(keywords, qWords).slice(0, 40).map((x) => x.o);
  if (!shortlist.length && cats.size) {
    shortlist = offers.filter((o) => cats.has(o.category))
      .sort((a, b) => (b.discount_pct || 0) - (a.discount_pct || 0)).slice(0, 20);
  }
  // Nothing in the snapshot matches the question: say so, and show nothing. An
  // unrelated product under "we don't have that" is worse than an empty answer.
  if (!shortlist.length) return answered(NOT_COVERED[lang] || NOT_COVERED.en);

  // "Cheapest" is arithmetic, so the code answers it, not the model: sort by price
  // and let the sentence be a template over the computed row. This has to work with
  // the model switched off, which is also the fallback when a call fails.
  const cheapAsked = /(cheapest|cheaper|cheap|أرخص|ارخص|الارخص|الأرخص|رخيص|ucuz|en ucuz)/.test(String(question).toLowerCase());
  if (cheapAsked) {
    const byPrice = shortlist.slice().sort((a, b) => a.price - b.price || (b.discount_pct || 0) - (a.discount_pct || 0));
    const top = byPrice[0];
    const line = (o) => `${o.title} (${STORE_NAME[o.store] || o.store}) ${Math.round(o.price * 100) / 100} TL`;
    const answer = lang === 'ar' ? `الأرخص: ${line(top)}.` : lang === 'tr' ? `En ucuz: ${line(top)}.` : `Cheapest: ${line(top)}.`;
    return { answer, items: byPrice.slice(0, 3).map((o) => ({
      id: o.id, title: o.title, store: o.store, store_name: STORE_NAME[o.store] || o.store,
      price: Math.round(o.price * 100) / 100, old_price: o.old_price || null,
      image: o.image, unit: o.unit || '', desc: o.desc || null, category: o.category,
    })) };
  }

  const facts = shortlist.map((o) => ({
    id: o.id, name: o.title, store: STORE_NAME[o.store] || o.store, price: o.price,
    was: o.old_price || null, unit: o.unit || '', cat: o.category, about: o.desc ? o.desc.en : '',
  }));

  // 2) answer only from that shortlist
  const compare = kind === 'compare';
  const sys = [
    `You are Rubi, a shopping assistant for Turkish supermarket offers. Answer in ${LANGS[lang] || 'English'} in at most ${compare ? 70 : 45} words.`,
    'Use only the products in the list; never invent a product, a price or a store.',
    compare ? 'Compare the two products the shopper asked about: which is the better deal and why.' : '',
    'If the list has nothing that answers the question, set covered to false and say in one sentence that this week\'s offers do not cover it, with no ids.',
    'Reply with JSON only: {"answer":"...","ids":["ids of the products you actually used, at most 8"],"covered":true}',
  ].filter(Boolean).join(' ');
  let answer = '';
  let ids = [];
  let covered = true;
  try {
    const r = await env.AI.run(MODEL, {
      messages: [
        { role: 'system', content: sys },
        ...turns,
        { role: 'user', content: JSON.stringify({ question, offers: facts }) },
      ],
      max_tokens: 320,
      temperature: 0.3,
    });
    const out = extractJson(textOf(r));
    if (out) {
      answer = String(out.answer || '').slice(0, 400);
      ids = Array.isArray(out.ids) ? out.ids : [];
      if (out.covered === false) covered = false;
    }
  } catch (e) { /* fall through */ }

  // The model is the only thing here that can fail (quota, timeout, a bad JSON
  // reply). When it does, the answer is still true: the matching rows and their
  // prices come from the snapshot, not from the model.
  if (!answer) {
    const line = (o) => `${o.title} (${STORE_NAME[o.store] || o.store}) ${Math.round(o.price * 100) / 100} TL`;
    const top = shortlist.slice(0, 3).map(line).join(lang === 'ar' ? '، ' : ', ');
    answer = lang === 'ar' ? `عروض مطابقة هذا الأسبوع: ${top}.` : lang === 'tr' ? `Bu haftanın eşleşen fırsatları: ${top}.` : `Matching offers this week: ${top}.`;
  }

  const pick = [];
  const seen = new Set();
  const add = (o) => {
    const k = o.store + '|' + tokens(o.title).join(' ');
    if (!o || seen.has(k)) return;
    seen.add(k);
    pick.push(o);
  };
  if (covered) {
    for (const id of ids) add(shortlist.find((o) => o.id === id));
    // The model named no ids but did not deny the question: show the best real
    // matches it was given, never a discount-ordered filler.
    if (!pick.length) shortlist.slice(0, 3).forEach(add);
  }
  return {
    answer,
    items: pick.slice(0, 8).map((o) => ({
      id: o.id, title: o.title, store: o.store, store_name: STORE_NAME[o.store] || o.store,
      price: Math.round(o.price * 100) / 100, old_price: o.old_price || null,
      image: o.image, unit: o.unit || '', desc: o.desc || null, category: o.category,
    })),
  };
}
