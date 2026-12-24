// A word that is both an alias and something the Turkish titles already say.
//
// "milk" is the English name for the dairy shelf, and it is also inside "Morfose Milk
// Therapy Saç Maskesi". The alias loop skipped a key that already existed, so the word
// kept its 23 accidental rows and never reached the 136 on the shelf: a shopper typing
// milk got hair masks. The same was true of 58 other English words - shampoo held 9 rows
// against 478 on the shelf, chocolate 21 against 401, coffee 19 against 346.
//
// A group is a deliberate statement that a word means that shelf, so the shelf's rows
// are the answer and the accidental rows are dropped. Keeping the accidents when their
// category happened to be on the shelf was the first rule I wrote, and it still let a
// hair mask through: personal care is on the dairy shelf, because three baby and soap
// products carry "süt" in their titles. Category is the wrong test for a word the
// catalogue never meant to carry; the group is the right one.
export function mergeShadowed(existing, shelfTop, cap) {
  const rows = new Map();
  for (const row of shelfTop) rows.set(row[0], row);
  let dropped = 0;
  for (const row of (existing && existing.top) || []) if (!rows.has(row[0])) dropped += 1;
  const top = [...rows.values()].sort((a, b) => a[2] - b[2]).slice(0, cap);
  return { n: rows.size, top, dropped };
}
