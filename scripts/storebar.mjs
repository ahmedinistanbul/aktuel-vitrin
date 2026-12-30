// When a store page has to tell the visitor that its prices are not today's.
//
// Measured on 29 Dec 2026: /store/arcelik/ showed 1,568 offers at 28 Dec prices with no
// notice, because the chain's state file said it had been read that morning - a merge can
// carry yesterday's rows forward without re-reading them, so the state dates the merge and
// not the price. The rule here uses the date on the prices themselves.
//
// A chain is told off only on a day it was due to be read: a weekly chain is silent the
// other six days, because nothing was expected then and its prices are as fresh as they get.
//
// Two cases break the "only on a due day" rule, and both were measured on 30 Dec 2026:
//   held   a chain whose newer read is on hold is not going to be read on its own until
//          somebody answers the question, so its page says the date on the prices every
//          day. macrocenter served 19 Dec prices for eleven days and said nothing.
//   empty  a chain that dropped to no offers at all left a blank grid: the page must name
//          the last successful read instead of showing nothing.
//
// Returns null when there is nothing to say, otherwise { day, kind }:
//   kind 'never'  - the chain has never been read, so no date can be named
//   kind 'dated'  - the newest price is from `day` and today's read has not landed
//   kind 'empty'  - the chain has no prices at all; `day` is its last successful read
import { cadenceHours, LIMIT } from './freshness-gate.mjs';

const IST_DAY = (v) => {
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
};

const IST_WEEKDAY = (v) => {
  const day = IST_DAY(v);
  if (!day) return null;
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

export function storeBar({ chainDays = [], generatedAt, priceReadAt = null, neverRead = false, heldSince = null, lastReadAt = null }) {
  if (neverRead) return { kind: 'never', day: null };
  const heldDay = heldSince ? IST_DAY(heldSince) : null;
  // A hold is a decision, not a delay: the visitor is told every day, on the chain's own
  // schedule or not.
  if (heldDay) return { kind: 'dated', day: heldDay };
  const lastDay = lastReadAt ? IST_DAY(lastReadAt) : null;
  if (!priceReadAt && lastDay) return { kind: 'empty', day: lastDay };
  const today = IST_DAY(generatedAt);
  const pricesDay = priceReadAt ? IST_DAY(priceReadAt) : null;
  if (!today || !pricesDay) return null;
  if (pricesDay === today) return null;
  const wd = IST_WEEKDAY(generatedAt);
  const dueToday = !chainDays.length || (wd != null && chainDays.includes(wd));
  if (dueToday) return { kind: 'dated', day: pricesDay };
  // A due day is not the only reason to speak. Prices older than the same limit the
  // freshness gate uses are late whatever the calendar says, and on 30 Dec macrocenter
  // served 19 Dec prices on a Wednesday with nothing on the page: its next due read was
  // Thursday, so the visitor was told nothing for eleven days of a two-day-a-week chain.
  const ageH = (new Date(generatedAt).getTime() - new Date(priceReadAt).getTime()) / 3600000;
  const limitH = cadenceHours(chainDays) * LIMIT;
  if (Number.isFinite(ageH) && ageH > limitH) return { kind: 'dated', day: pricesDay };
  return null;
}
