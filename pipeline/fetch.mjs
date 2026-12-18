// Collect this week's Turkish supermarket catalogue offers from the chains' own sites.
// Run: node pipeline/fetch.mjs [--out data/offers.json] [--max-sok-pages 16]

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { bimTabGroups, parseBimCatalog, parseSokList, sokProductLinks, parseTrDateLabel, parseBizimToptan } from './parse.mjs';
import { SOK_CATEGORY_IDS, classifyBim } from './taxonomy.mjs';

export const UA = 'AktuelVitrinBot/1.0 (+weekly catalogue reader; contact: ahmedinistanbul@gmail.com)';
export const BIM_URL = 'https://www.bim.com.tr/Categories/100/aktuel-urunler.aspx';
export const SOK_URL = 'https://www.sokmarket.com.tr/indirimli-urunler-cms-pl1';
export const BT_URL = 'https://www.bizimtoptan.com.tr/gorulmemis-firsatlar';
export const BT_URL2 = 'https://www.bizimtoptan.com.tr/gida-disi/firsat-urunleri';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (d) => d.toISOString().slice(0, 10);
// A catalogue day is a Turkish day. In UTC, everything between midnight and 03:00
// Istanbul belongs to the previous date, so an offer that expired yesterday still
// counts as live for those three hours and a read at 02:40 is filed as the day
// before. Built from formatToParts rather than a locale's own order: on a small-ICU
// Node, en-CA returns 12/18/2026, which would parse as nothing and silently make
// freshness under-report.
export const istDay = (d = new Date()) => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const get = (k) => (p.find((x) => x.type === k) || {}).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
};
// A timestamp that will not parse gives null, not an exception: one bad last_ok_at
// must degrade one row, never stop a build.
export const istDayOf = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? null : istDay(d); };
const addDays = (isoDate, n) => iso(new Date(new Date(isoDate + 'T00:00:00Z').getTime() + n * 864e5));

async function getText(url, tries = 2) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, 'Accept-Language': 'tr,en;q=0.8', Accept: 'text/html,application/xhtml+xml' },
        // A chain that hangs must not hold the whole pipeline open.
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.text();
    } catch (e) {
      if (i === tries - 1) throw e;
      await sleep(1500);
    }
  }
}

export async function collect(opts = {}) {
  const only = opts.stores ? new Set(opts.stores) : null;
  const want = (id) => !only || only.has(id);
  const maxSokPages = opts.maxSokPages ?? 80;
  const delay = opts.delay ?? 500;
  const today = opts.today ?? istDay();
  const sources = [];
  const offers = [];
  const seen = new Set();

  // ---- BİM: current wave + live discount campaigns + home-delivery of the day ----
  if (want('bim')) try {
    const home = await getText(BIM_URL);
    const tabs = bimTabGroups(home).map((t) => ({ ...t, win: parseTrDateLabel(t.label, today) })).filter((t) => t.win);
    const aktuel = tabs.filter((t) => t.group === 'aktuel' && t.win.start <= addDays(today, 2)).sort((a, b) => (a.win.start < b.win.start ? 1 : -1));
    const current = aktuel.filter((t) => t.win.start <= today)[0];
    const upcoming = aktuel.filter((t) => t.win.start > today);
    const ranges = tabs.filter((t) => t.group === 'indirim' && t.win.start <= today && t.win.end >= today);
    const eveTeslim = tabs.filter((t) => t.group === 'eveteslim' && t.win.start <= today && t.win.end >= today);
    const picked = [current, ...upcoming.slice(0, 1), ...ranges, ...eveTeslim].filter(Boolean);
    let bimCount = 0;
    let bimCards = 0;
    const catalogs = [];
    for (const t of picked) {
      const url = `${BIM_URL}?top=1&Bim_AktuelTarihKey=${t.key}`;
      try {
        const html = await getText(url);
        const list = parseBimCatalog(html, t.key, t.label, url, t.group);
        bimCards += (html.match(/<div class="product col-xl-3/g) || []).length;
        for (const o of list) {
          if (seen.has(o.id)) continue;
          seen.add(o.id);
          o.category = classifyBim(o.title, o.brand);
          o.valid = t.win;
          offers.push(o);
          bimCount++;
        }
        catalogs.push({ key: t.key, label: t.label, group: t.group, valid: t.win, offers: list.length });
      } catch (e) {
        catalogs.push({ key: t.key, label: t.label, group: t.group, valid: t.win, offers: 0, error: String(e.message || e) });
      }
      await sleep(delay);
    }
    sources.push({ store: 'bim', cards: bimCards, name: 'BİM', url: BIM_URL, status: bimCount ? 'ok' : 'empty', catalogs, offers: bimCount });
  } catch (e) {
    sources.push({ store: 'bim', cards: bimCards, name: 'BİM', url: BIM_URL, status: 'failed', error: String(e.message || e), offers: 0 });
  }

  // ---- Şok: its own category pages for category names, then the week's deals list ----
  if (want('sok')) try {
    const catMap = new Map();
    for (const [id, slug] of Object.entries(SOK_CATEGORY_IDS)) {
      for (let p = 1; p <= 2; p++) {
        try {
          const html = await getText(`${SOK_URL}?kategori=${id}&page=${p}`);
          const links = sokProductLinks(html);
          if (!links.length) break;
          for (const l of links) if (!catMap.has(l)) catMap.set(l, slug);
        } catch { break; }
        await sleep(delay);
      }
    }
    let sokCount = 0;  // reassigned to 0 when the chain fails the completeness check
    let pages = 0;
    let advertised = null;
    let totalPages = null;
    let linkTotal = 0;
    const allLinks = new Set();
    for (let p = 1; p <= maxSokPages; p++) {
      let html;
      try {
        html = await getText(`${SOK_URL}?page=${p}`);
      } catch { break; }
      // The chain publishes its own totals in the page payload: read them, so the
      // loop follows the catalogue to its real end instead of a page ceiling, and
      // so the run can prove it reached it.
      if (p === 1) {
        // The payload is JSON inside the HTML, so the quotes arrive escaped.
        const tot = html.match(/\\?"totalElements\\?"\s*:\s*(\d+)/);
        const tp = html.match(/\\?"totalPages\\?"\s*:\s*(\d+)/);
        if (tot) advertised = Number(tot[1]);
        if (tp) totalPages = Number(tp[1]);
      }
      const links = sokProductLinks(html);
      linkTotal += links.length;
      const fresh = links.filter((l) => !allLinks.has(l));
      if (!fresh.length) break;
      // The last page is parsed before the walk stops. The stop used to sit above
      // this loop, so the final page's links were counted but its products were
      // never read: on 17 Dec that was the whole last page, 21 of the 558 the chain
      // advertised, and the gap was recorded as "duplicate links" because those
      // links were in linkTotal and never in allLinks.
      for (const o of parseSokList(html)) {
        if (seen.has(o.id)) continue;
        seen.add(o.id);
        const path = o.url.replace('https://www.sokmarket.com.tr', '');
        const mapped = catMap.get(path);
        o.category = mapped && mapped !== 'other' ? mapped : classifyBim(o.title, '');
        o.valid = null;
        offers.push(o);
        sokCount++;
      }
      fresh.forEach((l) => allLinks.add(l));
      pages = p;
      await sleep(delay);
      if (totalPages && p >= totalPages) break;
    }
    // The chain publishes its own total in the listing payload, so a walk that ends
    // below it has missed products. That is a failure of this chain, not a number to
    // record and move past: the run keeps the previous snapshot and the alert names
    // the gap. A chain that advertises more than it serves fails loudly too, because
    // the advertised number is what a buyer was promised.
    // One or two short is a live listing moving under the walk: publish, and say so
    // loudly in the run log and the source row. Three or more is products genuinely
    // missing, and that fails the chain rather than shipping a short catalogue.
    const shortfall = advertised ? advertised - sokCount : 0;
    if (shortfall > 0) console.warn(`sok: ${shortfall} short of the ${advertised} the chain advertises (read ${allLinks.size})`);
    if (shortfall > 2) {
      for (let i = offers.length - 1; i >= 0; i--) {
        if (offers[i].store === 'sok') { seen.delete(offers[i].id); offers.splice(i, 1); }
      }
      sokCount = 0;
      sources.push({ store: 'sok', name: 'Şok', url: SOK_URL, status: 'failed', catalog: 'Haftanın Fırsatları', pages, total_pages: totalPages, advertised, read: allLinks.size, offers: 0, error: `advertised ${advertised} products, the walk read ${allLinks.size}; ${shortfall} missing` });
    } else {
      sources.push({ store: 'sok', name: 'Şok', url: SOK_URL, status: sokCount ? 'ok' : 'empty', catalog: 'Haftanın Fırsatları', pages, total_pages: totalPages, advertised, read: allLinks.size, shortfall, warning: shortfall > 0 ? `read ${allLinks.size} of ${advertised} advertised` : undefined, duplicate_links: linkTotal - allLinks.size, offers: sokCount });
    }
  } catch (e) {
    sources.push({ store: 'sok', name: 'Şok', url: SOK_URL, status: 'failed', error: String(e.message || e), offers: 0 });
  }

  // ---- Bizim Toptan ----
  if (want('bizimtoptan')) try {
    let btCount = 0;
    let btCards = 0;
    for (const u of [BT_URL, BT_URL2]) {
      try {
        const html = await getText(u);
        btCards += (html.match(/data-enhanced-productclick=/g) || []).length;
        for (const o of parseBizimToptan(html, u)) {
          if (seen.has(o.id)) continue;
          seen.add(o.id);
          o.category = classifyBim(o.title, o.brand);
          o.valid = null;
          offers.push(o);
          btCount++;
        }
      } catch { /* keep the other page */ }
      await sleep(delay);
    }
    sources.push({ store: 'bizimtoptan', cards: btCards, duplicate_cards: Math.max(0, btCards - btCount), name: 'Bizim Toptan', url: BT_URL, status: btCount ? 'ok' : 'empty', offers: btCount });
  } catch (e) {
    sources.push({ store: 'bizimtoptan', name: 'Bizim Toptan', url: BT_URL, status: 'failed', error: String(e.message || e), offers: 0 });
  }

  const now = new Date();
  // One number per chain, the one the site will show: a source row written from the
  // fetch said 223 for BİM while the counts beside it said 216, because the fetch
  // counts offers before the expired ones are dropped. Both now come from the same
  // post-expiry set, so the row and the counts cannot disagree.
  const todayIso = istDay(now);
  const live = offers.filter((o) => !(o.valid && o.valid.end && o.valid.end < todayIso));
  const liveByStore = {};
  for (const o of live) liveByStore[o.store] = (liveByStore[o.store] || 0) + 1;
  for (const row of sources) {
    if (row && row.store) {
      row.offers_read = row.offers;
      row.offers = liveByStore[row.store] || 0;
    }
  }
  return {
    generated_at: now.toISOString(),
    week_label: weekLabel(now),
    sources,
    counts: {
      total: live.length,
      bim: liveByStore.bim || 0,
      sok: liveByStore.sok || 0,
      bizimtoptan: liveByStore.bizimtoptan || 0,
      happy: liveByStore.happy || 0,
    },
    offers,
  };
}

// "14–20 Aralık 2026" for the ISO week of d (Mon–Sun)
export function weekLabel(d) {
  const dt = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = (dt.getUTCDay() + 6) % 7;
  const mon = new Date(dt.getTime() - day * 864e5);
  const sun = new Date(mon.getTime() + 6 * 864e5);
  const mo = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const f = (x) => `${x.getUTCDate()} ${mo[x.getUTCMonth()]}`;
  const range = mon.getUTCMonth() === sun.getUTCMonth() ? `${mon.getUTCDate()}–${f(sun)}` : `${f(mon)} – ${f(sun)}`;
  return `${range} ${sun.getUTCFullYear()}`;
}

// ---- CLI ----
const isMain = process.argv[1] && process.argv[1].endsWith('fetch.mjs');
if (isMain) {
  const arg = (name, def) => {
    const i = process.argv.indexOf('--' + name);
    return i > -1 ? process.argv[i + 1] : def;
  };
  const out = arg('out', 'data/offers.json');
  const maxSokPages = parseInt(arg('max-sok-pages', '16'), 10);
  const data = await collect({ maxSokPages });
  // A chain that lists the same product twice at the same price has one offer, not
  // two: three identical cards in a row on the home page came from exactly that.
  // The first row is kept and the drop is printed, never silent.
  {
    const seen = new Set(); const keep = [];
    for (const o of data.offers) {
      const k = `${o.store}|${String(o.title || '').trim().toLowerCase()}|${Number(o.price)}`;
      if (seen.has(k)) continue;
      seen.add(k); keep.push(o);
    }
    const dropped = data.offers.length - keep.length;
    if (dropped) console.log('dedupe: dropped', dropped, 'repeated rows (same shop, title and price)');
    data.offers = keep;
    if (data.counts) for (const k of Object.keys(data.counts)) if (k !== 'total') data.counts[k] = keep.filter((o) => o.store === k).length;
    if (data.counts) data.counts.total = keep.length;
  }
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(data, null, 1));
  console.log('sources:', JSON.stringify(data.sources.map((s) => ({ store: s.store, status: s.status, offers: s.offers, pages: s.pages, catalogs: s.catalogs && s.catalogs.map((c) => `${c.label}:${c.offers}`) }))));
  console.log('counts:', JSON.stringify(data.counts), 'week:', data.week_label);
}
