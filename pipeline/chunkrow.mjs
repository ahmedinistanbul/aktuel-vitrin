// One row of a paginated page's index. The edge function in functions/_proto.js renders
// every page after the first from these rows, so a row carries everything a card needs.
//
// The picture is the awkward one. `th` is a file the build copied into /assets/thumbs and
// owns; when there is none, the row carries the catalogue's own image URL instead, because
// the function has no second place to look. Measured on 26 Dec: 17,017 of 24,469 offers
// have no local copy, and 16,783 of those do have an image URL, so page 2 of a store was
// rendering 40 cards with no picture at all while page 1 of the same store had all 40.
//
// A chain's own placeholder ("yok.png") is not a picture: the built page renders a neutral
// tile for it, and a row that points at it would ask the chain's CDN for a picture of
// nothing. `bad` says so.
export function chunkRow(o, th, bad) {
  const row = {
    id: o.id,
    t: o.title,
    p: o.price,
    w: o.old_price ?? null,
    d: o.discount_pct ?? null,
    s: o.store,
    u: o.unit || '',
    z: o.size_text || '',
    th: th || '',
  };
  if (!th && !bad && o.image) row.i = String(o.image);
  return row;
}
