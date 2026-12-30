// The week a catalogue belongs to, from a date.
//
// This lived in pipeline/fetch.mjs, which is the only script that ever wrote week_label -
// so when the pipeline moved to its own merge, the label stopped being recomputed and was
// copied forward by a spread. On 30 December the site still said "14-20 Aralık" on
// /tr/aktuel/ because the last fetch.mjs run was on 18 December. One implementation, in a
// file both callers import, so a label cannot freeze again.
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

export function weekLabel(d) {
  const dt = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = (dt.getUTCDay() + 6) % 7;
  const mon = new Date(dt.getTime() - day * 864e5);
  const sun = new Date(mon.getTime() + 6 * 864e5);
  const f = (x) => `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`;
  const range = mon.getUTCMonth() === sun.getUTCMonth() ? `${mon.getUTCDate()}–${f(sun)}` : `${f(mon)} – ${f(sun)}`;
  return `${range} ${sun.getUTCFullYear()}`;
}
