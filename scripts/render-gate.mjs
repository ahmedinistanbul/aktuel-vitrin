// The render gate: nothing reaches a visitor with a broken string in it.
//
// Two of these shipped on 26 Dec and a reader on a phone found both before we did: a
// commit-message paragraph that had been written inside the page template and rendered as
// copy under the search box, and "آخر قراءة للسعر في NaN undefined" on every card. Neither
// was caught by a test, a build, a gate or a person looking at the site.
//
// So this reads the built HTML - all of it, every language, every page - and fails on the
// shapes those two belong to:
//   tokens     NaN, undefined, Infinity, or a bare "null" in visible text
//   language   a run of English prose on a page that is not English
//   commit     a sentence shaped like engineering narration: file paths, globs, "measured
//              on", "dead links", two past-tense verbs about the code
//   data       a raw ISO timestamp or a JS object literal printed as text
//
// It names the page and the offending string, because "the gate failed" without the
// sentence is a puzzle, not a fix. It runs on the whole dist, so a page nobody touched is
// checked as well.
//
// Run: node scripts/render-gate.mjs [dist]
import { readOffersIn } from './offerfile.mjs';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { storeBar } from './storebar.mjs';
import { unitParts, statesSize } from '../functions/_shared/sizeecho.mjs';
import { freshnessFromDisk } from './ingest/freshness.mjs';

// ---- visible text ----------------------------------------------------------------
// What a reader sees: scripts, styles and comments removed, tags stripped, entities
// decoded, whitespace collapsed. Everything below is judged on this and only this, so a
// string in a JSON payload or an attribute never trips the gate.
export function visibleText(html) {
  return String(html || '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

// The language of a page, from its own html tag. A page that does not say is judged as
// Arabic, which is the default the site serves.
export function pageLang(html) {
  const m = String(html || '').match(/<html[^>]*\blang="([a-z-]{2,5})"/i);
  return m ? m[1].slice(0, 2).toLowerCase() : 'ar';
}

const NON_LATIN = new Set(['ar', 'fa', 'ur']);
const EN_STOP = /\b(the|and|is|was|are|were|that|with|from|this|those|these|only|which|where|when|has|have|had|not|but|its|their|there|would|could|should)\b/gi;
const EN_ONLY = /\b(the|and|is|was|are|were|with|which|where|only|that|this|those|these)\b/gi;
const CODE_VERBS = /\b(added|removed|fixed|measured|built|renamed|moved|wired|shipped|reverted|dropped|updated|deleted|merged|refactored|extracted|introduced)\b/gi;
const PATHISH = /(\b[\w.-]+\.(?:mjs|js|json|yml|yaml|md|css|html)\b)|(\b(?:scripts|data|functions|worker|site|dist|assets)\/)|(\{[0-9]+\.\.[0-9]+\})|(\/deals\/|\/offer\/|\/store\/)/i;
const COMMIT_PHRASE = /\b(measured on|dead links|commit message|all 404|on the live site|the gate failed|the build made)\b/i;
const ISO_TS = /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;
const OBJECT_LITERAL = /(\{\s*"[a-zA-Z_]+"\s*:)|(\[\s*\{\s*")/;

const words = (s) => (s.match(/[A-Za-z']+/g) || []);

// One page in, findings out. Pure, so the test can hand it the two strings that shipped.
export function scanPage(html, { path = 'page.html', lang = null } = {}) {
  const text = visibleText(html);
  const L = lang || pageLang(html);
  const out = [];
  const seen = new Set();
  // One row per distinct problem on a page, not one per card: the NaN badge sat on every
  // card of the grid and 920 identical findings is a wall, not a report.
  const add = (rule, snippet, identity) => {
    const text = String(snippet).replace(/\s+/g, ' ').trim().slice(0, 160);
    const key = rule + '|' + String(identity == null ? text : identity).replace(/\s+/g, ' ').trim().slice(0, 120);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ path, lang: L, rule, text });
  };

  // 1. A value that was never formatted. A bare "null" is included on purpose: it is never
  //    copy in any of the nine languages this site is written in. The unit is the sentence,
  //    not the window: the same broken badge on forty cards is one problem to fix.
  // NaN and undefined are never anything but a value nobody formatted. "Infinity" and
  // "null" can be a product name - Golden Rose Infinity Lash Mascara is on the site today -
  // so they count only in running text: a lowercase or numeric word beside them, which a
  // title does not have.
  for (const m of text.matchAll(/\b(NaN|undefined|Infinity|null)\b/g)) {
    if (m[1] === 'Infinity' || m[1] === 'null') {
      // A title is capitalised Latin words on both sides and nothing else. Anything else
      // in the neighbourhood - a lowercase word, a number, a currency, another script - is
      // running text, and there the token is a value nobody formatted.
      const near = [
        ...text.slice(Math.max(0, m.index - 40), m.index).split(/\s+/).filter(Boolean).slice(-3),
        ...text.slice(m.index + m[1].length, m.index + m[1].length + 40).split(/\s+/).filter(Boolean).slice(0, 3),
      ];
      const titleWord = /^[A-ZÇĞİÖŞÜ][\w&'’.,()-]*$/;
      const inTitle = near.length >= 2 && near.every((w) => titleWord.test(w));
      if (inTitle) continue;
    }
    const before = text.slice(Math.max(0, m.index - 60), m.index);
    // The words immediately before the token are what identify the problem: the badge's
    // own phrase is the same on every card, while the price beside it is not, so this is
    // one finding per broken phrase instead of one per card.
    const phrase = (before.match(/[\p{L}\p{M}']+(?:\s+[\p{L}\p{M}']+){0,3}\s*$/u) || [''])[0].trim();
    add('token', before.slice(-50) + m[1] + text.slice(m.index + m[1].length, m.index + m[1].length + 60), phrase + '|' + m[1]);
  }

  // 2. English prose where the page is not English. A non-Latin page is easy: a run of
  //    eight Latin words is not Arabic. A Latin page needs the words themselves, so three
  //    English function words in one run, and never a run that is a shop name or a title.
  // Judged on a sliding window, not on a sentence: a listing page has no punctuation
  // between its blocks, so one "run" is the whole page and any page accumulates enough
  // English words in product names to look like prose.
  //
  // The word that separates a leaked sentence from a shop's stock is lowercase. Brand
  // names are capitalised nouns ("Beauty Of Joseon", "FAR AWAY BEYOND THE MOON", "King Of
  // The Icon"), and they carry English function words too, so counting function words
  // alone flagged 198 pages of mascara. Prose runs in lowercase. So a window only counts
  // as foreign prose when at least four of its words are lowercase Latin words, and, on a
  // page that is itself Latin script, when those words include three English-only ones.
  if (L !== 'en') {
    const toks = text.split(/\s+/).filter(Boolean);
    const isLatin = (w) => /^[A-Za-z][A-Za-z'’.,:;!?()-]*$/.test(w);
    const isLower = (w) => /^[a-z][a-z'’-]*$/.test(w);
    const EN_ONLY_WORDS = new Set(['the', 'this', 'that', 'these', 'those', 'with', 'which', 'where', 'when',
      'from', 'have', 'has', 'had', 'was', 'were', 'is', 'are', 'and', 'not', 'but', 'only', 'there', 'their',
      'would', 'could', 'should', 'of', 'they', 'them', 'your', 'you']);
    const W = NON_LATIN.has(L) ? 10 : 14;
    const need = NON_LATIN.has(L) ? 1 : 3;
    for (let i = 0; i + W <= toks.length; i++) {
      const win = toks.slice(i, i + W);
      if (win.filter(isLatin).length < W - 2) continue;
      const lower = win.filter(isLower).length;
      if (lower < 4) continue;
      const hits = win.filter((w) => EN_ONLY_WORDS.has(w.toLowerCase().replace(/[^a-z]/g, ''))).length;
      if (hits >= need) { add('language', win.join(' ')); i += W - 1; }
    }
  }

  // 3. Engineering narration. One sentence, in a page, is a leaked comment; the same words
  //    in a spec sheet are not. A path or a glob plus a past-tense verb, or two of either,
  //    or one of the phrases that only ever appear in a commit message.
  for (const run of text.split(/(?<=[.!?؟])\s+/)) {
    const w = words(run);
    if (w.length < 8) continue;
    const verbs = (run.match(CODE_VERBS) || []).length;
    const pathish = PATHISH.test(run);
    if (COMMIT_PHRASE.test(run) || (pathish && verbs >= 1) || verbs >= 2) add('commit', run);
  }

  // 4. A raw timestamp or a JS object literal printed as text.
  for (const run of text.split(/(?<=[.!?؟])\s+/)) {
    if (ISO_TS.test(run) || OBJECT_LITERAL.test(run)) add('data', run);
  }

  return out;
}

// ---- the whole dist -----------------------------------------------------------------
export function htmlFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (/\.html?$/i.test(name)) out.push(p);
    }
  };
  walk(dir);
  return out;
}

// ---- the bar a store page owes its visitor -------------------------------------------
// The rule (scripts/storebar.mjs) and the call site (build.mjs) can both be right and the
// page can still ship without the bar: on 29 Dec the live /store/arcelik/ served 1,568
// prices from the 28th with nothing to say so, because the call sat in the layout that no
// store page uses. The unit test was green and the page was wrong.
//
// So the gate asks the question of the built HTML: for each store page, is this chain's
// newest price older than today and was it due today? If yes the page must carry the bar,
// and if no it must not. The date comes from the same data the build read.
// The catalogue the pages were built FROM, not the one on disk before the build dropped
// what it would not publish: dist/data/offers.json is what the build wrote and what the
// offer pages, the API and the counts were all made from. data/offers.json still holds a
// chain whose rows the pipeline refused (tarimkredi, 31 Dec: skipped, and its 331 rows
// dropped past the chain's age limit), so a gate that read it expected a price bar on a page
// the build had correctly turned into the blocked page. Falls back to the pre-build file only
// when there is no built catalogue to read.
export function scanStaleBars(dir, { offersPath = 'dist/data/offers.json', chainsPath = 'data/chains.json' } = {}) {
  const findings = [];
  let data;
  let chains;
  try {
    // The built catalogue, plain or gzipped: over 25 MiB Pages refuses the file, so a build
    // that large writes dist/data/offers.json.gz and every reader goes through offerfile.
    data = offersPath === 'dist/data/offers.json' ? readOffersIn('dist') : JSON.parse(readFileSync(offersPath, 'utf8'));
    if (!data) throw new Error('no built catalogue');
    chains = JSON.parse(readFileSync(chainsPath, 'utf8'));
  } catch (e) {
    try { data = JSON.parse(readFileSync('data/offers.json', 'utf8')); chains = JSON.parse(readFileSync(chainsPath, 'utf8')); }
    catch (e2) { return { checked: 0, findings, skipped: String((e2 && e2.message) || e2) }; }
  }
  // The same drop the build makes before it writes a page. data/offers.json on disk is the
  // catalogue BEFORE the build removes what has ended, so a chain whose rows all ended on
  // the build's own day is still in it - and its store page is then the blocked page, which
  // carries the notice that says we lost the chain. Measured 31 Dec on tarimkredi: 331 rows
  // ended that day, the build published its blocked page, and this gate read the pre-drop
  // file, expected no bar, and failed a page that was right.
  const TODAY_ISO = String(data.generated_at || new Date().toISOString()).slice(0, 10);
  const live = (data.offers || []).filter((o) => !(o.valid && o.valid.end && String(o.valid.end).slice(0, 10) < TODAY_ISO));
  const newest = new Map();
  for (const o of live) {
    if (!o.read_at) continue;
    const t = Date.parse(o.read_at);
    if (Number.isNaN(t)) continue;
    const seen = newest.get(o.store);
    if (!seen || t > seen.t) newest.set(o.store, { t, at: o.read_at });
  }
  // The build decides `never_read` from the same freshness files it reads for the cards,
  // so the check reads them too: a chain the build calls never read carries the "never"
  // bar, and a check that did not know that would fail a page that is right.
  // Every chain's freshness, not only the late ones: a held chain carries a bar on every
  // day, not only on its due day, and a check that knew only the stale ones would fail a
  // page that is right (measured 30 Dec on macrocenter, held since 21 Dec).
  let fresh = new Map();
  try { fresh = new Map(freshnessFromDisk('.').map((f) => [f.chain, f])); } catch { /* no state on disk: judge on the dates alone */ }
  const want = new Map();
  for (const chain of Object.keys(chains)) {
    // A paused chain keeps its page and its prices but is out of the build's catalogue
    // (metro, 29 Dec): the page is not the place to date a read nobody is making, and a
    // check that expected a bar there failed a build that was right.
    if (chains[chain] && (chains[chain].paused === true || chains[chain].enabled === false)) continue;
    // A chain with no prices in the data this scan read is not a stale-bar question: the
    // build decides what an empty store page says, and a gate that guessed at it would
    // fail a page for being right (measured 30 Dec on the paused-chain fixture).
    if (!newest.get(chain)) { want.set(chain, undefined); continue; }
    const f = fresh.get(chain);
    const v = storeBar({
      chainDays: ((chains[chain] || {}).days || []),
      generatedAt: data.generated_at,
      priceReadAt: (newest.get(chain) || {}).at || null,
      neverRead: Boolean(f && f.never_read),
      heldSince: (f && f.held ? f.last_read_at : null) || null,
      lastReadAt: (f && f.last_read_at) || null,
    });
    want.set(chain, v);
  }
  let checked = 0;
  for (const f of htmlFiles(dir)) {
    const rel = relative(dir, f).split('\\').join('/');
    const m = rel.match(/(?:^|\/)(?:([a-z]{2})\/)?store\/([^/]+)\/index\.html$/);
    if (!m) continue;
    const lang = m[1] || 'en';
    const chain = m[2];
    if (!want.has(chain)) continue;
    let html = '';
    try { html = readFileSync(f, 'utf8'); } catch { continue; }
    checked++;
    const has = /class="stalebar"/.test(html);
    const expected = want.get(chain);
    if (expected === undefined) continue;
    if (expected && !has) {
      findings.push({ rule: 'stalebar', path: rel, lang, text: `${chain} prices dated ${expected.day} and no bar on the page` });
    } else if (!expected && has) {
      findings.push({ rule: 'stalebar', path: rel, lang, text: `${chain} prices are today's (or the chain was not due) and the page still warns` });
    }
  }
  return { checked, findings };
}

// ---- a size printed twice ------------------------------------------------------------
// An offer page whose title already states the size printed it again in the meta
// description: "Nivea Men Tıraş Jeli Hassas 200 ml" came with "(200 ml)" in the sentence
// under it. The build drops that parenthetical when the title states the size, and nothing
// checked the built page - the 20-row sample found it by hand on 29 Dec.
//
// The check reads the page: if the title states the size the offer's unit names, then no
// parenthetical in the description may repeat that size. It only judges parentheticals it
// can read as a size (a number and a Latin unit), so a localised label in Arabic or Urdu is
// left to the sample rather than guessed at here.
export function scanUnitDuplicates(dir, { offersPath = 'data/offers.json' } = {}) {
  const findings = [];
  let data;
  try { data = JSON.parse(readFileSync(offersPath, 'utf8')); } catch (e) { return { checked: 0, findings, skipped: String((e && e.message) || e) }; }
  const byId = new Map();
  for (const o of data.offers || []) if (o.unit) byId.set(String(o.id), o);
  let checked = 0;
  for (const f of htmlFiles(dir)) {
    const rel = relative(dir, f).split('\\').join('/');
    const m = rel.match(/(?:^|\/)(?:([a-z]{2})\/)?offer\/([^/]+)\/index\.html$/);
    if (!m) continue;
    const offer = byId.get(m[2]);
    if (!offer) continue;
    // The retailer's own brackets in the name are not the page stating a size: "Naturel
    // (600 Ml)" names the jar that way, so the size is judged on the words around them.
    const plainTitle = String(offer.title || '').replace(/\([^)]*\)?/g, ' ');
    if (!statesSize(offer.unit, plainTitle)) continue;
    let html = '';
    try { html = readFileSync(f, 'utf8'); } catch { continue; }
    const meta = (html.match(/<meta name="description" content="([\s\S]*?)"/) || [, ''])[1];
    checked++;
    for (const paren of meta.match(/\(([^)]{1,24})\)/g) || []) {
      const inner = paren.slice(1, -1);
      if (!unitParts(inner)) continue;
      if (!statesSize(inner, plainTitle)) continue;
      findings.push({ rule: 'size-duplicate', path: rel, lang: m[1] || 'en', text: `${inner} repeats a size the title states` });
      break;
    }
  }
  return { checked, findings };
}

export function scanDist(dir = 'dist') {
  const findings = [];
  const files = htmlFiles(dir);
  for (const f of files) {
    let html = '';
    try { html = readFileSync(f, 'utf8'); } catch { continue; }
    findings.push(...scanPage(html, { path: relative(dir, f) }));
  }
  return { files: files.length, findings };
}

const isMain = process.argv[1] && process.argv[1].endsWith('render-gate.mjs');
if (isMain) {
  const dir = process.argv[2] || 'dist';
  let res;
  try { res = scanDist(dir); } catch (e) {
    console.log(`::error title=render gate::could not read ${dir}: ${String((e && e.message) || e)}`);
    process.exit(1);
  }
  const bars = scanStaleBars(dir);
  if (bars.skipped) console.log(`::warning title=render gate::store bar check skipped: ${bars.skipped}`);
  res.findings.push(...bars.findings);
  const dups = scanUnitDuplicates(dir);
  if (dups.skipped) console.log(`::warning title=render gate::size check skipped: ${dups.skipped}`);
  res.findings.push(...dups.findings);
  const byRule = res.findings.reduce((m, f) => ({ ...m, [f.rule]: (m[f.rule] || 0) + 1 }), {});
  for (const f of res.findings.slice(0, 40)) {
    console.log(`::error title=render gate ${f.rule}::${f.path} [${f.lang}] ${f.text}`);
  }
  if (res.findings.length > 40) console.log(`... and ${res.findings.length - 40} more`);
  console.log(`render gate: ${res.files} pages, ${bars.checked || 0} store page(s) checked for the price bar, ${dups.checked || 0} offer page(s) checked for a repeated size, ${res.findings.length} finding(s)${res.findings.length ? ' ' + JSON.stringify(byRule) : ''}`);
  process.exit(res.findings.length ? 1 : 0);
}
