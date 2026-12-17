// Per-chain ingest inside the Worker cron: fetch the chain's own catalogue,
// parse it, validate it, and only then write the KV snapshot. Runs on schedule
// without any machine of ours, and survives a half-finished run because the
// queue lives in KV.
//
// Rules that must not be relaxed:
//   - nothing is written unless validate() passes
//   - a catalogue we already published (same fingerprint) is skipped, so a re-run
//     cannot duplicate offers or churn the snapshot
//   - a failed chain leaves the previous snapshot untouched
//   - every run appends to the log, so silence means "ran and was fine"

import { bimTabGroups, parseBimCatalog, parseSokList, sokProductLinks, parseTrDateLabel, parseBizimToptan } from '../pipeline/parse.mjs';
import { SOK_CATEGORY_IDS, classifyBim } from '../pipeline/taxonomy.mjs';

const BIM_URL = 'https://www.bim.com.tr/Categories/100/aktuel-urunler.aspx';
const SOK_URL = 'https://www.sokmarket.com.tr/indirimli-urunler-cms-pl1';
const BT_URL = 'https://www.bizimtoptan.com.tr/gorulmemis-firsatlar';
const SNAPSHOT = 'offers:v1';
const LOG_KEY = 'ingest:status';
const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: ahmedinistanbul@gmail.com)';

const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (isoDate, n) => iso(new Date(new Date(isoDate + 'T00:00:00Z').getTime() + n * 864e5));

async function getText(url, tries = 2) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr,en;q=0.8' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.text();
    } catch (e) {
      if (i === tries - 1) throw e;
      await new Promise((r) => setTimeout(r, 800));
    }
  }
}

export function validateOffers(offers, prevCount) {
  const problems = [];
  if (!Array.isArray(offers) || !offers.length) problems.push('no products parsed');
  const ids = new Set();
  let dupes = 0, badName = 0, badPrice = 0, badOld = 0;
  for (const o of offers || []) {
    if (!o.id || ids.has(o.id)) dupes++;
    ids.add(o.id);
    if (!o.title || String(o.title).trim().length < 3) badName++;
    if (!(typeof o.price === 'number') || !isFinite(o.price) || o.price <= 0 || o.price > 100000) badPrice++;
    if (o.old_price != null && (!isFinite(o.old_price) || o.old_price < o.price)) badOld++;
  }
  if (dupes) problems.push(`${dupes} duplicate or missing ids`);
  if (badName) problems.push(`${badName} empty or too-short names`);
  if (badPrice) problems.push(`${badPrice} prices out of range`);
  if (badOld) problems.push(`${badOld} old prices below the new price`);
  if ((offers || []).length < 20) problems.push(`only ${(offers || []).length} products, under the 20 minimum`);
  if (prevCount && offers.length < prevCount * 0.6) problems.push(`count dropped ${Math.round((1 - offers.length / prevCount) * 100)}% (${prevCount} -> ${offers.length})`);
  return { ok: problems.length === 0, problems };
}

const fingerprint = (offers) => {
  const s = offers.map((o) => `${o.id}:${o.price}:${o.old_price || ''}`).sort().join('|');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return String(h >>> 0) + ':' + offers.length;
};

// ---- one module per chain ---------------------------------------------------

const bim = {
  id: 'bim',
  name: 'BİM',
  source: BIM_URL,
  days: [0, 2, 5],
  async fetchCatalogue() {
    const today = iso(new Date());
    const home = await getText(BIM_URL);
    const tabs = bimTabGroups(home).map((t) => ({ ...t, win: parseTrDateLabel(t.label, today) })).filter((t) => t.win);
    const aktuel = tabs.filter((t) => t.group === 'aktuel' && t.win.start <= addDays(today, 2)).sort((a, b) => (a.win.start < b.win.start ? 1 : -1));
    const current = aktuel.filter((t) => t.win.start <= today)[0];
    const upcoming = aktuel.filter((t) => t.win.start > today);
    const ranges = tabs.filter((t) => t.group === 'indirim' && t.win.start <= today && t.win.end >= today);
    const eveTeslim = tabs.filter((t) => t.group === 'eveteslim' && t.win.start <= today && t.win.end >= today);
    const picked = [current, ...upcoming.slice(0, 1), ...ranges, ...eveTeslim].filter(Boolean);
    const offers = [];
    const seen = new Set();
    for (const t of picked) {
      const url = `${BIM_URL}?top=1&Bim_AktuelTarihKey=${t.key}`;
      const html = await getText(url);
      for (const o of parseBimCatalog(html, t.key, t.label, url, t.group)) {
        if (seen.has(o.id)) continue;
        seen.add(o.id);
        o.category = classifyBim(o.title, o.brand);
        o.valid = t.win;
        offers.push(o);
      }
    }
    return { catalogueId: picked.map((t) => t.label).join(' + ') || 'bim', offers };
  },
};

const sok = {
  id: 'sok',
  name: 'Şok',
  source: SOK_URL,
  days: [3],
  async fetchCatalogue() {
    const catMap = new Map();
    for (const [id, slug] of Object.entries(SOK_CATEGORY_IDS)) {
      const html = await getText(`${SOK_URL}?kategori=${id}&page=1`);
      for (const l of sokProductLinks(html)) if (!catMap.has(l)) catMap.set(l, slug);
    }
    const offers = [];
    const seen = new Set();
    let pages = 0;
    for (let p = 1; p <= 10; p++) {
      let html;
      try { html = await getText(`${SOK_URL}?page=${p}`); } catch { break; }
      const list = parseSokList(html);
      if (!list.length) break;
      for (const o of list) {
        if (seen.has(o.id)) continue;
        seen.add(o.id);
        const path = o.url.replace('https://www.sokmarket.com.tr', '');
        const mapped = catMap.get(path);
        o.category = mapped && mapped !== 'other' ? mapped : classifyBim(o.title, '');
        o.valid = null;
        offers.push(o);
      }
      pages = p;
    }
    return { catalogueId: `sok-${pages}p`, offers };
  },
};

const bizimtoptan = {
  id: 'bizimtoptan',
  name: 'Bizim Toptan',
  source: BT_URL,
  days: [1, 4],
  async fetchCatalogue() {
    const offers = [];
    const seen = new Set();
    for (const u of [BT_URL, 'https://www.bizimtoptan.com.tr/gida-disi/firsat-urunleri']) {
      try {
        const html = await getText(u);
        for (const o of parseBizimToptan(html, u)) {
          if (seen.has(o.id)) continue;
          seen.add(o.id);
          o.category = classifyBim(o.title, o.brand);
          o.valid = null;
          offers.push(o);
        }
      } catch { /* one page can fail, the other may still answer */ }
    }
    return { catalogueId: 'bizimtoptan', offers };
  },
};

// A chain belongs here only when its module actually returns products.
// Bizim Toptan answers 503 to the edge and an empty result locally, so it is not a module yet.
export const CHAINS = { bim, sok };

const weekLabel = (d) => {
  const mon = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const day = d.getDay();
  const monday = new Date(d.getTime() - ((day + 6) % 7) * 864e5);
  const sunday = new Date(monday.getTime() + 6 * 864e5);
  return `${monday.getDate()}–${sunday.getDate()} ${mon[sunday.getMonth()]} ${sunday.getFullYear()}`;
};

async function readLog(env) {
  return (await env.DEALS.get(LOG_KEY, 'json')) || { updated_at: null, chains: [], runs: [] };
}

async function appendRun(env, entry) {
  const log = await readLog(env);
  log.runs = (log.runs || []).concat([entry]).slice(-200);
  log.updated_at = entry.at;
  await env.DEALS.put(LOG_KEY, JSON.stringify(log));
}

export async function runChain(env, chainId) {
  const chain = CHAINS[chainId];
  if (!chain) return { ok: false, error: 'unknown chain ' + chainId };
  const started = Date.now();
  const entry = { at: new Date().toISOString(), chain: chain.id, source: chain.source, result: 'failed', parsed: 0, published: 0, catalogue_id: null, problems: [] };
  const fpKey = 'ingest:fp:' + chain.id;
  try {
    const cat = await chain.fetchCatalogue();
    entry.catalogue_id = cat.catalogueId;
    entry.parsed = cat.offers.length;
    const prevCount = parseInt((await env.DEALS.get('ingest:count:' + chain.id)) || '0', 10);
    const check = validateOffers(cat.offers, prevCount);
    if (!check.ok) {
      entry.problems = check.problems;
    } else {
      const fp = fingerprint(cat.offers);
      const prevFp = await env.DEALS.get(fpKey);
      if (prevFp === fp) {
        entry.result = 'skipped';
        entry.note = 'same catalogue as the last successful run';
      } else {
        const snap = (await env.DEALS.get(SNAPSHOT, 'json')) || { offers: [], sources: [] };
        const others = (snap.offers || []).filter((o) => o.store !== chain.id);
        const offers = others.concat(cat.offers);
        const data = {
          ...snap,
          generated_at: new Date().toISOString(),
          week_label: snap.week_label || weekLabel(new Date()),
          offers,
          counts: {
            total: offers.length,
            bim: offers.filter((o) => o.store === 'bim').length,
            sok: offers.filter((o) => o.store === 'sok').length,
          },
          sources: (snap.sources || []).filter((s) => s.store !== chain.id).concat([{ store: chain.id, name: chain.name, url: chain.source, status: 'ok', offers: cat.offers.length, catalog: cat.catalogueId }]),
        };
        await env.DEALS.put(SNAPSHOT, JSON.stringify(data));
        await env.DEALS.put(fpKey, fp);
        await env.DEALS.put('ingest:count:' + chain.id, String(cat.offers.length));
        entry.result = 'ok';
        entry.published = cat.offers.length;
        entry.counts = data.counts;
      }
    }
  } catch (e) {
    entry.problems = [String((e && e.message) || e).slice(0, 300)];
  }
  entry.duration_ms = Date.now() - started;
  await appendRun(env, entry);
  const log = await readLog(env);
  const st = (log.chains || []).filter((c) => c.chain !== chain.id).concat([{
    chain: chain.id, name: chain.name, source: chain.source, days: chain.days,
    last_ok_at: entry.result === 'ok' ? entry.at : ((log.chains || []).find((c) => c.chain === chain.id) || {}).last_ok_at || null,
    catalogue_id: entry.catalogue_id, count: entry.published || ((log.chains || []).find((c) => c.chain === chain.id) || {}).count || 0,
  }]);
  log.chains = st;
  await env.DEALS.put(LOG_KEY, JSON.stringify(log));
  return { ok: entry.result !== 'failed', ...entry };
}

// Which chains are due today and have not had a good run yet.
export async function dueChains(env, now = new Date()) {
  const log = await readLog(env);
  const today = iso(now);
  const paused = [];
  for (const c of Object.values(CHAINS)) if ((await env.DEALS.get('chain:paused:' + c.id)) === '1') paused.push(c.id);
  return Object.values(CHAINS).filter((c) => {
    if (paused.includes(c.id)) return false;
    if (!c.days.includes(now.getDay())) return false;
    const prev = (log.chains || []).find((x) => x.chain === c.id);
    return !(prev && prev.last_ok_at && String(prev.last_ok_at).slice(0, 10) === today);
  });
}

export async function runDue(env) {
  const due = await dueChains(env);
  const out = [];
  for (const c of due) out.push(await runChain(env, c.id));
  return out;
}
