// What a store page can say beyond its grid, counted from the rows it already holds.
//
// A store page answered a brand query with a heading and a wall of cards. The queries
// that reach it are the chain's own name ("çağrı market", "kim market") and product
// questions ("yunus market su"), and the page held the answers - the cheapest water on
// the shelf, the biggest drop this week, the days the catalogue comes out - without ever
// saying them. Everything here is counted from the offers on the page or read from
// data/chains.json; nothing is asserted about the chain that our own data cannot show.

// Rows that carry a printed old price above the current one, best discount first. A row
// with no old price is not a discount, and a row whose price is above its old price is a
// price rise the catalogue printed, not an offer.
export function topDiscounts(offers, n = 5) {
  return (offers || [])
    .filter((o) => Number(o.old_price) > Number(o.price) && Number(o.price) > 0)
    .map((o) => {
      const pct = Number(o.discount_pct) > 0
        ? Number(o.discount_pct)
        : Math.round((1 - Number(o.price) / Number(o.old_price)) * 100);
      return { ...o, pct, save: Math.round((Number(o.old_price) - Number(o.price)) * 100) / 100 };
    })
    .sort((a, b) => b.pct - a.pct || b.save - a.save || String(a.title).localeCompare(String(b.title)))
    .slice(0, n);
}

// The cheapest row in each aisle, in the order the aisles were given. Ties go to the row
// whose title sorts first, so the same catalogue always names the same product.
export function cheapestPerAisle(offers, aisles, n = 6) {
  const out = [];
  for (const aisle of (aisles || []).slice(0, n)) {
    const slug = typeof aisle === 'string' ? aisle : aisle && aisle.slug;
    if (!slug) continue;
    let best = null;
    for (const o of offers || []) {
      if (o.category !== slug) continue;
      const p = Number(o.price);
      if (!(p > 0)) continue;
      if (!best || p < Number(best.price) || (p === Number(best.price) && String(o.title) < String(best.title))) best = o;
    }
    if (best) out.push({ slug, offer: best });
  }
  return out;
}

// A chain's publishing days as weekday numbers, deduped and sorted. data/chains.json is
// the only source of cadence, so this reads what the config says and nothing else.
export function publishingDays(days) {
  return [...new Set((days || []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b);
}

// How a set of days reads: every day, or the named days joined for the language.
export function daysPhrase(days, names, and = ', ') {
  const set = publishingDays(days);
  if (set.length === 7) return null; // "every day" - the caller has its own sentence
  if (!set.length) return null;
  const named = set.map((d) => names[d]).filter(Boolean);
  if (!named.length) return null;
  if (named.length === 1) return named[0];
  return named.slice(0, -1).join(', ') + and + named[named.length - 1];
}

// The block itself, given everything already formatted. Kept apart from the build so the
// HTML it writes can be tested without building a site: the shapes that matter are that
// an empty list writes no heading, that "every day" is one sentence and not seven names,
// and that every string is escaped by the caller's own escaper.
export function renderStoreSeo({ T, name, date, days, dayNames, and = ', ', cheap = [], drops = [], esc = (x) => String(x) }) {
  const parts = [];
  const set = publishingDays(days);
  if (set.length) {
    const phrase = daysPhrase(set, dayNames || [], and);
    const sentence = set.length === 7 || !phrase ? T.every({ name, date }) : T.some({ name, date, days: phrase });
    parts.push(`<h2 class="h2">${esc(T.hS)}</h2><p>${esc(sentence)}</p>`);
  }
  if (cheap.length) {
    const rows = cheap.map((c) => `<li><a href="${esc(c.aisleHref)}">${esc(c.aisleName)}</a>: <a href="${esc(c.href)}">${esc(c.title)}</a> — ${esc(c.price)}${c.per ? ` <span class="muted">${esc(c.per)}</span>` : ''}</li>`).join('');
    parts.push(`<h2 class="h2">${esc(T.hC)}</h2><ul class="seolist">${rows}</ul>`);
  }
  if (drops.length) {
    const rows = drops.map((d) => `<li><a href="${esc(d.href)}">${esc(d.title)}</a> — ${esc(T.was({ price: d.price, old: d.old, pct: d.pct }))}</li>`).join('');
    parts.push(`<h2 class="h2">${esc(T.hD)}</h2><ul class="seolist">${rows}</ul>`);
  }
  if (!parts.length) return '';
  return `<section class="sseo">${parts.join('')}</section>`;
}
