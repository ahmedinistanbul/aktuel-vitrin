// The competitor fallback: when a chain's own site or catalogue cannot be read,
// the same products are read from the aggregator that already carries them.
//
// Ahmed's rule (21 Dec): whatever we cannot pull from the chain's own source, we
// pull from the competitors, and the fallback runs inside the pipeline - not by
// hand. The order is fixed: the chain's own source first, always; this module is
// only called after that read has failed or produced nothing.
//
// What an aggregator row is, and is not:
// - it is the aggregator's own listing of that store's products, with the price
//   the aggregator shows for that store (akakce.com/magaza/<store>.html);
// - it is INDIRECT. Every offer carries source_kind: 'aggregator' and
//   source_label: 'akakce', so the site can show where the row came from and a
//   direct read can replace it the moment the chain is readable again;
// - it has no end date. The aggregator does not state when a campaign ends, so
//   `valid` stays null rather than being invented;
// - it has no old price. The listing shows one price per product, so nothing is
//   claimed about a previous price.
//
// robots.txt on akakce.com disallows /m/, /click/, /j/, /c/, /r/, /cl/ and query
// parameters; /magaza/ is allowed and is the only path this module reads.
import { classifyBim } from '../../pipeline/taxonomy.mjs';
import { ceilingFor } from './lib.mjs';
import { trPrice } from '../../pipeline/parse.mjs';

const UA = 'AktuelVitrinBot/1.0 (+catalogue reader; contact: ahmedinistanbul@gmail.com)';
const BASE = 'https://www.akakce.com';

// chain id -> the aggregator's own store path for that chain.
export const AGGREGATOR_STORES = {
  mediamarkt: 'mediamarkt',
  decathlon: 'decathlon',
  metro: 'metro-tr',
  filemarket: 'filemarket',
  hakmar: 'hakmar',
};

export const aggregatorStore = (id) => AGGREGATOR_STORES[id] || null;

const text = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&#x27;/gi, "'")
  .replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

// One row: <li data-pr="331588498"><span class="iC" title="Apple ..."><img alt="..."/>
// <span class="pt_v8"> 3.839<i>,00 TL </i></span> ...
function parseStorePage(html) {
  const rows = [];
  for (const b of String(html).split('<li data-pr="').slice(1)) {
    const id = (b.match(/^(\d+)/) || [])[1];
    if (!id) continue;
    const title = text((b.match(/<span class="iC"[^>]*title="([^"]+)"/) || [])[1]
      || (b.match(/<img[^>]*alt="([^"]+)"/) || [])[1]);
    const image = (b.match(/<img[^>]*src="([^"]+)"/) || [])[1] || '';
    // The price is split by its own <i>: " 3.839<i>,00 TL </i>".
    const priceRaw = (b.match(/<span class="pt_v8">([\s\S]{0,80}?)<\/span>/) || [])[1];
    const price = priceRaw ? trPrice(text(priceRaw.replace(/<[^>]+>/g, ''))) : null;
    if (!title || !(price > 0)) continue;
    rows.push({ id, title, image, price });
  }
  return rows;
}

export async function loadAggregatorChain({ id, now = new Date(), max = 500 } = {}) {
  const slug = AGGREGATOR_STORES[id];
  if (!slug) return { offers: [], source_url: null, blocker: `no aggregator store page is mapped for ${id}` };
  const url = `${BASE}/magaza/${slug}.html`;
  let html;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'tr', Accept: 'text/html' },
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) return { offers: [], source_url: url, blocker: `aggregator ${url} answered HTTP ${res.status}` };
    html = await res.text();
  } catch (e) {
    return { offers: [], source_url: url, blocker: `aggregator ${url} failed: ${String(e.message || e).slice(0, 80)}` };
  }
  const rows = parseStorePage(html);
  if (!rows.length) return { offers: [], source_url: url, blocker: `aggregator ${url} returned no priced rows` };
  const readAt = new Date(now).toISOString();
  const ceiling = ceilingFor(id);
  const seen = new Set();
  const offers = [];
  for (const r of rows) {
    if (seen.has(r.id)) continue;
    if (!(r.price > 0) || r.price > ceiling) continue;
    seen.add(r.id);
    offers.push({
      id: `${id}-agg-${r.id}`,
      store: id,
      title: r.title,
      brand: '',
      unit: (r.title.match(/(\d+(?:[.,]\d+)?\s*(?:kg|gr|g|l|lt|ml|cl|adet|kişilik|parça|inç))\b/i) || [])[1] || '',
      price: r.price,
      old_price: null,
      discount_pct: null,
      image: r.image,
      url,
      source_url: url,
      // The two fields that keep an indirect row honest.
      source_kind: 'aggregator',
      source_label: 'akakce',
      indirect: true,
      category: classifyBim(r.title, ''),
      valid: null,
      catalog: 'Aggregator listing (indirect)',
      read_at: readAt,
    });
    if (offers.length >= max) break;
  }
  if (!offers.length) return { offers: [], source_url: url, blocker: `aggregator ${url} rows were all above the price ceiling` };
  return { offers, source_url: url, read_at: readAt, blocker: null, rows: rows.length };
}
