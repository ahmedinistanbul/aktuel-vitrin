// Cross-chain product matching. Two offers are the same product when the brand
// agrees (or one side has none), at least two non-brand type words are shared, and
// the size agrees within a tolerance. Anything less is a "not sure", and a not sure
// is never a match: showing a shopper two different products as the same one is
// worse than showing nothing.
import { parseSize } from './size.mjs';

// Words that change what the product is rather than how it is packed.
export // Packaging and format words that do not change what the product is. Anything
// else that appears on one side only means a different product: "Laviva" against
// "Piko" are two Ülker chocolate lines, not one product in two packs.
const NOISE = new Set(['pet', 'dar', 'agiz', 'ağız', 'teneke', 'kutu', 'şişe', 'sisе', 'cam', 'kavanoz', 'kase', 'poşet',
  'poset', 'adet', 'klasik', 'mid', 'size', 'mini', 'maxi', 'büyük', 'buyuk', 'boy', 'boy', 'çeşitleri', 'cesitleri',
  'orijinal', 'ekonomik', 'paket', 'ambalaj', 'yenilebilir', 'tube', 'sprey', 'ice', 'tea', 'buzlu']);

const VARIANT = new Set(['çilek', 'kavun', 'mango', 'ananas', 'böğürtlen', 'limon', 'portakal', 'elma', 'vişne', 'kiraz',
  'vanilya', 'vanilyalı', 'kakaolu', 'fındıklı', 'fındık', 'muz', 'şeftali', 'karpuz', 'nar', 'üzüm', 'sade', 'light',
  'zero', 'şekersiz', 'tuzsuz', 'tuzlu', 'acılı', 'acı', 'tatlı', 'mavi', 'sarı', 'kırmızı', 'yeşil', 'beyaz', 'siyah',
  'tam', 'yarım', 'yağsız', 'yağlı', 'organik', 'kepekli', 'tam', 'buğday', 'çavdar', 'keçi', 'koyun', 'laktozsuz',
  'meyveli', 'sütlü', 'badem', 'antep', 'çikolatalı', 'muzlu', 'ballı', 'tarçınlı', 'hindistan', 'ayçekirdeği',
  // Who the product is for changes what it is. "erkek" and "kadin" were being learned as
  // brand words below - they lead enough titles to pass the threshold - and then dropped
  // from the comparison, which merged Nivea Kadın with Nivea Erkek inside one group of six.
  'erkek', 'kadın', 'kadin', 'bay', 'bayan', 'unisex']);

// A word that says who a product is for, or how old they are, is never a brand, however
// many titles start with it.
const NOT_BRAND = new Set(['erkek', 'kadın', 'kadin', 'bay', 'bayan', 'unisex', 'bebek', 'çocuk', 'cocuk', 'kız', 'kiz']);

const STOP = new Set(['ve', 'ile', 'veya', 'icin', 'için', 'the', 'and', 'with', 'for', 'of', 'to', 'in', 'on', 'bir', 'adet',
  'ml', 'kg', 'gr', 'lt', 'cl', 'pk', 'cm', 'mm', 'li', 'lu', 'siz', 'suz', 'x',
  'من', 'في', 'على', 'مع', 'أو', 'و', 'ال', 'هذا', 'هذه', 'عدد', 'كيلو', 'جرام']);

// Turkish lower-casing turns "I" into "ı", so "Ice" becomes "ıce" and never
// matches the word "ice". Fold the dotless i to a plain one for comparison; the
// display strings are untouched.
const fold = (v) => String(v == null ? '' : v).toLocaleLowerCase('tr-TR')
  .replace(/ı/g, 'i')
  .replace(/[^a-z0-9çğıöşü]+/g, ' ').trim();

export function tokens(title) {
  return fold(title).split(' ').filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
}

// A brand word is learned from the catalogue: a first word that leads many
// different products is a brand, not a product type.
export function learnBrands(offers, min = 5) {
  const lead = new Map();
  for (const o of offers) {
    const first = tokens(o.title)[0];
    if (first) lead.set(first, (lead.get(first) || 0) + 1);
  }
  const set = new Set();
  for (const [w, n] of lead) if (n >= min && !NOT_BRAND.has(w)) set.add(w);
  for (const o of offers) {
    for (const w of tokens(o.brand)) set.add(w);
  }
  return set;
}

// The brand has to be known on both sides and agree. An unknown brand is not
// permission to guess: it is how "Halk Süt" became "Sütaş Süt" and "Afiyet Türk
// Kahvesi" became "Kocatepe Türk Kahvesi".
// Şok and Happy Center publish no brand field at all, so the brand is read from the
// front of the name when that word is a brand we have learned from the chains that
// do publish one. Without this, cross-chain matching could only ever compare BİM
// with Bizim Toptan.
export function brandVocab(offers) {
  const v = new Set();
  for (const o of offers) for (const w of fold(o.brand).split(' ')) if (w.length >= 3) v.add(w);
  const lead = new Map();
  for (const o of offers) {
    const first = tokens(o.title)[0];
    if (first) lead.set(first, (lead.get(first) || 0) + 1);
  }
  for (const [w, n] of lead) if (n >= 5 && !NOT_BRAND.has(w)) v.add(w);
  return v;
}

// Şok and Happy publish no brand, so look for a known brand word anywhere in the
// name, not only at the front: "Ülker Çikolatalı Gofret" and "Çikolatalı Gofret
// Ülker" are the same product. The longest match wins, so "ülker bizim" is not
// read as just "ülker".
export function brandOf(o, vocab) {
  const own = fold(o.brand);
  if (own) return own;
  if (!vocab) return '';
  const ts = tokens(o.title);
  let best = '';
  for (const w of ts) if (vocab.has(w) && w.length > best.length) best = w;
  return best;
}

const sameBrand = (a, b, vocab) => {
  const ba = brandOf(a, vocab); const bb = brandOf(b, vocab);
  if (ba && bb) return ba === bb || ba.includes(bb) || bb.includes(ba);
  // One side has no brand we can read. That is allowed only when the other side's
  // brand actually appears in its name: evidence, not a guess. "Duru Pilavlık
  // Bulgur" against a BİM row branded Duru is the same product; "Pilavlık Bulgur"
  // with no brand anywhere is not evidence of anything.
  const known = ba || bb;
  const other = ba ? b : a;
  if (!known) return false;
  const words = known.split(' ');
  const otherTokens = new Set(tokens(other.title));
  return words.some((w) => w.length >= 3 && otherTokens.has(w));
};

const sizeOf = (o) => {
  const s = parseSize(o.title, o.unit);
  if (s && s.grams > 0) return { kind: 'g', v: s.grams };
  if (s && s.litres > 0) return { kind: 'l', v: s.litres };
  return null;
};

const SIZE_TOL = 0.03;

export function sameProduct(a, b, brandSet, vocab) {
  if (a.store === b.store) return null;
  if (!sameBrand(a, b, vocab)) return null;
  const ta = tokens(a.title).filter((w) => !brandSet.has(w));
  const tb = new Set(tokens(b.title).filter((w) => !brandSet.has(w)));
  const shared = ta.filter((w) => tb.has(w));
  if (shared.length < 2) return null;
  // A qualifier on one side and not the other is a different product: "Fuse Tea
  // Çilek" and "Fuse Tea Mango" share two words and are not the same drink, and a
  // fat percentage or a colour is the same kind of difference.
  const setA = new Set(ta);
  const onlyA = ta.filter((w) => !tb.has(w) && !NOISE.has(w));
  const onlyB = [...tb].filter((w) => !setA.has(w) && !NOISE.has(w));
  if (onlyA.some((w) => VARIANT.has(w)) || onlyB.some((w) => VARIANT.has(w))) return null;
  // Any other word on one side only is a different product line.
  if (onlyA.length || onlyB.length) return null;
  const sa = sizeOf(a); const sb = sizeOf(b);
  if (!sa || !sb || sa.kind !== sb.kind) return null;
  const diff = Math.abs(sa.v - sb.v) / Math.max(sa.v, sb.v);
  // Same product, two packs. Tier one is the same purchase and can show shelf
  // prices; tier two is a different pack and may only ever show a per-unit price,
  // because 35 g beside 840 g reads as a bargain when it is not one.
  return { shared, size: sa, sizeDiff: diff, tier: diff <= SIZE_TOL ? 1 : 2 };
}

// Similar, never the same.
//
// The price table needs a product that is provably one product: same brand, same size,
// no qualifier on one side only. That rule is why the table covers 4.7% of the
// catalogue. This second layer exists to give a reader somewhere to go from a page that
// has no counterpart, and it is deliberately weaker and deliberately separate: it asks
// for the same size type and at least three shared type words, it is rendered under its
// own heading that says "similar products", and it never shows a price difference -
// a cheaper similar product is not the same product cheaper, and saying so would be a
// lie a shopper cannot check.
export function similarGroups(offers, { minShared = 3 } = {}) {
  const brandSet = learnBrands(offers);
  const vocab = brandVocab(offers);
  const sizeKind = (o) => {
    const s = (o && o.size) || {};
    for (const k of ['grams', 'litres', 'pieces']) if (typeof s[k] === 'number' && s[k] > 0) return k;
    return null;
  };
  const pool = [];
  const byWord = new Map();
  for (const o of offers) {
    const tw = tokens(o.title).filter((w) => !brandSet.has(w));
    const kind = sizeKind(o);
    if (tw.length < minShared || !kind) continue;
    const item = { o, tw: new Set(tw), kind };
    pool.push(item);
    for (const w of item.tw) {
      if (!byWord.has(w)) byWord.set(w, []);
      byWord.get(w).push(pool.length - 1);
    }
  }
  const used = new Set();
  const groups = [];
  for (let i = 0; i < pool.length; i++) {
    if (used.has(i)) continue;
    const a = pool[i];
    const group = [a.o];
    for (const w of a.tw) {
      for (const j of byWord.get(w) || []) {
        if (j === i || used.has(j)) continue;
        const b = pool[j];
        if (b.o.store === a.o.store) continue;
        if (b.kind !== a.kind) continue;
        let shared = 0;
        for (const x of a.tw) if (b.tw.has(x)) shared++;
        if (shared < minShared) continue;
        if (!sameBrand(a.o, b.o, vocab)) continue;
        group.push(b.o);
        used.add(j);
      }
    }
    if (group.length > 1) { used.add(i); groups.push({ offers: group, stores: new Set(group.map((o) => o.store)), sizeKind: a.kind }); }
  }
  return { groups };
}

// Groups of offers that are the same product, keyed by the sorted ids.
export function matchAll(offers) {
  const brandSet = learnBrands(offers);
  const vocab = brandVocab(offers);
  const groups = [];
  const used = new Set();
  const byKey = new Map();
  for (const o of offers) {
    const t = tokens(o.title).filter((w) => !brandSet.has(w));
    if (t.length < 2) continue;
    for (const w of t) {
      if (!byKey.has(w)) byKey.set(w, []);
      byKey.get(w).push(o);
    }
  }
  for (const o of offers) {
    if (used.has(o.id)) continue;
    const t = tokens(o.title).filter((w) => !brandSet.has(w));
    if (t.length < 2) continue;
    // candidates share at least one type word, then the full test decides
    const cand = new Set();
    for (const w of t) for (const x of byKey.get(w) || []) if (x.id !== o.id) cand.add(x);
    const group = [o];
    for (const x of cand) {
      if (used.has(x.id)) continue;
      const r = sameProduct(o, x, brandSet, vocab);
      if (r) { group.push(x); used.add(x.id); }
    }
    if (group.length > 1) { used.add(o.id); groups.push(group); }
  }
  return { groups, brandSet, vocab };
}
