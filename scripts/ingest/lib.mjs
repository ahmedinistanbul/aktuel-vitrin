// Shared plumbing for the per-chain ingest modules: validation, state, run log.
// A run is either ok (published), skipped (same catalogue as last time) or
// failed (validation or fetch problem) - silence must always mean "ran and fine".

import { readFileSync, writeFileSync, appendFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

export const PATHS = {
  offers: 'data/offers.json',
  log: 'data/ingest-log.jsonl',
  state: 'data/state',
  snapshots: 'data/snapshots',
};

export const readJson = (f, dflt = null) => {
  try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return dflt; }
};
export const writeJson = (f, v) => {
  mkdirSync(f.split('/').slice(0, -1).join('/') || '.', { recursive: true });
  writeFileSync(f, JSON.stringify(v));
};
export const stateFile = (chain) => `${PATHS.state}/${chain}.json`;
export const readState = (chain) => readJson(stateFile(chain), {});
export const writeState = (chain, v) => writeJson(stateFile(chain), v);

// A chain that fails twice in a row is not having a bad day, it is not working.
// carrefoursa published nothing for a week that way while every run called itself green,
// and farmasi sits in the site's store count with nothing behind it. The count lives in
// the chain's state so it survives the run; a good read clears it.
export const bumpFailure = (chainId, why) => {
  const st = readState(chainId);
  writeState(chainId, { ...st, failures: (st.failures || 0) + 1, last_failure_at: new Date().toISOString(), last_failure: String(why || '').slice(0, 200) });
};

export const failureCount = (chainId) => (readState(chainId).failures || 0);

// The reader fingerprint. A chain module that changes - a parser fixed, a field that
// used to be dropped - has to re-read its chain even when its state says it already
// merged today, or the fix sits in the repo while the site keeps the rows the old
// parser produced. cagri, 24 December: the discount reader shipped at 18:12 and the
// chain never re-read, because it had merged that morning.
//
// The hash covers the chain's own module, not lib.mjs. A hash over the shared helpers
// would mark every chain due on any helper edit and turn one fix into a re-read of all
// thirty. When a shared change really does need every chain read again, bump
// READER_VERSION here: that one line is the deliberate decision, not a side effect.
export const READER_VERSION = 1;

export function readerHash(chainId) {
  try {
    return createHash('sha256')
      .update(readFileSync(`scripts/ingest/chains/${chainId}.mjs`))
      .update('|' + READER_VERSION)
      .digest('hex').slice(0, 16);
  } catch { return null; }
}

// Missing is not changed. A cleared state, or a chain that has not been read since this
// key existed, has no reader to compare: reading that as "the reader changed" would
// make one state clear re-read every chain at once.
export function readerDueFrom(stored, current) {
  if (!stored || !current) return false;
  return stored !== current;
}

export function readerDue(chainId) {
  const st = readState(chainId);
  const current = readerHash(chainId);
  return { due: readerDueFrom(st && st.reader, current), reader: current, stored: (st && st.reader) || null };
}

// One definition of "still on sale", shared by the ingest and the build, so the
// snapshot, the KV state and the built pages cannot describe different sets.
// A catalogue window that has ended is not an offer any more.
// The Istanbul calendar day, read with Intl rather than by shifting a Date: the
// old form depended on the box's own timezone and could name the wrong day.
const IST_DAY_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' });
export const istToday = (d = new Date()) => IST_DAY_FMT.format(d);
export const stillOnSale = (offers, today = istToday()) =>
  (offers || []).filter((o) => !(o.valid && o.valid.end && o.valid.end < today));

export const fingerprint = (offers) => {
  const parts = offers.map((o) => `${o.id}:${o.price}:${o.old_price || ''}`).sort();
  return createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 16);
};

// The price fingerprint cannot see a picture, and that cost a week of blank cards.
// Koctas was re-read on 24 Dec with 47 product photos it had not carried on 22 Dec, at
// the same ids and the same prices: the run called the catalogue unchanged, and the
// photos never reached the site, so 48 offers sat on the neutral tile until someone
// counted them by hand. A gain in pictures is always worth a publish; a picture that
// moves to another address is not a change, which is why this counts pictures rather
// than comparing their URLs.
export const picturesGained = (live, published) =>
  (live || []).filter((o) => o && o.image).length > (published || []).filter((o) => o && o.image).length;

// Every rule here exists because a broken parse must never reach the site.
// A chain's floor comes from data/chains.json; a small chain that publishes 12
// real offers is allowed a floor of 10, and the count stays in the run log.
export function minProductsFor(chainId, dflt = 20) {
  try {
    const cfg = JSON.parse(readFileSync('data/chains.json', 'utf8'))[chainId] || {};
    return Number.isFinite(cfg.min_products) ? cfg.min_products : dflt;
  } catch { return dflt; }
}

// A price ceiling per chain, not one number for everyone. A supermarket's dearest
// item and an electronics store's are not the same: a flat 100000 was dropping real
// rows (a 124,499 TL phone, a 180,899 TL television). It stays a ceiling, so a parse
// that turns "12,449.00" into 1244900 is still refused, and every refusal is logged
// with the store, the price and the product name.
// A ceiling is a parse guard, not a price opinion: a row priced in kurus arrives a
// hundred times too big. The appliance chains sell real products above the 100,000 TL
// default - Vestel's largest refrigerator reads 150,599 and Arcelik's 181,199 on 27 Dec -
// so their ceiling sits above the catalogue instead of deleting nine and thirteen rows.
export const PRICE_CEILING = { teknosa: 500000, vatan: 500000, ikea: 150000, vestel: 300000, arcelik: 300000 };
export const DEFAULT_PRICE_CEILING = 100000;
export const ceilingFor = (chain) => PRICE_CEILING[chain] || DEFAULT_PRICE_CEILING;

// A chain that says partial_ok publishes whatever its read produced, even a short
// one, and the counts travel with it. The floor and the against-last-read drop rule
// are the two gates that turn a thin read into no read at all; for an OCR catalogue
// a thin read is the honest result (most pages cannot be paired), so both stand down.
// Every structural check still runs: an empty catalogue, a row without a name or a
// price, a duplicate id and a price over the ceiling are refused as before.
export function partialOkFor(chainId) {
  try {
    const cfg = JSON.parse(readFileSync('data/chains.json', 'utf8'))[chainId] || {};
    return cfg.partial_ok === true;
  } catch { return false; }
}

// A name is a name at any length. Turkish product names run to two letters - "Un"
// (flour), "Su" (water) - and on 27 Dec 2026 one BİM card whose own title is "Un" held
// that whole chain back for six runs, because the rule here counted anything shorter
// than three characters as a bad name. Only a blank name is unusable: such a row
// cannot be shown to a shopper, so it is dropped and counted, and the chain publishes
// the rest. What still fails a chain is a read that lost a lot of names at once, since
// that is a parser that broke rather than a card the chain published.
const noNameLimit = (total) => Math.max(5, Math.ceil(total * 0.02));

export function validate(chain, offers, prev, minProducts = 20, opts = {}) {
  const partial = opts.partialOk !== undefined ? opts.partialOk : partialOkFor(chain);
  const problems = [];
  if (!Array.isArray(offers) || !offers.length) problems.push('no products parsed');
  const list = offers || [];
  const named = [];
  let dropped = 0;
  for (const o of list) {
    if (!o.title || !String(o.title).trim()) { dropped++; continue; }
    named.push(o);
  }
  if (dropped) {
    // The caller publishes the array it handed in, so the nameless rows leave it here.
    list.length = 0;
    list.push(...named);
    const limit = noNameLimit(named.length + dropped);
    console.log(`${chain}: dropped ${dropped} row(s) with no name, of ${named.length + dropped} read (limit ${limit})`);
    if (dropped > limit) {
      problems.push(`${chain}: ${dropped} of ${named.length + dropped} rows carry no name (limit ${limit}) - the read is broken, not one card`);
    }
  }
  const ids = new Set();
  let dupes = 0;
  let badPrice = 0;
  let badOld = 0;
  for (const o of named) {
    if (!o.id || ids.has(o.id)) dupes++;
    ids.add(o.id);
    if (!(typeof o.price === 'number') || !isFinite(o.price) || o.price <= 0 || o.price > ceilingFor(chain)) badPrice++;
    if (o.old_price != null && (!isFinite(o.old_price) || o.old_price < o.price)) badOld++;
  }
  if (dupes) problems.push(`${dupes} duplicate or missing ids`);
  if (badPrice) problems.push(`${badPrice} prices out of range`);
  if (badOld) problems.push(`${badOld} old prices below the new price`);
  if (!partial && named.length < minProducts) problems.push(`only ${named.length} products, under the ${minProducts} minimum for this chain`);
  // Compare like with like: parsed counts against parsed counts. Older state files
  // kept one count and it was the parsed number, so they still compare correctly.
  const prevParsed = prev ? (prev.parsed_count || prev.count || 0) : 0;
  // A chain that states its own total is judged against that total by the completeness
  // gate, not against yesterday's count: Macrocenter's seasonal list runs 943 one week
  // and 683 the next, and comparing to the old count rejected a read that was whole.
  // Without a stated total the old rule stands, at a 40% tolerance.
  //
  // A read that walked the source's own pages to their end is whole whatever its size, and
  // the reader says so in opts.wholeWalk: how many pages it walked, how many cards the
  // pages rendered, and how many of them it parsed. Mopaş on 2 Jan is the case - the
  // discounted listing genuinely held 172 products against 618 on 27 Dec, because the
  // holiday discounts had ended, and the 40% rule read a real seasonal shrink as a broken
  // parser and kept three-day-old prices on the site. The drop is still logged, so a chain
  // that halves is visible; what the reader's own page walk proves is that the walk was
  // not cut short, and a parser that broke shows up as cards rendered and not parsed, which
  // is what opts.wholeWalk refuses to vouch for.
  const wholeWalk = opts.wholeWalk && opts.wholeWalk.pages > 0
    && opts.wholeWalk.cards > 0
    && opts.wholeWalk.parsed >= Math.floor(opts.wholeWalk.cards * 0.9);
  if (!partial && !opts.advertised && prevParsed && named.length < prevParsed * 0.6) {
    const drop = `product count dropped ${Math.round((1 - named.length / prevParsed) * 100)}% (${prevParsed} -> ${named.length})`;
    if (wholeWalk) {
      console.log(`${chain}: ${drop} - accepted, the read walked ${opts.wholeWalk.pages} page(s) to their end and parsed ${opts.wholeWalk.parsed} of ${opts.wholeWalk.cards} card(s)`);
    } else {
      problems.push(drop);
    }
  }
  return { ok: problems.length === 0, problems, dropped };
}


// A catalogue is only published whole. The chain tells us how many products it
// lists; we count what we parsed, what is still on sale, and what we published, and
// the run fails when the published count is short of the chain's own number beyond
// a small tolerance. A chain that publishes no total is logged as unknown, never
// silently passed as complete.
export function completeness({ chain, advertised, parsed, live, published, fetched = null, tolerance = 0.05 }) {
  if (!advertised || !Number.isFinite(advertised)) {
    return { ok: true, known: false, reason: 'chain publishes no total' };
  }
  const expected = advertised;
  // Compare like with like, at the stage the source's number describes: its total is the
  // number of cards on its pages, so the honest comparison is the cards this read fetched,
  // before dedupe. Measured 30 Dec on macrocenter: 465 cards over 16 of 16 pages against
  // an advertised 469, which is a whole read; those 465 cards dedupe to 327 distinct
  // offers, and comparing 327 against 469 would fail every run and leave the dead rows
  // published forever. Chains that record no card count keep the published comparison.
  const basis = fetched != null && fetched > 0 ? 'fetched' : 'published';
  const got = basis === 'fetched' ? fetched : (published != null ? published : live);
  const short = expected - got;
  const limit = Math.max(5, Math.round(expected * tolerance));
  if (short > limit) {
    return { ok: false, known: true, expected, got, basis, short, expired: parsed - live, reason: `${got} of ${expected} ${basis} (${short} short, tolerance ${limit})` };
  }
  return { ok: true, known: true, expected, got, basis, short, expired: parsed - live };
}


// Publishing less than what is already live must never happen silently: a chain's
// count dropping materially is either a deliberate decision or a broken run, and
// the run has to say which. This is the completeness gate one level up.
export function dropCheck(liveCounts, newCounts, { tolerance = 0.05, floor = 3 } = {}) {
  const drops = [];
  for (const [store, was] of Object.entries(liveCounts || {})) {
    const now = newCounts[store] || 0;
    if (!was) continue;
    const lost = was - now;
    if (lost > Math.max(floor, Math.round(was * tolerance))) drops.push({ store, was, now, lost });
  }
  return { ok: drops.length === 0, drops };
}

export function logRun(entry) {
  mkdirSync('data', { recursive: true });
  appendFileSync(PATHS.log, JSON.stringify(entry) + '\n');
}

// The run history is the pipeline's own log. data/ingest-log.jsonl belongs to the
// retired ingest runner: it stopped at 2026-12-17T00:28 and reading it made the
// status claim the pipeline had stopped there while it kept publishing.
const RUN_LOG = 'data/pipeline-runs.jsonl';
export function lastRuns(limit = 40) {
  if (!existsSync(RUN_LOG)) return [];
  const lines = readFileSync(RUN_LOG, 'utf8').trim().split('\n').filter(Boolean);
  return lines.slice(-limit).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

// A chain is due when today is one of its publication days and it has not had a
// successful run since midnight. Nothing is inferred about catalogues we cannot see.
// A publication day is a Turkish calendar day. The box and the runners keep UTC,
// and between 21:00 and 24:00 UTC it is already tomorrow in Istanbul, so both the
// weekday and the "ran today" comparison have to be read in Istanbul time or a
// chain that published after midnight reads as not having run, and a Wednesday
// catalogue reads as Tuesday's.
// The time a chain's own data file says it was read, or null for a live chain.
export function chainReadAt(chain) {
  const raw = readJson(`data/${chain.id}.json`, null);
  const at = raw && raw.read_at ? new Date(raw.read_at) : null;
  return at && !Number.isNaN(at.getTime()) ? at : null;
}

export function isDue(chain, now = new Date()) {
  const ist = new Date(now.toLocaleString('en-US', { timeZone: 'Europe/Istanbul' }));
  const dow = ist.getDay();
  const today = istToday(now);
  const st = readState(chain.id);
  const mergedAt = st.last_ok_at ? new Date(st.last_ok_at) : null;
  const ranToday = mergedAt ? istToday(mergedAt) === today : false;
  const isDay = chain.days.includes(dow);
  // A read newer than the last merge is work still owed, even on a day the chain
  // already merged once: otherwise a 04:43 read after a 00:09 merge waits a day.
  const readAt = chainReadAt(chain);
  const pendingRead = !!(readAt && mergedAt && readAt > mergedAt);
  // A reader that changed since the last merge is work owed for the same reason a
  // newer read is: the rows on the site were produced by code that no longer exists.
  const readerChanged = readerDueFrom(st.reader, readerHash(chain.id));
  return { due: (isDay && !ranToday) || pendingRead || readerChanged, isDay, ranToday, pendingRead, readerChanged, readAt: readAt ? readAt.toISOString() : null };
}

// How a run appears in the status history. The outcome is decided by the steps,
// not by a flag that is still false when the status is built: a run whose entry is
// written before its verdict reads "failed" on a green run, which is the same lie
// as leaving it out.
// Same rule as the pipeline's own clip: cut on a word boundary, say it was cut.
function clip(text, max) {
  const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const head = s.slice(0, max);
  const cut = head.lastIndexOf(' ');
  return (cut > max * 0.6 ? head.slice(0, cut) : head).replace(/[\s,;:.\-]+$/, '') + '\u2026';
}

export function runForStatus(r) {
  const steps = (r && r.steps) || [];
  const failed = steps.filter((x) => x && x.result === 'failed');
  // Only a failed step makes a run failed. `ok` is false until the run ends, so
  // trusting it here labelled every in-flight green run as failed; and a real
  // failure always leaves a failed step behind, because step() records it before
  // it rethrows.
  const bad = failed.length > 0;
  return {
    at: (r && r.at) || null,
    chain: 'pipeline',
    result: bad ? 'failed' : 'ok',
    dry: Boolean(r && r.dry),
    // These two were literals: parsed was the word "parsed" and published was always an
    // empty string, so every run in the log showed "0 published" and the panel looked like
    // a pipeline that had never published anything. The build step's own line carries the
    // catalogue total ("N pages, M offers"); that is a measured number, so it is read back
    // here. When there is no such step the field is null, and the table says so instead of
    // printing a zero that was never measured.
    parsed: typeof (r && r.parsed) === 'number' ? r.parsed : null,
    published: (() => {
      if (r && typeof r.published === 'number') return r.published;
      for (const x of steps) {
        const m = /(\d[\d,]*)\s+pages,\s+(\d[\d,]*)\s+offers/.exec(String((x && x.detail) || ''));
        if (m) return Number(m[2].replace(/,/g, ''));
      }
      return null;
    })(),
    duration_ms: (r && r.duration_ms) || null,
    problems: failed.map((x) => clip(`${x.step}: ${x.detail || ''}`, 200)),
    // The table shows the short line; the full cause is here, in the same status
    // write, for anyone who needs to cite it.
    ...(failed.some((x) => x.detail_full)
      ? { problems_full: failed.map((x) => `${x.step}: ${clip(x.detail_full || x.detail || '', 4000)}`) }
      : {}),
  };
}
