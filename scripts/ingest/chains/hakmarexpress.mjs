// Hakmar Express: the group's online store (hakmarexpress.com.tr), a different
// business from the Hakmar discount markets whose weekly bulletin is page images.
//
// Its prices are its own online prices. They are not Hakmar shelf prices, and this
// module never presents them as such: the store is named Hakmar Express everywhere
// it appears.
//
// robots.txt allows the catalogue and forbids /api/, /arama, /sepetim and the account
// pages. The store paginates its listings inside the browser, so the only product
// lists reachable by URL are each department's first page (25 cards, alphabetical)
// plus the featured set the page carries. Those are what this reads; it claims no
// total it cannot count.
import { classifyBim } from '../../../pipeline/taxonomy.mjs';
import { decode, trPrice } from '../../../pipeline/parse.mjs';

const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: contact@aktuel-vitrin.pages.dev)';
const SITE = 'https://www.hakmarexpress.com.tr';
const HOME = SITE + '/';

// The departments the store itself lists at the top of its catalogue.
const DEPARTMENTS = [
  ['kuru-gida-icecek-c', 'pantry'],
  ['temel-gida-c', 'pantry'],
  ['atistirmalik-c', 'snacks'],
  ['icecek-c', 'drinks'],
  ['temizlik-c', 'cleaning'],
  ['kisisel-bakim-kozmetik-c', 'personal-care'],
  ['anne-bebek-c', 'baby-kids'],
  ['bebek-bezi-c', 'baby-kids'],
  ['bebek-mamasi-c', 'baby-kids'],
  ['ev-yasam-c', 'home-living'],
  ['mutfak-esyalari-c', 'home-living'],
  ['pet-shop-c', 'pets'],
  ['giyim-aksesuar-c', 'clothing'],
  ['oyuncak-kirtasiya-c', 'home-living'],
  ['elektronik-teknoloji-c', 'other'],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getText(url) {
  let lastErr = null;
  for (let i = 0; i < 2; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, 'Accept-Language': 'tr,en;q=0.8', Accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.text();
    } catch (e) {
      lastErr = e;
      await sleep(1000);
    }
  }
  throw lastErr;
}

// Every JSON array that follows `"productCards":[` in the page's own data payload.
function cardArrays(html) {
  const out = [];
  let from = 0;
  for (;;) {
    const at = html.indexOf('"productCards":[', from);
    if (at < 0) break;
    const start = html.indexOf('[', at);
    let depth = 0;
    let inStr = false;
    let esc = false;
    let end = -1;
    for (let i = start; i < html.length; i++) {
      const c = html[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === '[') depth++;
      else if (c === ']') {
        depth--;
        if (depth === 0) { end = i; break; }
      }
    }
    if (end < 0) break;
    try {
      out.push(JSON.parse(html.slice(start, end + 1)));
    } catch {
      /* a malformed block is skipped, not guessed at */
    }
    from = end;
  }
  return out;
}

const strip = (s) => decode(String(s || '').replace(/<[^>]*>/g, ' '));

// The cards the page renders in HTML: id, link, name, image and the three price slots.
function htmlCards(html) {
  const cards = [];
  for (const chunk of html.split('data-listing-product="').slice(1)) {
    const id = (chunk.match(/^(\d+)/) || [])[1];
    const href = (chunk.match(/class="product-card-link-overlay"[^>]*href="([^"]+)"/) || [])[1]
      || (chunk.match(/href="(\/[^"]+-p)"/) || [])[1] || '';
    const name = (chunk.match(/class="product-card-link-overlay"[^>]*aria-label="([^"]*)"/) || [])[1]
      || (chunk.match(/class="product-vertical-title">([^<]+)</) || [])[1] || '';
    const img = (chunk.match(/<img[^>]*src="([^"]+)"/) || [])[1] || '';
    const price = (chunk.match(/class="product-vertical-price">([^<]+)</) || [])[1] || '';
    const old = (chunk.match(/class="old-price">([^<]+)</) || [])[1] || '';
    const disc = (chunk.match(/class="discount-price">([^<]+)</) || [])[1] || '';
    if (!id || !href) continue;
    cards.push({
      key: href.replace(/^\//, ''),
      id,
      name: strip(name),
      slug: href.replace(/^\//, ''),
      image: img,
      price: trPrice(price),
      oldPrice: trPrice(old),
      discountPrice: trPrice(disc),
    });
  }
  return cards;
}

function jsonCards(html) {
  const out = [];
  for (const arr of cardArrays(html)) {
    for (const c of arr) {
      const p = c && c.product;
      if (!p || !p.slug) continue;
      out.push({
        key: p.slug,
        id: String(p.id || ''),
        name: strip(p.name),
        slug: p.slug,
        image: p.imageUrl || '',
        price: Number(p.price) || null,
        oldPrice: Number(p.oldPrice) || null,
        discountPrice: Number(p.discountPrice) || null,
      });
    }
  }
  return out;
}

const sizeOf = (title) => (String(title).match(/(\d+\s*[xX×]\s*\d+\s*(?:gr|g|ml|lt|l)\b.*|\d+\s*\d*\s*(?:kg|gr|g|l|lt|ml|cl|adet|li|lu)\b.*)$/i) || [])[1] || '';

export default {
  id: 'hakmarexpress',
  name: 'Hakmar Express',
  source: HOME,
  days: [3], // Wednesday, with the group's other bulletin day
  async fetchCatalogue() {
    const pages = [HOME, ...DEPARTMENTS.map(([slug]) => `${SITE}/${slug}`)];
    const seen = new Map();
    let read = 0;
    for (const url of pages) {
      const html = await getText(url);
      read++;
      const cards = [...jsonCards(html), ...htmlCards(html)];
      const dept = DEPARTMENTS.find(([slug]) => url.endsWith('/' + slug));
      for (const c of cards) {
        if (!c.key || seen.has(c.key)) continue;
        seen.set(c.key, { ...c, page: url, dept: dept ? dept[1] : null, deptName: dept ? dept[0] : '' });
      }
      await sleep(300);
    }

    const offers = [];
    for (const c of seen.values()) {
      const price = c.discountPrice && c.price && c.discountPrice < c.price ? c.discountPrice : c.price;
      if (!price || !(price > 0)) continue;
      const old = c.oldPrice && c.oldPrice > price ? c.oldPrice : null;
      const title = c.name;
      if (!title || title.length < 3) continue;
      const offer = {
        id: 'hakmarexpress-' + (c.id || c.slug),
        store: 'hakmarexpress',
        title,
        brand: '',
        unit: sizeOf(title),
        price,
        old_price: old,
        discount_pct: old ? Math.round((1 - price / old) * 100) : null,
        image: c.image,
        url: SITE + '/' + c.slug,
        source_url: c.page,
        category: c.dept || classifyBim(title, c.deptName),
        valid: null,
        catalog: 'Hakmar Express online',
      };
      offers.push(offer);
    }
    if (!offers.length) throw new Error('no products parsed from ' + HOME);
    return {
      catalogueId: `hakmarexpress-${read}p`,
      // The store paginates inside the browser and publishes no server-side page
      // count we can walk, so no total is claimed here.
      advertised: null,
      totalPages: read,
      duplicates: 0,
      catalogueDate: null,
      offers,
      note: `${offers.length} products from ${read} department pages; online prices, not Hakmar shelf prices`,
    };
  },
};

