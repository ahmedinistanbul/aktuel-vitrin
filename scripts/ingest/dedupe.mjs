// One product, shown twice.
//
// A chain that lists the same item under two product codes reaches the site as two
// rows: IKEA's HEMNES/AFJALL divan sits under 99521497 and 09521500, and Vatan's
// iPhone 15 was pulled once from its campaign page and once from the product page.
// Both pairs carry one picture, one name and one price, so a visitor scrolling a
// store page sees the same product twice and cannot tell whether it is a mistake or
// two variants.
//
// The rule is deliberately narrow, because an earlier attempt at merging rows cost
// seven real BİM products: two different cheeses, sold under one name at one price.
// A row is a duplicate of another only when
//   - it is the same store,
//   - the same title (whitespace and case ignored),
//   - the same price,
//   - and the same picture, and that picture is not empty,
// and the two rows do not name two different brands. Everything else stays,
// however similar it looks: same name and price with two pictures is two products,
// and same name and picture with two brands is two brands.
//
// The row that stays is the newest read. A row with no read time is the oldest,
// which keeps the choice stable for chains that do not date their rows.
const normText = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().toLowerCase();
// A picture URL is the same picture whether it is offered over http or https, with
// or without a trailing slash. Nothing else about it is rewritten: two different
// files under one name are two pictures.
const normImage = (v) => String(v == null ? '' : v).trim().replace(/^http:/i, 'https:').replace(/\/+$/, '').toLowerCase();
const readTime = (o) => {
  const t = Date.parse(String((o && o.read_at) || ''));
  return Number.isNaN(t) ? 0 : t;
};

// Two rows with one id are one page. Whatever the title or the picture says, the
// catalogue cannot carry both: /offer/<id>/ is a single address, so the second row
// either overwrites the first in the index or shows a second price for the same
// product. On 28 Dec 2026 three ids were published twice - bim-74426 carried
// "Tam Yağlı Beyaz Peynir" at 319 and at 223 - and the visitor saw one product at
// two prices.
//
// The row that stays is the newest read; when the read times are equal the cheaper
// row stays, because the same id at two prices is the same card parsed twice and the
// lower figure is the one the shop states for the product. Every drop is logged by
// name: an id collision is a defect in the chain that produced it, not a routine
// merge, and a silent fix would hide it.
const dropDuplicateIds = (list, removed) => {
  const groups = new Map();
  for (const o of list) {
    const id = String((o && o.id) || '').trim();
    if (!id) continue;
    const g = groups.get(id);
    if (g) g.push(o); else groups.set(id, [o]);
  }
  const drop = new Set();
  for (const [id, group] of groups) {
    if (group.length < 2) continue;
    let keep = group[0];
    for (const o of group) {
      const t = readTime(o);
      const kt = readTime(keep);
      if (t > kt || (t === kt && Number(o.price) < Number(keep.price))) keep = o;
    }
    const dropped = group.filter((o) => o !== keep);
    console.warn(`duplicate id ${id} (${group[0].store}): ${group.length} rows with one id - kept ${keep.price}, dropped ${dropped.map((o) => o.price).join(', ')}`);
    for (const o of dropped) {
      drop.add(o);
      removed.push({ store: o.store, title: o.title, price: o.price, image: o.image, kept_id: keep.id, removed_id: o.id, reason: 'duplicate id' });
    }
  }
  return drop;
};

export function dedupeOffers(offers) {
  const list = Array.isArray(offers) ? offers : [];
  const groups = new Map();
  for (const o of list) {
    const image = normImage(o && o.image);
    const title = normText(o && o.title);
    // No picture means no evidence that two rows are one product: a chain that
    // publishes no image at all would otherwise have every same-name-same-price
    // row collapsed into one.
    if (!image || !title) continue;
    const price = typeof o.price === 'number' ? o.price.toFixed(2) : normText(o.price);
    const key = [o.store, title, price, image].join('|');
    const g = groups.get(key);
    if (g) g.push(o); else groups.set(key, [o]);
  }
  const drop = new Set();
  const removed = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    // Two named brands under one picture are two products, whatever the title says.
    const brands = new Set(group.map((o) => normText(o.brand)).filter(Boolean));
    if (brands.size > 1) continue;
    let keep = group[0];
    for (const o of group) if (readTime(o) > readTime(keep)) keep = o;
    for (const o of group) {
      if (o === keep) continue;
      drop.add(o);
      removed.push({
        store: o.store,
        title: o.title,
        price: o.price,
        image: o.image,
        kept_id: keep.id,
        removed_id: o.id,
      });
    }
  }
  // The same-title rule above never looks at the id, so a chain that mints one id
  // twice - the same product at two prices - passed straight through it.
  const survivors = list.filter((o) => !drop.has(o));
  const dropIds = dropDuplicateIds(survivors, removed);
  const byStore = {};
  for (const r of removed) byStore[r.store] = (byStore[r.store] || 0) + 1;
  return { offers: survivors.filter((o) => !dropIds.has(o)), removed, byStore };
}
