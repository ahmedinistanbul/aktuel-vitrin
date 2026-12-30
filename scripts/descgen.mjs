// A description written only from what the listing itself states.
//
// The rule this file exists to keep: no claim the store did not make. Every sentence below
// is assembled from the offer's own fields - title, brand, size, category, store, price,
// old price, discount, unit price, campaign end - and the gate refuses any word or number
// that cannot be traced back to one of them. A frame with the product name dropped in is
// worse than no description, so a frame that cannot be filled honestly produces nothing.
//
// Turkish only. These offers are Turkish listings; the same text machine-translated into
// eight languages would be eight pages of the same sentence, which is what Google's
// thin-content pass already penalises.

const TR_MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

// "2.879,00" is one number, not three tokens. Turkish grouping: . thousands, , decimal.
export function parseTrNumber(raw) {
  if (raw == null) return null;
  let s = String(raw).trim().replace(/[^\d.,-]/g, '');
  if (!s) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    // whichever comes last is the decimal separator
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (lastComma > -1) {
    // "1,5" is a decimal; "1,500" with three trailing digits is a grouped thousand
    s = /,\d{3}$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (lastDot > -1) {
    s = /\.\d{3}$/.test(s) && s.length > 4 ? s.replace(/\./g, '') : s;
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// Canonical text before anything judges it: one number per number, one unit per unit,
// no glued "500ml", no currency suffix stuck to a figure.
export function normalise(text) {
  return String(text == null ? '' : text)
    .replace(/(\d)[.,](\d{3})(?=[.,]|\s|$)/g, (m, a, b) => a + b)   // 2.879 / 2,879 -> 2879
    .replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2')                       // 1,5 -> 1.5
    // A glued unit splits off a number: 500ml -> 500 ml. Only real units, because the
    // same rule applied to any letter would break A101 and B12 into "A 101".
    .replace(/(\d)\s*(kg|mg|ml|cl|lt|gr|g|l|adet)(?![\p{L}\p{N}])/giu, (m, d, u) => d + ' ' + u.toLowerCase())
    .replace(/(\d)\s*x\s*(\d)/gi, '$1 x $2')                       // 2x100 -> 2 x 100
    .replace(/\b(TL|₺|TRY|tl|Tl)\b/g, 'TL')
    .replace(/\s+/g, ' ')
    .trim();
}

// What the reader sees: the listing's own spelling, with the spacing tidied. normalise()
// is for the gate's comparison and must never touch the published text - it would turn
// "32,50 TL" into "32.50 TL" and "1 L" into "1 l" in a Turkish sentence.
export const tidy = (s) => String(s || '').replace(/\s+/g, ' ').replace(/\s+([.;,:])/g, '$1').replace(/\.\s*\./g, '.').trim();

const money = (v) => { const n = parseTrNumber(v); return n == null ? '' : n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' TL'; };
const trDate = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return '';
  const d = Number(m[3]); const mo = Number(m[2]);
  if (!(d >= 1 && d <= 31 && mo >= 1 && mo <= 12)) return '';
  return `${d} ${TR_MONTHS[mo - 1]} ${m[1]}`;
};

export function sizeOf(o) {
  if (!o) return '';
  const t = String(o.size_text || '').trim();
  if (t) return t;
  const s = o.size || {};
  return [s.grams ? s.grams + ' g' : '', s.litres ? s.litres + ' L' : '', s.pieces ? s.pieces + ' adet' : ''].filter(Boolean).join(' ');
}

// The facts a frame may use. Each is labelled, so the gate can count how many distinct
// fields a description actually rests on.
export function factsOf(offer, ctx) {
  const f = {};
  const title = String(offer.title || '').trim();
  if (title) f.urun = title;
  if (offer.brand) f.marka = String(offer.brand).trim();
  const size = sizeOf(offer); if (size) f.ambalaj = size;
  const cat = ctx && ctx.catName ? ctx.catName : ''; if (cat) f.kategori = cat;
  const store = ctx && ctx.storeName ? ctx.storeName : ''; if (store) f.market = store;
  const p = money(offer.price); if (p) f.fiyat = p;
  const op = money(offer.old_price); if (op) f.eski = op;
  if (offer.discount_pct) f.indirim = '%' + String(offer.discount_pct).replace(/[^\d]/g, '');
  const u = offer.unit_price && offer.unit_price.value ? money(offer.unit_price.value) + (offer.unit_price.unit ? '/' + offer.unit_price.unit : '') : '';
  if (u) f.birim = u;
  const end = trDate(offer.valid && offer.valid.end); if (end) f.son = end;
  const cat2 = offer.catalog && offer.catalog.name ? String(offer.catalog.name).trim() : '';
  if (cat2) f.katalog = cat2;
  return f;
}

// Frames, each written to be true of any offer whose facts it names. A frame that cannot be
// filled is skipped, never filled with a guess. Each carries `alt`: the sentence it emits
// instead of its size clause when the title already states the size - a different fact, not
// a gap, because dropping the clause costs words and an empty description is worse than a
// clumsy one.
const katalogClause = (f) => (f.katalog ? 'Katalog: ' + f.katalog + '.' : '');
const sonClause = (f) => (f.son ? 'Kampanya ' + f.son + ' tarihine kadar geçerli.' : '');
const FRAMES = [
  { fill: (f) => [f.urun + (f.marka ? ', ' + f.marka + ' markasının ürünü' : '') + (f.kategori ? '; ' + f.kategori + ' kategorisinde listeleniyor' : '') + '.',
    f.ambalaj ? 'Ambalajı ' + f.ambalaj + '.' : '',
    f.market ? f.market + ' rafındaki fiyatı ' + f.fiyat + '.' : 'Fiyatı ' + f.fiyat + '.',
    f.eski ? 'Etiket fiyatı ' + f.eski + '.' : '',
    f.indirim ? 'İndirim oranı ' + f.indirim + '.' : '',
    f.birim ? 'Birim fiyatı ' + f.birim + '.' : '',
    f.son ? 'Kampanya ' + f.son + ' tarihine kadar geçerli.' : ''],
    alt: (f) => katalogClause(f) },
  { fill: (f) => [(f.kategori ? f.kategori + ' kategorisinde yer alan ' : '') + f.urun + '.',
    f.marka ? 'Marka: ' + f.marka + '.' : '',
    f.ambalaj ? 'Ambalaj: ' + f.ambalaj + '.' : '',
    f.market ? f.market + ' kataloğunda ' + f.fiyat + ' fiyatla listeleniyor.' : 'Fiyat: ' + f.fiyat + '.',
    f.eski ? 'İndirimsiz fiyatı ' + f.eski + '.' : '',
    f.birim ? 'Birim fiyat ' + f.birim + '.' : '',
    f.katalog ? 'Katalog: ' + f.katalog + '.' : ''],
    alt: (f) => sonClause(f) },
  { fill: (f) => [f.market ? f.market + ' kataloğundan ' : '', f.urun + '.',
    f.marka ? 'Markası ' + f.marka + '.' : '',
    f.kategori ? 'Kategori: ' + f.kategori + '.' : '',
    f.ambalaj ? 'Ambalaj bilgisi ' + f.ambalaj + '.' : '',
    'Güncel fiyat ' + f.fiyat + '.',
    f.indirim ? 'Etiketteki indirim ' + f.indirim + '.' : '',
    f.son ? 'Son geçerlilik ' + f.son + '.' : ''],
    alt: (f) => katalogClause(f) },
  { fill: (f) => [f.urun + (f.ambalaj ? ', ' + f.ambalaj + ' ambalajıyla' : '') + '.',
    f.marka ? f.marka + ' markasına ait.' : '',
    f.kategori ? f.kategori + ' bölümünde listeleniyor.' : '',
    f.market ? f.market + ' rafında ' + f.fiyat + '.' : 'Fiyatı ' + f.fiyat + '.',
    f.eski && f.indirim ? 'Etiket ' + f.eski + ', indirim ' + f.indirim + '.' : (f.eski ? 'Etiket fiyatı ' + f.eski + '.' : ''),
    f.birim ? 'Birim fiyatı ' + f.birim + '.' : '',
    f.son ? 'Kampanya bitişi ' + f.son + '.' : ''],
    alt: (f) => katalogClause(f) },
  { fill: (f) => [(f.kategori ? f.kategori + ' kategorisinden ' : '') + f.urun + '.',
    f.market ? f.market + ' kataloğunda listelenen ürünün fiyatı ' + f.fiyat + '.' : 'Liste fiyatı ' + f.fiyat + '.',
    f.ambalaj ? 'Ambalaj ' + f.ambalaj + '.' : '',
    f.marka ? 'Marka ' + f.marka + '.' : '',
    f.birim ? 'Birim fiyat ' + f.birim + '.' : '',
    f.eski ? 'Önceki fiyat ' + f.eski + '.' : '',
    f.son ? 'Kampanya ' + f.son + ' tarihine kadar.' : ''],
    alt: (f) => katalogClause(f) },
  { fill: (f) => [f.urun + '.',
    f.marka ? f.marka + ' markasının ' : '', f.ambalaj ? f.ambalaj + ' ambalajlı ürünü. ' : '',
    f.market && f.kategori ? f.market + ' kataloğunun ' + f.kategori + ' bölümünde yer alıyor. ' : (f.market ? f.market + ' kataloğunda yer alıyor. ' : ''),
    'Fiyat ' + f.fiyat + '.',
    f.indirim ? 'İndirim ' + f.indirim + '.' : '',
    f.birim ? 'Birim fiyat ' + f.birim + '.' : '',
    f.katalog ? 'Katalog ' + f.katalog + '.' : ''],
    alt: (f) => sonClause(f) },
];

// Words a frame itself contributes. Anything outside this set and the offer's own data is a
// fabrication, and the gate names it rather than counting it.
const CONNECT = new Set(('ve ile için bu şu ürün ürünü ürünün ambalaj ambalajı ambalajlı boyut kategori kategorisi kategorisinde kategorisinden bölüm bölümünde market mağaza raf rafında rafındaki fiyat fiyatı fiyatla liste listelenen listeleniyor yer alıyor alan bulunan marka markası markasının markasına markasından önceki son geçerlilik kampanya bitiş tarihine tarihinde kadar oranı oranla g gr kg mg ml cl l lt adet x etiket etikette etiketteki indirim indirimi indirimli indirimsiz birim adet gram litre kilo paket kutu katalog kataloğu kataloğunda kataloğundan kataloğunun kataloğun katalogda satış güncel ambalajıyla bilgisi geçerli tl markası ait olarak toplam').split(/\s+/));

const stem = (w) => (w.length > 5 ? w.slice(0, Math.max(4, w.length - 3)) : w);
// Turkish İ lowercases to i + a combining dot, which would split "İndirimsiz" into "i" and
// "ndirimsiz" and make the gate report a word the listing never failed to contain.
const wordsOf = (s) => String(s || '').normalize('NFC').replace(/İ/g, 'i').toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, ' ').split(/\s+/).filter(Boolean);

function dataWords(f) {
  const s = new Set();
  for (const v of Object.values(f)) for (const w of wordsOf(v)) { s.add(w); s.add(stem(w)); }
  return s;
}

// Numbers as numbers, not tokens: the punctuation problem the gate used to fail on.
export function numbersIn(text) {
  const out = new Set();
  for (const m of normalise(text).match(/\d+(?:\.\d+)?/g) || []) out.add(String(parseTrNumber(m)));
  return out;
}

export function validate(text, offer, ctx) {
  const f = factsOf(offer, ctx);
  const t = normalise(text);
  const why = [];
  const w = wordsOf(t);
  if (w.length < 15) why.push(`${w.length} words, floor 15`);
  const allowed = dataWords(f);
  const stray = [];
  for (const word of w) {
    if (allowed.has(word) || allowed.has(stem(word)) || CONNECT.has(word) || CONNECT.has(stem(word))) continue;
    if (/^[\d.%/]+$/.test(word)) continue;
    stray.push(word);
  }
  if (stray.length) why.push('not in the listing: ' + [...new Set(stray)].slice(0, 5).join(', '));
  const nums = new Set();
  for (const v of Object.values(f)) for (const n of numbersIn(v)) nums.add(n);
  const bad = [...numbersIn(t)].filter((n) => !nums.has(n));
  if (bad.length) why.push('numbers not in the listing: ' + bad.slice(0, 4).join(', '));
  const present = Object.keys(f).filter((k) => t.toLowerCase().includes(normalise(f[k]).toLowerCase()) || (k === 'fiyat' && / TL/.test(t)));
  // The floor counts what the listing adds beyond the product's own name and the shop it
  // is on: the title is the subject of the sentence and the store is context, not facts
  // about the product. Measured 30 Dec: the 23 offers that carry only title+brand+price
  // score 2 here and stay empty, which is what a floor of three is for - a description
  // that restates the name and the price is the template that is worse than nothing.
  const fields = present.filter((k) => k !== 'urun' && k !== 'market');
  if (fields.length < 3) why.push(`${fields.length} data fields, floor 3`);
  return { ok: why.length === 0, why, fields, present, words: w.length };
}

const hash = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

// A title that already states the size ("Banvit Piliç Jumbo Sosis 330 G") makes a size
// clause a repetition, so the frame emits its `alt` sentence instead. The size still counts
// as a field used, because it is in the description through the title.
export const sizeInTitle = (f) => Boolean(f.ambalaj && normalise(f.urun).toLowerCase().includes(normalise(f.ambalaj).toLowerCase()));

export function describe(offer, ctx) {
  const f = factsOf(offer, ctx);
  if (!f.urun || !f.fiyat) return { text: '', why: 'no title or no price to state' };
  const redundant = sizeInTitle(f);
  const fill = redundant ? { ...f, ambalaj: '' } : f;
  const start = hash(offer.id || f.urun) % FRAMES.length;
  let first = null;
  for (let i = 0; i < FRAMES.length; i++) {
    const frame = FRAMES[(start + i) % FRAMES.length];
    const parts = frame.fill(fill);
    if (redundant) parts.push(frame.alt(f));
    const text = tidy(parts.filter(Boolean).join(' '));
    const v = validate(text, offer, ctx);
    if (!v.ok) { if (!first) first = v; continue; }
    return { text, why: 'ok', fields: v.fields, words: v.words };
  }
  return { text: '', why: first ? first.why.join('; ') : 'no frame fits' };
}
