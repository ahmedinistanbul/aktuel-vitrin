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
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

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
  for (const m of text.matchAll(/\b(NaN|undefined|Infinity|null)\b/g)) {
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
  if (L !== 'en') {
    const runs = text.split(/(?<=[.!?؟])\s+/);
    for (const run of runs) {
      const w = words(run);
      if (w.length < 8) continue;
      const stop = (run.match(EN_STOP) || []).length;
      const only = (run.match(EN_ONLY) || []).length;
      const latinShare = w.join('').length / Math.max(run.length, 1);
      const looksEnglish = NON_LATIN.has(L) ? latinShare > 0.6 && stop >= 2 : only >= 3 && stop >= 3;
      if (looksEnglish) add('language', run);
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
  const byRule = res.findings.reduce((m, f) => ({ ...m, [f.rule]: (m[f.rule] || 0) + 1 }), {});
  for (const f of res.findings.slice(0, 40)) {
    console.log(`::error title=render gate ${f.rule}::${f.path} [${f.lang}] ${f.text}`);
  }
  if (res.findings.length > 40) console.log(`... and ${res.findings.length - 40} more`);
  console.log(`render gate: ${res.files} pages, ${res.findings.length} finding(s)${res.findings.length ? ' ' + JSON.stringify(byRule) : ''}`);
  process.exit(res.findings.length ? 1 : 0);
}
