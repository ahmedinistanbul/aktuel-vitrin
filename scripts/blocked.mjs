// The chains we could not read this week, and the numbers to put on their page.
//
// Measured 25 Dec: karaca published nothing (30 read of the 4,575 its own catalogue
// states) and metro was off, and both answered 404 - so a shopper following last week's
// link was told the shop does not exist. It does; we are the ones who could not read it.
//
// The rule is history, not one run: a chain gets the notice when it published before and
// publishes nothing now. A chain we never published (hakmar, off since we started) is not
// a shop a shopper could have bookmarked, so it gets no page. The numbers come from
// whichever step recorded them - "publish-floor" carries "read 30 of 4575", the status
// line carries "karaca 30->0" - because no single step knows both.

const READ = /read (\d+) of (\d+)/;
const DROPPED = /(\d+) -> (\d+)/;
const PUBLISHED = /(\d+) published/;
const ON_SALE = /unchanged \((\d+) on sale\)/;

// Every "chain: note" pair in every step of every run, oldest first.
const notesOf = (run) => {
  const out = [];
  for (const step of (run && run.steps) || []) {
    const detail = String((step && step.detail) || '');
    for (const part of detail.split('|')) {
      // "blocked: karaca: read 30 of 4575 ..." - the step's own verdict wraps the chain's
      // line, so the pair is one level in.
      let text = part.trim();
      let m = text.match(/^([a-z0-9]+):\s*(.+)$/);
      if (!m) continue;
      if (/^(blocked|off|failed|dry)$/i.test(m[1])) {
        const inner = m[2].trim().match(/^([a-z0-9]+):\s*(.+)$/);
        if (inner) { out.push([inner[1], inner[2].trim()]); continue; }
      }
      out.push([m[1], m[2].trim()]);
    }
  }
  return out;
};

export const chainHistory = (runs = []) => {
  const h = new Map();
  for (const run of runs) {
    for (const [id, note] of notesOf(run)) {
      if (!h.has(id)) h.set(id, { notes: [], publishedBefore: false, read: null, stated: null });
      const e = h.get(id);
      e.notes.push(note);
      if (PUBLISHED.test(note) && Number(note.match(PUBLISHED)[1]) > 0) e.publishedBefore = true;
      if (ON_SALE.test(note) && Number(note.match(ON_SALE)[1]) > 0) e.publishedBefore = true;
      const r = note.match(READ);
      if (r) { e.read = Number(r[1]); e.stated = Number(r[2]); }
      const d = note.match(DROPPED);
      if (d && Number(d[1]) > 0) e.publishedBefore = true;
      if (d && e.stated === null) { e.read = Number(d[2]); e.stated = null; }
    }
  }
  return h;
};

export const blockedChains = ({ offers = [], chains = {}, runs = [] } = {}) => {
  const published = new Set(offers.map((o) => o.store));
  const history = chainHistory(runs);
  const out = [];
  for (const [id, h] of history) {
    if (published.has(id)) continue;
    if (!h.publishedBefore) continue;
    const cfg = chains[id] || {};
    if (!cfg.name && !cfg.source) continue;
    const substantive = [...h.notes].reverse().find((n) => !/^skipped/i.test(n)) || h.notes[h.notes.length - 1] || '';
    out.push({ id, name: cfg.name || id, note: substantive, read: h.read, stated: h.stated });
  }
  return out;
};
