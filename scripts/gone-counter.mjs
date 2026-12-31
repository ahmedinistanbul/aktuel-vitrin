// What the gone map says, and what the live site actually answers for it.
//
// Run after a deploy that carries the 410 rule:
//   node scripts/gone-counter.mjs            # every address, sequentially
//   node scripts/gone-counter.mjs --limit 50 # the first 50, to sample a large map
//
// Prints three numbers, and the addresses that disagree with the map. A 200 on an address the
// build called gone is the failure that matters: it means the edge did not read the map, or
// the build put a live offer in it.
const base = process.env.SITE || 'https://oferta.com.tr';
const limit = (() => {
  const i = process.argv.indexOf('--limit');
  return i > 0 ? Number(process.argv[i + 1]) || 0 : 0;
})();

const mapRes = await fetch(base + '/data/gone-offers.json', { cache: 'no-store' });
if (!mapRes.ok) {
  console.error(`gone map not served (${mapRes.status}) - the build that writes it is not live yet`);
  process.exit(2);
}
const map = await mapRes.json();
const ids = Object.keys(map).sort();
const pick = limit > 0 ? ids.slice(0, limit) : ids;
console.log(`gone-offers.json: ${ids.length} addresses` + (limit > 0 ? `, checking ${pick.length}` : ''));

const counts = { 410: 0, 200: 0, other: 0 };
const wrong200 = [];
const other = [];
for (const id of pick) {
  const url = `${base}/offer/${encodeURIComponent(id)}/`;
  let status = 0;
  try {
    const r = await fetch(url, { redirect: 'manual', cache: 'no-store' });
    status = r.status;
  } catch (e) { status = -1; }
  if (status === 410) counts[410] += 1;
  else if (status === 200) { counts[200] += 1; wrong200.push(id); }
  else { counts.other += 1; other.push(`${id} ${status}`); }
}
console.log(`410: ${counts[410]}  200: ${counts[200]}  other: ${counts.other}`);
if (wrong200.length) console.log(`FAIL - still 200, so either the edge is not reading the map or the build called a live offer gone: ${wrong200.slice(0, 20).join(', ')}`);
if (other.length) console.log(`not 410 and not 200: ${other.slice(0, 20).join(', ')}`);
process.exit(wrong200.length ? 1 : 0);
