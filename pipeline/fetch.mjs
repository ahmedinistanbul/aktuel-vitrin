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
  const today = iso(opts.today ?? new Date());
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
    let sokCount = 0;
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
      if (totalPages && p >= totalPages) { pages = p; await sleep(delay); break; }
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
    }
    sources.push({ store: 'sok', name: 'Şok', url: SOK_URL, status: sokCount ? 'ok' : 'empty', catalog: 'Haftanın Fırsatları', pages, total_pages: totalPages, advertised, duplicate_links: linkTotal - allLinks.size, offers: sokCount });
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
  return {
    generated_at: now.toISOString(),
    week_label: weekLabel(now),
    sources,
    counts: {
      total: offers.length,
      bim: offers.filter((o) => o.store === 'bim').length,
      sok: offers.filter((o) => o.store === 'sok').length,
      bizimtoptan: offers.filter((o) => o.store === 'bizimtoptan').length,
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
