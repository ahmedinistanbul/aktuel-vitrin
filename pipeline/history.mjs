// Reads the catalogues BİM still serves from its own site that started BEFORE the
// current week, and stores them as one file per catalogue under data/history/.
// Those files are the only source for the "price vs the last catalogue" line:
// we never infer an older price, and a product with no earlier record shows nothing.
// Run: node pipeline/history.mjs [--week-start 2026-12-14]

import { writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { bimTabGroups, parseBimCatalog, parseTrDateLabel } from './parse.mjs';
import { classifyBim } from './taxonomy.mjs';
import { BIM_URL, UA } from './fetch.mjs';

const args = process.argv.slice(2);
const argOf = (name, dflt) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : dflt;
};
const weekStart = argOf('week-start', '2026-12-14');

const getText = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr,en;q=0.8' } });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + url);
  return res.text();
};

mkdirSync('data/history', { recursive: true });

const html = await getText(BIM_URL);
const tabs = bimTabGroups(html).filter((t) => t.group === 'aktuel');
const past = [];
for (const tab of tabs) {
  const range = parseTrDateLabel(tab.label, weekStart);
  if (!range || range.start >= weekStart) continue;
  past.push({ tab, range });
}
console.log('tabs on the page:', tabs.map((t) => t.label).join(' | '));
console.log('past catalogues to read:', past.map((p) => p.range.start).join(', ') || 'none');

const written = [];
for (const { tab, range } of past) {
  const url = `${BIM_URL}?Bim_AktuelTarihKey=${tab.key}`;
  const body = await getText(url);
  const offers = parseBimCatalog(body, tab.key, tab.label, url, tab.group).map((o) => ({
    ...o,
    category: o.category || classifyBim(o.title, o.brand),
    valid: range,
    catalog: tab.label,
  }));
  const file = `data/history/bim-${range.start}.json`;
  writeFileSync(file, JSON.stringify({ store: 'bim', catalog: tab.label, valid: range, url, offers }, null, 0));
  written.push({ file, n: offers.length });
  console.log('wrote', file, offers.length, 'offers');
  await new Promise((r) => setTimeout(r, 700));
}

const files = existsSync('data/history') ? readdirSync('data/history').filter((f) => f.endsWith('.json')) : [];
console.log('history files now:', files.join(', ') || 'none');
console.log(written.length ? 'done' : 'nothing new to store');
