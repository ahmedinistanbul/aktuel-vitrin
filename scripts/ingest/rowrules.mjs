// Row rules for a catalogue offer: the small corrections that make a row readable,
// in one place so the parser and the build cannot disagree about what a row says.
//
// Nothing here deletes a row. Two rows that share a title, a price and a pack size
// are still two rows: they are two brands on the same shelf, and the card shows the
// brand so a shopper can tell them apart. The site used to collapse them, which
// quietly deleted Altınkılıç beside Yelken, Kelloggs beside Nesquik, Kızılay beside
// Sırma and Sarıkız - products a shopper chooses between.

const SIZE_RE = /^\s*\d+([.,]\d+)?\s*(g|gr|kg|ml|l|lt|cl|adet|ad|li|lu|x|\u00d7)\b/i;

// Some catalogue rows put the weight in the brand slot, and a few swap the two
// fields outright (BİM's sandwich row came through as brand "130 g", unit
// "Tommis"). A brand is never a size, so move it to the unit and keep the real
// brand, in the row itself rather than only at render time.
export function fixBrandUnit(o) {
  const b = String(o.brand || '').trim();
  const u = String(o.unit || '').trim();
  if (!b || !SIZE_RE.test(b)) return o;
  if (u && !SIZE_RE.test(u)) { o.brand = u; o.unit = b; }
  else { o.brand = ''; o.unit = u || b; }
  return o;
}
