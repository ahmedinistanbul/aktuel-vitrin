// Keep the blog's catalogue figures and its data date honest.
//
// A post that quotes catalogue numbers carries two dates that a reader cannot tell apart:
// the day the page was written and the day the catalogue was read. On 29 Dec 2026 the
// Çağrı post carried 29 Aralık as its publish date while every figure in it came from the
// 27 Dec 21:49Z read, and one of those figures (5,516 of 5,571 with a unit price) was
// wrong even against the published catalogue (5,488). So the figures are computed here
// from data/offers.json, and every post ends with the read it rests on.
//
// Usage: node scripts/read/blog-figures.mjs [data/offers.json] [data/blog.json]
import fs from 'node:fs';

const offersPath = process.argv[2] || 'data/offers.json';
const blogPath = process.argv[3] || 'data/blog.json';
const STALE_HOURS = 36;   // the pipeline's own freshness limit for a chain

const offers = JSON.parse(fs.readFileSync(offersPath, 'utf8')).offers || [];
const blog = JSON.parse(fs.readFileSync(blogPath, 'utf8'));

const store = (o) => o.store || o.chain;
const byStore = new Map();
for (const o of offers) {
  const s = store(o);
  const e = byStore.get(s) || { rows: 0, unit: 0, discounted: 0, readAt: null };
  e.rows++;
  if (o.unit_price) e.unit++;
  if (o.old_price != null && Number(o.old_price) > Number(o.price) * 1.01) e.discounted++;
  const r = String(o.read_at || '');
  if (r && (!e.readAt || r > e.readAt)) e.readAt = r;
  byStore.set(s, e);
}

const cagri = offers.filter((o) => store(o) === 'cagri');
const discountedRows = cagri.filter((o) => o.old_price != null && Number(o.old_price) > Number(o.price) * 1.01);
const pctOf = (o) => (o.discount_pct != null ? Number(o.discount_pct)
  : Math.round((1 - Number(o.price) / Number(o.old_price)) * 100));
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};
const catCount = (name) => cagri.filter((o) => o.category === name).length;
const ranked = [...byStore.entries()].sort((a, b) => b[1].rows - a[1].rows);

const fmt = (n) => Number(n).toLocaleString('tr-TR');
const trDate = (iso) => {
  const months = ['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso));
  const get = (t) => (parts.find((p) => p.type === t) || {}).value || '';
  const day = Number(get('day')), month = Number(get('month'));
  return `${day} ${months[month - 1]} ${get('year')} ${get('hour')}:${get('minute')}`;
};
const ageHours = (iso) => (Date.now() - new Date(iso).getTime()) / 3600000;

const newestRead = offers.reduce((acc, o) => (String(o.read_at || '') > acc ? String(o.read_at) : acc), '');
const cagriStats = byStore.get('cagri') || { rows: 0, unit: 0, readAt: newestRead };

// Every figure the Çağrı post states, computed from the catalogue. Each entry names the
// phrase it owns so a replacement can never land on a number it does not describe.
const facts = {
  rows: fmt(cagriStats.rows),
  unit: fmt(cagriStats.unit),
  pct: '%' + Math.round((cagriStats.unit / cagriStats.rows) * 100),
  discounted: fmt(cagriStats.discounted),
  medianPct: '%' + median(discountedRows.map(pctOf)),
  // The catalogue total moves by tens of rows between the run that computes this file
  // and the build that publishes it, so it is stated as about a rounded figure: on
  // 30 Dec the post said 29.523 while the same page served 29.495.
  total: fmt(Math.round(offers.length / 500) * 500),
  chains: String(byStore.size),
  second: ranked[1] ? { name: ranked[1][0], rows: fmt(ranked[1][1].rows) } : null,
  third: ranked[2] ? { name: ranked[2][0], rows: fmt(ranked[2][1].rows) } : null,
  fresh: fmt(catCount('fruits-vegetables')),
  cats: {
    'atıştırmalık': catCount('snacks'),
    'kişisel bakım': catCount('personal-care'),
    'temel gıda': catCount('pantry'),
    'süt-kahvaltı': catCount('dairy-breakfast'),
    'içecek': catCount('drinks'),
    'temizlik': catCount('cleaning'),
  },
  uncategorized: fmt(catCount('other')),
};
const chainName = { karaca: 'Karaca', migros: 'Migros' };
if (facts.second) facts.second.name = chainName[facts.second.name] || facts.second.name;
if (facts.third) facts.third.name = chainName[facts.third.name] || facts.third.name;

// The replacements run most-specific first, so "5.516 üründe birim fiyat" is claimed by
// the unit figure before the bare "üründe" pattern for the discount count can see it.
const rules = [
  [/[\d.]+(?= ürünle)/g, facts.rows],
  [/[\d.]+(?= ürünlük)/g, facts.rows],
  [/[\d.]+(?= ürünün)/g, facts.rows],
  [/[\d.]+(?=[’']?[iı] Çağrı)/g, facts.rows],
  [/[\d.]+(?= ürünü)/g, facts.rows],
  [/[\d.]+(?= ürün\.)/g, facts.rows],
  [/[\d.]+(?= üründe birim fiyat)/g, facts.unit],
  [/[\d.]+(?=[’']sında birim fiyat)/g, facts.unit],
  [/[\d.]+(?= üründe hesaplanabiliyor)/g, facts.unit],
  [/[\d.]+(?= üründe var)/g, facts.discounted],
  [/[\d.]+(?= üründe\.)/g, facts.discounted],
  [/(?<=yayımladı: )\d{1,3}(?:\.\d{3})*(?=\.)/g, facts.rows],
  [/[\d.]+(?= üründen hesaplandı)/g, facts.discounted],
  [/toplam (?:yaklaşık )?[\d.]+ ürün/g, `toplam yaklaşık ${facts.total} ürün`],
  [/[\d.]+(?= marketin)/g, facts.chains],
  [/[\d.]+(?= meyve-sebze)/g, facts.fresh],
  [/[\d.]+(?= taze ürün)/g, facts.fresh],
  [/[\d.]+(?= ürün sınıflandırılamayan)/g, facts.uncategorized],
  [/%\d+(?=[’']unda)/g, facts.pct],
  [/Birim fiyat [\d.]+ üründe var/g, `Birim fiyat ${facts.unit} üründe var`],
  [/ortanca oran %\d+/g, `ortanca oran ${facts.medianPct}`],
];
for (const [label, n] of Object.entries(facts.cats)) {
  rules.push([new RegExp(`${label} \\(\\d[\\d.]*\\)`, 'g'), `${label} (${fmt(n)})`]);
}
if (facts.second) rules.push([new RegExp(`Karaca [\\d.]+`), `Karaca ${facts.second.rows}`]);
if (facts.third) rules.push([new RegExp(`Migros [\\d.]+`), `Migros ${facts.third.rows}`]);

let changed = 0;
for (const post of blog.posts) {
  const chain = post.chain || (String(post.slug).includes('cagri') ? 'cagri' : null);
  // A post with no single chain behind it still rests on the catalogue: use the newest read
  // across every chain and say so, rather than leaving the reader with a publish date only.
  const e = chain ? (byStore.get(chain) || cagriStats) : { rows: offers.length, readAt: newestRead };
  if (!e || !e.readAt) continue;

  if (chain === 'cagri') {
    const before = JSON.stringify(post);
    const fix = (text) => rules.reduce((acc, [re, to]) => acc.replace(re, to), text);
    post.title = fix(post.title);
    post.lead = fix(post.lead);
    post.description = post.description ? fix(post.description) : post.description;
    for (const sec of post.sections) {
      if (sec.h) sec.h = fix(sec.h);
      sec.p = sec.p.map(fix);
    }
    if (JSON.stringify(post) !== before) changed++;
  }

  // The data date, at the end of every post that rests on a catalogue.
  const label = chain ? (post.chainLabel || 'Çağrı Market') : 'Oferta';
  const line = `Veriler: ${label} kataloğu, son okuma ${trDate(e.readAt)}.`;
  const stale = ageHours(e.readAt) > STALE_HOURS;
  const warn = stale ? ` Uyarı: bu okuma ${STALE_HOURS} saatten eski, fiyatlar güncel olmayabilir.` : '';
  post.sections = post.sections.filter((s) => s.h !== 'Veriler');
  post.sections.push({ h: 'Veriler', p: [line + warn] });
}

fs.writeFileSync(blogPath, JSON.stringify(blog, null, 1) + '\n');
console.log(JSON.stringify({ posts: blog.posts.length, figuresChanged: changed, facts, cagriReadAt: cagriStats.readAt }, null, 1));
