// Tarım Kredi Kooperatif marketleri (KOOP MARKET): the chain's own weekly
// campaign pages, server-rendered HTML.
//
// Its address tarimkredimarket.com serves the same site as www.tkkoop.com.tr, and
// only the latter answers a plain server fetch, so that is the host read here.
// robots.txt is `User-agent: * / Disallow:` - nothing forbidden.
//
// What the site publishes: /haftalik-kampanyalar lists the live campaigns, each
// campaign page prints its own date window in the page title ("18 - 31 Aralık
// Yılbaşı Kampanyası") and every product card carries the name, the campaign
// price and the product link. That date window is the offer's validity, so it is
// carried as `valid` and the site shows the end date instead of inventing one.
//
// The price in a card is split across a span ("<div>39,<span>90</span>"), which
// is why it is read as two halves and joined before it is parsed: reading the
// first half alone turned 149,50 into 149.
import { readFileSync } from 'node:fs';
import { classifyBim } from '../../../pipeline/taxonomy.mjs';
import { decode, trPrice } from '../../../pipeline/parse.mjs';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: ahmedinistanbul@gmail.com)';
const BASE = 'https://www.tkkoop.com.tr';
const INDEX = BASE + '/haftalik-kampanyalar';
const MAX_CAMPAIGNS = Number(process.env.TARIMKREDI_MAX_CAMPAIGNS || 12);

const MONTHS = {
  ocak: 1, şubat: 2, subat: 2, mart: 3, nisan: 4, mayıs: 5, mayis: 5, haziran: 6,
  temmuz: 7, ağustos: 8, agustos: 8, eylül: 9, eylul: 9, ekim: 10, kasım: 11, kasim: 11, aralık: 12, aralik: 12,
};

const get = async (url) => {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'tr', Accept: 'text/html,application/xhtml+xml' },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
  return res.text();
};

// "18 - 31 Aralık Yılbaşı Kampanyası" -> { start: '2026-12-18', end: '2026-12-31' }
// The year is not printed. A window that would sit more than half a year in the
// past is read as next year's: in December a "1 - 7 Ocak" campaign is January.
function windowOf(title, now = new Date()) {
  const m = String(title).match(/(\d{1,2})\s*[-–]\s*(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]+)/);
  if (!m) return null;
  const month = MONTHS[m[3].toLocaleLowerCase('tr')];
  if (!month) return null;
  const y = now.getUTCFullYear();
  const iso = (yy, mm, dd) => `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  let startYear = y;
  let endYear = y;
  // A December campaign that runs into January is written "28 Aralık - 5 Ocak"
  // only when the month is repeated, so the single-month form is enough here;
  // the only ambiguity is the year, which is settled against today.
  const startDate = new Date(`${iso(startYear, month, Number(m[1]))}T00:00:00Z`);
  if (startDate.getTime() - now.getTime() > 180 * 864e5) { startYear -= 1; endYear -= 1; }
  else if (now.getTime() - startDate.getTime() > 180 * 864e5) { startYear += 1; endYear += 1; }
  return { start: iso(startYear, month, Number(m[1])), end: iso(endYear, month, Number(m[2])) };
}

// The card's price is printed in two halves around a span tag:
//   <div class="ss_urun52"><div>39,<span>90</span><div ...>TL</div></div></div>
function priceOf(block) {
  const m = block.match(/<div>([\d.]+),<span>(\d\d)<\/span>/);
  if (!m) return null;
  return trPrice(`${m[1]},${m[2]}`);
}

// One card -> one offer. Every field comes from inside that card's own block, so
// a field cannot be taken from the neighbouring product.
function cardOffer(block, campaign) {
  const href = (block.match(/<a\s+href="(https:\/\/www\.tkkoop\.com\.tr\/urun\/[^"]+)"/) || [])[1];
  const rawTitle = (block.match(/<a\s+href="[^"]+"\s+title="([^"]*)"/) || [])[1];
  const title = decode(rawTitle || '');
  const image = (block.match(/<img\s+src="([^"]+)"/) || [])[1] || '';
  const price = priceOf(block);
  if (!href || !title || !price) return null;
  const slug = href.split('/urun/')[1].replace(/\/$/, '');
  return {
    id: 'tarimkredi-' + slug,
    store: 'tarimkredi',
    title,
    brand: '',
    unit: '',
    price,
    // The campaign pages print one price per card and no struck-through old
    // price, so no discount is claimed. A badge invented from an unknown old
    // price would be a claim the chain never made.
    old_price: null,
    discount_pct: null,
    image,
    url: href,
    source_url: campaign.url,
    category: classifyBim(title, ''),
    valid: campaign.valid,
    catalog: campaign.label,
  };
}

// The cadence lives in data/chains.json and nowhere else: when a module also carried
// its own days the two disagreed (migros was Wednesday here and Mon+Thu there), and the
// due check read one while the freshness report read the other.
const DAYS = JSON.parse(readFileSync(new URL('../../../data/chains.json', import.meta.url), 'utf8')).tarimkredi.days;

export default {
  id: 'tarimkredi',
  name: 'Tarım Kredi',
  source: INDEX,
  days: DAYS, // from data/chains.json, the only source of cadence
  async fetchCatalogue() {
    const index = await get(INDEX);
    const urls = [];
    for (const m of index.matchAll(/href="(https:\/\/www\.tkkoop\.com\.tr\/haftalik-kampanyalar\/[^"]+)"/g)) {
      if (!urls.includes(m[1])) urls.push(m[1]);
    }
    if (!urls.length) throw new Error('no campaign links on ' + INDEX);

    const campaigns = [];
    const offers = [];
    const seen = new Set();
    let cards = 0;
    for (const url of urls.slice(0, MAX_CAMPAIGNS)) {
      const html = await get(url);
      const pageTitle = decode((html.match(/<title>([^<]*)<\/title>/) || [])[1] || '');
      const label = pageTitle.replace(/\s*-\s*KOOP MARKET\s*$/i, '').trim();
      const valid = windowOf(label);
      const campaign = { url, label: label || 'Haftalık Kampanya', valid };
      const blocks = html.split('class="product-card').slice(1);
      cards += blocks.length;
      campaigns.push({ url, label: campaign.label, valid, cards: blocks.length });
      for (const b of blocks) {
        const o = cardOffer(b, campaign);
        if (!o) continue;
        // The same product can sit in two campaigns in the same week (a fixed
        // price day and the week's campaign); it is one product on the site, so
        // the first campaign that lists it keeps it and the repeat is counted.
        if (seen.has(o.id)) continue;
        seen.add(o.id);
        offers.push(o);
      }
    }
    if (!offers.length) throw new Error('no product cards matched on ' + INDEX);
    return {
      catalogueId: 'tarimkredi-haftalik-kampanyalar',
      offers,
      // The completeness gate compares the parsed count against the cards the
      // chain rendered: a card that was rendered and not parsed is a parser drop.
      cards,
      duplicates: Math.max(0, cards - offers.length),
      campaigns,
    };
  },
};
