// Everything the deployment must be before it is allowed to become the live one.
//
// Moved out of pipeline.mjs unchanged so the local pre-flight can run exactly the gate the
// run runs: a gate that only exists inside a 90-minute workflow is a gate you meet once per
// dispatch, and the last four dispatches each met a different one.
import { readFileSync, existsSync } from 'node:fs';
import { readOffersIn } from './offerfile.mjs';

const sitemapLocs = (body) => (body.match(/<loc>/g) || []).length;
const sitemapChildren = (body) => [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());

export function distGate({ dist = 'dist' } = {}) {
  if (!existsSync(dist + '/sitemap.xml')) throw new Error(dist + '/sitemap.xml is missing');
  const body = readFileSync(dist + '/sitemap.xml', 'utf8');
  if (!/^(<\?xml|<urlset|<sitemapindex)/.test(body.trim())) throw new Error(dist + '/sitemap.xml is not XML');
  let urls = 0;
  let children = 0;
  if (/<sitemapindex/.test(body)) {
    const locs = sitemapChildren(body);
    children = locs.length;
    if (!locs.length) throw new Error(dist + '/sitemap.xml is an index with no children');
    for (const loc of locs) {
      const path = dist + '/' + loc.replace(/^https?:\/\/[^/]+\//, '');
      if (!existsSync(path)) throw new Error(`sitemap child ${loc} is named in the index but is not in dist`);
      const childBody = readFileSync(path, 'utf8');
      if (!/<urlset/.test(childBody)) throw new Error(`sitemap child ${loc} is not a <urlset>`);
      const n = sitemapLocs(childBody);
      if (n > 5000) throw new Error(`sitemap child ${loc} holds ${n} URLs, over the 5000 the split promises`);
      urls += n;
    }
  } else {
    urls = sitemapLocs(body);
  }
  if (urls < 100) throw new Error(`dist/sitemap.xml holds ${urls} URLs`);
  if (!existsSync(dist + '/robots.txt')) throw new Error(dist + '/robots.txt is missing');
  const robots = readFileSync(dist + '/robots.txt', 'utf8');
  if (!/^Sitemap:/m.test(robots)) throw new Error(dist + '/robots.txt does not name a sitemap');
  if (!existsSync(dist + '/404.html')) throw new Error(dist + '/404.html is missing');
  const css = existsSync(dist + '/assets/app.css') ? readFileSync(dist + '/assets/app.css', 'utf8') : '';
  if (!css.includes('--brand')) throw new Error(dist + '/assets/app.css is not the real stylesheet');
  // The number a visitor reads on the home page has to be the number of offers the
  // site publishes. It drifted once and nobody noticed: the page said 9,124 because
  // the home shelf dropped the electronics, while /data/offers.json and the filter
  // rail said 9,448. Two numbers on one page, and a phone saw only the smaller one.
  const publishedData = readOffersIn(dist);
  const offerCount = (publishedData.offers || publishedData).length;
  const home = readFileSync(dist + '/index.html', 'utf8');
  // Counts are printed the way prices are printed: 9.466, with the Turkish thousands
  // dot. The gate compares numbers, so the separators come off before the comparison.
  // A count is printed in the page's own language now: 9.419 in Turkish, 9,419 in
  // Arabic and English, 9 419 in Russian. The gate compares numbers, so every separator
  // comes off before the comparison, commas included.
  const numOf = (v) => Number(String(v == null ? '' : v).replace(/[.,\s\u00a0]/g, ''));
  const headerCount = numOf((home.match(/class="meta"><span><b class="num">([\d.,\s]+)<\/b>/) || [])[1]);
  const railCount = numOf((home.match(/data-f-store=""><span class="chk__box"><\/span>[^<]*<span class="chk__n num">([\d.,\s]+)<\/span>/) || [])[1]);
  if (!headerCount) throw new Error('the home page carries no offer count');
  if (headerCount !== offerCount) throw new Error(`the home page says ${headerCount} offers, /data/offers.json holds ${offerCount}`);
  if (railCount && railCount !== offerCount) throw new Error(`the filter rail says ${railCount} offers, /data/offers.json holds ${offerCount}`);
  // A card with no picture reads as broken, and one chain's bulletin is page scans.
  // Those offers keep their pages; the first screen of the site does not show them.
  const homeCards = home.split('<article class="card').slice(1).map((c) => c.split('</article>')[0]);
  // An offer with no picture of its own no longer emits an <img> at all: it draws the
  // tile that names the product instead, so the card is not an empty grey box. A card
  // counts as pictureless only when it has neither.
  const pictureless = homeCards.filter((c) => !/<img/.test(c) && !/thumb-ph/.test(c)).length;
  if (pictureless) throw new Error(`the home grid carries ${pictureless} card(s) with neither a picture nor a named tile`);
  const sectionCount = numOf((home.match(/shead__count num">([\d.\s]+)</) || [])[1]);
  if (sectionCount && sectionCount !== offerCount) throw new Error(`the "all offers" heading says ${sectionCount}, /data/offers.json holds ${offerCount}`);
  return `sitemap ${urls} URLs in ${children ? children + ' child files' : 'one file'}, robots names it, 404.html present, css real, home page counts ${headerCount} = ${offerCount} published`;
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (isMain) {
  const d = process.argv[2] || 'dist';
  try { console.log('ok   dist-gate: ' + distGate({ dist: d })); }
  catch (e) { console.error('FAIL dist-gate: ' + String((e && e.message) || e)); process.exit(1); }
}
