// Rubi: product descriptions and open questions, both grounded in the snapshot.
import { MODEL, textOf } from './basket.js';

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

const STORE_NAME = { bim: 'BİM', sok: 'Şok', bizimtoptan: 'Bizim Toptan' };

// Open question: the model reads the question and the shortlist, the code supplies the facts.
export async function ask(env, snapshot, question, lang, history) {
  const offers = snapshot.offers || [];
  const names = { ar: 'Arabic', en: 'English', tr: 'Turkish' };

  // 1) turn the question into Turkish search words and a category hint
  const kwSys = 'You convert a shopper question about Turkish supermarket offers into JSON: {"keywords":["turkish words"],"categories":["one of: fruits-vegetables, meat-deli, dairy-breakfast, bakery, frozen, pantry, snacks, drinks, personal-care, baby-kids, cleaning, paper, pets, clothing, home-living, supplements, ready-food, other"],"kind":"list|compare|recipe|cheapest|other"}. Reply with JSON only.';
  let hint = null;
  try {
    const r = await env.AI.run(MODEL, {
      messages: [
        { role: 'system', content: kwSys },
        { role: 'user', content: `${question}\n(asked in ${names[lang] || 'English'})` },
      ],
      max_tokens: 120,
      temperature: 0.1,
    });
    hint = extractJson(textOf(r));
  } catch (e) { hint = null; }

  const keywords = ((hint && hint.keywords) || []).map((w) => String(w).toLowerCase()).filter((w) => w.length > 2);
  const cats = new Set((hint && hint.categories) || []);
  const qWords = String(question).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3);

  // 2) shortlist from the snapshot only
  const scored = offers.map((o) => {
    const hay = (o.title + ' ' + (o.brand || '') + ' ' + (o.desc ? o.desc.tr || '' : '')).toLowerCase();
    let score = 0;
    for (const k of keywords) if (hay.includes(k)) score += 3;
    for (const w of qWords) if (hay.includes(w)) score += 2;
    if (cats.has(o.category)) score += 2;
    if (score > 0) score += (o.discount_pct || 0) / 100;
    return { o, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);

  let shortlist = scored.slice(0, 40).map((x) => x.o);
  if (!shortlist.length && cats.size) shortlist = offers.filter((o) => cats.has(o.category)).sort((a, b) => (b.discount_pct || 0) - (a.discount_pct || 0)).slice(0, 40);
  if (!shortlist.length) shortlist = offers.slice().sort((a, b) => (b.discount_pct || 0) - (a.discount_pct || 0)).slice(0, 40);

  const facts = shortlist.map((o) => ({ id: o.id, name: o.title, store: STORE_NAME[o.store] || o.store, price: o.price, was: o.old_price || null, cat: o.category, about: o.desc ? o.desc.en : '' }));

  // 3) answer only from that shortlist
  const sys = `You are Rubi, a shopping assistant for Turkish supermarket offers. Answer in ${names[lang] || 'English'} in at most 45 words. Use only the products in the list; never invent a product or a price. If nothing in the list answers the question, say plainly that this week's offers do not cover it. Reply with JSON only: {"answer":"...","ids":["ids you used, at most 8"]}`;
  let answer = '';
  let ids = [];
  try {
    const r = await env.AI.run(MODEL, {
      messages: [
        { role: 'system', content: sys },
        { role: 'user', content: JSON.stringify({ question, offers: facts }) },
      ],
      max_tokens: 300,
      temperature: 0.3,
    });
    const out = extractJson(textOf(r));
    if (out) { answer = String(out.answer || '').slice(0, 400); ids = Array.isArray(out.ids) ? out.ids : []; }
  } catch (e) { /* fall through */ }

  const items = ids.map((id) => shortlist.find((o) => o.id === id)).filter(Boolean).slice(0, 8);
  if (!items.length) {
    // fall back to the best three matches, still real ones
    items.push(...shortlist.slice(0, 3));
  }
  if (!answer) {
    answer = lang === 'ar' ? 'هذه أفضل العروض المطابقة في هذه القائمة.' : lang === 'tr' ? 'Bu haftanın en yakın fırsatları bunlar.' : 'These are the closest offers in this week’s list.';
  }
  return {
    answer,
    items: items.map((o) => ({
      id: o.id, title: o.title, store: o.store, price: Math.round(o.price * 100) / 100,
      old_price: o.old_price || null, image: o.image, unit: o.unit || '', desc: o.desc || null, category: o.category,
    })),
  };
}
