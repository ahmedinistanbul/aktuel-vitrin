// A hold is a pause with an end.
//
// Written 21 Dec 2026 for macrocenter: that morning's read returned 468 against 943
// published and the drop was unexplained, so the 19 Dec catalogue stayed on the site with
// a reason beside it. It was the right call that morning and the wrong one by 23 Dec,
// because nothing in it could expire. The pipeline re-imposed it on every run and printed
// "macrocenter already 943" for eleven days - a green line describing a hold, not a read -
// while the store page said nothing at all, because its bar only speaks on a chain's own
// due day and macrocenter is read Mondays and Thursdays.
//
// A hold now ends in the two ways the evidence can end it, and both are decided here so
// the pipeline, the build and the status feed cannot disagree:
//
//   superseded  data/drop-allow.json carries a reviewed sentence for the same chain, dated
//               on or after the day the hold was taken. The drop is explained, so the
//               premise of the hold ("nobody can explain this") is gone. Measured 27 Dec:
//               the 394 missing rows were checked one by one and the decision to publish
//               the 549 was written - and the 21 Dec hold went on overriding it for three
//               days, because no code path ever read the two files together.
//   expired     the rows being served are older than the same limit the freshness gate
//               uses for that chain (cadenceHours x LIMIT). A hold cannot outlive the
//               evidence that justified it. After expiry the read is published and the
//               drop is judged by the floor guard, which is a question for a person:
//               holding again on the same evidence is how eleven days happened.
//
// The file is never deleted by code: it is the record of why a chain served what it
// served. A person removes it after answering the question it carries.
import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { cadenceHours, LIMIT } from './freshness-gate.mjs';

const HOLD_FILE = /\.json(\.gz)?(\.b64)?$/;
const isoDay = (v) => String(v || '').slice(0, 10);

export function readHolds(root = '.') {
  let files = [];
  try { files = readdirSync(root + '/data/hold').filter((f) => HOLD_FILE.test(f)); } catch { return []; }
  const out = [];
  for (const f of files) {
    try {
      let buf = readFileSync(root + '/data/hold/' + f);
      // The web editor can only write text, so the hold travels as base64 of the gzipped
      // JSON: still one file, still reviewable, and no binary in the history.
      if (f.endsWith('.b64')) buf = Buffer.from(buf.toString('utf8').replace(/\s+/g, ''), 'base64');
      const hold = JSON.parse((f.includes('.gz') ? gunzipSync(buf) : buf).toString('utf8'));
      if (!hold || !hold.store || !Array.isArray(hold.offers) || !hold.offers.length) { out.push({ file: f, store: null, error: 'not a hold: no store or no offers' }); continue; }
      out.push({ file: f, store: hold.store, reason: hold.reason || null, held_at: hold.held_at || null, last_ok_at: hold.last_ok_at || null, offers: hold.offers, count: hold.offers.length });
    } catch (e) { out.push({ file: f, store: null, error: String((e && e.message) || e).slice(0, 160) }); }
  }
  return out;
}

// The gate's own limit, not a second opinion: a hold that outlived the freshness promise
// is a chain serving prices the pipeline would already fail a run for.
export const holdLimitHours = (days) => Math.round(cadenceHours(days) * LIMIT * 10) / 10;

export function holdVerdict({ hold, days = [], dropAllow = null, now = new Date() }) {
  const since = hold.held_at || hold.last_ok_at || null;
  const t = since ? new Date(since).getTime() : NaN;
  const age_h = Number.isNaN(t) ? null : Math.round(((now.getTime() - t) / 3600000) * 10) / 10;
  const limit_h = holdLimitHours(days);
  const review = dropAllow && dropAllow.chains ? dropAllow.chains[hold.store] : null;
  // A review that predates the hold answers a different read: the hold was taken because
  // that review's evidence was not enough, so only a review dated on or after the hold
  // can supersede it.
  if (review && review.reason && review.checked_at && since && isoDay(review.checked_at) >= isoDay(since)) {
    return { applies: false, kind: 'superseded', age_h, limit_h, review };
  }
  if (age_h !== null && age_h > limit_h) return { applies: false, kind: 'expired', age_h, limit_h };
  return { applies: true, kind: 'held', age_h, limit_h };
}

export function holdsByStore({ chains = {}, dropAllow = null, root = '.', now = new Date() } = {}) {
  const out = new Map();
  for (const hold of readHolds(root)) {
    if (!hold.store) { out.set('?' + hold.file, { hold, verdict: { applies: false, kind: 'unreadable', age_h: null, limit_h: null } }); continue; }
    const days = ((chains[hold.store] || {}).days || []).slice();
    out.set(hold.store, { hold, verdict: holdVerdict({ hold, days, dropAllow, now }) });
  }
  return out;
}

export function holdLine({ hold, verdict }) {
  if (verdict.kind === 'unreadable') return `${hold.file}: unreadable - ${hold.error}`;
  const since = isoDay(hold.last_ok_at || hold.held_at);
  if (verdict.kind === 'superseded') return `${hold.store}: hold superseded by the reviewed drop (checked ${isoDay(verdict.review.checked_at)}) - publishing the read`;
  if (verdict.kind === 'expired') return `${hold.store}: hold expired after ${Math.round(verdict.age_h)}h (limit ${verdict.limit_h}h) - publishing the read`;
  return `${hold.store}: held since ${since}, ${hold.count} offers (${Math.round(verdict.age_h || 0)}h of ${verdict.limit_h}h)`;
}
