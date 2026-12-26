// Two strings reached a phone on 26 Dec and neither was caught by anything: a commit
// message rendered as copy under the search box, and "آخر قراءة للسعر في NaN undefined" on
// every card. This proves the gate catches both, that it does not fire on the site's real
// copy, and that its failure names the page and the string.
// Run: node scripts/tests/rendergate.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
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
check('Infinity in running text is caught', rules('<html lang="tr"><p>Toplam tutar Infinity TL oldu</p></html>').includes('token'), true);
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


// ---- two false positives the first real build found, now pinned -------------------
// A product is called "Golden Rose Infinity Lash Volume&Length Mascara". The word is in a
// title, beside other capitalised words, and is not a value nobody formatted.
check('a product called Infinity is not a broken value',
  scanPage('<html lang="ar"><p>Golden Rose Infinity Lash Volume&Length Mascara Black</p></html>', { path: 'b.html' }).map((f) => f.rule), []);
check('but Infinity in running text is', scanPage('<html lang="tr"><p>Toplam tutar Infinity TL oldu</p></html>').map((f) => f.rule).includes('token'), true);
// A Spanish listing page has no punctuation between its blocks, so the first version of
// this gate read the whole page as one sentence and called Spanish copy English on 1,142
// pages. The window is what makes it local.
check('Spanish UI copy on a Spanish page is not English',
  scanPage('<html lang="es"><p>Pregunta a Rubi Todas las ofertas 808 Filtrar Mejor coincidencia Mayor descuento Precio de menor a mayor Ömür Tam Yağlı Ayran 170 ml</p></html>').map((f) => f.rule), []);
check('an English sentence on a Spanish page still is',
  scanPage('<html lang="es"><p>We have no recorded date for this price, so check it in the store</p></html>').map((f) => f.rule).includes('language'), true);

// The second real build found 198 more, and every one was a brand name on an Arabic
// page: "Palmolive Aroma Sensations Feel the Energy", "Beauty Of Joseon", "King Of The
// Icon", "FAR AWAY BEYOND THE MOON". Counting English function words was enough to
// condemn them; what they do not have is lowercase prose.
const brandLines = [
  ['ar', '33 Palmolive Aroma Sensations Feel the Energy Banyo'],
  ['ar', '+ Watsons Antonio Banderas King Of The Icon'],
  ['ar', 'FAR AWAY BEYOND THE MOON Far Away Beyond The'],
  ['ar', '+ Macrocenter Beauty Of Joseon Beauty Of Joseon'],
  ['ar', '+ Gratis Beaulis Beaulis Must Have It Mini'],
  ['es', '+ Watsons Antonio Banderas King Of The Icon The Golden'],
];
for (const [lang, line] of brandLines) {
  check(`a brand strip is not English (${lang}): ${line.slice(0, 28)}`,
    scanPage(`<html lang="${lang}"><p>${line}</p></html>`, { path: 'b.html' }).map((f) => f.rule), []);
}
check('but lowercase English prose on an Arabic page is',
  scanPage('<html lang="ar"><p>the price was read on and the store has it cheaper</p></html>').map((f) => f.rule).includes('language'), true);

// ---- and the bug that finding led to --------------------------------------------
// The two stale-price notes existed in three languages and fell back to English, so the
// sentence above was on 1,142 Spanish, German, French, Persian, Urdu and Russian pages.
const build = readFileSync('build.mjs', 'utf8');
for (const lang of ['ru', 'de', 'fr', 'es', 'fa', 'ur']) {
  const at = build.indexOf('Object.assign(STALE_ROW_T');
  check(`${lang} now has its own stale-price note`, at > 0 && build.slice(at, at + 900).includes(`${lang}:`), true);
}
check('and its own no-date note', build.slice(build.indexOf('Object.assign(STALE_ROW_NODATE_T'), build.indexOf('Object.assign(STALE_ROW_NODATE_T') + 900).includes('es:'), true);

console.log(`render gate: ${pass} checks passed`);
