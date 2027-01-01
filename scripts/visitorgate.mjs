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
import { calendarRows, chainModuleIds } from './chainset.mjs';
import { assetExists, loadBucket } from './assetexists.mjs';
import { readOffersIn } from './offerfile.mjs';

// The bucket, once for the whole gate: the keys this run's upload got a 200 for. Null when
// nothing was uploaded, and then every check is exactly what it was before the pictures left.
const bucket = loadBucket();

const LANGS = ['ar', 'en', 'tr', 'ru', 'fa', 'de', 'fr', 'es', 'ur'];
const LANGSET = new Set(LANGS);
const out = { checks: [], failures: 0 };

const report = (name, ok, detail) => {
  out.checks.push({ name, ok, ...detail });
  if (!ok) out.failures++;
  const line = ok ? `ok   ${name}: ${detail.note}` : `FAIL ${name}: ${detail.note}`;
  console.log(line);
  // Every line, not the first ten: run #245 and the run on 27 Dec both failed on dead
  // paths and the log named only a handful of them, so each one cost a rebuild to find.
  for (const ex of (detail.examples || [])) console.log('       ' + ex);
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
  const rows = readOffersIn(dist); // plain or gzipped: over 25 MiB the build writes .gz
  const offers = rows.offers || rows;
  const ids = new Set(offers.map((o) => o.id));
  const stores = new Set(offers.map((o) => o.store));
  // A brand page is a built file for ar, en, tr and ru, and rendered at the edge for the
  // five top-only languages from the index the build writes. A slug that index does not
  // hold is still a 404, so this reads the index rather than answering yes to any brand.
  let brandSlugs = null;
  const brands = () => {
    if (brandSlugs) return brandSlugs;
    try { brandSlugs = new Set(Object.keys(JSON.parse(readFileSync(join(dist, 'data/idx/brands.json'), 'utf8')))); }
    catch (e) { brandSlugs = new Set(); }
    return brandSlugs;
  };
  // A route the edge renders from data: it is not a file, and it is not a 404. Only the
  // shapes functions/_proto.js actually answers are listed here - a route nobody renders
  // belongs in the failures, not in this list.
  const edge = (path) => {
    const seg = path.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    if (LANGSET.has(seg[0])) seg.shift();
    const n = seg.length;
    if (seg[0] === 'offer' && n === 2) return ids.has(seg[1]);
    if (seg[0] === 'brand' && n === 2) return brands().has(seg[1]);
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
    if (existsSync(p) || existsSync(join(p, 'index.html')) || existsSync(p + '.html')) return true;
    // A picture the deployment no longer holds is still a picture the visitor gets: the
    // bucket answers it. See scripts/assetexists.mjs.
    return assetExists('/' + rel, { dist, bucket });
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
  // Every dead path on its own line. The summary line is what the pipeline quotes in its
  // error, and it clips: two runs in a row failed with the paths cut off, and finding
  // them cost a build each time. The log is the place they cannot be clipped.
  // Indented like the report's own example lines (seven spaces): the pipeline keeps the
  // indented lines and drops the rest, and these were indented three, so a run could fail
  // on 49 dead paths and the log would carry none of them.
  for (const [p, d] of dead) console.log(`       dead link ${p}  (${d.n} link(s), from /${d.from})`);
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
  const rows = readOffersIn(dist); // plain or gzipped: over 25 MiB the build writes .gz
  const offers = rows.offers || rows;
  const ids = new Set(offers.map((o) => o.id));
  const stores = new Set(offers.map((o) => o.store));
  // A brand page exists as a file for ar, en, tr and ru and is rendered at the edge for
  // the five top-only languages; the index is the list of slugs that really exist.
  let brandSlugs2 = null;
  const brands2 = () => {
    if (brandSlugs2) return brandSlugs2;
    try { brandSlugs2 = new Set(Object.keys(JSON.parse(readFileSync(join(dist, 'data/idx/brands.json'), 'utf8')))); }
    catch (e) { brandSlugs2 = new Set(); }
    return brandSlugs2;
  };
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
    if (assetExists('/' + rel, { dist, bucket })) return true;
    const seg = clean.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    if (LANGSET.has(seg[0])) seg.shift();
    const n = seg.length;
    if (seg[0] === 'offer' && n === 2) return ids.has(seg[1]);
    if (seg[0] === 'brand' && n === 2) return brands2().has(seg[1]);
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
// Whether an offset sits inside a /* ... */ comment. Cheap and local: count the
// openers and closers before it, and the last one wins.
function insideBlockComment(src, at) {
  const open = src.lastIndexOf('/*', at);
  if (open < 0) return false;
  const close = src.lastIndexOf('*/', at);
  return close < open;
}

// The scan itself, so a test can pin both halves: a literal typed into a template is a
// hit, the same words inside a comment are not.
export function numberHits(src, label = 'build.mjs') {
  const hits = [];
  const re = /['"`][^'"`\n]*['"`]/g;
  let m;
  while ((m = re.exec(src))) {
    // A build log may quote a platform limit ("20,000 files"); nobody reads it as a
    // count of our own. What a visitor reads is written into the page.
    const lineStart = src.lastIndexOf('\n', m.index) + 1;
    if (/console\.(log|warn|error|info|debug)\(/.test(src.slice(lineStart, m.index))) continue;
    // A comment is not what a visitor reads. The gate caught its own history here: a
    // comment recording the defect it fixed ("1.200 indirimli ürün was wrong on a
    // chain whose rows carry a card price") failed the build on 27 Dec, and the run
    // published nothing because of a sentence nobody can see. Quoted text in a line
    // comment or a block comment is skipped; a quoted string in the code is not.
    if (/^\s*\/\//.test(src.slice(lineStart, m.index))) continue;
    if (insideBlockComment(src, m.index)) continue;
    // Interpolated values are computed at build time and are not the defect. What is
    // left after removing them is what a person typed.
    const literal = stripExpr(m[0].slice(1, -1));
    const num = literal.match(/(^|[^\d])\d{1,3}(?:[.,]\d{3})+([^\d]|$)/);
    if (!num) continue;
    const line = src.slice(0, m.index).split('\n').length;
    hits.push(`${label.split('/').pop()}:${line}  ${m[0].trim().slice(0, 90)}`);
  }
  return hits;
}

function checkNumbers(root) {
  const files = ['build.mjs', 'chat-build.mjs'].map((f) => join(root, f)).filter((f) => existsSync(f));
  const hits = files.flatMap((f) => numberHits(readFileSync(f, 'utf8'), f));
  report('numbers', hits.length === 0, {
    note: `${hits.length} thousands-separated literal(s) typed inside a string`,
    examples: hits.slice(0, 10),
  });
}

// ---- 4. the sentences carry the code's own numbers -------------------------
function checkSentences(dist) {
  const rows = readOffersIn(dist); // plain or gzipped: over 25 MiB the build writes .gz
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

// ---- 7. a label that is there and still unreadable --------------------------
// The defect that reached Ahmed's phone on 25 Dec: the basket count rendered as a bare
// anchor, dark green on whatever was behind it, because the rule that drew the pill lived
// in app.css and the modern pages load vitrin.css only - and the cookie bar sat on top of
// it. Every existing check passed: the string was there and translated.
//
// So this one reads what the page actually loads. For each page, the stylesheets it links
// are parsed, the custom properties they define are resolved, and for every component that
// floats over the page and carries text the check asks three things: does a rule give it
// both a colour and a background, is the contrast between them at least 4.5:1, and does its
// longest label fit a 390px phone with the insets its own rule declares.
const OVERLAYS = [
  { name: 'list pill', sel: '.listbar a', re: /<div class="listbar"[^>]*>([\s\S]*?)<\/div>/ },
  { name: 'chat button', sel: '.rubi-fab', re: /<(?:a|div)[^>]*class="[^"]*rubi-fab[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div)>/ },
  { name: 'discount badge', sel: '.badge-off', re: /<span class="badge-off[^"]*"[^>]*>([^<]*)<\/span>/ },
  { name: 'chip', sel: '.chip', re: /<button[^>]*class="chip[^"]*"[^>]*>([^<]*)</ },
  { name: 'card price', sel: '.cardprice', re: /<[^>]*class="[^"]*cardprice[^"]*"[^>]*>([\s\S]*?)<\/(?:span|div|p)>/ },
  { name: 'filter button', sel: '.filterbtn', re: /<button[^>]*class="[^"]*filterbtn[^"]*"[^>]*>([\s\S]*?)<\/button>/ },
  { name: 'language button', sel: '.langpick-btn', re: /<button[^>]*class="[^"]*langpick-btn[^"]*"[^>]*>([\s\S]*?)<\/button>/ },
  { name: 'sort button', sel: '.sortmenu-btn', re: /<button[^>]*class="[^"]*sortmenu-btn[^"]*"[^>]*>([\s\S]*?)<\/button>/ },
];
const PHONE = 390;
function cssOf(files) {
  const vars = {};
  const rules = [];
  for (const f of files) {
    const src = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of src.matchAll(/:root\s*\{([^}]*)\}/g)) {
      for (const d of m[1].split(';')) {
        const i = d.indexOf(':');
        if (i > 0) vars[d.slice(0, i).trim()] = d.slice(i + 1).trim();
      }
    }
    for (const m of src.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const sel = m[1].trim().replace(/\s+/g, ' ');
      if (sel.startsWith('@') || sel.includes('%')) continue;
      const decl = {};
      for (const d of m[2].split(';')) {
        const i = d.indexOf(':');
        if (i > 0) decl[d.slice(0, i).trim()] = d.slice(i + 1).trim();
      }
      rules.push({ sel, decl, file: f.split('/').pop() });
    }
  }
  return { vars, rules };
}
const resolve = (v, vars, depth = 0) => {
  if (!v || depth > 6) return v || '';
  const m = String(v).match(/var\((--[\w-]+)(?:,\s*([^)]*))?\)/);
  if (!m) return v;
  const rep = vars[m[1]] != null ? vars[m[1]] : (m[2] || '');
  return resolve(String(v).replace(m[0], rep), vars, depth + 1);
};
const rgbOf = (v) => {
  const s = String(v || '').trim().toLowerCase();
  if (!s || s === 'transparent' || s === 'none') return null;
  let m = s.match(/^#([0-9a-f]{6})$/);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = s.match(/^#([0-9a-f]{3})$/);
  if (m) return m[1].split('').map((c) => parseInt(c + c, 16));
  m = s.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1].split(/[,/]/).map((x) => Number(x.trim()));
    if (p.length > 3 && p[3] === 0) return null;
    return p.slice(0, 3).map((x) => Math.round(x));
  }
  const named = { white: [255, 255, 255], black: [0, 0, 0] };
  return named[s] || null;
};
const lum = (c) => {
  const f = (x) => { const v = x / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
function checkLabels(dist) {
  const pages = htmlPages(dist).filter((f) => /(^|\/)(index)\.html$/.test(f) && !/\/(offer|brand|catalog)\//.test(f));
  const bad = [];
  let checked = 0;
  for (const page of pages) {
    const html = readFileSync(page, 'utf8');
    const files = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g)]
      .map((m) => join(dist, m[1].split('?')[0].replace(/^\//, '')))
      .filter((f) => existsSync(f));
    if (!files.length) continue;
    const { vars, rules } = cssOf(files);
    const from = page.replace(dist + '/', '');
    for (const o of OVERLAYS) {
      const mm = html.match(o.re);
      const label = mm ? (mm[1] != null ? mm[1] : mm[0]) : '';
      if (!String(label).trim()) continue;
      checked++;
      const mine = rules.filter((r) => r.sel.split(',').some((x) => x.trim().endsWith(o.sel)));
      if (!mine.length) { bad.push(`${from}: ${o.name} (${o.sel}) has no rule in the stylesheets this page loads`); continue; }
      // The rule that names the component itself wins; a rule that only happens to end
      // with the same selector (.cookiebar .chip) is a variant, not the base. A value that
      // still holds a var() after resolution names a token this page never defines, so it
      // cannot answer for the colour and the next rule is asked instead.
      const exact = mine.filter((r) => r.sel.split(',').some((x) => x.trim() === o.sel));
      const get = (prop) => {
        for (const set of [exact, mine]) {
          for (let i = set.length - 1; i >= 0; i--) {
            const v = set[i].decl[prop];
            if (v == null) continue;
            const rv = resolve(v, vars);
            if (/var\(/.test(rv)) continue;
            return rv;
          }
        }
        return '';
      };
      const fg = rgbOf(get('color'));
      // A label that floats over the page must carry its own background: that is exactly
      // what the list pill lost. A label inside a card sits on the card, and the card is
      // white on every page, so an inherited background is the answer there.
      const floats = /^(fixed|absolute|sticky)$/.test(get('position'));
      const bg = rgbOf(get('background-color') || get('background')) || (floats ? null : [255, 255, 255]);
      if (!fg || !bg) { bad.push(`${from}: ${o.name} has no ${!fg ? 'colour' : 'background'} of its own (a label on nothing is the bug)`); continue; }
      const ratio = contrast(fg, bg);
      if (ratio < 4.5) bad.push(`${from}: ${o.name} ${ratio.toFixed(2)}:1 contrast, under 4.5`);
      const text = String(label).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const fs = parseFloat(get('font-size')) || 14;
      const pad = (get('padding') || '').split(/\s+/).reduce((n, x) => n + (parseFloat(x) || 0), 0);
      const inset = parseFloat(get('inset-inline-end') || get('right') || get('left')) || 0;
      const width = Math.ceil(text.length * fs * 0.62 + pad);
      if (width > PHONE - inset * 2) bad.push(`${from}: ${o.name} "${text}" needs about ${width}px at ${fs}px type, over the ${PHONE - inset * 2}px it has`);
    }
  }
  report('labels', bad.length === 0, {
    note: `${checked} rendered label(s) across ${pages.length} page(s): colour, background, 4.5:1 contrast and a 390px box`,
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
  const rows = readOffersIn(dist); // plain or gzipped: over 25 MiB the build writes .gz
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

// ---- 8. nothing a person cannot read --------------------------------------
// A missing field rendered into a sentence shows up as "NaN", "undefined" or
// "[object Object]" in the page a visitor is looking at. It is never a design decision,
// it is always a bug, and no other check here would have caught the one that shipped on
// 26 Dec: 15,211 of the catalogue's 20,354 rows carry no read date, and every list page
// printed "آخر قراءة للسعر في NaN undefined" under the card - 26 cards on the home page.
const UNREADABLE = /(\bNaN\b|\bundefined\b|\[object Object\])/;
function checkUnreadable(dist) {
  const bad = [];
  for (const page of htmlPages(dist)) {
    let h = readFileSync(page, 'utf8');
    // Scripts and styles are code, not text: a JS expression may say NaN on purpose.
    h = h.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
    const text = h.replace(/<[^>]+>/g, ' ');
    const m = text.match(UNREADABLE);
    if (m) {
      const at = text.indexOf(m[0]);
      bad.push(`${page.replace(/^dist\/?/, '/')}: ...${text.slice(Math.max(0, at - 40), at + 40).replace(/\s+/g, ' ').trim()}...`);
    }
  }
  report('unreadable', bad.length === 0, {
    note: `${htmlPages(dist).length} page(s), ${bad.length} showing NaN, undefined or [object Object]`,
    examples: bad.slice(0, 10),
  });
}

// ---- 9. structured data that parses ----------------------------------------
// A malformed ld+json block is invisible on the page and a hard error to a search engine,
// and a Product snippet error is worse than no snippet at all. Every block on every page
// is parsed here, so a title carrying a quote or a tag can never ship a broken graph.
function checkJsonLd(dist) {
  const bad = [];
  let blocks = 0;
  for (const page of htmlPages(dist)) {
    const h = readFileSync(page, 'utf8');
    for (const m of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      blocks++;
      try { JSON.parse(m[1]); } catch (e) { bad.push(`${page.replace(/^dist\/?/, '/')}: ${e.message}`); }
    }
  }
  report('json-ld', bad.length === 0, {
    note: `${blocks} block(s) over ${htmlPages(dist).length} page(s), ${bad.length} that do not parse`,
    examples: bad.slice(0, 10),
  });
}

// ---- 11. a chain nobody can read -------------------------------------------
// data/chains.json is where a chain is registered; scripts/ingest/chains is where its
// reader lives. On 27 Dec the file listed 35 chains and the directory held 32, and the
// gap did not surface until the calendar had linked two store pages that were never
// built. The gate names the gap, and the calendar no longer links a chain with no page.
function checkChains(dist) {
  const chains = JSON.parse(readFileSync('data/chains.json', 'utf8'));
  const rows = readOffersIn(dist); // plain or gzipped: over 25 MiB the build writes .gz
  const offers = rows.offers || rows;
  const counts = {};
  for (const o of offers) counts[o.store] = (counts[o.store] || 0) + 1;
  const { missingModule, noOffers } = calendarRows(chains, counts, chainModuleIds());
  const lines = [];
  for (const id of missingModule) lines.push(`${id} is in data/chains.json but has no reader module in scripts/ingest/chains: nothing is read for it and no store page is built`);
  for (const id of noOffers) lines.push(`${id} has a reader but no offers in this build: no store page, so no link to it`);
  report('chains', true, {
    note: lines.length
      ? `${lines.length} chain(s) with no page: ${missingModule.concat(noOffers).join(', ')}`
      : `every enabled chain in data/chains.json has a reader and published offers`,
    examples: lines,
  });
}

// Imported by a test, the file must only hand over its helpers: the checks run when
// this file is the program, not when it is a module.
const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
const dist = process.argv[2] || 'dist';
if (isMain && !existsSync(dist)) { console.error(`visitor gate: no ${dist}/ to check`); process.exit(2); }
if (!isMain) { /* helpers only */ } else {
const root = process.cwd();
checkLinks(dist);
checkLanguages(dist);
checkStrings(dist);
checkNumbers(root);
checkSentences(dist);
checkCategories(dist);
checkLabels(dist);
checkUnreadable(dist);
checkJsonLd(dist);
checkChains(dist);
console.log(`visitor gate: ${out.checks.length} checks, ${out.failures} failed`);
process.exit(out.failures ? 1 : 0);
}
