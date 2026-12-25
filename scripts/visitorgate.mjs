// What a visitor can hit that no test would have caught.
//
// Every defect shipped on 25 Dec was found by a person after it was live: 4,585 brand
// links to pages that were never built, a card reading "1 Adet" for a 300 g sausage, a
// hand-typed count, a savings line that vanished when another field was filled, rubbish
// bags under fruit and veg. Each was invisible to a green build because nothing looked at
// the built output the way a visitor does. This gate does, and it fails the build.
//
// Five checks, one per class:
//   1 links      every same-origin link a page emits resolves - a file in dist, or a route
//                the edge renders from data. The locale switcher and the hreflang
//                alternates are links too: a language a page is not built in must not be
//                offered.
//   2 strings    a language a page offers is a language the page is translated into: no
//                key falls back to English, and no key is missing.
//   3 numbers    no count is typed into the source. A thousands-separated literal in a
//                template is the shape of "9.124 offers" and "500 free tools".
//   4 sentences  the basket and the chat write their own numbers: the sentence carries the
//                total and the count the code computed, in every language.
//   5 categories a product whose category contradicts its own name is a wrong page.
//
// Run: node scripts/visitorgate.mjs [dist]   (after a build; needs dist/)
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { buildBasket, fallbackSummary } from '../worker/basket.js';

const LANGS = ['ar', 'en', 'tr', 'ru', 'fa', 'de', 'fr', 'es', 'ur'];
const LANGSET = new Set(LANGS);
const out = { checks: [], failures: 0 };

const report = (name, ok, detail) => {
  out.checks.push({ name, ok, ...detail });
  if (!ok) out.failures++;
  const line = ok ? `ok   ${name}: ${detail.note}` : `FAIL ${name}: ${detail.note}`;
  console.log(line);
  for (const ex of (detail.examples || []).slice(0, 10)) console.log('       ' + ex);
};

// ---- 1. every link resolves ------------------------------------------------
function htmlPages(dist) {
  const pages = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir)) {
      const p = join(dir, e);
      const st = statSync(p);
      if (st.isDirectory()) { if (e !== 'assets' && e !== 'data') walk(p); }
      else if (extname(p) === '.html') pages.push(p);
    }
  };
  walk(dist);
  return pages;
}

function checkLinks(dist) {
  const pages = htmlPages(dist);
  const rows = JSON.parse(readFileSync(join(dist, 'data/offers.json'), 'utf8'));
  const offers = rows.offers || rows;
  const ids = new Set(offers.map((o) => o.id));
  const stores = new Set(offers.map((o) => o.store));
  // A route the edge renders from data: it is not a file, and it is not a 404. Only the
  // shapes functions/_proto.js actually answers are listed here - a route nobody renders
  // belongs in the failures, not in this list.
  const edge = (path) => {
    const seg = path.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    if (LANGSET.has(seg[0])) seg.shift();
    const n = seg.length;
    if (seg[0] === 'offer' && n === 2) return ids.has(seg[1]);
    if (seg[0] === 'store' && (n === 2 || (n === 4 && seg[2] === 'page'))) return stores.has(seg[1]);
    if ((seg[0] === 'cat' || seg[0] === 'category') && (n === 2 || (n === 4 && seg[2] === 'page'))) return true;
    if (seg[0] === 'search' && n >= 2) return true;
    if (seg[0] === 'compare' && n === 2) return true;
    if (seg[0] === 'deals' && n === 2) return true;
    if (seg[0] === 'page' && n === 2 && /^\d+$/.test(seg[1])) return true;
    if (seg[0] === 'chat' && n === 1) return true;
    return false;
  };
  const fileOf = (path) => {
    const clean = path.split('#')[0].split('?')[0];
    const rel = decodeURIComponent(clean).replace(/^\/+/, '');
    if (!rel) return existsSync(join(dist, 'index.html'));
    const p = join(dist, rel);
    return existsSync(p) || existsSync(join(p, 'index.html')) || existsSync(p + '.html');
  };
  const dead = new Map();
  let links = 0;
  for (const page of pages) {
    const html = readFileSync(page, 'utf8');
    const re = /(?:href|src)="([^"]+)"/g;
    let m;
    while ((m = re.exec(html))) {
      const raw = m[1];
      if (!raw || raw.startsWith('#') || raw.startsWith('//')) continue;
      if (/^(https?:|mailto:|tel:|data:|javascript:)/i.test(raw)) continue;
      if (!raw.startsWith('/')) continue; // relative links are resolved by the browser
      // The switcher and the hreflang block are a language offer, not an ordinary link:
      // check 6 judges them once, for every surface a language is offered on.
      const tag = html.slice(html.lastIndexOf('<', m.index), html.indexOf('>', m.index) + 1);
      if (/data-lang-link|hreflang=/.test(tag)) continue;
      links++;
      if (fileOf(raw) || edge(raw)) continue;
      const key = raw.split('#')[0].split('?')[0];
      if (!dead.has(key)) dead.set(key, { n: 0, from: page.replace(dist + '/', '') });
      dead.get(key).n++;
    }
  }
  // Grouped by the route shape, so a log with a thousand dead links still reads.
  const shapes = new Map();
  for (const [p, d] of dead) {
    const seg = p.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    if (LANGSET.has(seg[0])) seg.shift();
    const k = (LANGSET.has(p.replace(/^\/+|\/+$/g, '').split('/')[0]) ? '<lang>/' : '/') + seg.slice(0, 1).join('/') + (seg.length > 1 ? '/…' : '') + ` (${seg.length} segment${seg.length === 1 ? '' : 's'})`;
    shapes.set(k, (shapes.get(k) || 0) + 1);
  }
  const examples = [...shapes].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} distinct dead path(s) of shape ${k}`)
    .concat([...dead].slice(0, 6).map(([p, d]) => `${p}  (${d.n} link(s), e.g. from /${d.from})`));
  report('links', dead.size === 0, {
    n: links,
    note: `${links} same-origin links over ${pages.length} built page(s), ${dead.size} distinct path(s) resolve to nothing`,
    examples,
  });
}

// ---- 6. a language a page offers is a language that exists ------------------
// The defect that shipped twice on 25 Dec: 4,585 brand links and 260 catalogue links,
// each one a language named in a switcher or an hreflang block that the build never
// wrote. Three surfaces name a language - the switcher, the hreflang block, the sitemap -
// and all three are read here, so the class fails once instead of three times.
function checkLanguages(dist) {
  const pages = htmlPages(dist);
  const rows = JSON.parse(readFileSync(join(dist, 'data/offers.json'), 'utf8'));
  const offers = rows.offers || rows;
  const ids = new Set(offers.map((o) => o.id));
  const stores = new Set(offers.map((o) => o.store));
  const SITE = /^https?:\/\/[^/]+/;
  const resolve = (url) => {
    let p = String(url || '').trim();
    if (!p || p.startsWith('#') || p.startsWith('?')) return true; // the same document
    p = p.replace(SITE, '');
    if (!p.startsWith('/')) return true;
    const clean = p.split('#')[0].split('?')[0];
    const rel = decodeURIComponent(clean).replace(/^\/+/, '');
    if (!rel) return existsSync(join(dist, 'index.html'));
    const f = join(dist, rel);
    if (existsSync(f) || existsSync(join(f, 'index.html')) || existsSync(f + '.html')) return true;
    const seg = clean.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    if (LANGSET.has(seg[0])) seg.shift();
    const n = seg.length;
    if (seg[0] === 'offer' && n === 2) return ids.has(seg[1]);
    if (seg[0] === 'store' && (n === 2 || (n === 4 && seg[2] === 'page'))) return stores.has(seg[1]);
    if ((seg[0] === 'cat' || seg[0] === 'category') && (n === 2 || (n === 4 && seg[2] === 'page'))) return true;
    if (seg[0] === 'search' && n >= 2) return true;
    if (seg[0] === 'compare' && n === 2) return true;
    if (seg[0] === 'deals' && n === 2) return true;
    if (seg[0] === 'page' && n === 2 && /^\d+$/.test(seg[1])) return true;
    if (seg[0] === 'chat' && n === 1) return true;
    return false;
  };
  const dead = new Map();
  const note = (url, from, how) => {
    const key = `${String(url).replace(SITE, '')}  [${how}]`;
    if (!dead.has(key)) dead.set(key, { n: 0, from });
    dead.get(key).n++;
  };
  let offered = 0;
  for (const page of pages) {
    const html = readFileSync(page, 'utf8');
    const from = page.replace(dist + '/', '');
    for (const m of html.matchAll(/<a\b[^>]*data-lang-link="1"[^>]*>/g)) {
      const h = m[0].match(/href="([^"]*)"/);
      if (!h) continue;
      offered++;
      if (!resolve(h[1])) note(h[1].split('#')[0].split('?')[0], from, 'switcher');
    }
    for (const m of html.matchAll(/<link\b[^>]*hreflang="([^"]*)"[^>]*>/g)) {
      if (m[1] === 'x-default') continue;
      const h = m[0].match(/href="([^"]*)"/);
      if (!h) continue;
      offered++;
      if (!resolve(h[1])) note(h[1].split('#')[0].split('?')[0], from, 'hreflang');
    }
  }
  // The sitemap names the same alternates for every URL in it, and a sitemap entry that
  // answers 404 is the same defect with a search engine as the audience. It is one index
  // plus a child file per month, so every XML in the build is read, not the root alone.
  const maps = [];
  const walkXml = (dir) => {
    for (const e of readdirSync(dir)) {
      const p = join(dir, e);
      if (statSync(p).isDirectory()) { if (e !== 'assets') walkXml(p); }
      else if (/\.xml$/.test(e)) maps.push(p.replace(dist + '/', ''));
    }
  };
  walkXml(dist);
  let urls = 0;
  for (const f of maps) {
    const xml = readFileSync(join(dist, f), 'utf8');
    for (const m of xml.matchAll(/<xhtml:link\b[^>]*hreflang="([^"]*)"[^>]*>/g)) {
      if (m[1] === 'x-default') continue;
      const h = m[0].match(/href="([^"]*)"/);
      if (!h) continue;
      offered++;
      if (!resolve(h[1])) note(h[1].replace(SITE, ''), f, 'sitemap alternate');
    }
    urls += (xml.match(/<loc>/g) || []).length;
  }
  const shapes = new Map();
  for (const [k, d] of dead) {
    const how = k.slice(k.indexOf('[') + 1).replace(/\]$/, '');
    const url = k.split('  [')[0];
    const seg = url.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    if (LANGSET.has(seg[0])) seg.shift();
    const shape = `${how} ${seg.slice(0, 1).join('/')}/… (${seg.length} segment${seg.length === 1 ? '' : 's'})`;
    shapes.set(shape, (shapes.get(shape) || 0) + 1);
  }
  const examples = [...shapes].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} distinct path(s): ${k}`)
    .concat([...dead].slice(0, 6).map(([k, d]) => `${k.split('  [')[0]}  (${d.n} time(s), e.g. from /${d.from})`));
  report('languages', dead.size === 0, {
    n: offered,
    note: `${offered} language offer(s) across ${pages.length} page(s) and ${maps.length} sitemap(s) (${urls} URL(s)), ${dead.size} name a page that was not built`,
    examples,
  });
}

// ---- 2. the languages a page offers are translated --------------------------
function uiStringsOf(file) {
  if (!file) return null;
  const html = readFileSync(file, 'utf8');
  const m = html.match(/<script id="ui-strings" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}
function checkStrings(dist) {
  const pick = (lang) => (lang === 'ar' ? [join(dist, 'index.html')] : [join(dist, lang, 'index.html')]).find((f) => existsSync(f));
  const en = uiStringsOf(pick('en'));
  if (!en) { report('strings', false, { note: 'no English page with ui-strings in dist', examples: [] }); return; }
  // Values that are the same in every language on purpose: names, symbols, units.
  const SAME_OK = new Set(['Oferta', 'Rubi', 'TR', 'EN', 'AR', '₺', '%', '', 'O', 'x', 'Adet', 'Kg', 'L']);
  // A word that is spelled the same in that language and in English, and is the right
  // word there: a German filter is a Filter, a French catalogue is a catalogue. Named
  // per language and per word, so this can never quietly grow into "same is fine" -
  // anything else that falls back to English still fails.
  const SAME_WORD = { de: new Set(['Filter']), fr: new Set(['Catalogue']) };
  const bad = [];
  let keys = 0, checked = 0, nested = 0;
  for (const lang of LANGS) {
    if (lang === 'en') continue;
    const f = pick(lang);
    if (!f) { bad.push(`${lang}: no built page to check`); continue; }
    const ui = uiStringsOf(f);
    if (!ui) { bad.push(`${lang}: no ui-strings block`); continue; }
    checked++;
    for (const k of Object.keys(en)) {
      keys++;
      const ev = en[k];
      // A nested table (price bands, category names) is not a string to translate at this
      // level: its own leaves are checked where they are written.
      if (typeof ev !== 'string') { nested++; continue; }
      const v = ui[k];
      if (typeof v !== 'string' || v.trim() === '') { bad.push(`${lang}: "${k}" is missing`); continue; }
      if (v !== ev) continue; // translated: that is what we want
      if (SAME_OK.has(v.trim())) continue; // the same on purpose in every language
      if (SAME_WORD[lang] && SAME_WORD[lang].has(v.trim())) continue; // the same word there
      if (!/[A-Za-z\u0600-\u06ff\u0400-\u04ff]{3,}/.test(v)) continue; // a symbol, a number, a code
      bad.push(`${lang}: "${k}" is the English text: ${v.slice(0, 60)}`);
    }
  }
  report('strings', bad.length === 0, {
    note: `${checked} language(s) checked against English over ${keys} key(s) (${nested} nested table(s) skipped), ${bad.length} untranslated or missing`,
    examples: bad.slice(0, 10),
  });
}

// ---- 3. no count is typed into the source ----------------------------------
// Removes ${...} spans, counting braces so a call inside one (${fmt(FILE_STOP)}) goes
// whole instead of leaving a stray brace behind.
function stripExpr(s) {
  let out = '', i = 0;
  while (i < s.length) {
    if (s[i] === '$' && s[i + 1] === '{') {
      let depth = 1; i += 2;
      while (i < s.length && depth) { if (s[i] === '{') depth++; else if (s[i] === '}') depth--; i++; }
      out += ' ';
      continue;
    }
    out += s[i++];
  }
  return out;
}
function checkNumbers(root) {
  const files = ['build.mjs', 'chat-build.mjs'].map((f) => join(root, f)).filter((f) => existsSync(f));
  const hits = [];
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    const re = /['"`][^'"`\n]*['"`]/g;
    let m;
    while ((m = re.exec(src))) {
      // A build log may quote a platform limit ("20,000 files"); nobody reads it as a
      // count of our own. What a visitor reads is written into the page.
      const lineStart = src.lastIndexOf('\n', m.index) + 1;
      if (/console\.(log|warn|error|info|debug)\(/.test(src.slice(lineStart, m.index))) continue;
      // Interpolated values are computed at build time and are not the defect. What is
      // left after removing them is what a person typed.
      const literal = stripExpr(m[0].slice(1, -1));
      const num = literal.match(/(^|[^\d])\d{1,3}(?:[.,]\d{3})+([^\d]|$)/);
      if (!num) continue;
      const line = src.slice(0, m.index).split('\n').length;
      hits.push(`${f.split('/').pop()}:${line}  ${m[0].trim().slice(0, 90)}`);
    }
  }
  report('numbers', hits.length === 0, {
    note: `${hits.length} thousands-separated literal(s) typed inside a string`,
    examples: hits.slice(0, 10),
  });
}

// ---- 4. the sentences carry the code's own numbers -------------------------
function checkSentences(dist) {
  const rows = JSON.parse(readFileSync(join(dist, 'data/offers.json'), 'utf8'));
  const offers = (rows.offers || rows).filter((o) => Number(o.price) > 0).slice(0, 4000);
  const basket = buildBasket(offers, { budget: 1500, period: 'week', people: 2 });
  const bad = [];
  if (!basket.items.length) bad.push('the basket came back empty, so the sentence cannot be checked');
  for (const lang of LANGS) {
    const s = String(fallbackSummary(basket, lang) || '');
    if (!s) { bad.push(`${lang}: no sentence`); continue; }
    const total = basket.total.toFixed(2);
    const n = String(basket.items.length);
    if (!s.includes(total)) bad.push(`${lang}: the sentence does not carry the total ${total}: ${s.slice(0, 80)}`);
    if (!new RegExp(`(^|[^0-9])${n}([^0-9]|$)`).test(s)) bad.push(`${lang}: the sentence does not carry the count ${n}: ${s.slice(0, 80)}`);
  }
  report('sentences', bad.length === 0, {
    note: `basket of ${basket.items.length} item(s), ${basket.total} TL, checked in ${LANGS.length} language(s), ${bad.length} problem(s)`,
    examples: bad.slice(0, 10),
  });
}

// ---- 5. a category that contradicts the name -------------------------------
// A thing that is not food, in the words a grocery catalogue uses for it.
const NOT_FOOD = /(çöp torbası|çöp poşeti|buzdolabı poşeti|deterjan|çamaşır suyu|bulaşık deterjan|yumuşatıcı|şampuan|duş jeli|diş macunu|diş fırça|deodorant|parfüm|kolonya|losyon|hijyenik ped|ıslak mendil|tuvalet kağıdı|kağıt havlu|peçete)/i;
// A food word. In a cosmetic name it is an ingredient ("zeytinyağlı sabun", "vücut
// sütü"), so this direction also needs the word to be the name's head and no cosmetic
// qualifier anywhere in it.
const FOOD = /(süt|yoğurt|peynir|ekmek|yumurta|makarna|pirinç|mercimek|nohut|ayçiçek yağ|zeytinyağ|çikolata|bisküvi|cips|meyve suyu|kola|gazoz)/i;
const COSMETIC = /(sabun|şampuan|krem|losyon|boya|maske|serum|sprey|jel|bakım|vücut|saç|yüz|cilt|güneş|makyaj|tonik|oje|maskara|parfüm|kolonya|deodorant|duş|diş|fön|dudak|balm|tırnak|göz|kaş|kirpik|nemlendirici|peeling|temizleme|bebek|banyo)/i;
const FOOD_CATS = new Set(['fruits-vegetables', 'meat-deli', 'dairy-breakfast', 'bakery', 'frozen', 'pantry', 'snacks', 'drinks', 'ready-food']);
function checkCategories(dist) {
  const rows = JSON.parse(readFileSync(join(dist, 'data/offers.json'), 'utf8'));
  const offers = rows.offers || rows;
  const bad = [];
  for (const o of offers) {
    const t = String(o.title || '');
    const cat = String(o.category || '');
    if (FOOD_CATS.has(cat) && NOT_FOOD.test(t)) { bad.push(`${cat}: ${t.slice(0, 70)}`); continue; }
    if (cat !== 'cleaning' && cat !== 'personal-care') continue;
    // Drop the size tail, then read the last word: that is what the product is.
    const head = t.replace(/\s+\d+([.,]\d+)?\s*(ml|gr?|kg|lt?|cl|adet|li|lu|lü|lı)\b.*$/i, '').trim().split(/\s+/).pop() || '';
    if (FOOD.test(head) && !COSMETIC.test(t) && !NOT_FOOD.test(t)) bad.push(`${cat}: ${t.slice(0, 70)}`);
  }
  report('categories', bad.length === 0, {
    note: `${offers.length} offers, ${bad.length} whose category contradicts the name`,
    examples: bad.slice(0, 10),
  });
}

const dist = process.argv[2] || 'dist';
if (!existsSync(dist)) { console.error(`visitor gate: no ${dist}/ to check`); process.exit(2); }
const root = process.cwd();
checkLinks(dist);
checkLanguages(dist);
checkStrings(dist);
checkNumbers(root);
checkSentences(dist);
checkCategories(dist);
console.log(`visitor gate: ${out.checks.length} checks, ${out.failures} failed`);
process.exit(out.failures ? 1 : 0);
