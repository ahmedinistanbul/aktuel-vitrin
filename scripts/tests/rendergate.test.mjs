// Two strings reached a phone on 26 Dec and neither was caught by anything: a commit
// message rendered as copy under the search box, and "آخر قراءة للسعر في NaN undefined" on
// every card. This proves the gate catches both, that it does not fire on the site's real
// copy, and that its failure names the page and the string.
// Run: node scripts/tests/rendergate.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanPage, scanDist, visibleText, pageLang } from '../render-gate.mjs';

let pass = 0;
const check = (name, got, want) => { assert.deepEqual(got, want, name); pass++; };
const rules = (html, lang) => scanPage(html, { path: 'p.html', lang }).map((f) => f.rule);

// ---- the two that shipped -------------------------------------------------------
const leakedComment = `<html lang="ar"><body><main>
  <p>A deal band is a deep page: fa, de, fr, es and ur do not build it, so linking it in
  those five languages was 35 dead links (measured 26 Dec on the live site: /de/{10..70}
  /deals/ all 404). The chips are drawn only where the page behind them exists.</p>
</main></body></html>`;
check('the leaked commit paragraph is caught', rules(leakedComment).includes('commit'), true);
check('and on an English page too', rules(leakedComment, 'en').includes('commit'), true);

const nanCard = `<html lang="ar"><body><article class="card">
  <div class="card__stale" role="note">آخر قراءة للسعر في NaN undefined، وليس سعر اليوم</div>
</article></body></html>`;
check('the NaN price note is caught', rules(nanCard).includes('token'), true);
check('and the finding names the string', scanPage(nanCard, { path: 'x.html' })[0].text.includes('NaN'), true);

// ---- the other shapes -----------------------------------------------------------
check('a bare null in visible text is caught', rules('<html lang="ar"><p>السعر null</p></html>').includes('token'), true);
check('Infinity is caught', rules('<html lang="tr"><p>Toplam Infinity TL</p></html>').includes('token'), true);
check('an English paragraph on an Arabic page is caught',
  rules('<html lang="ar"><p>This paragraph was written in English and never translated for the reader at all.</p></html>').includes('language'), true);
check('an English paragraph on a Turkish page is caught',
  rules('<html lang="tr"><p>This paragraph was written in English and never translated for the reader at all.</p></html>').includes('language'), true);
check('a raw ISO timestamp is caught', rules('<html lang="en"><p>Last read 2026-12-26T07:35:56Z by the reader</p></html>').includes('data'), true);
check('a JS object literal in text is caught', rules('<html lang="en"><p>{"offers": 20221, "stores": 29}</p></html>').includes('data'), true);
check('a second past-tense verb pair is caught',
  rules('<html lang="en"><p>We added the chips and removed the old row from every page here.</p></html>').includes('commit'), true);

// ---- the site's own copy must pass ----------------------------------------------
const realArabic = `<html lang="ar"><body>
  <h1>عروض السوبرماركت هذا الأسبوع في تركيا</h1>
  <p>20.221 عرض في 29 متجراً، آخر قراءة للسعر في 26 ديسمبر، وليس سعر اليوم.</p>
  <div class="card"><b>CAFE CROWN LATTE</b><span>Tarım Kredi</span><span>12,00 ₺</span></div>
  <a href="/ar/offer/x/">اذهب للعرض</a>
</body></html>`;
check('a real Arabic page passes', scanPage(realArabic, { path: 'index.html' }).map((f) => f.rule), []);
check('brand and shop names in Latin script are not "English prose"',
  scanPage('<html lang="ar"><p>Nivea Soft Krem 200 ml</p></html>').map((f) => f.rule), []);
check('a real Turkish page passes',
  scanPage('<html lang="tr"><p>Bu haftanın market fırsatları: 20.221 ürün, 29 market. Fiyat 26 Aralık tarihinde okundu.</p></html>').map((f) => f.rule), []);

// ---- the page helpers -----------------------------------------------------------
check('visible text drops scripts and tags',
  visibleText('<div>a<script>var x = "NaN"</script><b>b</b></div>'), 'a b');
check('a JSON payload in a script does not trip the gate',
  scanPage('<html lang="ar"><script type="application/ld+json">{"@type":"ItemList","name":"NaN"}</script><p>عروض</p></html>').map((f) => f.rule), []);
check('the language comes from the html tag', pageLang('<html lang="de-DE">'), 'de');
check('and defaults to Arabic', pageLang('<html>'), 'ar');

// ---- the whole dist, end to end -------------------------------------------------
const dir = mkdtempSync(join(tmpdir(), 'render-gate-'));
mkdirSync(join(dir, 'ar'), { recursive: true });
writeFileSync(join(dir, 'index.html'), realArabic);
writeFileSync(join(dir, 'ar', 'bad.html'), nanCard);
const res = scanDist(dir);
check('the dist scan reads every page', res.files, 2);
check('and fails on the one that is broken', res.findings.length > 0, true);
check('naming the file that carries it', res.findings[0].path, 'ar/bad.html');

console.log(`render gate: ${pass} checks passed`);
