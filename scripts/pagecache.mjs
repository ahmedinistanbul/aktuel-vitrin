// A page whose inputs did not change is copied, not rebuilt.
//
// The build renders every page of the site on every run: a store's catalogue that
// moved by four rows republished 4,000 documents that say exactly what they said an
// hour earlier. This module holds the cache that lets the build copy those instead,
// and the rules that decide when a page is NOT the same page.
//
// Three questions, in order:
//
//   1. Is the code the same? A page is the output of build.mjs and of every module it
//      imports, so the cache is keyed by a hash of those files. One line of rendering
//      changed and every page in the cache is stale - the cache is thrown away whole
//      rather than reasoned about page by page.
//   2. Is the page's own data the same? A page's key carries a fingerprint of the rows
//      it renders, in the order it renders them, plus the values it prints that are not
//      rows: its store's read date, the day the page says it was read, the week it
//      covers. A page whose rows and values are identical is the same page.
//   3. Are the values that every page carries the same? The build stamp and the payload
//      version are on every document and move on every build. They are substituted into
//      the copied page instead of being part of its key, so a rebuild that changed
//      nothing else still produces the byte the renderer would have produced. If a
//      substitution does not find its old value, the copy is not trusted: the page is
//      rendered again. A miss costs a render; a wrong copy would cost a visitor a price.
//
// The cache is never authoritative about what exists: the route list is, every run. A
// page whose route is gone is simply never asked for, and its file is pruned when the
// code fingerprint changes (the whole generation is dropped).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, rmSync, readdirSync, unlinkSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';

const sha1 = (s) => createHash('sha1').update(s).digest('hex');

// The files whose bytes become the pages. A page is a function of these and of data,
// and nothing else: not of the clock (the stamp is substituted), not of the host.
const CODE_FILES = [
  'build.mjs',
  'chat-build.mjs',
  'package.json',
  'wrangler.toml',
];

const walk = (dir, out = []) => {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const p = dir + '/' + e.name;
    if (e.isDirectory()) walk(p, out);
    else if (/\.(mjs|js|css|json|woff2|png|svg|ico)$/.test(e.name)) out.push(p);
  }
  return out;
};

// Every module and asset the renderer reads. Sorted, so the hash does not depend on
// the order the filesystem hands the names back.
export const codeFingerprint = (root = '.') => {
  const files = [...CODE_FILES, ...walk(root + '/pipeline'), ...walk(root + '/scripts'), ...walk(root + '/site'), ...walk(root + '/functions')].sort();
  const h = createHash('sha1');
  for (const f of files) {
    const body = readFileSync(f);
    h.update(f.replace(root + '/', '')).update('\0').update(String(body.length)).update('\0').update(body).update('\0');
  }
  return { hash: h.digest('hex').slice(0, 16), files: files.length };
};

// The small data files that are part of the site's own definition rather than of a
// catalogue read: a brand name, a legal page, the chain list. A change to one of them
// changes pages that no catalogue row touches.
const CONFIG_FILES = [
  'data/brand.json', 'data/legal.json', 'data/site-pages.json', 'data/blog.json',
  'data/chains.json', 'data/aliases.json', 'data/synonyms.json', 'data/chain-floors.json',
  'data/brands.json', 'data/drop-allow.json', 'data/market.json', 'data/qa-pages.json',
];
export const configFingerprint = (root = '.') => {
  const h = createHash('sha1');
  for (const f of CONFIG_FILES) {
    let body = '';
    try { body = readFileSync(root + '/' + f, 'utf8'); } catch { body = ''; }
    h.update(f).update('\0').update(body).update('\0');
  }
  try {
    for (const f of readdirSync(root + '/data/hold').sort()) h.update('hold/' + f).update(readFileSync(root + '/data/hold/' + f));
  } catch { /* no holds is not a failure */ }
  return h.digest('hex').slice(0, 16);
};

// One digest per row, of the row itself. Computed once per build over the objects the
// renderer will read, so a page's key is a hash of digests rather than of its HTML.
export const rowDigests = (offers) => {
  const m = new Map();
  for (const o of offers || []) {
    if (!o || !o.id) continue;
    m.set(o.id, sha1(JSON.stringify(o)).slice(0, 16));
  }
  return m;
};

// The rows a page renders, in the order it renders them, plus any extra value the page
// prints about them (a count it was given, the store's read stamp).
export const rowsFingerprint = (rows, digests, extra = '') => {
  const h = createHash('sha1');
  h.update(extra).update('\0');
  for (const o of rows || []) h.update(digests.get(o.id) || '?').update(',');
  return h.digest('hex').slice(0, 16);
};

// What each kind of page is allowed to be keyed on. This table is the whole of the
// reasoning, in one place, so the next person to add a page kind has to say what it
// reads instead of inheriting a key that was never about it.
//
//   whole   the page lists or counts the catalogue itself: every build renders it
//   counts  the page prints the filter rail, which counts every shop: keyed on those
//           counts as well as on its own rows
//   page    the page shows rows and the values those rows carry: keyed on its own rows
//
// A kind that is not in this table is rendered every build, never copied.
export const PAGE_KINDS = {
  home: { scope: 'whole', why: 'the front page lists the catalogue and counts every shop' },
  stores: { scope: 'whole', why: 'the index of every shop and its count' },
  aktuel: { scope: 'whole', why: 'this week\'s catalogues, from the whole snapshot' },
  cheapest: { scope: 'whole', why: 'cheapest shop per aisle, computed over the catalogue' },
  fiyat: { scope: 'page', why: 'one product\'s group: the page shows those rows and their prices' },
  calendar: { scope: 'whole', why: 'every shop\'s publishing days and read date' },
  list: { scope: 'whole', why: 'the saved-list page carries the whole catalogue to compare against' },
  searchIndex: { scope: 'whole', why: 'the search hub lists the terms the catalogue repeats' },
  monthly: { scope: 'whole', why: 'the price index, over the whole catalogue' },
  best: { scope: 'whole', why: 'the week\'s highest discounts, over the whole catalogue' },
  drops: { scope: 'whole', why: 'price drops, computed across every shop' },
  baskets: { scope: 'whole', why: 'basket totals, priced from the whole catalogue' },
  catHub: { scope: 'whole', why: 'the index of every aisle and its count' },
  compareHub: { scope: 'whole', why: 'the index of every cross-shop comparison' },
  compare: { scope: 'page', why: 'one product across the shops that sell it: those rows' },
  search: { scope: 'whole', why: 'the result of a query over the whole catalogue, ranked' },
  brand: { scope: 'page', why: 'one brand\'s rows, and the chips counted from them' },
  deals: { scope: 'whole', why: 'one discount band, counted over the whole catalogue' },
  store: { scope: 'counts', why: 'one shop\'s rows, inside a rail that counts every shop' },
  catalog: { scope: 'page', why: 'one shop\'s week archive: rows that do not change after the week closes' },
};

export const pageKindScope = (kind) => (PAGE_KINDS[kind] ? PAGE_KINDS[kind].scope : 'whole');

const TOKEN_KEYS = ['pageVersion', 'buildStamp', 'updatedLabel'];

export class PageCache {
  constructor({ dir = '.cache/pages', code, config, enabled = true, log = console.log } = {}) {
    this.dir = dir;
    this.code = code || '';
    this.config = config || '';
    this.enabled = enabled;
    this.log = log;
    this.entries = new Map();
    this.state = 'cold';
    this.hits = 0;
    this.misses = 0;
    this.rejected = 0;
    this.genDir = dir + '/' + this.code;
    this.manifestPath = this.genDir + '/manifest.json';
  }

  // A cold cache, a cache from another code version, or a manifest that does not parse
  // is not a cache: the build renders everything and writes a new generation. It never
  // half-trusts one.
  open() {
    if (!this.enabled) { this.state = 'off'; return this; }
    if (!existsSync(this.manifestPath)) { this.state = 'cold'; mkdirSync(this.genDir, { recursive: true }); return this; }
    let m = null;
    try { m = JSON.parse(readFileSync(this.manifestPath, 'utf8')); } catch (e) { m = null; }
    if (!m || m.v !== 1 || m.code !== this.code || m.config !== this.config || !m.entries) {
      // Another code version's pages are not this build's pages, and a config change
      // can move any page. Drop the generation rather than guess which entries survive.
      this.log('page cache: discarded (' + (m ? (m.code !== this.code ? 'code changed' : 'config changed') : 'manifest unreadable') + ') - every page is rendered');
      try { rmSync(this.genDir, { recursive: true, force: true }); } catch { /* a read-only box renders */ }
      mkdirSync(this.genDir, { recursive: true });
      this.state = 'cold';
      return this;
    }
    this.entries = new Map(Object.entries(m.entries));
    this.state = 'warm';
    this.log('page cache: ' + this.entries.size + ' page(s) remembered for this code and config');
    return this;
  }

  // The page's identity, and everything about it that is not a token.
  key({ lang, routeId, rows, extra }) {
    return sha1([this.code, this.config, lang, routeId, rows, extra].join('|')).slice(0, 24);
  }

  // The page as it was rendered, with the values that move on every build substituted
  // for the ones this build prints. A substitution that cannot find its old value means
  // the stored copy is not what this build would render: the page is rendered again.
  take(key, tokens) {
    if (!this.enabled || !this.entries.has(key)) { this.misses++; return null; }
    const e = this.entries.get(key);
    const file = this.genDir + '/' + e.file;
    let html;
    try {
      if (statSync(file).size !== e.gz) { this.misses++; this.rejected++; return null; }
      html = gunzipSync(readFileSync(file)).toString('utf8');
    } catch { this.misses++; this.rejected++; return null; }
    for (const k of TOKEN_KEYS) {
      const before = (e.tokens || {})[k];
      const now = tokens[k];
      if (before === undefined || now === undefined || before === now) continue;
      if (!before || !html.includes(before)) { this.misses++; this.rejected++; return null; }
      html = html.split(before).join(now);
    }
    this.hits++;
    return html;
  }

  put(key, html, tokens) {
    if (!this.enabled) return;
    const body = Buffer.from(html, 'utf8');
    const gz = gzipSync(body, { level: 6 });
    const file = sha1(html).slice(0, 20) + '.html.gz';
    const path = this.genDir + '/' + file;
    try {
      if (!existsSync(path)) writeFileSync(path, gz);
      this.entries.set(key, { file, gz: gz.length, tokens });
    } catch (e) {
      this.log('page cache: could not store a page (' + e.message + ')');
    }
  }

  // Written once, after the last page: a manifest that lands half-written is a cache
  // that claims pages it does not hold.
  save() {
    if (!this.enabled) return;
    try {
      mkdirSync(this.genDir, { recursive: true });
      const tmp = this.manifestPath + '.tmp';
      writeFileSync(tmp, JSON.stringify({ v: 1, code: this.code, config: this.config, entries: Object.fromEntries(this.entries) }));
      writeFileSync(this.manifestPath, readFileSync(tmp));
      unlinkSync(tmp);
    } catch (e) {
      this.log('page cache: manifest not written (' + e.message + ') - the next build renders everything');
    }
  }

  // Files this generation no longer names: a page whose route disappeared, or an older
  // version of one that changed. Left alone they would grow the cache by a page per
  // change, for ever.
  prune() {
    if (!this.enabled) return 0;
    const live = new Set([...this.entries.values()].map((e) => e.file));
    let n = 0;
    try {
      for (const f of readdirSync(this.genDir)) {
        if (f === 'manifest.json' || live.has(f)) continue;
        try { unlinkSync(this.genDir + '/' + f); n++; } catch { /* one file */ }
      }
    } catch { /* no generation */ }
    return n;
  }

  report() {
    return 'page cache: ' + this.state + ', ' + this.hits + ' reused, ' + this.misses + ' rendered'
      + (this.rejected ? ' (' + this.rejected + ' rejected on read)' : '');
  }
}
