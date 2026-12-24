// Words a shopper types that the catalogue never spells.
//
// The alias groups map category shelves between four languages, so they only reach a
// word the catalogue itself uses somewhere. A borrowed brand or a transliteration is
// not in them: بسمتي is not a key at all, so the query fell through to the loose matcher
// and answered with Eti Puf and Şölen Papita while the English basmati returned the
// right fourteen. This is that layer, as a list somebody can read and argue with.
//
// A row names the key it resolves to, and may name a word to prefer inside that shelf
// (حلاوة طحينية is helva, and the tahini helva is the one meant, so `prefer: 'tahin'`
// takes the narrower set when it is not empty). A row that points at nothing writes
// nothing: an empty shelf is worse than no key, because it looks like an answer.
export function resolveSynonyms(rows, lookup, cap) {
  const out = [];
  const skipped = [];
  for (const row of rows || []) {
    const word = String(row.word || '').trim();
    const to = String(row.to || '').trim();
    if (!word || !to) { skipped.push({ word, why: 'empty word or target' }); continue; }
    const anchor = lookup(to);
    if (!anchor || !anchor.ids || !anchor.ids.length) { skipped.push({ word, why: 'no shelf behind ' + to }); continue; }
    let ids = anchor.ids;
    let used = 'shelf';
    if (row.prefer) {
      const narrow = ids.filter((id) => anchor.has(id, row.prefer));
      if (narrow.length) { ids = narrow; used = 'prefer:' + row.prefer; }
    }
    const top = ids.map((id) => anchor.row(id)).filter(Boolean).sort((a, b) => a[2] - b[2]).slice(0, cap);
    out.push({ word, n: ids.length, ids: ids.slice(), top, why: row.why || '', used, lang: row.lang || '' });
  }
  return { resolved: out, skipped };
}
