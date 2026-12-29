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
// Returns null when there is nothing to say, otherwise { day, kind }:
//   kind 'never'  - the chain has never been read, so no date can be named
//   kind 'dated'  - the newest price is from `day` and today's read has not landed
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

export function storeBar({ chainDays = [], generatedAt, priceReadAt = null, neverRead = false }) {
  if (neverRead) return { kind: 'never', day: null };
  const today = IST_DAY(generatedAt);
  const pricesDay = priceReadAt ? IST_DAY(priceReadAt) : null;
  if (!today || !pricesDay) return null;
  if (pricesDay === today) return null;
  const wd = IST_WEEKDAY(generatedAt);
  const dueToday = !chainDays.length || (wd != null && chainDays.includes(wd));
  if (!dueToday) return null;
  return { kind: 'dated', day: pricesDay };
}
