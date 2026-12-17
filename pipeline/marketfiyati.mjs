// Market Fiyatı (marketfiyati.org.tr, the Trade Ministry price-transparency site)
// publishes chain-level shelf prices and has the JSON API its own site calls.
// We read it politely: one request per keyword, a pause between them, no depot
// lookups, and we keep the timestamp the source itself reports for each price.
// Run: node pipeline/marketfiyati.mjs --stores a101 [--size 50]

import { writeFileSync, readFileSync, existsSync } from 'node:fs';

const API = 'https://api.marketfiyati.org.tr/api/v2/search';
const H = {
  'content-type': 'application/json',
  'user-agent': 'AktuelVitrinBot/1.0 (+price reader; contact: ahmedinistanbul@gmail.com)',
  origin: 'https://marketfiyati.org.tr',
  referer: 'https://marketfiyati.org.tr/',
};

const args = process.argv.slice(2);
const argOf = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const wantStores = (argOf('stores', 'a101')).split(',').map((s) => s.trim()).filter(Boolean);
const size = parseInt(argOf('size', '50'), 10);
const maxPages = parseInt(argOf('pages', '3'), 10);

// Source slug -> our store id and display name.
export const MARKET_MAP = {
  a101: { id: 'a101', name: 'A101' },
  migros: { id: 'migros', name: 'Migros' },
  carrefour: { id: 'carrefoursa', name: 'CarrefourSA' },
  tarim_kredi: { id: 'tarimkredi', name: 'Tarım Kredi' },
  hakmar: { id: 'hakmar', name: 'Hakmar' },
  sok: { id: 'sok', name: 'Şok' },
  bim: { id: 'bim', name: 'BİM' },
};

// Product words that cover the grocery, drugstore and household range the chains sell.
const KEYWORDS = [
  'süt', 'yoğurt', 'peynir', 'yumurta', 'tereyağı', 'kaymak', 'labne', 'kefir', 'ayran',
  'ekmek', 'lavaş', 'simit', 'kek', 'bisküvi', 'gofret', 'çikolata', 'kraker', 'cips', 'kuruyemiş',
  'makarna', 'pirinç', 'bulgur', 'un', 'şeker', 'tuz', 'mercimek', 'nohut', 'fasulye', 'konserve',
  'zeytin', 'salça', 'ketçap', 'mayonez', 'sirke', 'yağ', 'zeytinyağı', 'bal', 'reçel', 'pekmez',
  'çay', 'kahve', 'nescafe', 'meyve suyu', 'kola', 'soda', 'su', 'enerji içeceği', 'maden suyu',
  'tavuk', 'kıyma', 'sucuk', 'salam', 'sosis', 'pastırma', 'ton balığı', 'dondurma', 'pizza', 'patates',
  'sebze', 'meyve', 'domates', 'salatalık', 'biber', 'soğan', 'limon', 'elma', 'muz', 'portakal',
  'deterjan', 'yumuşatıcı', 'bulaşık', 'çamaşır suyu', 'temizleyici', 'cam temizleyici', 'çöp poşeti',
  'şampuan', 'saç kremi', 'duş jeli', 'sabun', 'deodorant', 'diş macunu', 'diş fırçası', 'tıraş',
  'krem', 'güneş kremi', 'parfüm', 'makyaj', 'ruj', 'maskara',
  'tuvalet kağıdı', 'peçete', 'havlu', 'ıslak mendil', 'bebek bezi', 'mama', 'bebek şampuanı',
  'kedi maması', 'köpek maması', 'mama kabı', 'pil', 'ampul', 'çöp', 'streç film', 'buzdolabı poşeti',
  'çay bardağı', 'tabak', 'tencere', 'tava', 'saklama kabı', 'süpürge', 'ütü', 'blender',
  'vitamin', 'probiyotik', 'takviye', 'krem peynir', 'dondurulmuş', 'hazır çorba', 'çorba',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function search(keywords, page) {
  const body = { keywords, pages: page, size };
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(API, { method: 'POST', headers: H, body: JSON.stringify(body) });
    if (res.status === 200) return res.json();
    if (res.status === 418 || res.status === 429) { await sleep(4000 * (attempt + 1)); continue; }
    if (res.status >= 500) { await sleep(2000); continue; }
    return null;
  }
  return null;
}

const products = new Map();
let requests = 0;
for (const kw of KEYWORDS) {
  for (let page = 0; page < maxPages; page++) {
    const d = await search(kw, page);
    requests++;
    if (!d || !d.content || !d.content.length) break;
    for (const p of d.content) if (!products.has(p.id)) products.set(p.id, p);
    if (d.content.length < size) break;
    await sleep(350);
  }
  await sleep(250);
}
console.log('keywords', KEYWORDS.length, 'requests', requests, 'distinct products', products.size);

// Median of a chain's depot prices: one representative shelf price per chain,
// rather than the cheapest single store in the country.
const median = (xs) => {
  const s = xs.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const out = [];
for (const p of products.values()) {
  const byMarket = new Map();
  for (const dep of p.productDepotInfoList || []) {
    if (!dep || typeof dep.price !== 'number' || !dep.marketAdi) continue;
    if (!byMarket.has(dep.marketAdi)) byMarket.set(dep.marketAdi, []);
    byMarket.get(dep.marketAdi).push(dep);
  }
  for (const [market, deps] of byMarket) {
    const map = MARKET_MAP[market];
    if (!map || !wantStores.includes(market)) continue;
    const prices = deps.map((d) => d.price);
    const price = Math.round(median(prices) * 100) / 100;
    const stamped = deps.map((d) => d.indexTime).filter(Boolean).sort().pop() || null;
    const disc = deps.find((d) => d.discount && d.discountRatio > 0);
    out.push({
      id: `mf-${map.id}-${p.id}`,
      store: map.id,
      title: p.title,
      brand: p.brand || '',
      unit: p.refinedVolumeOrWeight || '',
      price,
      old_price: disc ? Math.round((price / (1 - disc.discountRatio / 100)) * 100) / 100 : null,
      discount_pct: disc ? Math.round(disc.discountRatio) : null,
      image: p.imageUrl || '',
      url: `https://marketfiyati.org.tr/?q=${encodeURIComponent(p.title)}`,
      source_url: 'https://marketfiyati.org.tr/',
      category: p.main_category || '',
      sub_category: (p.categories || [])[0] || '',
      depots: deps.length,
      price_stamped: stamped,
      source: 'marketfiyati',
    });
  }
}

// Keep each chain's page a fair sample of its range rather than only the cheapest
// items: round-robin across the source's own categories, up to CAP per chain.
const CAP = parseInt(argOf('cap', '250'), 10);
const byStore = new Map();
for (const o of out) {
  if (!byStore.has(o.store)) byStore.set(o.store, []);
  byStore.get(o.store).push(o);
}
const capped = [];
for (const [store, list] of byStore) {
  const groups = new Map();
  for (const o of list) {
    const k = o.category || 'other';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(o);
  }
  for (const arr of groups.values()) arr.sort((a, b) => (b.discount_pct || 0) - (a.discount_pct || 0) || a.price - b.price);
  const keys = [...groups.keys()];
  const picked = [];
  let i = 0;
  while (picked.length < Math.min(CAP, list.length) && keys.length) {
    let progressed = false;
    for (const k of keys) {
      const arr = groups.get(k);
      if (i < arr.length) { picked.push(arr[i]); progressed = true; }
      if (picked.length >= Math.min(CAP, list.length)) break;
    }
    if (!progressed) break;
    i++;
  }
  console.log('  ', store, 'kept', picked.length, 'of', list.length);
  capped.push(...picked);
}
out.length = 0;
out.push(...capped);
console.log('offers for', wantStores.join(','), '=', out.length);
const file = 'data/market.json';
const prev = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { offers: [] };
const kept = (prev.offers || []).filter((o) => !wantStores.some((s) => MARKET_MAP[s] && o.store === MARKET_MAP[s].id));
const merged = { generated_at: new Date().toISOString(), source: 'marketfiyati.org.tr', offers: kept.concat(out) };
writeFileSync(file, JSON.stringify(merged));
console.log('wrote', file, 'total offers now', merged.offers.length);
